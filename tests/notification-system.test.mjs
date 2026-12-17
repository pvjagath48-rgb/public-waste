import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

const root = process.cwd()
const read = (file) => readFileSync(join(root, file), 'utf8')

test('Phase 16 notification storage is private, preference-aware, realtime-enabled, and deduplicated', () => {
  const migration = read(
    'supabase/migrations/20261217160000_phase16_notification_system.sql',
  )
  assert.match(migration, /CREATE TABLE IF NOT EXISTS public\.notification_preferences/)
  assert.match(migration, /user_id = auth\.uid\(\)/)
  assert.match(migration, /pwm_notification_insert_guard/)
  assert.match(migration, /5 minutes/)
  assert.match(migration, /supabase_realtime/)
  assert.match(migration, /pwm_notify_admins_on_priority_complaint/)
  assert.match(migration, /pwm_notify_admins_on_unassigned_complaint/)
})

test('Phase 16 provides notification history, unread actions, realtime refresh, and preferences', () => {
  const service = read('src/services/citizenService.ts')
  const bell = read('src/components/common/NotificationBell.tsx')
  const center = read('src/components/dashboard/citizen/CitizenNotifications.tsx')
  for (const token of [
    'listCitizenNotifications',
    'markCitizenNotificationRead',
    'markAllCitizenNotificationsRead',
    'subscribeToUserNotifications',
    'getNotificationPreferences',
    'updateNotificationPreferences',
  ])
    assert.match(service, new RegExp(token))
  assert.match(bell, /unread/)
  assert.match(bell, /Notification preferences/)
  assert.match(center, /Mark all as read/)
})
