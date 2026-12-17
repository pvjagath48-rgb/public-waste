import { UserPlus } from 'lucide-react'
import { useState } from 'react'
import {
  createManagedStaffAccount,
  type AdminWard,
} from '../../../services/adminService.ts'
import { getFriendlyWorkflowError } from '../../../services/authErrors.ts'
import { FormMessageBanner } from '../../forms/FormMessageBanner.tsx'
import { Button } from '../../ui/Button.tsx'
import { Card } from '../../ui/Card.tsx'
import { SelectField } from '../../ui/SelectField.tsx'
import { TextField } from '../../ui/TextField.tsx'

interface CreateStaffAccountCardProps {
  isSuperAdmin: boolean
  wards: AdminWard[] | null
  lockedRole?: 'worker' | 'ward_admin'
  onCreated: () => void
}

export function CreateStaffAccountCard({
  isSuperAdmin,
  wards,
  lockedRole,
  onCreated,
}: CreateStaffAccountCardProps) {
  const [targetRole, setTargetRole] = useState<'worker' | 'ward_admin'>(
    lockedRole ?? 'worker',
  )
  const [fullName, setFullName] = useState('')
  const [email, setEmail] = useState('')
  const [phone, setPhone] = useState('')
  const [address, setAddress] = useState('')
  const [password, setPassword] = useState('')
  const [wardId, setWardId] = useState('')
  const [employeeNumber, setEmployeeNumber] = useState('')
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const [successMessage, setSuccessMessage] = useState<string | null>(null)

  const effectiveRole: 'worker' | 'ward_admin' = lockedRole
    ? lockedRole
    : isSuperAdmin
      ? targetRole
      : 'worker'

  async function handleCreate() {
    setError(null)
    setSuccessMessage(null)
    setBusy(true)
    try {
      const result = await createManagedStaffAccount({
        targetRole: effectiveRole,
        fullName,
        email,
        phone,
        address,
        password,
        wardId,
        employeeNumber: effectiveRole === 'worker' ? employeeNumber : undefined,
      })
      setSuccessMessage(
        `Created ${result.role.replace('_', ' ')} credentials for ${result.email}. They can now sign in through the ${result.role === 'worker' ? 'Worker' : 'Admin'} Portal.`,
      )
      setFullName('')
      setEmail('')
      setPhone('')
      setAddress('')
      setPassword('')
      setEmployeeNumber('')
      onCreated()
    } catch (err) {
      setError(getFriendlyWorkflowError(err))
    } finally {
      setBusy(false)
    }
  }

  return (
    <Card className="grid gap-4">
      <div>
        <p className="eyebrow">ADMINISTRATOR CREDENTIAL PROVISIONING</p>
        <h2 className="font-display text-ink mt-1 text-lg font-semibold">
          {lockedRole === 'worker'
            ? 'Register New Municipal Field Worker'
            : isSuperAdmin
              ? 'Create Ward Admin or Field Worker Login Credentials'
              : 'Register Field Worker Credentials (Assigned Ward)'}
        </h2>
        <p className="text-muted mt-1 text-xs leading-5">
          Creates an active Supabase login account server-side with assigned ward role
          permissions. Staff members sign in directly on the Admin or Worker portal.
        </p>
      </div>

      {error && <FormMessageBanner tone="error">{error}</FormMessageBanner>}
      {successMessage && (
        <FormMessageBanner tone="success">{successMessage}</FormMessageBanner>
      )}

      <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
        {isSuperAdmin && !lockedRole && (
          <SelectField
            label="Staff role"
            onChange={(e) =>
              setTargetRole(e.currentTarget.value as 'worker' | 'ward_admin')
            }
            options={[
              { label: 'Field Worker (Worker Portal)', value: 'worker' },
              { label: 'Ward Admin (Admin Portal)', value: 'ward_admin' },
            ]}
            value={effectiveRole}
          />
        )}
        <SelectField
          label="Assigned ward"
          onChange={(e) => setWardId(e.currentTarget.value)}
          options={[
            { label: 'Select ward', value: '' },
            ...(wards ?? []).map((w) => ({
              label: `Ward ${w.ward_number} · ${w.ward_name}`,
              value: w.id,
            })),
          ]}
          value={wardId}
        />
        {effectiveRole === 'worker' && (
          <TextField
            label="Employee number"
            maxLength={64}
            onChange={(e) => setEmployeeNumber(e.currentTarget.value)}
            placeholder="e.g. W-204"
            value={employeeNumber}
          />
        )}
        <TextField
          label="Full name"
          maxLength={160}
          onChange={(e) => setFullName(e.currentTarget.value)}
          placeholder="Staff full name"
          value={fullName}
        />
        <TextField
          label="Login email"
          maxLength={320}
          onChange={(e) => setEmail(e.currentTarget.value)}
          placeholder="staff@municipality.gov"
          type="email"
          value={email}
        />
        <TextField
          label="Initial password"
          maxLength={72}
          onChange={(e) => setPassword(e.currentTarget.value)}
          placeholder="At least 8 characters"
          type="password"
          value={password}
        />
        <TextField
          label="Phone"
          maxLength={32}
          onChange={(e) => setPhone(e.currentTarget.value)}
          placeholder="+91 98765 43210"
          type="tel"
          value={phone}
        />
        <TextField
          label="Office / Base address"
          maxLength={500}
          onChange={(e) => setAddress(e.currentTarget.value)}
          placeholder="Ward office or depot address"
          value={address}
        />
      </div>

      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-muted text-xs">
          Requires deployed <code>create-staff-account</code> Edge Function and Supabase{' '}
          <code>SUPABASE_SERVICE_ROLE_KEY</code> secret.
        </span>
        <Button
          disabled={
            !fullName.trim() ||
            !email.trim() ||
            !phone.trim() ||
            !address.trim() ||
            password.length < 8 ||
            !wardId ||
            (effectiveRole === 'worker' && !employeeNumber.trim())
          }
          leadingIcon={<UserPlus aria-hidden="true" size={16} />}
          loading={busy}
          onClick={() => void handleCreate()}
          type="button"
        >
          Create {effectiveRole === 'ward_admin' ? 'Ward Admin' : 'Worker'} Account
        </Button>
      </div>
    </Card>
  )
}
