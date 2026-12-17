# CleanCity — Technical Audit & Issues Log

**Audit Date:** 2026-12-17  
**Baseline Verification:** `npm run lint` (0 errors), `npm run format:check` (passed), `npm run build` (passed), `npm test` (12/12 passed).

---

## 1. Broken Links, Incomplete Pages & Functional Gaps

1. **Non-Functional Cross-Portal Links in Admin Sidebar (`src/components/layout/AppLayout.tsx`)**
   - `AppLayout` lines 22–28 render navigation links to `/citizen` ("Citizen portal") and `/worker` ("Field team") inside the admin sidebar. Because `src/components/common/RequireRole.tsx` (lines 88–90) immediately redirects mismatched roles back to `getDashboardPath(profile.role)`, an authenticated Admin clicking those two links is bounced back to `/admin/dashboard`.
2. **Stale Preview Copy on Active Legal Routes (`src/pages/public/PolicyPlaceholderPage.tsx`)**
   - Active routes `/privacy` and `/terms` (`src/App.tsx` lines 46–47) render `PolicyPlaceholderPage`, which still displays `"PUBLIC PREVIEW"` and `"No account or reporting service is active"` even though registration, GPS capture, and photo uploads are wired across the app.
3. **Orphaned & Unused Starter Files**
   - Unused Vite template CSS/assets remain in the repository: `src/App.css`, `src/assets/hero.png`, `src/assets/react.svg`, `src/assets/vite.svg`, `public/icons.svg`.
   - Unused placeholder page components remain unreferenced by any route: `src/pages/PortalPlaceholder.tsx`, `src/pages/public/AccountPlaceholderPage.tsx`.
4. **Worker Account Credential Provisioning Limitation (`src/components/dashboard/admin/AdminComplaintManagement.tsx`)**
   - `WorkerProvisioningPanel` calls `searchAdminWorkerCandidates` + `pwm_admin_provision_worker`, which can only promote an **already registered** active `profiles` account to `worker`. Administrators cannot create a brand-new field worker Auth user (email + password invite/creation) directly from the Admin UI; prospective workers must register via `/register` first or be created in Supabase Auth.
5. **Partial Bilingual (`en` / `kn`) Translation Coverage (`src/i18n/translations.ts`)**
   - Navigation labels, portal names, headings, and key action buttons support English and Kannada, while inner form labels, table headers, Zod validation errors, and detail panels in `AdminControlPanel.tsx`, `AdminComplaintManagement.tsx`, `CitizenReportForm.tsx`, and `WorkerTaskManagement.tsx` remain hardcoded in English.
6. **Live Environment & External Integration Gaps (Not Yet Testable Locally)**
   - No `.env` file is present (`.env.example` only).
   - Migrations `20261217120000_ward_roles_isolation.sql` and `20261217120100_gps_locations_bins_smart.sql` and the 13 Edge Functions are not yet pushed/deployed or E2E verified against a live Supabase instance.
   - `classify-waste` vision AI depends on `GEMINI_API_KEY`; without it, classification transparently falls back to text keyword heuristics.
   - Smart Dustbin automated updates (`iot-bin-telemetry`) require deployed hardware gateways posting with `IOT_INGEST_SECRET`.
   - Physical Android Chrome GPS over `https://` has not yet been tested on real mobile hardware.

---

## 2. Security & Architectural Observations

1. **Unauthenticated Access to Internal UI Route (`/system`)**
   - `src/App.tsx` lines 99–105 render `DesignSystemPage` inside `AppLayout` without `<RequireRole>`, allowing unauthenticated visitors to navigate directly to `/system` and see the admin sidebar frame.
2. **Analytics Row Fetching on Client (`src/services/adminAnalyticsService.ts`)**
   - Client analytics queries fetch up to `MAX_ANALYTICS_ROWS = 10000` raw database rows to aggregate charts in the browser instead of calling the existing server-side `get-dashboard-analytics` Edge Function. While PostgreSQL RLS restricts rows for `ward_admin` and `super_admin`, client aggregation increases payload transfer at municipal scale.
3. **Dual Code Paths Between Frontend Services and Unused Edge Functions**
   - `create-complaint`, `generate-report`, `get-dashboard-analytics`, `manage-worker`, and `manage-ward-admin` exist under `supabase/functions/`, yet frontend services (`citizenService.ts`, `adminService.ts`, `complaintWorkflowService.ts`, `exportReports.ts`) execute direct PostgREST inserts/RPCs or client exports instead of calling those Edge Functions. Maintaining parallel validation schemas increases drift risk.
4. **Browser Direct Calls to Public Nominatim API (`src/services/gpsService.ts`)**
   - Reverse geocoding requests `nominatim.openstreetmap.org/reverse` directly from end-user browsers, which depends on OpenStreetMap availability and strict rate limits (currently degrades gracefully to `null` address on failure).
