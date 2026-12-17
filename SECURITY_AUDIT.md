# Phase 20 Security Audit

Date: 2026-12-17
Scope: React/Vite client, Supabase migrations/RLS, Edge Functions, storage, authentication, GPS/Realtime cleanup, and test coverage.

## Result

Static and automated audit checks pass. A live Supabase project, test accounts, deployed Edge Functions, and a physical device were not available in this workspace, so database-policy execution and device/browser penetration checks remain deployment gates.

## Controls verified

- Role routes are protected for Citizen, Worker, Ward Admin, and Super Admin roles. Client route guards are backed by database role/RLS checks; client role state is not treated as authorization.
- Ward isolation is enforced through `pwm_can_manage_ward`, assigned `ward_admins`, worker ownership derived from authenticated profile IDs, and scoped complaint/task/location policies.
- Supabase browser configuration reads only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`. No service-role, Gemini, or IoT secrets are exposed as Vite variables.
- Storage buckets for complaint and collection evidence are private. Evidence access uses authenticated policy checks and short-lived signed URLs.
- Auth sessions use Supabase auto-refresh, auth-state subscription cleanup, local sign-out, profile refresh on focus/visibility, and worker GPS cleanup on logout.
- Notification reads and updates are filtered by the authenticated user; notification preferences are user-owned; Realtime notification channels use `user_id` filters.
- QR bin lookup exposes only the public lookup payload. IoT ingestion requires `IOT_INGEST_SECRET` or an authorized administrator session, and Phase 18 adds device identity fields.
- Privileged Edge Functions authenticate before service-role operations. Activity logging is present for complaint lifecycle, assignments, collection transitions, schedules, workers, and administrative changes.
- Worker GPS sharing is consent-gated, and the active geolocation watch is cleared on stop/logout.
- CSV export sanitizes formula-like cells; signed media links are time-limited.

## Findings fixed in Phase 20

1. `create-notification` previously verified only that a target profile existed for non-Super Admins. It now loads `ward_id` and rejects Ward Admin requests outside `ctx.assignedWardIds`.
2. Report-generation and dashboard analytics Edge Functions had unbounded reads on several report paths. They now apply a 10,000-row safety cap; UI lists already use pagination or bounded dashboard payloads.
3. Added compound indexes for citizen/ward/category/status complaint feeds, status history, complaint images, task ownership/status, collection records, audit logs, and worker locations.

## Residual deployment checks

- Execute every migration through `20261217200000_phase20_audit_indexes.sql` in the target Supabase project and verify policies with two Ward Admin accounts assigned to different wards.
- Test direct REST/PostgREST reads and writes with Citizen, Worker, Ward Admin A, Ward Admin B, and Super Admin tokens, including guessed IDs from another ward.
- Verify private Storage download denial, signed URL expiry, Edge Function JWT validation, IoT secret rotation, rate limits, database statement timeouts, and audit-log completeness in the deployed project.
- Run mobile HTTPS tests for camera/GPS permission denial, background/foreground transitions, Realtime reconnects, low bandwidth, and image upload failure/retry.
