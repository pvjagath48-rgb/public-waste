BEGIN;

-- Phase 9: Complaint Reporting System Upgrades
-- 1. Seed all 11 standard municipal waste categories idempotently without disturbing existing records.
WITH required_categories (name, description) AS (
  VALUES
    ('Household waste', 'Daily residential kitchen, sweeping, and domestic non-hazardous refuse.'),
    ('Plastic waste', 'Discarded plastic bottles, packaging films, carry bags, and containers.'),
    ('Construction waste', 'Demolition debris, concrete chunks, bricks, tiles, and excavation rubble.'),
    ('Industrial waste', 'Commercial or workshop scrap, packaging drums, and industrial residue.'),
    ('Medical waste', 'Syringes, bandages, pharmaceutical waste, and healthcare biohazard items.'),
    ('Electronic waste', 'Discarded electronics, batteries, cables, monitors, and small appliances.'),
    ('Organic waste', 'Food scraps, vegetable market waste, garden clippings, and compostables.'),
    ('Illegal dumping', 'Unauthorized roadside dumping, open plot garbage heaps, or bulk dumping.'),
    ('Overflowing garbage bins', 'Street corner dustbins or community containers spilling onto walkways.'),
    ('Drainage waste', 'Blocked stormwater drains, silt, desilting sludge, and clogged culverts.'),
    ('Other waste', 'Miscellaneous municipal waste not covered by the specific categories above.')
)
INSERT INTO public.waste_categories (name, description, active)
SELECT rc.name, rc.description, true
FROM required_categories AS rc
WHERE NOT EXISTS (
  SELECT 1
  FROM public.waste_categories AS existing
  WHERE lower(btrim(existing.name)) = lower(btrim(rc.name))
);

UPDATE public.waste_categories AS wc
SET active = true
WHERE lower(btrim(wc.name)) IN (
  'household waste',
  'plastic waste',
  'construction waste',
  'industrial waste',
  'medical waste',
  'electronic waste',
  'organic waste',
  'illegal dumping',
  'overflowing garbage bins',
  'drainage waste',
  'other waste'
);

-- 2. Add observed incident timestamp and priority/filter indexes to complaints.
ALTER TABLE public.complaints
  ADD COLUMN IF NOT EXISTS incident_at timestamptz NOT NULL DEFAULT now();

ALTER TABLE public.complaints
  DROP CONSTRAINT IF EXISTS complaints_incident_at_check,
  ADD CONSTRAINT complaints_incident_at_check
    CHECK (incident_at <= now() + interval '1 day');

CREATE INDEX IF NOT EXISTS complaints_priority_created_idx
  ON public.complaints (priority, created_at DESC);

CREATE INDEX IF NOT EXISTS complaints_citizen_ward_cat_idx
  ON public.complaints (citizen_id, ward_id, category_id, created_at DESC);

-- 3. Grant citizen INSERT access to priority & incident_at while keeping workflow fields protected.
GRANT INSERT (priority, incident_at) ON public.complaints TO authenticated;

-- Update citizen INSERT RLS policies so citizens may choose priority and still cannot alter workflow status or another user's records.
DROP POLICY IF EXISTS complaints_insert_citizen ON public.complaints;
CREATE POLICY complaints_insert_citizen
ON public.complaints
FOR INSERT
TO authenticated
WITH CHECK (
  citizen_id = auth.uid()
  AND public.pwm_is_active_citizen()
  AND status = 'submitted'
  AND priority IN ('low', 'normal', 'high', 'urgent')
  AND rejection_reason IS NULL
);

DROP POLICY IF EXISTS pwm_phase7_complaints_insert_guard ON public.complaints;
CREATE POLICY pwm_phase7_complaints_insert_guard
ON public.complaints AS RESTRICTIVE
FOR INSERT
TO authenticated
WITH CHECK (
  citizen_id = auth.uid()
  AND public.pwm_is_active_citizen()
  AND status = 'submitted'
  AND priority IN ('low', 'normal', 'high', 'urgent')
  AND rejection_reason IS NULL
);

COMMIT;
