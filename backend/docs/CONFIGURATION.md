# Backend Configuration

This reference covers every environment setting read by `backend/src` and the
settings currently shown in [`../.env.example`](../.env.example). Set values in
the environment used by the backend process; restarting the process is required
after a change.

## Core runtime and database

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `DATABASE_URL` | Required for a working backend; production startup validates it. | None in code. `.env.example` shows a local PostgreSQL URL; use the URL for the environment's database. Never commit a production database URL. |
| `TEST_DATABASE_URL` | Optional; recommended for `npm run test:integration`. | Unset falls back to `DATABASE_URL`. Preferred by `backend/test-integration.mjs` so integration tests do not issue `CREATE DATABASE`/`DROP DATABASE` against a shared `DATABASE_URL` in `.env`. Must point to a local/test host (`localhost`, `127.0.0.1`, `::1`, or `*.test`) unless `INTEGRATION_ALLOW_REMOTE=true` is set. |
| `INTEGRATION_ALLOW_REMOTE` | Optional. | Unset refuses to run `npm run test:integration` against non-local database hosts. Set to `true` only to explicitly allow temporary database creation/teardown on a remote test Postgres server (never allowed when `NODE_ENV=production`). |
| `INTEGRATION_SCHEMA` | Internal to `npm run test:integration`; do not set manually. | None. The integration runner creates a throwaway Postgres schema and sets this to its generated `integration_<32 hex>` name for each suite. The suites refuse to truncate unless `DATABASE_URL`'s `?schema=` matches this value, so a stray value cannot wipe a non-test schema. |
| `JWT_SECRET` | Required outside tests. | None. Production startup requires at least 32 characters after trimming and rejects the `.env.example` placeholder. Development warns for those values and still requires a nonblank secret. Generate a private value with `openssl rand -hex 32`. Tests generate an ephemeral process-local secret if unset. |
| `NODE_ENV` | Optional. Set explicitly in deployed environments. | Unset is treated as non-production by environment checks; `production` enables strict startup validation, and `test` enables test-only behavior. |
| `PORT` | Optional. | `4000`. |
| `SHUTDOWN_TIMEOUT_MS` | Optional. | `25000` ms. Deadline for graceful shutdown on `SIGTERM`/`SIGINT`: active SSE streams are ended, the HTTP server is closed (within `min(5000, floor(timeout / 2))` ms), the current executor tick may finish, and then the process is forced to exit. Keep it below the platform's termination grace period. |

## Request body limit

