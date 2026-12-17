import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 18 smart bins support QR identity, hardware identity, and honest telemetry state', () => {
  const migration = read(
    'supabase/migrations/20261217180000_phase18_smart_integrations.sql',
  )
  const iot = read('supabase/functions/iot-bin-telemetry/index.ts')
  const ui = read('src/components/dashboard/admin/AdminSmartFeatures.tsx')
  assert.match(migration, /device_id text/)
  assert.match(migration, /smart_bins_device_id_unique/)
  assert.match(iot, /deviceId/)
  assert.match(iot, /IOT_INGEST_SECRET/)
  assert.match(ui, /Development-only test fill/)
  assert.match(ui, /no telemetry/)
})

test('Phase 18 QR reporting, nearby maps, cleanliness, emergency, and route adapter remain wired', () => {
  const qr = read('src/integrations/qr/qrPayload.ts')
  const map = read('src/components/maps/WardInteractiveMapWorkspace.tsx')
  const route = read('src/integrations/routing/routingEngine.ts')
  const docs = read('docs/SMART_WASTE_INTEGRATIONS.md')
  assert.match(qr, /buildBinReportUrl/)
  assert.match(map, /Nearby collection points/)
  assert.match(route, /VITE_ROUTING_ENGINE_URL/)
  assert.match(route, /OSRM-compatible/)
  assert.match(docs, /IOT_INGEST_SECRET/)
  assert.match(docs, /not a traffic-aware optimal route/)
})
