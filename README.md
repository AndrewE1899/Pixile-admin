# Pixile Control

An administrative control plane for Node 24 and SQLite, with a Cloudflare Worker build and D1-compatible queries. The console opens in a labeled, read-only sample workspace. A verified admin session opens the live workspace. The two data sources are separate.

## Run and deploy

Run `npm ci`, `npm test`, `npm run build`, and `npm start`. Local HTTP listens on 127.0.0.1:3000. SQLite uses WAL in data/control.sqlite and restricts newly created files to the process owner. Use one application instance per persistent SQLite volume. Use SQLite online backup and periodically restore a backup into a separate instance. Protect backups and the volume with infrastructure encryption. Never commit runtime data.

For admin.pixile.co, deploy Node 24 on a persistent host behind a TLS reverse proxy, forward only to the loopback listener, set ORIGIN=https://admin.pixile.co, and configure DNS and a valid certificate. Set PORT and DATABASE_PATH as necessary. The alternative Worker bundle is dist/server/index.js. Bind a D1 database as DB and apply migrations/0001.sql before enabling the live APIs. Scale and retention tests are outstanding.

## Identity boundary

Pixile Control supports OpenID Connect Authorization Code with PKCE S256. Register an exact redirect URI of **https://admin.pixile.co/api/auth/callback**, scopes **openid profile**, grant type authorization_code, response type code, and client_secret_basic at **https://accounts.pixile.co/pixile**. Proposed client ID: **pixile-control**. Use the assigned ID if registration already exists. The issuer and discovery URL are pinned in src/oidc.js.

Configure ORIGIN=https://admin.pixile.co, PIXILE_CLIENT_ID, PIXILE_CLIENT_SECRET, AUDIT_KEY and PIXILE_OWNER_SUB on the server. Bind DB or use Node SQLite. Obtain the immutable subject from the issuer account registry for the designated owner. Keep PIXILE_OWNER_SUB configured after initialization. Control pins the issuer and compares that subject exactly on login. Every protected session request checks the corresponding stored identity link, local account state and role. Other accounts retain their data and roles but cannot access Control. An empty registry initializes an Owner only after the configured subject completes OIDC. Existing role assignments remain in effect.

Sign-in uses the standard Pixile Accounts session. The local session lasts one hour and the browser-bound, single-use code-flow transaction lasts five minutes. The callback validates signature, issuer, audience, authorized party, expiry, issued-at and nonce and restores the original local page. HTTPS requests pin provider endpoints to the issuer origin. Only metadata reads accept limited same-origin redirects. Credentialed token requests reject redirects. Worker logs record the failing stage and HTTP status without request bodies or tokens.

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

## Service health monitoring

In the live workspace, choose **Service health → Add monitor**. Supply a name and a public HTTPS endpoint that returns HTTP 2xx when available. Use **Edit monitor** to change or stop a check. The built-in Pixile Accounts monitor checks its OIDC discovery endpoint. Pixile hosts are accepted by default. Add reviewed external public hostnames to the server setting MONITOR_HOSTS (comma-separated). Probes send no credentials, follow no redirects, and time out after 6.5 seconds.

GitHub Actions requests due checks every five minutes. The hosted Worker also requests due checks when the console opens. The tick endpoint accepts no target or credentials from its caller, suppresses duplicate probes and returns no measurements. Scheduled jobs can be delayed. Control marks readings older than 15 minutes stale. Uptime is the fraction of successful samples in the selected 7- or 30-day window. A missing observation contributes neither successes nor failures. Records are retained for 30 days.

Control reads aggregate counts from the fixed HTTPS endpoint /pixile/control-metrics at accounts.pixile.co using its existing server-side Pixile client credentials. Total accounts counts registered Pixile subjects. Active users counts distinct registered subjects with at least one unexpired session matching the current credential version. Count history retains the last observation each hour. Only authorized Control sessions with service permissions can read the monitoring report.

## Public service status

In the live Services workspace, an Owner can edit a monitor and enable **Show on public status page**. Existing and new monitors are private by default, including the built-in Pixile Accounts monitor. Review the display name before enabling publication. An optional linked Control service ID scopes published maintenance and incidents to that monitor. A scope may also match the monitor's internal ID. Stop monitoring or clear the checkbox to remove a service from the public feed.

Anonymous `GET /api/v1/status` preserves the published `incidents` array and adds `services`. Incident `serviceIds` contains only opaque public service IDs, with `null` for ecosystem scope and an empty array when the affected service is private or unlinked. Service fields are `id`, `name`, `ok`, and `observedAt` (UTC Unix seconds). Results match the current monitor URL and use the latest retained probe. A monitor without checks has a null result and timestamp. The public GET reads stored results. It does not trigger checks or read account metrics.

## Scheduled maintenance

Open **System status → Schedule maintenance** in the live workspace. Choose the affected services (an empty selection means ecosystem-wide), expected impact and local start/end times. Publication is opt-in. Control stores UTC Unix seconds and checks status-management permission, the current owner session, CSRF token and record revision before committing the event and audit entry together. Upcoming windows can be rescheduled, canceled or started immediately. Ongoing windows can be extended or completed early. At the end time they automatically move to history.

GET /api/v1/status includes public maintenance metadata and public service IDs. Status refreshes from this feed and renders visitor-local times. Affected services using Control policy enter maintenance during the active interval. Probes continue to run. Raw availability counts every check. Adjusted availability excludes checks marked as planned at observation time. Older samples without a maintenance classification remain available in raw uptime.
