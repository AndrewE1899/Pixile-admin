# Production handover

The runnable baseline includes a persistent control plane, responsive sample/live console, light and dark modes, resource navigation, search, sample activity chart, JSON export, administrative record editors, permission checks, granular custom-role grants by resource, identity exchange, service policies, scheduled maintenance, telemetry ingestion, and hash-linked audit writes.

## Integration and acceptance sequence

1. The production issuer and the sole allowed subject are configured. Complete an interactive Pixile Account sign-in as the designated owner, then verify upstream logout and revocation integration.
2. Provision TLS, DNS, storage, secret bindings and immutable backup/checkpoint storage. Verify an isolated restoration and an end-to-end first-owner login. Exercise last-owner and concurrency behavior under the chosen database runtime. Test issuance, exchange and step-up with actual Accounts browsers. Establish key rotation, replay-table cleanup, session cleanup and telemetry retention.
3. Install src/client.js in every protected service. Validate denial on suspension, revocation, maintenance, disabled credentials and policy-service outage against each real service. Wire flags, announcements and maintenance banners into those services. Register only reviewed callback destinations. Test account synchronization and policy propagation latency.
4. Extend resource grants with service-specific administrative scopes and separate read/write grants. Add incident escalation, suspicious sign-in detection, failed-authentication event ingestion, external audit checkpoints, pagination and workspace-wide indexed search. Current search covers navigation and loaded collections.
5. Implement webhook delivery with signed payloads, retries, destination validation and a durable outbox. Add scoped application tokens and API permissions. Application credentials can be registered and rotated, but application token exchange and webhook delivery are pending.
6. Connect service heartbeats and public status consumers. Add independent scheduled availability probes and alert routing. Collect consent-appropriate activity events before enabling true active-user metrics, retention, growth, adoption or uptime percentages. The live activity chart remains empty until a real series is available. Live telemetry supports per-minute request, error and latency reports.
7. Add typed ticket workflows, intake, ownership, and categories for bugs, abuse and feature requests. Expand forms for the individual resource types and run browser accessibility, mobile, load, disaster recovery, and security acceptance testing before enabling real administrative traffic.

The default sample workspace is read-only. Its statistics, identities, activity history and availability are illustrative fixtures. No connection to a Pixile production service or custom domain has been verified.
