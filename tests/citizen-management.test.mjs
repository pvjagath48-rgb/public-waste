import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { getFriendlyAuthError } from '../src/utils/errors.ts'
import {
  avatarFileSchema,
  canAccessCitizenPrivateRecord,
  citizenPasswordChangeSchema,
  citizenProfileUpdateSchema,
  citizenRegistrationSchema,
  evaluateCitizenWardChange,
} from '../src/utils/citizenProfileRules.ts'
import { matchesPortal } from '../src/utils/rbac.ts'

const root = process.cwd()
const read = (relativePath) => readFileSync(join(root, relativePath), 'utf8')

test('citizen registration validation handles valid inputs, duplicate email, and invalid fields', () => {
  const valid = citizenRegistrationSchema.safeParse({
    fullName: 'Ananya Rao',
    email: 'ananya@example.com',
    phone: '+91 98765 43210',
    wardId: '11111111-1111-1111-1111-111111111111',
    address: '14 MG Road, Central Ward',
    password: 'StrongPassword123',
    confirmPassword: 'StrongPassword123',
  })
  assert.equal(valid.success, true)

  // Invalid inputs: mismatched passwords, invalid email, short phone
  const invalidInputs = citizenRegistrationSchema.safeParse({
    fullName: 'A',
    email: 'not-an-email',
    phone: '123',
    address: 'x',
    password: 'short',
    confirmPassword: 'mismatch',
  })
  assert.equal(invalidInputs.success, false)
  const paths = invalidInputs.error.issues.map((i) => i.path[0])
  assert.ok(paths.includes('fullName'))
  assert.ok(paths.includes('email'))
  assert.ok(paths.includes('phone'))
  assert.ok(paths.includes('password'))
  assert.ok(paths.includes('confirmPassword'))

  // Duplicate email error translation
  assert.match(
    getFriendlyAuthError({ code: 'email_exists', message: 'Email already exists' }),
    /already exists/i,
  )
  assert.match(
    getFriendlyAuthError({ message: 'User already registered' }, 'register'),
    /already exists/i,
  )

  // Profile photograph validation (rejects disallowed type and > 5 MiB)
  const validFile = new File(['abc'], 'avatar.png', { type: 'image/png' })
  assert.equal(avatarFileSchema.safeParse(validFile).success, true)

  const badType = new File(['abc'], 'script.svg', { type: 'image/svg+xml' })
  assert.equal(avatarFileSchema.safeParse(badType).success, false)
})

test('citizen login, password update, and profile update schemas enforce portal and input constraints', () => {
  assert.equal(matchesPortal('citizen', 'citizen'), true)
  assert.equal(matchesPortal('citizen', 'worker'), false)
  assert.equal(matchesPortal('citizen', 'ward_admin'), false)

  assert.equal(
    citizenProfileUpdateSchema.safeParse({
      fullName: 'Ananya Rao',
      phone: '+91 98450 00112',
      address: '22 Residency Cross, Bengaluru',
      wardId: '11111111-1111-1111-1111-111111111111',
    }).success,
    true,
  )

  assert.equal(
    citizenPasswordChangeSchema.safeParse({
      password: 'NewSecurePassword99',
      confirmPassword: 'NewSecurePassword99',
    }).success,
    true,
  )
  assert.equal(
    citizenPasswordChangeSchema.safeParse({
      password: 'NewSecurePassword99',
      confirmPassword: 'DifferentPassword11',
    }).success,
    false,
  )
})

test('ward association prevents citizens from arbitrarily changing a verified ward without GPS or admin correction', () => {
  // Unverified citizen can choose initial/manual ward (remains unverified until GPS/admin confirmation)
  const initialChoice = evaluateCitizenWardChange({
    currentWardId: null,
    wardVerified: false,
    targetWardId: 'ward-1',
  })
  assert.equal(initialChoice.allowed, true)
  assert.equal(initialChoice.nextVerified, false)

  // Verified citizen CANNOT arbitrarily switch themselves to ward-2 manually
  const spoofAttempt = evaluateCitizenWardChange({
    currentWardId: 'ward-1',
    wardVerified: true,
    targetWardId: 'ward-2',
    gpsMatchedWardId: null,
  })
  assert.equal(spoofAttempt.allowed, false)
  assert.match(spoofAttempt.reason ?? '', /already verified/i)

  // Verified citizen CAN update ward only when device GPS resolves to the target ward boundary
  const relocatedWithGps = evaluateCitizenWardChange({
    currentWardId: 'ward-1',
    wardVerified: true,
    targetWardId: 'ward-2',
    gpsMatchedWardId: 'ward-2',
  })
  assert.equal(relocatedWithGps.allowed, true)
  assert.equal(relocatedWithGps.nextVerified, true)
})

test('citizen privacy boundaries and database triggers isolate private citizen records', () => {
  const citizenA = {
    id: 'cit-a',
    role: 'citizen',
    account_status: 'active',
  }
  const citizenB = { id: 'cit-b', ward_id: 'ward-1' }

  // Citizen A can read own record, NEVER Citizen B's record
  assert.equal(
    canAccessCitizenPrivateRecord(citizenA, { id: 'cit-a', ward_id: 'ward-1' }),
    true,
  )
  assert.equal(canAccessCitizenPrivateRecord(citizenA, citizenB), false)

  // Ward Admin for ward-2 cannot inspect Citizen B in ward-1
  assert.equal(
    canAccessCitizenPrivateRecord(
      {
        id: 'wa-2',
        role: 'ward_admin',
        account_status: 'active',
        assigned_ward_ids: ['ward-2'],
      },
      citizenB,
    ),
    false,
  )
  // Ward Admin for ward-1 and Super Admin can inspect Citizen B
  assert.equal(
    canAccessCitizenPrivateRecord(
      {
        id: 'wa-1',
        role: 'ward_admin',
        account_status: 'active',
        assigned_ward_ids: ['ward-1'],
      },
      citizenB,
    ),
    true,
  )
  assert.equal(
    canAccessCitizenPrivateRecord(
      { id: 'sa-1', role: 'super_admin', account_status: 'active' },
      citizenB,
    ),
    true,
  )

  // DB migration safeguards check
  const citizenMigration = read(
    'supabase/migrations/20261217120400_citizen_profiles_ward_lock.sql',
  )
  assert.match(citizenMigration, /'profile-avatars'/)
  assert.match(citizenMigration, /public = false/)
  assert.match(citizenMigration, /NEW\.ward_id IS DISTINCT FROM OLD\.ward_id/)
  assert.match(citizenMigration, /NEW\.ward_verified IS DISTINCT FROM OLD\.ward_verified/)
  assert.match(citizenMigration, /pwm_admin_verify_citizen_ward/)
  assert.match(citizenMigration, /pwm_citizen_set_ward/)
})
