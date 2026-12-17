# CleanCity — System Architecture Documentation

## 1. High-Level Stack & Configuration

- **Frontend:** React `19.3.1`, TypeScript `~5.9.3` (`strict`, `noUncheckedIndexedAccess`, `noUnusedLocals`, `erasableSyntaxOnly`), Vite `8.4.0`, Tailwind CSS `v4.3.5` (`@tailwindcss/vite`), React Router `7.18.7`.
- **Forms & Validation:** `react-hook-form` (`7.93.0`), `@hookform/resolvers`, `zod` (`4.6.7`).
- **Maps & GPS:** `leaflet` (`1.9.4`), `react-leaflet` (`5.0.0`), browser `navigator.geolocation`, OpenStreetMap tiles (`tile.openstreetmap.org`) and Nominatim reverse geocoding (`nominatim.openstreetmap.org/reverse`).
- **UI, Data Viz & Reporting:** `lucide-react`, `framer-motion`, `recharts`, `three` / `@react-three/fiber` / `@react-three/drei`, `papaparse`, `jspdf`, `jspdf-autotable`, `qrcode`, `jsqr`.
- **Backend / BaaS:** Supabase Auth, PostgreSQL + Row Level Security (RLS), Private Storage Buckets, PostgreSQL Realtime publications, and 13 Deno Edge Functions (`supabase/functions/`).
- **Build & Test Scripts (`package.json`):** `dev`, `build` (`tsc -b && vite build`), `test` (`node --test tests/*.test.mjs`), `lint` (`eslint .`), `format`, `format:check`, `preview`.

---

## 2. Authentication, Portals & Authorization Model

### Route Architecture (`src/App.tsx`)

- **Public Routes (`PublicSiteLayout`):**
  - `/` (`HomePage`) — Portal entry cards, system workflow, FAQ, QR reporting shortcut
  - `/report` (`QrReportEntryPage`) — Resolves scanned/entered `?bin=` code via `pwm_lookup_qr_bin` and routes into Citizen report workflow
  - `/login`, `/login/admin`, `/login/citizen`, `/login/worker` (`LoginPage`) — Portal-specific credential verification ensuring `profile.role` matches the chosen portal
  - `/register` (`RegisterPage`) — Citizen self-registration (`role = 'citizen'`) with optional residential `ward_id`
  - `/forgot-password`, `/reset-password`
  - `/privacy`, `/terms` (currently mapped to `PolicyPlaceholderPage`)
- **Role-Protected Portals (`RequireRole`):**
  - `/citizen/dashboard` (`CitizenPage`) — Restricted to `['citizen']`
  - `/worker/dashboard`, `/worker/profile` (`WorkerLayout` -> `WorkerPage`, `WorkerProfilePage`) — Restricted to `['worker']`
  - `/admin/dashboard` (`AppLayout` -> lazy `AdminPage`) — Restricted to `['super_admin', 'ward_admin', 'admin']`
  - `/system` (lazy `DesignSystemPage` inside `AppLayout`) — Unprotected UI component showcase

### Role Hierarchy

| Role                               | Scope & Permissions                                                                                                                                                     |
| ---------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `super_admin` (and legacy `admin`) | Full municipal access: manage all wards, categories, system settings, Ward Admin role assignments, and view city-wide analytics/rankings                                |
| `ward_admin`                       | Scoped strictly to rows matching `ward_admins` (`profile_id`, `ward_id`) via PostgreSQL RLS (`pwm_can_manage_ward`) and `storage.objects` policies                      |
| `worker`                           | View assigned `collection_tasks`, start/complete tasks, upload before/after evidence under `workers/<profile_id>/<task_id>/`, opt-in live GPS sharing                   |
| `citizen`                          | Submit complaints, upload citizen evidence under `citizens/<profile_id>/<complaint_id>/`, track status timeline, view schedules/notifications, rate resolved complaints |

---

## 3. Frontend Folder Architecture (`src/`)

- `src/context/` — `AuthContext` (session, `getOwnProfile`, `ward_admins` lookup for `ward_admin`), `LanguageContext` (`en` / `kn`), `ThemeContext` (Green & White light default + Dark Emerald toggle).
- `src/components/ui/` — Shared primitives (`Button`, `ButtonLink`, `Card`, `DataTable`, `Modal`, `Notification`, `PageHeader`, `SelectField`, `StatusBadge`, `TextField`, `Skeleton`, `Spinner`, `EmptyState`, `ErrorState`).
- `src/components/maps/LocationMaps.tsx` — Shared Leaflet maps (`LocationPickerMap`, `ComplaintLocationMap`, `WardBoundaryEditorMap`) rendering status-coded pins, GeoJSON ward polygons, route polylines, smart bins, and live workers.
- `src/components/dashboard/`:
  - `citizen/` — `CitizenOverview`, `CitizenReportForm`, `CitizenComplaints`, `CitizenComplaintDetails`, `CitizenSchedules`, `CitizenFeedback`, `CitizenNotifications`, `CitizenProfile`, `citizenUi.ts`.
  - `worker/` — `WorkerTaskManagement.tsx` (tasks, consent GPS watcher, external navigation links, before/after upload).
  - `admin/` — `AdminControlPanel` (overview, wards, users & Ward Admins, workers, schedules, categories, logs, settings), `AdminComplaintManagement`, `AdminAnalytics`, `AdminSmartFeatures` (`AdminLiveMapAndRoutes`, `AdminSmartBinsModule`).
