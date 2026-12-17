# CleanCity — Smart Ward-Wise Public Waste Management System

CleanCity is a responsive, role-secured municipal waste-management platform for citizens, field workers, Ward Admins, and Super Admins. It combines complaint reporting, ward-level operations, GPS and interactive maps, worker task management, notifications, analytics, reports, QR smart bins, AI-assisted waste classification, and PWA support.

## Main Features

- Dedicated Citizen, Worker, and Admin login portals
- Super Admin and Ward Admin role separation with ward-scoped RLS
- Citizen registration, profile management, residential ward lock, and avatar storage
- Complaint submission with categories, priority, evidence uploads, incident time, GPS, ward detection, duplicate detection, and QR bin lookup
- Eight-stage complaint lifecycle, deadlines, reassignment, reopen, feedback, and audit history
- Worker schedules, assigned tasks, navigation, evidence upload, collection records, and consent-based live GPS
- Interactive OpenStreetMap/Leaflet maps, ward boundaries, accuracy circles, markers, routes, and hotspots
- Admin wards, staff, workers, schedules, categories, settings, logs, and Smart Bin management
- Realtime notifications and notification preferences
- Citizen, ward, and municipal analytics
- CSV, PDF, and print report exports
- English and Kannada interface support
- Mobile-first layouts and installable PWA shell

## Technology Stack

- React 19, TypeScript, Vite
- React Router
- Tailwind CSS
- Leaflet and React Leaflet
- Supabase Authentication, PostgreSQL, RLS, Storage, Realtime, and Edge Functions
- OpenStreetMap tiles and Nominatim
- Recharts
- jsPDF / jsPDF-AutoTable and Papa Parse
- QRCode and jsQR
- Framer Motion and Lucide icons
- Node.js test runner and ESLint

## Architecture

```text
Browser/PWA
  -> React routes and role guards
  -> Supabase Auth and profile verification
  -> PostgREST/RPC/Storage/Realtime
  -> PostgreSQL RLS and ward isolation
  -> Supabase Edge Functions
  -> External integrations: Nominatim, routing adapter, Gemini, IoT gateway
```

Key source areas:

- `src/pages/` — public, citizen, worker, admin, and system routes
- `src/components/dashboard/` — role dashboards and workflows
- `src/components/maps/` — Leaflet maps and shared map layers
- `src/services/` — Auth, complaints, workers, analytics, GPS, notifications, and backend calls
- `src/utils/` — RBAC, ward/GPS logic, route optimization, and export safety
- `supabase/migrations/` — ordered database schema and RLS migrations
- `supabase/functions/` — privileged and external-service Edge Functions
- `tests/` — static and behavioral automated verification

## Requirements

- Node.js 24 or newer
- npm
- A Supabase project
- HTTPS for real device GPS in deployed/mobile browsers

## Installation

```powershell
git clone <repository-url>
cd public-waste
npm install
Copy-Item .env.example .env
```

Fill the safe browser variables in `.env`:

```ini
VITE_SUPABASE_URL=https://your-project-ref.supabase.co
VITE_SUPABASE_PUBLISHABLE_KEY=sb_publishable_replace_with_your_key
```

The browser variables are public configuration only. Never add a Supabase service-role key, Gemini key, or IoT secret to a `VITE_` variable.

## Local Development

```powershell
npm run dev
```

Open `http://localhost:5173`. Supabase URLs may use HTTP only for localhost; production must use HTTPS.

Available checks:

```powershell
npm run lint
npm run format:check
npm run build
npm test
npm run preview
```

## Environment Variables

| Variable                        | Location                | Purpose                                               |
| ------------------------------- | ----------------------- | ----------------------------------------------------- |
| `VITE_SUPABASE_URL`             | Browser `.env`          | Supabase project HTTPS URL                            |
| `VITE_SUPABASE_PUBLISHABLE_KEY` | Browser `.env`          | Public publishable key                                |
| `VITE_ROUTING_ENGINE_URL`       | Optional browser `.env` | External routing adapter base URL                     |
| `SUPABASE_URL`                  | Supabase Edge secret    | Server Supabase URL                                   |
| `SUPABASE_ANON_KEY`             | Supabase Edge secret    | Server anon/publishable key                           |
| `SUPABASE_SERVICE_ROLE_KEY`     | Supabase Edge secret    | Privileged server operations; never expose in browser |
| `GEMINI_API_KEY`                | Supabase Edge secret    | Optional vision classification                        |
| `IOT_INGEST_SECRET`             | Supabase Edge secret    | Shared smart-bin gateway header secret                |

Set Edge secrets with the Supabase CLI:

```powershell
npx supabase secrets set `
  SUPABASE_URL="https://<project-ref>.supabase.co" `
  SUPABASE_ANON_KEY="<publishable-key>" `
  SUPABASE_SERVICE_ROLE_KEY="<service-role-key>"

npx supabase secrets set GEMINI_API_KEY="<optional-gemini-key>"
npx supabase secrets set IOT_INGEST_SECRET="<random-long-secret>"
```

## Supabase Setup

1. Create or open a Supabase project.
2. Configure the browser `.env` values.
3. Link the project:

```powershell
npx supabase login
npx supabase link --project-ref <project-ref>
```

4. Apply every migration in filename order.
5. Create the private Storage buckets used by migrations:
   - `complaint-images`
   - `collection-before-images`
   - `collection-after-images`
   - `pwm-complaint-evidence`
   - `profile-avatars`
6. Deploy Edge Functions.
7. Configure authentication redirects.
8. Test roles with separate accounts in separate browser sessions.

## Database Migration Instructions

Apply migrations once, exactly in filename order. From the project root:

```powershell
npx supabase db push
```

If migrations are applied through the SQL Editor, run every file in `supabase/migrations/` lexicographic filename order, ending with `20261217200000_phase20_audit_indexes.sql`. Do not skip migrations or reapply already-applied migrations. Preserve the migration history and back up production before applying changes.

The migrations include core identity and wards, complaint/workflow operations, schedules and audit logs, RLS and private storage, profile metadata, dashboard RPCs, ward isolation, GPS/smart bins, self-role escalation protection, boundary lifecycle, citizen ward lock, worker management, reporting, notifications, AI/smart integrations, analytics, and audit indexes.

## Authentication Setup

In Supabase Dashboard → Authentication → URL Configuration:

- Set **Site URL** to the production HTTPS URL or `http://localhost:5173` for local development.
- Add redirect URLs for local and production variants of:
  - `/login`
  - `/login/admin`
  - `/login/citizen`
  - `/login/worker`
  - `/reset-password`
