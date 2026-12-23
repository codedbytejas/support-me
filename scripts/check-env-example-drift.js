#!/usr/bin/env node
/**
 * Asserts two configuration-doc invariants:
 *
 * 1. frontend/.env.example and backend/.env.example never drift on the Soroban
 *    contract IDs they share (#302). The two files intentionally use
 *    differently-named variables for the same value -- the frontend's
 *    NEXT_PUBLIC_DONATION_CONTRACT_ID is a client-bundled Next.js variable, and
 *    the backend's DONATION_CONTRACT_ID is deliberately unprefixed because
 *    NEXT_PUBLIC_ means nothing server-side -- so a plain text diff of the two
 *    files can't catch a mismatch; this reads each file's own variable name and
 *    compares the values directly.
 * 2. Every environment variable read by backend/src is documented in
 *    backend/docs/CONFIGURATION.md and listed in backend/.env.example (#689).
 *    The scanner covers direct `process.env.NAME` reads, bracketed literals,
 *    names passed to `positiveIntegerEnv(...)`, and the asset env-name
 *    descriptors in src/lib/stellarAssets.ts. If a new variable is read
 *    without a doc entry and example assignment, this fails instead of
 *    letting CONFIGURATION.md and .env.example silently fall behind.
 *
 * Run directly (`node scripts/check-env-example-drift.js`) or via
 * `npm run check:env-drift` from the repo root. Exits non-zero and prints a
 * diagnostic on drift, so it is safe to wire into CI as its own step.
 */

const fs = require("fs");
const path = require("path");

const REPO_ROOT = path.resolve(__dirname, "..");

// Each pair shares one logical value but is named differently per package
// convention (frontend vars are NEXT_PUBLIC_-prefixed; backend vars are not).
const CHECKS = [
  {
    label: "donation contract ID",
    frontendFile: "frontend/.env.example",
    frontendVar: "NEXT_PUBLIC_DONATION_CONTRACT_ID",
    backendFile: "backend/.env.example",
    backendVar: "DONATION_CONTRACT_ID",
  },
];

const BACKEND_SRC_DIR = path.join(REPO_ROOT, "backend", "src");
const BACKEND_CONFIG_DOC = "backend/docs/CONFIGURATION.md";
const BACKEND_ENV_EXAMPLE = "backend/.env.example";

/**
 * Extracts VAR=value from a dotenv-style file, ignoring commented-out lines
 * (a leading `#`) and blank lines. Only the first uncommented assignment for
 * a given name is used, matching how dotenv-style loaders resolve duplicates.
 * Strips surrounding single/double quotes, which both .env.example files use
 * inconsistently.
 */