- `src/services/` — `authService`, `authErrors`, `citizenService`, `complaintWorkflowService`, `adminService`, `adminAnalyticsService`, `gpsService`, `aiClassificationService`, `backendFunctions`, `databaseService`.
- `src/utils/` — `geoWard.ts` (client GeoJSON ray-casting & radius fallback, Leaflet conversion, centroid), `routeOptimization.ts` (nearest-neighbor + 2-opt tour + Google Maps multi-stop URL), `exportReports.ts` (CSV formula neutralization + `jspdf` PDF report).

---

## 4. Database, Storage & Edge Functions (`supabase/`)

### PostgreSQL Schema (`supabase/migrations/`)

- **Core Identity & Wards (`20261211180000`, `20261217120000`):**
  - `public.wards` (`ward_number`, `ward_name`, `ward_code`, `boundary_geojson`, `center_lat`, `center_lng`, `radius_meters`, `area_sq_km`, `population_estimate`)
  - `public.waste_categories`
  - `public.profiles` (`role`, `account_status`, `ward_id`)
  - `public.ward_admins` (`profile_id`, `ward_id`, `assigned_by`)
- **Operations & Evidence (`20261211180100`, `20261211191600`, `20261217120100`):**
  - `public.complaints` (location coordinates, `location_accuracy_m`, `ward_match_method`, `ward_verified`, AI suggestions/confidence/tags, `duplicate_of_complaint_id`, `qr_bin_id`, `source_channel`)
  - `public.complaint_status_history`, `public.complaint_images`
  - `public.workers` (`employee_number`, `ward_id`, `availability_status`)
  - `public.collection_tasks`, `public.collection_assignment_history`, `public.collection_records`
  - Security-invoker compatibility views: `public.worker_assignments`, `public.audit_logs`
- **Municipal Operations, GPS & Smart Bins (`20261211180200`, `20261211191700`, `20261217120100`):**
  - `public.collection_schedules` (`ward_id`, `category_id`, `scheduled_date`, `scheduled_time`, `vehicle_number`, `route_notes`, `schedule_status`)
  - `public.notifications`, `public.feedback`, `public.activity_logs`, `public.system_settings`
  - `public.smart_bins` (`bin_code`, `qr_token`, `ward_id`, `bin_type`, `capacity_liters`, `fill_level_percent`, `battery_percent`, `sensor_status`)
  - `public.smart_bin_telemetry`
  - `public.worker_locations` (`worker_id`, `is_sharing_enabled`, `latitude`, `longitude`, `accuracy_meters`, `heading`, `speed_mps`, `last_updated_at`)

### Key Database Triggers, Functions & Security

- **Auto-Ward GIS Trigger:** `pwm_complaints_auto_ward` (`BEFORE INSERT` on `complaints`) runs `pwm_detect_ward_from_coordinates` (ray-casting GeoJSON polygons via `pwm_point_in_geojson` + Haversine center radius fallback) and marks `ward_verified = true` on match.
- **Consent GPS RPC:** `pwm_worker_update_location` clears stored coordinates when `sharing_enabled = false`.
- **Analytics & Duplicate Detection:** `pwm_check_duplicate_complaints` (150 m Haversine window), `pwm_get_ward_cleanliness_ranking`, `pwm_lookup_qr_bin`.
- **Private Storage Buckets (`20261211180300`, `20261211191800`):** `pwm-complaint-evidence`, `complaint-images`, `collection-before-images`, `collection-after-images` — all configured with `public = false`, strict folder prefix checks (`citizens/<uid>/<complaint_id>/` or `workers/<uid>/<task_id>/`), and ward-aware read checks via `pwm_private.can_read_evidence` -> `pwm_can_access_complaint`.
- **Realtime Publication (`20261211191900`, `20261217120100`):** `notifications`, `complaints`, `collection_tasks`, `worker_locations`, `smart_bins`.

### Edge Functions (`supabase/functions/`)

- **Actively called by frontend:** `verify-complaint`, `assign-worker`, `update-complaint-status`, `start-collection`, `complete-collection`, `create-notification`, `classify-waste`.
- **Server endpoints currently unused by UI (duplicate/server-ready paths):** `create-complaint`, `get-dashboard-analytics`, `generate-report`, `manage-worker`, `manage-ward-admin`, plus hardware webhook `iot-bin-telemetry` (accepts `x-iot-device-key` matching `IOT_INGEST_SECRET` or authenticated ward/super admin).

---

## 5. Security Boundaries

- Browser configuration (`src/lib/supabase.ts`, `.env.example`) exposes only `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY`; `SUPABASE_SERVICE_ROLE_KEY`, `GEMINI_API_KEY`, and `IOT_INGEST_SECRET` remain server-only.
- No `dangerouslySetInnerHTML` usage in inspected UI code; CSV export neutralizes formula-injection prefixes (`=`, `+`, `-`, `@`, `\t`, `\r`).