- Enable the required email/password provider.

After registering the first account, promote only that account in SQL:

```sql
UPDATE public.profiles
SET role = 'super_admin'
WHERE email = lower('super-admin@example.com');
```

Route authorization is enforced in the client and backed by PostgreSQL RLS and server role checks. A user must also have an active profile.

## Storage Configuration

Keep evidence buckets private. The migrations create and protect private bucket policies; verify the following:

- Citizen uploads are under `citizens/<profile-id>/<complaint-id>/`
- Worker evidence is under `workers/<profile-id>/<task-id>/`
- Ward Admin and Super Admin evidence access follows ward and complaint ownership
- Signed download URLs expire
- File MIME types and 10 MiB limits are enforced
- Public URLs are not used for private complaint evidence

Re-run a real upload/download test after production migration and bucket creation.

## GPS Setup

Real browser GPS requires HTTPS. Android Chrome and iOS Safari do not provide live geolocation to insecure LAN HTTP origins.

Test:

1. Deploy over HTTPS or use a trusted HTTPS tunnel.
2. Allow location permission for Citizen complaint reporting.
3. Verify coordinates, accuracy, address lookup, ward matching, and duplicate detection.
4. Allow worker live-GPS sharing from the Worker portal.
5. Verify an authorized Admin live map receives updates.
6. Stop sharing and sign out; verify the watch stops and stored coordinates clear.

Without HTTPS, expect the GPS service to report a secure-origin or permission error rather than fake coordinates.

## Map Configuration

Leaflet uses OpenStreetMap tiles and the browser network. Map features include polygon ward boundaries, complaint pins, smart bins, worker locations, accuracy circles, collection routes, and route geometry.

Optional `VITE_ROUTING_ENGINE_URL` can point to a compatible routing adapter:

```ini
VITE_ROUTING_ENGINE_URL=https://router.example.com
```

Without it, route output is a geometric nearest-neighbor estimate rather than a live external route.

## AI Configuration

The system includes an on-device keyword classifier and an optional Gemini-backed `classify-waste` Edge Function. Set `GEMINI_API_KEY` in Supabase Edge secrets for vision classification. Without the secret, classification transparently uses the local heuristic path and users can select the category manually.

AI suggestions do not automatically submit a complaint category or make the final decision.

## IoT Configuration

The `iot-bin-telemetry` Edge Function accepts authorized device submissions. Configure `IOT_INGEST_SECRET` and send the shared header:

```text
x-iot-device-key: <IOT_INGEST_SECRET>
```

IoT gateways must also provide the registered smart-bin identity and matching device ID. An external ESP32/MQTT/HTTP gateway is still required; no physical sensor gateway is bundled or assumed to be deployed.

## Testing

```powershell
npm test
npm run lint
npm run format:check
npm run build
npm run preview
```

The test suite includes static and behavioral checks for RBAC, authentication, RLS declarations, ward isolation, GPS rules, maps, complaints, workers, schedules, notifications, reports, AI/smart integrations, storage, and PWA assets.

Automated tests do not prove live Supabase policy execution, real camera/GPS permission behavior, third-party delivery, or physical hardware. Those require separate deployment and device verification.

## Deploy Edge Functions

Deploy the full function set:

```powershell
$functions = @(
  'create-complaint', 'verify-complaint', 'assign-worker',
  'update-complaint-status', 'start-collection', 'complete-collection',
  'create-notification', 'get-dashboard-analytics', 'manage-worker',
  'generate-report', 'manage-ward-admin', 'create-staff-account',
  'classify-waste', 'iot-bin-telemetry'
)
foreach ($fn in $functions) { npx supabase functions deploy $fn }
```

Configure JWT verification and server-only secrets in the deployed project. Test privileged functions with expired/invalid/valid tokens and each role.

## Production Deployment

Example Vercel workflow:

```powershell
npm run build
npx vercel --prod
```

Before promotion:

1. Set production browser variables in the hosting provider.
2. Use HTTPS for the application, Supabase, and authentication redirects.
3. Apply migrations and verify RLS with multiple role and ward test accounts.
4. Deploy Edge Functions and set server secrets.
5. Verify private Storage buckets and file upload/download policies.
6. Set Supabase Site URL and allowed redirect URLs.
7. Test login, logout, password reset, role redirects, maps, GPS, uploads, notifications, and mobile layouts.
8. Review the security headers and SPA rewrite configuration in `vercel.json`.

The PWA service worker caches only same-origin shell/assets. Supabase, external tiles, geocoding, and API traffic are not cached.

## Documentation

- `PROJECT_ARCHITECTURE.md`
- `PROJECT_PROGRESS.md`
- `PROJECT_ISSUES.md`
- `SECURITY_AUDIT.md`
- `TEST_REPORT.md`
- `FINAL_PROJECT_REPORT.md`
- `docs/SMART_WASTE_INTEGRATIONS.md`
