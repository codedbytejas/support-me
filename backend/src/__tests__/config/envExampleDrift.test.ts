import { spawnSync } from "child_process";
import path from "path";

/**
 * Runs scripts/check-env-example-drift.js (#302) as a real CI-shaped
 * assertion rather than re-implementing its dotenv parsing here -- the
 * script is the single source of truth, and this test just gives it a
 * `npm test` surface so a drift fails locally too, not only in CI.
 */
describe("backend configuration docs drift (#302, #689)", () => {
  function runDriftScript() {
    const scriptPath = path.resolve(__dirname, "../../../../scripts/check-env-example-drift.js");
    const result = spawnSync(process.execPath, [scriptPath], { encoding: "utf8" });

    if (result.status !== 0) {
      throw new Error(`check-env-example-drift.js failed:\n${result.stdout}${result.stderr}`);
    }
    return result;
  }

  it("keeps frontend's NEXT_PUBLIC_DONATION_CONTRACT_ID and backend's DONATION_CONTRACT_ID in sync", () => {
    const result = runDriftScript();
    expect(result.status).toBe(0);
  });

  it("documents every environment variable read under backend/src in CONFIGURATION.md and .env.example", () => {
    const result = runDriftScript();
    expect(result.stdout).toContain("all");
    expect(result.stdout).toContain("CONFIGURATION.md");
    expect(result.stdout).toContain(".env.example");
    expect(result.status).toBe(0);
  });
});