5. **Native Browser `window.confirm` Usage (`src/components/dashboard/admin/AdminControlPanel.tsx`)**
   - `ConfirmButton` relies on `window.confirm()` instead of the accessible custom `<Modal>` component (`src/components/ui/Modal.tsx`).
6. **PWA Icon Coverage (`public/manifest.webmanifest`)**
   - Manifest declares only `favicon.svg` (`image/svg+xml`). Android Chrome PWA install criteria reliably expect raster `192x192` and `512x512` PNG icons alongside SVG.
7. **Historical Migration File Dirty State**
   - `git status` shows a whitespace/newline change in `supabase/migrations/20261211180500_citizen_dashboard_read_rpc.sql`, which should remain untouched relative to `HEAD` before pushing migrations.

---

## 3. Performance Issues

1. **Large Initial Entry JavaScript Bundle (`1,307.11 kB`)**
   - Production `vite build` emits a `dist/assets/index-*.js` chunk of `1,307.11 kB` (`396.44 kB` gzip) and `AdminPage` chunk of `620.28 kB` (`174.26 kB` gzip), triggering Vite's chunk size warning.
   - Cause: `src/App.tsx` eagerly imports `CitizenPage`, `WorkerPage`, `QrReportEntryPage`, `LoginPage`, and `RegisterPage` (pulling `leaflet`, `react-leaflet`, `jsqr`, and `framer-motion` into the initial entry chunk), and `vite.config.ts` does not configure `build.rolldownOptions.output.codeSplitting` / `manualChunks`.
2. **Coarse Realtime Refetches (`src/components/dashboard/admin/AdminSmartFeatures.tsx`)**
   - Any Realtime event on `worker_locations`, `complaints`, or `smart_bins` increments `revision`, re-querying up to 100 complaints, all live worker locations, and all smart bins instead of applying incremental row updates or debouncing events.
3. **Oversized Monolithic Components & Service Files**
   - Several files exceed maintainable size thresholds and combine multiple forms, tables, maps, and state flows:
     - `AdminControlPanel.tsx` (1,527 lines)
     - `AdminComplaintManagement.tsx` (1,333 lines)
     - `complaintWorkflowService.ts` (1,230 lines)
     - `WorkerTaskManagement.tsx` (1,085 lines)
     - `citizenService.ts` (958 lines)
     - `CitizenReportForm.tsx` (914 lines)
     - `adminService.ts` (897 lines)
     - `AdminSmartFeatures.tsx` (826 lines)

---

## 4. Duplicate Code Inventory

1. **Duplicated Brand Header JSX:** Identical CleanCity emblem + title markup is repeated across `PublicSiteLayout.tsx`, `AppLayout.tsx`, `WorkerLayout.tsx`, and `CitizenPage.tsx`.
2. **Duplicated Mobile Drawer Accessibility & Scroll Lock Hooks:** Escape key, focus management, and `document.body.style.overflow = 'hidden'` drawer hooks are re-implemented in `PublicSiteLayout.tsx`, `AppLayout.tsx`, `WorkerLayout.tsx`, and `CitizenPage.tsx`.
3. **Duplicated Waste Keyword Classification Rules:** Identical category keyword matching arrays exist in both `src/services/aiClassificationService.ts` and `supabase/functions/classify-waste/index.ts`.
4. **Duplicated GeoJSON Feature Unwrapping:** Polygon/MultiPolygon extraction (`geojson.type === 'Feature' ? geojson.geometry : ...`) is repeated in both `isPointInGeoJson` and `extractLeafletPolygons` inside `src/utils/geoWard.ts`.
5. **Parallel Server vs Client Workflows:** Duplicate CSV reporting (`generate-report` Edge Function vs `exportRowsToCsv`) and complaint creation (`create-complaint` vs `createCitizenComplaint`).

---

## 5. Recommended Phase 2 Priorities

1. Remove dead starter assets/placeholders (`App.css`, starter SVGs, `PortalPlaceholder.tsx`, `AccountPlaceholderPage.tsx`), revert the trailing-newline diff in `20261211180500_citizen_dashboard_read_rpc.sql`, protect `/system`, fix dead cross-role links in `AppLayout`, and author real Privacy/Terms copy.
2. Add route-level `React.lazy` splitting for `CitizenPage`, `WorkerPage`, `QrReportEntryPage`, and `QrScannerModal`, plus vendor chunking in `vite.config.ts`.
3. Extract shared `<BrandMark />` and mobile drawer hook utilities, replace `window.confirm` with `<Modal>`, add PNG PWA icons, and reconcile unused Edge Functions or wire them consistently.
4. Once `.env` and Supabase CLI credentials are configured, push all 12 migrations, deploy Edge Functions, run live RLS ward-isolation tests, and perform physical Android HTTPS GPS verification.
