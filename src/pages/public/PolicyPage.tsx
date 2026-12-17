import { ArrowLeft, FileText, ShieldCheck } from 'lucide-react'
import { ButtonLink } from '../../components/ui/ButtonLink.tsx'
import { Card } from '../../components/ui/Card.tsx'
import { StatusBadge } from '../../components/ui/StatusBadge.tsx'

interface PolicyPageProps {
  title: 'Privacy' | 'Terms'
}

const privacySections = [
  {
    heading: 'Location & GPS Consent',
    body: 'Citizen waste reports record device latitude, longitude, and GPS accuracy only when you trigger location capture or pick a pin on the map. Field worker live GPS sharing runs exclusively with explicit opt-in consent and clears live coordinates when sharing stops.',
  },
  {
    heading: 'Evidence Storage & Ward Isolation',
    body: 'Uploaded complaint photos and before/after collection evidence are stored in private Supabase buckets protected by Row Level Security and ward-scoped permissions. Only authorized ward staff and the submitting citizen can view signed evidence links.',
  },
  {
    heading: 'Account & Audit Records',
    body: 'Account profiles, residential ward preferences, workflow state transitions, and municipal feedback are stored strictly for municipal waste collection tracking and performance analytics.',
  },
]

const termsSections = [
  {
    heading: 'Authorized Portal Usage',
    body: 'Citizen accounts submit truthful public waste complaints. Field Worker and Ward Admin roles are provisioned and scoped by authorized municipal administrators and may only access complaints, workers, and schedules within their assigned wards.',
  },
  {
    heading: 'Photographic & QR Submissions',
    body: 'Uploaded images must relate directly to municipal sanitation requests and respect the 10 MiB per-file limit across supported formats (JPEG, PNG, WebP, HEIC, HEIF).',
  },
  {
    heading: 'Service & Integration Boundaries',
    body: 'OpenStreetMap Nominatim reverse geocoding and optional AI waste pre-classification operate as assistive tools; citizens and Ward Admins retain full control over complaint category and verified ward assignment.',
  },
]

export function PolicyPage({ title }: PolicyPageProps) {
  const sections = title === 'Privacy' ? privacySections : termsSections

  return (
    <main className="mx-auto grid min-h-[65vh] max-w-4xl place-items-center px-4 py-14 sm:px-7">
      <Card className="w-full px-6 py-9 sm:px-10 sm:py-11">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <span className="border-line bg-panel-raised text-neon flex size-12 items-center justify-center rounded-xl border">
            {title === 'Privacy' ? (
              <ShieldCheck aria-hidden="true" size={21} />
            ) : (
              <FileText aria-hidden="true" size={21} />
            )}
          </span>
          <StatusBadge tone="success">CLEANCITY MUNICIPAL POLICY</StatusBadge>
        </div>

        <h1 className="font-display text-ink mt-5 text-3xl font-semibold tracking-tight">
          {title === 'Privacy' ? 'Privacy & GPS Data Notice' : 'Terms of Service'}
        </h1>
        <p className="text-mist mt-3 text-sm leading-7">
          {title === 'Privacy'
            ? 'How CleanCity collects, scopes, and secures GPS coordinates, citizen reports, worker live tracking, and photographic evidence.'
            : 'Operational guidelines for citizens, field workers, Ward Admins, and Super Admins using the CleanCity platform.'}
        </p>

        <div className="mt-7 grid gap-5 border-t pt-6">
          {sections.map((section) => (
            <section className="grid gap-1.5" key={section.heading}>
              <h2 className="text-ink text-base font-semibold">{section.heading}</h2>
              <p className="text-mist text-sm leading-6">{section.body}</p>
            </section>
          ))}
        </div>

        <ButtonLink
          className="mt-8"
          leadingIcon={<ArrowLeft aria-hidden="true" size={15} />}
          to="/"
          variant="secondary"
        >
          Back to home
        </ButtonLink>
      </Card>
    </main>
  )
}
