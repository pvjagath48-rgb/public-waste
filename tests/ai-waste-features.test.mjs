import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { suggestComplaintPriority } from '../src/services/aiClassificationService.ts'
import { buildSmartInsights } from '../src/utils/smartInsights.ts'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 17 priority suggestions use risk, similar reports, mapped location, and age', () => {
  const result = suggestComplaintPriority({
    wasteType: 'Electronic waste',
    environmentalRisk: 'battery toxic',
    description: 'Overflowing dumped batteries near a drain',
    hasMappedLocation: true,
    similarReportCount: 4,
    complaintAgeHours: 52,
  })
  assert.equal(result.suggestedPriority, 'urgent')
  assert.ok(result.reasons.length >= 3)
})

test('Phase 17 smart insights are derived from live complaint and bin records', () => {
  const insights = buildSmartInsights(
    [
      {
        id: 'a',
        ward_id: 'w',
        ward_name: 'Central',
        priority: 'high',
        title: 'Dumping',
        latitude: 12,
        longitude: 77,
        created_at: '2026-01-01',
        status: 'submitted',
      },
      {
        id: 'b',
        ward_id: 'w',
        ward_name: 'Central',
        priority: 'urgent',
        title: 'Dumping again',
        latitude: 12.0005,
        longitude: 77.0005,
        created_at: '2026-01-01',
        status: 'verified',
      },
    ],
    [
      {
        id: 'bin',
        ward_id: 'w',
        location_name: 'Market',
        fill_level_percent: 92,
        latitude: 12,
        longitude: 77,
      },
    ],
  )
  assert.ok(insights.some((insight) => insight.kind === 'dumping'))
  assert.ok(insights.some((insight) => insight.kind === 'overflow'))
  assert.ok(insights.some((insight) => insight.kind === 'hotspot'))
})

test('Phase 17 real model and duplicate matching paths are explicit', () => {
  const classifier = read('supabase/functions/classify-waste/index.ts')
  const duplicateSql = read(
    'supabase/migrations/20261217170000_phase17_ai_waste_features.sql',
  )
  assert.match(classifier, /GEMINI_API_KEY/)
  assert.match(classifier, /gemini_vision/)
  assert.match(classifier, /heuristic_text/)
  assert.match(duplicateSql, /similarity_score/)
  assert.match(duplicateSql, /image_similarity_available boolean/)
  assert.match(duplicateSql, /72 hours/)
})
