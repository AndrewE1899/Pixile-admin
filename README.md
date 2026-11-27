# Pixile Control

A dependency-free administrative control plane for Node 24 and SQLite, with a Cloudflare Worker build and D1-compatible queries. The console opens in a labeled, read-only sample workspace. A verified admin session opens the live workspace. The two data sources are separate.

## Run and deploy

Run `npm test`, `npm run build`, and `npm start`. Local HTTP listens on 127.0.0.1:3000. SQLite uses WAL in data/control.sqlite and restricts newly created files to the process owner. Use one application instance per persistent SQLite volume. Use SQLite online backup and periodically restore a backup into a separate instance. Protect backups and the volume with infrastructure encryption. Never commit runtime data.

For admin.pixile.co, deploy Node 24 on a persistent host behind a TLS reverse proxy, forward only to the loopback listener, set ORIGIN=https://admin.pixile.co, and configure DNS and a valid certificate. Set PORT and DATABASE_PATH as necessary. The alternative Worker bundle is dist/server/index.js. Bind a D1 database as DB and apply migrations/0001.sql before enabling the live APIs. Scale and retention tests are outstanding.

## Identity boundary

The inspected admin, study, and pulse repositories contain no Accounts implementation. Control does not store passwords or authenticate users itself. Implement the adapter on the trusted Pixile Accounts server after inspecting its actual session, MFA, revocation, and account identifiers. No upstream OAuth, OIDC, SAML, or token format is assumed.

Set LOGIN_URL to the reviewed HTTPS Accounts login entry point. Store separate high-entropy BRIDGE_KEY and AUDIT_KEY values of at least 32 bytes in the deployment secret manager. Set INITIAL_OWNER to the immutable, verified Accounts subject of the nominated first owner. Confirm the subject independently. Bootstrap only runs against an empty account registry and requires a fresh MFA/passkey proof. Remove INITIAL_OWNER after initialization. Use immutable subject IDs for account records.

The console generates control_state, saves it in sessionStorage and redirects to LOGIN_URL. After fresh verification, the adapter constructs the exact JSON text claims with sub, aud (the exact ORIGIN), assurance (mfa or passkey), authTime (Unix seconds), nonce (unique random, at least 24 characters), and state (control_state). Sign those exact UTF-8 bytes with HMAC-SHA256 using BRIDGE_KEY. Return to the fixed admin origin with #identity= followed by the URL-encoded JSON object containing claims (string) and signature (lowercase hex). Never take a return origin from the request. The console checks state, clears the fragment, and posts JSON to /api/session/exchange. Redact identity messages from all logs. Revisit sign-in for step-up after five minutes. Use an HTTPS origin for secure cookies.

Sessions use hashed random bearer tokens, an HttpOnly Secure SameSite=Strict host cookie, a one-hour lifetime, and per-session CSRF tokens. POST requires same origin and the CSRF token. Identity assertions expire after five minutes and are single-use. Every admin write requires recent authentication. Binding changes, self-edits, custom roles, and privileged account edits have server-side checks. Permissions are resource-level. Service Admin permissions currently span all registered services.

## API and service adoption

- GET /api/config returns adapter availability. GET /api/session returns the current role, permissions and CSRF token. POST /api/logout closes the session.
- GET /api/records/{kind} returns the authorized collection. POST accepts id, data, reason and optional rotate or revoke booleans. Supported kinds and validated fields are in src/core.js. Audit and analytics are read-only administrative collections. Flags use rollout (0–100), optional subject targets and betaOnly. Account policy includes role, status, restrictions (service IDs) and beta. The audit API returns the most recent 500 entries.
- Use an exact reviewed hostname list in CALLBACK_HOSTS. Only canonical HTTPS URLs are accepted. Callback registration stores configuration. It does not initiate outbound requests.
- Register a service, rotate its credential, and copy the one-time value into its secret manager. Control stores a SHA-256 digest. Rotating immediately invalidates the previous credential. Never put service credentials in browser code.
- POST /api/v1/policy uses X-Service-Id and Authorization: Bearer credentials. Send a subject and sessionIssuedAt from a verified upstream session. The response contains allow, maintenance, flags and published announcements. Import requireAccess from src/client.js in server-side request middleware. Enforce its decision before serving protected resources, including downloads and background jobs. Derive the subject and timestamp from trusted session state. Reject failures and timeouts. Never trust a browser-supplied subject or cached allow decision.
- Unknown subjects are denied. Synchronize authoritative Accounts identities before rollout. Suspended, disabled, revoked, restricted, and maintenance cases are denied. Revocation invalidates sessions issued up to and including its Unix second. Connected services must verify upstream authentication independently. Disconnect existing streaming connections when policy changes.
- POST /api/v1/heartbeat with service credentials and latencyMs, requests, errors, once per minute. The last report per service per minute replaces that bucket. Supply minute totals. The console marks observations older than two minutes stale. These are service-reported measurements.
- GET /api/v1/status returns explicitly public incident and maintenance records. Publish only reviewed public names. Scheduled maintenance uses status Scheduled, startsAt and endsAt in Unix seconds, and an optional service ID. The policy API enforces the maintenance interval.
- Record changes and audit inserts share a transaction. Before/after snapshots omit credential digests. Audit records include actor, reason, time and preceding HMAC. SQLite triggers reject changes and deletes. Keep independent signed checkpoints and exports outside the database to detect truncation by a database administrator. Avoid secrets or private correspondence in names, reasons, tickets, announcements and other free text.

## Operations

Limit inbound request sizes at the edge. Apply deployment-level rate limits and DDoS controls. The built-in minute rate limiter uses the Cloudflare client address in Workers and the socket peer in Node. Behind a Node reverse proxy all requests share the proxy budget. Secure the trusted ingress before enabling forwarded client attribution. Rotate secrets using an explicit change window. Bridge key replacement invalidates outstanding proofs. Audit key changes require versioned verification of the old segments.

See CONTINUATION.md for remaining production work and acceptance steps.
