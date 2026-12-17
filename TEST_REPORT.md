# Phase 20 Test Report

Date: 2026-12-17

## Automated commands run

| Command         | Result                                                     |
| --------------- | ---------------------------------------------------------- |
| `npm run lint`  | Passed                                                     |
| `npm run build` | Passed; Vite emitted the existing large-chunk warning only |
| `npm test`      | Passed: 61 tests                                           |

The test suite covers RBAC route guards, authentication/session wiring, RLS policy presence, ward isolation logic, private storage declarations, GPS consent/cleanup, map markers, complaint reporting, worker assignment/ownership, collection workflow, notifications, schedules, analytics exports, QR/IoT boundaries, and AI integrations.

## Requested workflow coverage

| Workflow                     | Automated evidence                              | Live/device status                                      |
| ---------------------------- | ----------------------------------------------- | ------------------------------------------------------- |
| Admin login                  | Route/RBAC/auth static tests                    | Requires deployed Supabase account                      |
| Ward Admin login             | Role and assigned-ward static tests             | Two-account isolation test pending deployment           |
| Citizen registration/login   | Registration and auth validation tests          | Requires email/auth project                             |
| Worker login                 | Worker portal/RBAC tests                        | Requires deployed worker account                        |
| Ward isolation               | Static RLS/RBAC tests and scoped RPC inspection | Must be exercised with Ward A/B tokens                  |
| Complaint submission         | Form/schema, upload, GPS, QR, duplicate tests   | Requires Storage/Auth project and device for camera/GPS |
| GPS capture                  | Coordinate/rules/watch cleanup tests            | Physical HTTPS permission test pending                  |
| Map markers                  | Marker color, coordinates, nearby-point tests   | Browser map rendering test pending                      |
| Worker assignment/completion | Workflow and ownership tests                    | Requires deployed users, storage, and Edge Functions    |
| Notifications                | Realtime/privacy/deduplication tests            | Requires deployed Realtime and multiple users           |
| Schedule management          | Schedule/conflict/navigation tests              | Requires deployed migration and admin accounts          |
| Reports/exports              | Chart/filter/export wiring tests                | Browser download/PDF rendering test pending             |
| Unauthorized access          | Route and policy static checks                  | Direct API/Storage token tests pending deployment       |

## Performance/reliability audit evidence

- Complaint, task, collection, notification, and admin feeds use bounded queries and/or offset pagination.
- Phase 20 adds compound indexes aligned with the highest-volume filters.
- Image file type/size validation and signed URL expiry are present.
- GPS and Realtime subscriptions return cleanup functions; auth logout clears active worker tracking.
- Map complaint payloads are capped in dashboard RPCs and marker rendering uses mapped-coordinate filtering.
- Report Edge Functions now cap large reads at 10,000 rows to prevent unbounded memory responses.

## Not claimed

No live credentials, deployed Supabase database, real notification delivery, physical Android device, camera/GPS permission session, hardware IoT gateway, or external routing service was available. Those are explicitly pending external integration verification, not represented as passing automated tests.