function readEnvVar(relativeFilePath, varName) {
  const absolutePath = path.join(REPO_ROOT, relativeFilePath);
  const contents = fs.readFileSync(absolutePath, "utf8");

  for (const line of contents.split("\n")) {
    const trimmed = line.trim();
    if (!trimmed || trimmed.startsWith("#")) continue;

    const match = trimmed.match(/^([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)$/);
    if (!match) continue;
    const [, name, rawValue] = match;
    if (name !== varName) continue;

    return rawValue.trim().replace(/^["']|["']$/g, "");
  }

  return undefined;
}

/** Recursively lists production TypeScript sources under backend/src. */
function listBackendSources(dir) {
  const files = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (entry.name === "__tests__") continue;
      files.push(...listBackendSources(fullPath));
    } else if (entry.isFile() && entry.name.endsWith(".ts") && !entry.name.endsWith(".test.ts")) {
      files.push(fullPath);
    }
  }
  return files;
}

/** Returns every env var name referenced by one source file. */
function collectEnvVars(contents, names) {
  const patterns = [
    // process.env.NAME
    /process\.env\.([A-Z][A-Z0-9_]*)/g,
    // process.env["NAME"] / process.env['NAME']
    /process\.env\[\s*["']([A-Z][A-Z0-9_]*)["']\s*\]/g,
    // positiveIntegerEnv("NAME", fallback)
    /positiveIntegerEnv\(\s*["']([A-Z][A-Z0-9_]*)["']/g,
    // CREDIT_ASSETS descriptors: issuerEnv: "SOROBAN_USDC_ISSUER"
    /(?:issuerEnv|tokenIdEnv)\s*:\s*["']([A-Z][A-Z0-9_]*)["']/g,
  ];

  for (const pattern of patterns) {
    let match;
    while ((match = pattern.exec(contents)) !== null) {
      names.add(match[1]);
    }
  }
}

/** Extracts `ENV_VAR` names documented in CONFIGURATION.md. */
function collectDocumentedEnvVars(contents) {
  const documented = new Set();
  const pattern = /`([A-Z][A-Z0-9_]*)`/g;
  let match;
  while ((match = pattern.exec(contents)) !== null) {
    documented.add(match[1]);
  }
  return documented;
}

function checkContractIdDrift(failures) {
  for (const check of CHECKS) {
    const frontendValue = readEnvVar(check.frontendFile, check.frontendVar);
    const backendValue = readEnvVar(check.backendFile, check.backendVar);

    if (!frontendValue) {
      failures.push(
        `${check.frontendFile}: ${check.frontendVar} is missing or commented out (expected an active, uncommented value).`
      );
      continue;
    }
    if (!backendValue) {
      failures.push(
        `${check.backendFile}: ${check.backendVar} is missing or commented out (expected an active, uncommented value).`
      );
      continue;
    }
    if (frontendValue !== backendValue) {
      failures.push(
        `${check.label} mismatch:\n` +
          `  ${check.frontendFile} ${check.frontendVar}=${frontendValue}\n` +
          `  ${check.backendFile} ${check.backendVar}=${backendValue}\n` +
          `  Update whichever one is stale so both packages point at the same deployed contract.`
      );
    }
  }
}

function checkBackendEnvDocs(failures) {
  const sourceVars = new Set();
  for (const file of listBackendSources(BACKEND_SRC_DIR)) {
    collectEnvVars(fs.readFileSync(file, "utf8"), sourceVars);
  }

  const docPath = path.join(REPO_ROOT, BACKEND_CONFIG_DOC);
  const documented = collectDocumentedEnvVars(fs.readFileSync(docPath, "utf8"));
  const missing = [...sourceVars].filter((name) => !documented.has(name)).sort();

  if (missing.length > 0) {
    failures.push(
      `${BACKEND_CONFIG_DOC} is missing documentation for environment variable(s) read by backend/src:\n` +
        missing.map((name) => `  - ${name}`).join("\n") +
        `\n  Add each variable with its default/behavior and security notes.`
    );
  }

  const envExampleContents = fs.readFileSync(path.join(REPO_ROOT, BACKEND_ENV_EXAMPLE), "utf8");
  const exampleAssignments = new Set();
  for (const line of envExampleContents.split("\n")) {
    const match = line.match(/^\s*#?\s*([A-Z][A-Z0-9_]*)\s*=/);
    if (match) exampleAssignments.add(match[1]);
  }
  const missingFromExample = [...sourceVars]
    .filter((name) => !exampleAssignments.has(name))
    .sort();

  if (missingFromExample.length > 0) {
    failures.push(
      `${BACKEND_ENV_EXAMPLE} is missing an entry for environment variable(s) read by backend/src:\n` +
        missingFromExample.map((name) => `  - ${name}`).join("\n") +
        `\n  Add each variable (commented out if optional) with a short explanation.`
    );
  }

  return sourceVars.size;
}

function main() {
  const failures = [];
  checkContractIdDrift(failures);
  const envCount = checkBackendEnvDocs(failures);

  if (failures.length > 0) {
    console.error("Env configuration drift detected:\n");
    for (const failure of failures) console.error(`- ${failure}\n`);
    process.exit(1);
  }

  console.log(
    `OK: frontend/.env.example and backend/.env.example agree on shared contract IDs, ` +
      `and all ${envCount} backend env vars are documented in ${BACKEND_CONFIG_DOC} and listed in ${BACKEND_ENV_EXAMPLE}.`
  );
}

main();