JSON request bodies are capped at **100kb** by the explicit
`express.json({ limit: "100kb" })` in `backend/src/app.ts` (#519). This is a
deliberate code constant (`JSON_BODY_LIMIT`), not the body-parser default and
not an environment variable; changing it is a code change. A body over the cap
returns `413` with `code: "PAYLOAD_TOO_LARGE"` and the request id, and is not
sent to Sentry. Unsupported charsets/content encodings return `415`. The email
webhook route uses `express.raw()` so Svix can verify the exact signed bytes
and is unaffected by this JSON cap.

## Browser access and proxy

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `CORS_ALLOWED_ORIGINS` | Optional; set for deployed browser frontends. | Empty. Comma-separated exact origins. Outside production, `https://localhost:3000`, `https://127.0.0.1:3000`, `http://localhost:3000` and `http://127.0.0.1:3000` are added automatically (the frontend's `npm run dev` serves HTTPS; `npm run dev:http` and Playwright use HTTP). Production allows no browser origins unless configured. |
| `TRUST_PROXY` | Optional; set when the API is behind a trusted reverse proxy. | Unset leaves Express's default. Set to the number of proxy hops (commonly `1` on Railway) so IP-based limits see the client address. A hop count, boolean, or comma-separated trusted IP/CIDR list is accepted; malformed values warn in development and fail startup in production. |

## Profile images and social links

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `CLOUDINARY_CLOUD_NAME` | Required to save an avatar URL. | Unset rejects avatar writes. Must match the frontend upload signer's cloud name. Only HTTPS URLs on `res.cloudinary.com` whose first path segment is this exact cloud name are accepted. The backend does not need the Cloudinary API key or secret. |

Creation and update apply the same avatar policy. Other profile edits continue
to work without Cloudinary configured. Social links accept only absolute HTTP(S)
URLs without credentials, or handles expanded for the known platform keys:
`twitter`, `instagram`, `youtube`, `tiktok`, `github`, `linkedin`, `telegram`, and
`website`. Website entries require a complete URL; LinkedIn handles use
`in/username`. Unknown keys and non-HTTP schemes are rejected with HTTP 400.
Send an empty object to clear all social links.

## Public API rate limits

All values must be positive integers. Window values are milliseconds. Limits
are held in memory and apply per backend process; set `TRUST_PROXY` correctly so
per-IP limits use the caller's address behind a trusted proxy.

| Variable | Default | Scope |
| --- | --- | --- |
| `AUTH_RATE_LIMIT_WINDOW_MS` | `60000` | Window for wallet challenge and verification limits. |
| `AUTH_RATE_LIMIT_IP_MAX` | `30` | Requests per IP, independently for each wallet-auth endpoint. |
| `AUTH_CHALLENGE_RATE_LIMIT_ACCOUNT_MAX` | `5` | Challenge requests per wallet. |
| `AUTH_VERIFY_RATE_LIMIT_ACCOUNT_MAX` | `10` | Verification attempts per wallet. |
| `DONATION_RATE_LIMIT_WINDOW_MS` | `60000` | Window for donation-creation limits. |
| `DONATION_RATE_LIMIT_IP_MAX` | `60` | Donation-creation requests per IP. |
| `DONATION_RATE_LIMIT_ACCOUNT_MAX` | `20` | Donation-creation requests per sender wallet. |
| `MAGIC_LINK_RATE_LIMIT_WINDOW_MS` | `900000` | Window for magic-link request limits. |
| `MAGIC_LINK_RATE_LIMIT_IP_MAX` | `30` | Magic-link requests per IP. |
| `MAGIC_LINK_RATE_LIMIT_ACCOUNT_MAX` | `5` | Magic-link requests per normalized email address. |
| `HEALTH_RATE_LIMIT_WINDOW_MS` | `60000` | Window shared by `/health`, `/health/live` and `/health/executor`. |
| `HEALTH_RATE_LIMIT_IP_MAX` | `60` | Health probe requests per IP across all three health routes. Keep it high enough for your probes, but bounded so unauthenticated callers cannot exhaust the process. |

## Soroban event listener and RPC

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `STELLAR_NETWORK` | Optional; set explicitly outside testnet. | `testnet` (also accepts `mainnet`/`public`, `futurenet`). Selects the network passphrase used by the executor and boot validation. `NEXT_PUBLIC_STELLAR_NETWORK` is accepted as a fallback so frontend and backend share one value. At boot the server calls `getNetwork` on every RPC endpoint and refuses to start (production) if a passphrase disagrees, a configured contract is missing, or `EXECUTOR_SECRET_KEY` is unparseable (#281). |
| `NEXT_PUBLIC_STELLAR_NETWORK` | Optional. | Fallback for `STELLAR_NETWORK` when that is unset; matches the frontend's public variable. |
| `DONATION_CONTRACT_ID` | Required for normal backend startup and production configuration validation. | None. The Soroban donation contract the event listener polls and the subscription executor calls; startup validation also checks that it exists on `STELLAR_NETWORK`. Keep it in sync with the frontend's `NEXT_PUBLIC_DONATION_CONTRACT_ID` (`scripts/check-env-example-drift.js` checks the examples). |
| `NEXT_PUBLIC_DONATION_CONTRACT_ID` | Legacy fallback only. | Used only when `DONATION_CONTRACT_ID` is unset, for backward compatibility with older deployments. Prefer `DONATION_CONTRACT_ID`; the `NEXT_PUBLIC_` prefix has no meaning on the backend. |
| `NEXT_PUBLIC_CREATOR_REGISTRY_CONTRACT_ID` | Optional. | Unset; the listener watches the donation contract only. Set the registry address to include it in listener monitoring; it is also verified at boot. |
| `SOROBAN_RPC_URLS` | Optional; preferred for the RPC client pool. | If unset, endpoint selection falls through to `SOROBAN_RPC_ENDPOINTS`, then `SOROBAN_RPC_URL`, then the public testnet endpoint. Accepts a comma-separated priority list. |
| `SOROBAN_RPC_ENDPOINTS` | Optional compatibility alias. | Used only when `SOROBAN_RPC_URLS` is unset; comma-separated priority list. |
| `SOROBAN_RPC_URL` | Optional legacy/single endpoint. | `https://soroban-testnet.stellar.org`. It is the final fallback for the shared RPC client and is also read directly by the event listener. |
| `SOROBAN_RPC_TIMEOUT_MS` | Optional. | `10000` ms per endpoint when unset, invalid, or non-positive. |
| `SOROBAN_EVENTS_POLL_INTERVAL_MS` | Optional. | `5000` ms. |
| `SOROBAN_EVENTS_LOOKBACK_LEDGERS` | Optional. | `100` ledgers on the listener's initial scan. |
| `SOROBAN_RESET_CHECK_INTERVAL_POLLS` | Optional. | `12` listener poll ticks between network-reset checks (about 60 seconds at the default 5 s poll interval). Lower values detect a reset sooner at the cost of more `getNetwork`/`getLatestLedger` RPC calls and DB checkpoint writes. |
| `SOROBAN_USDC_ISSUER` | Optional for USDC mapping. | None. Issuer used to derive the USDC Stellar Asset Contract (SAC) ID with the configured network passphrase when classifying `donated` event tokens. `SOROBAN_USDC_TOKEN_ID` takes precedence. |
| `SOROBAN_USDC_TOKEN_ID` | Optional explicit USDC mapping. | None. The USDC SAC contract ID (`C...`) to map directly to `USDC`. Set this when the SAC ID differs from the value derived from the issuer. |
| `SOROBAN_USDT_ISSUER` | Optional for USDT mapping. | None. Issuer used to derive the USDT SAC ID when classifying event tokens. `SOROBAN_USDT_TOKEN_ID` takes precedence. |
| `SOROBAN_USDT_TOKEN_ID` | Optional explicit USDT mapping. | None. The USDT SAC contract ID (`C...`) to map directly to `USDT`. |

For each credit asset an explicit `*_TOKEN_ID` wins over deriving the SAC ID
from `*_ISSUER`. Unmapped event tokens are logged as warnings, reported to
Sentry, and stored using the raw token string (#441); boot validation warns if
either asset has no mapping configured.

The shared RPC pool supports failover for callers using `sorobanRpc`. The event
listener currently uses `SOROBAN_RPC_URL` directly, so configure that variable
as well if the listener needs a non-default endpoint.

## Recurring donations and scheduled work

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `EXECUTOR_SECRET_KEY` | Required for normal backend startup because the subscription executor is started with the server. | None. This operational Stellar key must be registered as the donation contract executor and funded for transaction fees. Do not reuse a user wallet or commit the secret. On testnet/futurenet a missing account is auto-funded via Friendbot at startup (#279). |
| `SUBSCRIPTION_EXECUTOR_POLL_INTERVAL_MS` | Optional. | `60000` ms. |
| `SUBSCRIPTION_EXECUTOR_EXPECTED_INTERVAL_MS` | Optional. | Three times the polling interval, or `180000` ms with the default poll interval. Used by executor health reporting. |
| `SUBSCRIPTION_EXECUTOR_CLAIM_TTL_MS` | Optional. | `300000` ms. How long one backend instance's claim on a due subscription is held before another instance may take it over. This recovers charges abandoned by a crashed instance (#394); keep it comfortably above the longest possible charge attempt. |
| `SUBSCRIPTION_EXECUTOR_BACKOFF_BASE_MS` | Optional. | `120000` ms (2 minutes). Base delay for exponential backoff after a failed subscription charge attempt (#669); must be positive. |
| `SUBSCRIPTION_EXECUTOR_BACKOFF_MAX_MS` | Optional. | `3600000` ms (1 hour). Upper bound on the charge-retry backoff delay; must be positive. Effective delays include jitter in `[0.75, 1.0]`. |
| `FRIENDBOT_URL` | Optional. | `https://friendbot.stellar.org`. Endpoint used to auto-fund a missing executor account on testnet/futurenet; never called on mainnet. |
| `EXECUTOR_LOW_BALANCE_XLM` | Optional. | `0.5`. XLM balance below which `/health/executor` reports `lowBalance: true` and degrades executor health. |
| `SUBSCRIPTION_EXECUTOR_BALANCE_REFRESH_INTERVAL_MS` | Optional. | `600000` ms (10 minutes). How often the running executor refreshes its XLM balance for `/health/executor` (`balanceXlm`, `balanceCheckedAt`, `lowBalance`) (#670). |
| `GOAL_RESET_CHECK_INTERVAL_MS` | Optional. | `3600000` ms (one hour). |

## Real-time event stream (SSE)

`/api/events` streams donation, subscription and goal events to connected
clients. Limits are enforced per backend process and count concurrent open SSE
streams; requests over a limit receive HTTP 429 with `Retry-After: 30`. Set
`TRUST_PROXY` correctly when behind a proxy so per-IP limits use the real client
address.

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `EVENTS_MAX_GLOBAL_CONNECTIONS` | Optional. | `50`. Maximum concurrent `/api/events` streams across all clients; protects memory and event-bus listener capacity from connection exhaustion. |
| `EVENTS_MAX_IP_CONNECTIONS` | Optional. | `5`. Maximum concurrent `/api/events` streams from one client IP. |

## Admin access

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `ADMIN_WALLETS` | Optional; required to grant admin access. | Empty allowlist. Comma-separated Stellar wallet addresses. |

## Sign-in providers

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `TWITTER_CLIENT_ID` | Optional. | Unset. Twitter/X OAuth is unavailable unless all three Twitter variables are configured. |
| `TWITTER_CLIENT_SECRET` | Optional. | Unset. |
| `TWITTER_REDIRECT_URI` | Optional. | Unset; set to the exact callback URL registered with the provider (locally `https://localhost:3000/auth/twitter/callback`). |

## Email and application links

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `RESEND_API_KEY` | Optional. | Unset; outbound messages are logged instead of sent. |
| `EMAIL_FROM` | Optional. | `SupportMe <notifications@supportme.app>`. Use a sender verified with Resend in deployed environments. |
| `EMAIL_SEND_TIMEOUT_MS` | Optional. | `10000`. Upper bound on a single Resend HTTP call; a call that exceeds it is aborted and recorded as a `FAILED` EmailEvent, so a hung provider cannot hold a request open. Must be a positive integer. |
| `APP_URL` | Optional locally; set to the canonical public frontend URL in staging and production. | Context-dependent: some email/SEO paths fall back to `https://supportme.app`, while magic-link, notification and preview paths fall back to `https://localhost:3000` (the frontend's local HTTPS dev origin). Set it explicitly outside local development so generated links point to the right environment. |
| `RESEND_WEBHOOK_SECRET` | Optional for the app; required to accept Resend webhook requests. | Unset; webhook requests are rejected when no signing secret is configured. |
| `EMAIL_PREVIEW_ENABLED` | Optional; leave unset in production. | Unset (disabled in production). In production `GET /api/email/preview*` returns 404 unless this is exactly `true`; locally/preview it is available by default. The preview routes serve unauthenticated rendered sample emails, so only enable the flag in a production deployment when the route is deliberately protected at the edge. |

## Observability

| Variable | Required? | Default / behavior |
| --- | --- | --- |
| `SENTRY_DSN` | Optional. | Unset disables backend Sentry initialization. |
| `HEALTH_DETAIL_SECRET` | Optional; required to receive detailed `/health` and `/health/executor` payloads. | Unset makes both endpoints serve only the aggregate `{ status }`, hiding executor balances, raw errors, subscription ids and the listener cursor (#440). Callers send it in the `X-Health-Detail-Key` header; comparison is constant-time. Generate a long random value (`openssl rand -hex 32`) and never commit it. |

## Environment checklist

- **Local development:** set `DATABASE_URL`, `JWT_SECRET`,
  `DONATION_CONTRACT_ID`, and `EXECUTOR_SECRET_KEY` for the normal server
  startup path. The example database URL and public testnet RPC are for
  local/testnet use only.
- **Staging:** use staging database and secret values, set the exact staging
  frontend origin in `CORS_ALLOWED_ORIGINS`, set `APP_URL`, and point the
  contract IDs and RPC endpoint pool at the intended Stellar network.
- **Production:** set all four core startup values above, use a unique strong
  `JWT_SECRET`, configure `CORS_ALLOWED_ORIGINS`, `APP_URL`, and `TRUST_PROXY`
  for the deployed topology, and provide verified email/Sentry settings if
  those services are enabled. Store secrets in the hosting provider's secret
  environment, not in the repository. Keep `EMAIL_PREVIEW_ENABLED` unset
  unless previews are intentionally exposed, and set `HEALTH_DETAIL_SECRET`
  only if operator health detail access is needed.

The root [README](../../README.md) contains the contract address table and
production promotion context. See also the
[contract deploy and promotion workflow](../../docs/contract-deploy-workflow.md).
