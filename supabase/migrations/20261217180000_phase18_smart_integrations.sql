BEGIN;

-- Physical gateway identity. Nullable keeps QR-only public bins valid; configured
-- sensor bins should set a unique device_id before accepting hardware telemetry.
ALTER TABLE public.smart_bins
  ADD COLUMN IF NOT EXISTS device_id text,
  ADD COLUMN IF NOT EXISTS sensor_model text,
  ADD COLUMN IF NOT EXISTS sensor_protocol text;

ALTER TABLE public.smart_bins
  DROP CONSTRAINT IF EXISTS smart_bins_device_id_check,
  ADD CONSTRAINT smart_bins_device_id_check CHECK (
    device_id IS NULL OR char_length(btrim(device_id)) BETWEEN 3 AND 160
  );

CREATE UNIQUE INDEX IF NOT EXISTS smart_bins_device_id_unique
  ON public.smart_bins (btrim(device_id))
  WHERE device_id IS NOT NULL AND btrim(device_id) <> '';

CREATE INDEX IF NOT EXISTS smart_bins_sensor_status_idx
  ON public.smart_bins (ward_id, sensor_status, last_telemetry_at DESC);

-- Prevent stale physical gateways from looking healthy merely because a row exists.
COMMENT ON COLUMN public.smart_bins.last_telemetry_at IS
  'Last authenticated hardware or explicitly marked development-test reading; NULL means no reading.';
COMMENT ON COLUMN public.smart_bins.device_id IS
  'External gateway/device identifier. Do not use a user-controlled QR token as device identity.';

COMMIT;
