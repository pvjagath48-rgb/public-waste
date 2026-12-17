# Smart waste integrations

## QR bins

Each `smart_bins` row has a UUID, unique `bin_code`, unique `qr_token`, ward, and optional GPS coordinates. The admin Smart Bins module generates a PNG QR payload that opens `/report?bin=...`. `pwm_lookup_qr_bin` exposes only the authorized public bin summary needed to show the landmark/ward and prefill a citizen report. The QR token is not a hardware credential.

## Physical IoT hardware

The supported ingestion contract is the `iot-bin-telemetry` Supabase Edge Function:

```json
{
  "binCode": "BIN-W01-01",
  "deviceId": "gateway-serial-123",
  "fillLevelPercent": 82.5,
  "batteryPercent": 91,
  "temperatureC": 27.4,
  "sensorStatus": "online",
  "rawPayload": {}
}
```

Required external setup:

- A calibrated ultrasonic sensor (for example HC-SR04/industrial equivalent) and a gateway such as ESP32 or an MQTT/HTTPS bridge.
- A unique registered `device_id` on the bin; do not use the public QR token as device identity.
- A Supabase Edge Function secret named `IOT_INGEST_SECRET`, sent as `x-iot-device-key` by the gateway.
- Network time, retry/backoff, sensor calibration, and a device-side policy for offline readings.

The database records `last_telemetry_at`, fill level, sensor status, battery, temperature, and raw payload only after the authenticated ingestion path succeeds. `NULL` means no reading; it is never displayed as a fabricated percentage. The admin “development test reading” control is for development verification only and is not hardware data.

## Routing

The local route utility uses real complaint/bin coordinates for a nearest-neighbor + 2-opt geometric estimate. It is not a traffic-aware optimal route. To use real driving distances, configure `VITE_ROUTING_ENGINE_URL` with an OSRM-compatible service (or adapt `calculateDrivingRoute` in `src/integrations/routing/routingEngine.ts` to the selected provider). A production provider also needs an API key policy, rate limits, attribution, and an outage fallback.

## Other operational data

Nearby collection points, illegal-dumping clusters, ward cleanliness scores, overflow alerts, emergency/high-priority reports, and segregation education are derived from real complaint, bin, telemetry, ward, and collection records. They require deployed Supabase migrations, configured wards/GPS points, and—where applicable—physical gateway data.
