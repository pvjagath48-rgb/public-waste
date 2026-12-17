import { ArrowRight, MapPin, QrCode, ShieldCheck } from 'lucide-react'
import { useEffect, useState } from 'react'
import { Link, useNavigate, useSearchParams } from 'react-router-dom'
import { AuthPageShell } from '../../components/auth/AuthPageShell.tsx'
import { ButtonLink } from '../../components/ui/ButtonLink.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { LoadingState } from '../../components/ui/Spinner.tsx'
import { StatusBadge } from '../../components/ui/StatusBadge.tsx'
import { useAuth } from '../../context/useAuth.ts'
import { getSupabaseClient } from '../../lib/supabase.ts'
import type { SmartBinRecord } from '../../types/waste.ts'

export function QrReportEntryPage() {
  const [searchParams] = useSearchParams()
  const navigate = useNavigate()
  const { session, profile, sessionLoading, profileLoading } = useAuth()
  const binParam = searchParams.get('bin') ?? searchParams.get('token') ?? ''
  const [binInfo, setBinInfo] = useState<
    (SmartBinRecord & { ward_number?: number; ward_name?: string }) | null
  >(null)
  const [binLookupDone, setBinLookupDone] = useState(!binParam)

  useEffect(() => {
    if (!binParam) return
    let active = true
    void (async () => {
      try {
        const { data, error } = await getSupabaseClient().rpc('pwm_lookup_qr_bin', {
          target_code: binParam,
        })
        if (!error && Array.isArray(data) && data[0] && active) {
          setBinInfo(
            data[0] as SmartBinRecord & { ward_number?: number; ward_name?: string },
          )
        }
      } catch {
        // Ignore if Supabase isn't configured yet
      } finally {
        if (active) setBinLookupDone(true)
      }
    })()
    return () => {
      active = false
    }
  }, [binParam])

  useEffect(() => {
    if (session && profile && !profileLoading && profile.role === 'citizen') {
      const target = binParam
        ? `/citizen/dashboard?tab=report&bin=${encodeURIComponent(binParam)}`
        : '/citizen/dashboard?tab=report'
      navigate(target, { replace: true })
    }
  }, [binParam, navigate, profile, profileLoading, session])

  if (sessionLoading || (session && profileLoading)) {
    return <LoadingState label="Opening waste reporting portal" />
  }

  return (
    <AuthPageShell
      description={
        binParam
          ? 'Sign in with your Citizen account to submit a GPS-verified waste report for this QR-tagged bin.'
          : 'Sign in with your Citizen account to submit a GPS-verified waste complaint.'
      }
      eyebrow="REPORT PUBLIC WASTE"
      title={binParam ? `QR Bin ${binParam}` : 'Citizen Waste Reporting'}
    >
      <div className="grid gap-5">
        {binParam && binLookupDone && binInfo && (
          <Card className="border-neon/30 bg-abyss p-4">
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <QrCode aria-hidden="true" className="text-neon" size={20} />
                <div>
                  <p className="text-ink text-sm font-semibold">{binInfo.bin_code}</p>
                  <p className="text-mist text-xs">{binInfo.location_name}</p>
                </div>
              </div>
              <StatusBadge tone="success">Ward {binInfo.ward_number ?? '—'}</StatusBadge>
            </div>
            {binInfo.latitude !== null && binInfo.longitude !== null && (
              <p className="text-muted mt-3 flex items-center gap-1.5 text-xs">
                <MapPin aria-hidden="true" size={13} />
                GPS verified bin location: {binInfo.latitude.toFixed(5)},{' '}
                {binInfo.longitude.toFixed(5)}
              </p>
            )}
          </Card>
        )}

        <div className="grid gap-3">
          <ButtonLink
            className="w-full"
            state={{
              from: {
                pathname: '/citizen/dashboard',
                search: binParam
                  ? `?tab=report&bin=${encodeURIComponent(binParam)}`
                  : '?tab=report',
              },
            }}
            to="/login/citizen"
            trailingIcon={<ArrowRight aria-hidden="true" size={16} />}
          >
            Sign in to Citizen Portal to report
          </ButtonLink>
          <ButtonLink className="w-full" to="/register" variant="secondary">
            New resident? Register Citizen Account
          </ButtonLink>
        </div>

        <p className="text-muted flex items-center justify-center gap-1.5 text-center text-xs">
          <ShieldCheck aria-hidden="true" size={14} />
          Role-verified access ·{' '}
          <Link className="text-neon underline" to="/">
            Back to portals
          </Link>
        </p>
      </div>
    </AuthPageShell>
  )
}
