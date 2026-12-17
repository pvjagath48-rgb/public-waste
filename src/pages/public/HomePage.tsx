import {
  ArrowDown,
  ArrowRight,
  BadgeCheck,
  BellRing,
  Check,
  ChevronDown,
  ClipboardList,
  Cpu,
  Globe2,
  Leaf,
  LocateFixed,
  MapPinned,
  QrCode,
  Recycle,
  ShieldCheck,
  Sprout,
  Truck,
  UsersRound,
} from 'lucide-react'
import { Link } from 'react-router-dom'
import { Reveal } from '../../components/common/Reveal.tsx'
import { LazyEnvironmentVisual } from '../../components/visuals/LazyEnvironmentVisual.tsx'
import { ButtonLink, Card, StatusBadge } from '../../components/ui/index.ts'
import { useLanguage } from '../../context/languageContext.ts'

const services = [
  {
    number: '01',
    title: 'Real GPS & Ward Routing',
    description:
      'Capture live browser GPS with accuracy in meters, reverse geocoding, and automatic ward detection from configured GIS boundaries.',
    icon: LocateFixed,
  },
  {
    number: '02',
    title: 'Ward-Wise Administration',
    description:
      'Super Admins oversee all wards and rankings; Ward Admins manage complaints, workers, and schedules strictly within their assigned wards.',
    icon: MapPinned,
  },
  {
    number: '03',
    title: 'Live Worker Consent GPS & Navigation',
    description:
      'Field workers can share live GPS location with explicit consent, view route bearings to sites, and upload before/after proof.',
    icon: Truck,
  },
  {
    number: '04',
    title: 'QR Bin & Smart Dustbin IoT',
    description:
      'Scan QR codes on public garbage bins to report issues instantly and ingest real IoT fill-level telemetry with overflow alerts.',
    icon: QrCode,
  },
  {
    number: '05',
    title: 'AI Classification & Duplicate Guard',
    description:
      'Pre-classify waste complaints, detect nearby duplicate reports within 150 m, and optimize ward collection stop sequences.',
    icon: Cpu,
  },
  {
    number: '06',
    title: 'Kannada & English + PDF/CSV',
    description:
      'Bilingual interface for municipal citizens and staff, plus instant CSV and PDF ward analytics reports and PWA install support.',
    icon: Globe2,
  },
]

const workflow = [
  {
    title: 'Citizen reports waste',
    description: 'Detects GPS accuracy, checks nearby duplicates, and uploads photos.',
    icon: ClipboardList,
  },
  {
    title: 'Ward verified & routed',
    description: 'Auto-matched to ward boundaries or verified by the Ward Admin.',
    icon: ShieldCheck,
  },
  {
    title: 'Worker assigned',
    description: 'Assigned to a ward worker with live map navigation and priority.',
    icon: UsersRound,
  },
  {
    title: 'Waste collected',
    description: 'Worker shares consent GPS and uploads before & after photo evidence.',
    icon: Truck,
  },
  {
    title: 'Verified & ranked',
    description:
      'Admin verifies completion, updates analytics, and notifies the citizen.',
    icon: BadgeCheck,
  },
]

const impactPrinciples = [
  'Ward-level accountability with PostgreSQL RLS isolation',
  'Real OpenStreetMap & Leaflet GPS coordinates — never simulated',
  'Transparent cleanliness rankings derived from live resolution metrics',
  'Bilingual Kannada & English municipal access with mobile PWA support',
]

const questions = [
  {
    question: 'How do the three login portals work?',
    answer:
      'Select Admin Portal (Super Admin or Ward Admin), Citizen Portal (residents), or Worker Portal (administrator-provisioned field collectors). Each portal validates your authenticated database role.',
  },
  {
    question: 'How are complaints matched to wards?',
    answer:
      'When ward GIS boundaries or center geofences are configured in Supabase, citizen GPS coordinates automatically match the right ward. If boundaries are not configured or GPS is unavailable, citizens pick their residential ward and admins can verify it manually.',
  },
  {
    question: 'How does worker live GPS location sharing protect privacy?',
    answer:
      'Worker tracking uses an explicit consent toggle. Live coordinates are transmitted only while sharing is enabled and cleared immediately when paused or signed out.',
  },
  {
    question: 'What external integrations require configuration?',
    answer:
      'Supabase URL/publishable key connect the database, auth, storage, and Realtime. Optional Gemini API key enables vision AI classification, and IOT_INGEST_SECRET enables automated smart-bin hardware telemetry.',
  },
]

export function HomePage() {
  const { t } = useLanguage()

  return (
    <main>
      <section
        aria-labelledby="hero-title"
        className="border-line relative isolate grid min-h-[min(44rem,calc(100svh-4.75rem))] grid-cols-1 items-center overflow-hidden border-b px-4 py-12 sm:px-7 lg:grid-cols-[1.08fr_0.92fr] lg:px-10 lg:py-16"
        id="home"
      >
        <div
          aria-hidden="true"
          className="pointer-events-none absolute inset-0 -z-10 bg-[radial-gradient(ellipse_at_76%_44%,rgba(16,185,129,0.14),transparent_46%)]"
        />

        <div className="relative z-10 mx-auto w-full max-w-[1440px] lg:col-span-2 lg:grid lg:grid-cols-[1.08fr_0.92fr] lg:items-center">
          <div className="relative z-10 max-w-3xl">
            <Reveal>
              <StatusBadge dot tone="success">
                Ward-Wise Smart Municipal Platform
              </StatusBadge>
            </Reveal>
            <Reveal delay={0.06}>
              <h1
                className="font-display text-ink mt-6 max-w-3xl text-[clamp(2.8rem,7.5vw,5.6rem)] leading-[0.94] font-semibold tracking-[-0.06em]"
                id="hero-title"
              >
                CLEANER WARDS. <span className="text-gradient">SMARTER CITIES.</span>
              </h1>
              <p className="text-mist mt-5 max-w-xl text-sm leading-7 sm:text-base sm:leading-8">
                Smart Ward-Wise Public Waste Management System with real device GPS,
                OpenStreetMap tracking, QR garbage-bin reporting, Super Admin & Ward Admin
                governance, and bilingual Kannada/English support.
              </p>
            </Reveal>
            <Reveal delay={0.12}>
              <div className="mt-8 flex flex-wrap items-center gap-3">
                <ButtonLink
                  size="lg"
                  to="/login/citizen"
                  trailingIcon={<ArrowRight aria-hidden="true" size={16} />}
                >
                  {t('reportWaste')}
                </ButtonLink>
                <a
                  className="border-line-bright bg-panel text-ink hover:border-neon/50 inline-flex min-h-13 items-center gap-2 rounded-xl border px-5 text-sm font-semibold transition"
                  href="#portals"
                >
                  Choose Login Portal
                  <ArrowDown aria-hidden="true" size={15} />
                </a>
              </div>
            </Reveal>
          </div>

          <div className="pointer-events-none absolute top-24 -right-32 w-[min(86vw,28rem)] opacity-20 sm:top-10 sm:-right-20 sm:opacity-35 lg:relative lg:top-auto lg:right-auto lg:ml-auto lg:w-full lg:max-w-[35rem] lg:opacity-100">
            <LazyEnvironmentVisual />
          </div>
        </div>
      </section>

      <section
        aria-labelledby="portals-title"
        className="border-line bg-abyss/60 border-b px-4 py-12 sm:px-7 lg:px-10 lg:py-16"
        id="portals"
      >
        <div className="mx-auto max-w-[1440px]">
          <SectionHeading
            description="Three dedicated, role-verified entry portals. Your database profile and ward assignment enforce strict access boundaries."
            eyebrow="Three role portals"
            id="portals-title"
            title="Choose your municipal portal."
          />
          <div className="mt-8 grid gap-4 md:grid-cols-3">
            {[
              {
                title: t('adminPortal'),
                subtitle: 'Super Admin & Ward Admin',
                description:
                  'Manage wards & GIS boundaries, assign Ward Admins, monitor live GPS maps, dispatch workers, and export PDF/CSV reports.',
                icon: ShieldCheck,
                to: '/login/admin',
                cta: 'Admin Login',
                secondaryTo: null,
              },
              {
                title: t('citizenPortal'),
                subtitle: 'Residents & Public Reporters',
                description:
                  'Register with residential ward, report waste with live GPS & photos, scan bin QR codes, view schedules, and rate resolutions.',
                icon: ClipboardList,
                to: '/login/citizen',
                cta: 'Citizen Login',
                secondaryTo: '/register',
              },
              {
                title: t('workerPortal'),
                subtitle: 'Field Collection Teams',
                description:
                  'Administrator-provisioned accounts to view assigned tasks, navigate with GPS, share consent live location, and upload before/after proof.',
                icon: Truck,
                to: '/login/worker',
                cta: 'Worker Login',
                secondaryTo: null,
              },
            ].map(
              ({ title, subtitle, description, icon: Icon, to, cta, secondaryTo }) => (
                <Card
                  className="hover:border-neon/50 flex flex-col justify-between p-6 transition hover:-translate-y-0.5"
                  key={to}
                >
                  <div>
                    <div className="flex items-center justify-between gap-3">
                      <span className="border-neon/25 bg-neon/10 text-neon flex size-12 items-center justify-center rounded-xl border">
                        <Icon aria-hidden="true" size={22} />
                      </span>
                      <StatusBadge tone="success">{subtitle}</StatusBadge>
                    </div>
                    <h3 className="font-display text-ink mt-5 text-xl font-semibold">
                      {title}
                    </h3>
                    <p className="text-mist mt-2 text-sm leading-6">{description}</p>
                  </div>
                  <div className="mt-6 flex flex-wrap items-center gap-2">
                    <ButtonLink
                      to={to}
                      trailingIcon={<ArrowRight aria-hidden="true" size={15} />}
                    >
                      {cta}
                    </ButtonLink>
                    {secondaryTo && (
                      <ButtonLink to={secondaryTo} variant="secondary">
                        Register
                      </ButtonLink>
                    )}
                  </div>
                </Card>
              ),
            )}
          </div>
        </div>
      </section>

      <div className="border-line bg-panel border-b">
        <div className="text-muted mx-auto flex max-w-[1440px] flex-wrap items-center justify-between gap-4 px-4 py-4 text-[0.68rem] font-semibold tracking-[0.15em] uppercase sm:px-7 lg:px-10">
          <span className="inline-flex items-center gap-2">
            <Sprout aria-hidden="true" className="text-neon" size={15} />
            Ward-Level Data Isolation
          </span>
          <span className="bg-line-bright hidden h-4 w-px sm:block" />
          <span>Device GPS + OpenStreetMap</span>
          <span className="bg-line-bright hidden h-4 w-px sm:block" />
          <span>QR & Smart Bin Ready</span>
          <span className="bg-line-bright hidden h-4 w-px sm:block" />
          <span>English & ಕನ್ನಡ</span>
        </div>
      </div>

      <div className="mx-auto max-w-[1440px] space-y-20 px-4 py-16 sm:space-y-24 sm:px-7 sm:py-20 lg:px-10 lg:py-24">
        <Reveal>
          <section
            aria-labelledby="services-title"
            className="scroll-mt-28"
            id="services"
          >
            <SectionHeading
              eyebrow="Platform capabilities"
              id="services-title"
              title="Complete tools for municipal waste operations."
              description="Built for real field operations with PostgreSQL Row Level Security, Leaflet maps, and real-time updates."
            />
            <div className="mt-8 grid gap-4 sm:grid-cols-2 xl:grid-cols-3">
              {services.map(({ number, title, description, icon: Icon }, index) => (
                <Reveal delay={index * 0.04} key={number}>
                  <Card className="group h-full min-h-52 p-6" interactive>
                    <div className="flex items-start justify-between">
                      <span className="border-line bg-abyss text-neon group-hover:border-neon/35 flex size-11 items-center justify-center rounded-xl border transition">
                        <Icon aria-hidden="true" size={20} strokeWidth={1.7} />
                      </span>
                      <span className="font-display text-muted text-xs font-semibold tracking-[0.15em]">
                        {number}
                      </span>
                    </div>
                    <h3 className="font-display text-ink mt-5 text-lg font-semibold">
                      {title}
                    </h3>
                    <p className="text-mist mt-2 text-sm leading-6">{description}</p>
                  </Card>
                </Reveal>
              ))}
            </div>
          </section>
        </Reveal>

        <Reveal>
          <section
            aria-labelledby="workflow-title"
            className="scroll-mt-28"
            id="how-it-works"
          >
            <div className="flex flex-col gap-5 sm:flex-row sm:items-end sm:justify-between">
              <SectionHeading
                eyebrow="Operational workflow"
                id="workflow-title"
                title="From GPS report to verified resolution."
                description="Every status change, ward verification, worker assignment, and photo evidence step is logged in PostgreSQL."
              />
              <StatusBadge className="mb-1 self-start sm:self-auto" dot tone="success">
                Database-enforced workflow
              </StatusBadge>
            </div>
            <div className="mt-8 grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
              {workflow.map(({ title, description, icon: Icon }, index) => (
                <Card className="relative min-h-52 p-5" key={title}>
                  <span className="font-display text-neon text-xs font-semibold tracking-[0.15em]">
                    STEP 0{index + 1}
                  </span>
                  <span className="bg-abyss text-neon mt-4 flex size-10 items-center justify-center rounded-xl">
                    <Icon aria-hidden="true" size={18} strokeWidth={1.7} />
                  </span>
                  <h3 className="font-display text-ink mt-4 text-base leading-6 font-semibold">
                    {title}
                  </h3>
                  <p className="text-muted mt-2 text-xs leading-5">{description}</p>
                </Card>
              ))}
            </div>
          </section>
        </Reveal>

        <Reveal>
          <section aria-labelledby="impact-title" className="scroll-mt-28" id="impact">
            <div className="border-emerald/25 relative overflow-hidden rounded-[1.75rem] border bg-[linear-gradient(135deg,#075a37,#0b7a4b_65%,#118c58)] px-6 py-9 text-white sm:px-9 sm:py-12 lg:px-12">
              <div className="relative grid gap-8 lg:grid-cols-[1fr_0.9fr] lg:items-end">
                <div>
                  <p className="text-xs font-bold tracking-[0.18em] text-emerald-100 uppercase">
                    Municipal architecture
                  </p>
                  <h2
                    className="font-display mt-3 max-w-2xl text-3xl font-semibold tracking-[-0.04em] text-white sm:text-4xl"
                    id="impact-title"
                  >
                    Verified metrics from real ward operations.
                  </h2>
                  <p className="mt-4 max-w-2xl text-sm leading-7 text-emerald-50">
                    All ward statistics, cleanliness rankings, and analytics charts inside
                    the authenticated dashboards are computed directly from live Supabase
                    records — never simulated numbers.
                  </p>
                </div>
                <ul className="grid gap-3">
                  {impactPrinciples.map((principle) => (
                    <li
                      className="flex items-start gap-3 text-sm text-emerald-50"
                      key={principle}
                    >
                      <Check
                        aria-hidden="true"
                        className="mt-0.5 shrink-0 text-emerald-200"
                        size={16}
                      />
                      {principle}
                    </li>
                  ))}
                </ul>
              </div>
            </div>
          </section>
        </Reveal>

        <Reveal>
          <section aria-labelledby="faq-title" className="scroll-mt-28" id="faq">
            <SectionHeading
              eyebrow="Frequently asked questions"
              id="faq-title"
              title="Architecture & deployment details."
              description="Clear documentation of how portals, ward permissions, GPS, and optional integrations operate."
            />
            <div className="divide-line border-line mt-6 divide-y border-y">
              {questions.map(({ question, answer }) => (
                <details className="group py-5" key={question}>
                  <summary className="text-ink flex cursor-pointer list-none items-center justify-between gap-4 font-medium marker:hidden">
                    {question}
                    <ChevronDown
                      aria-hidden="true"
                      className="text-muted shrink-0 transition group-open:rotate-180"
                      size={18}
                    />
                  </summary>
                  <p className="text-mist max-w-3xl pt-4 text-sm leading-7">{answer}</p>
                </details>
              ))}
            </div>
          </section>
        </Reveal>

        <Reveal>
          <section className="border-line bg-panel relative overflow-hidden rounded-[1.5rem] border px-6 py-8 sm:flex sm:items-center sm:justify-between sm:gap-6 sm:px-9">
            <div className="relative flex items-start gap-4">
              <span className="border-neon/25 bg-neon/10 text-neon flex size-11 shrink-0 items-center justify-center rounded-xl border">
                <BellRing aria-hidden="true" size={20} />
              </span>
              <div>
                <p className="eyebrow">Ready to report or manage?</p>
                <h2 className="font-display text-ink mt-1 text-xl font-semibold">
                  Scan a bin QR code or open your portal.
                </h2>
              </div>
            </div>
            <div className="mt-5 flex flex-wrap gap-3 sm:mt-0">
              <ButtonLink to="/report" variant="secondary">
                <Recycle aria-hidden="true" size={15} />
                QR / Report Waste
              </ButtonLink>
              <Link
                className="border-line-bright bg-abyss text-ink hover:border-neon/40 inline-flex min-h-11 items-center gap-2 rounded-xl border px-4 text-sm font-semibold transition"
                to="/login/admin"
              >
                <Leaf aria-hidden="true" className="text-neon" size={15} />
                Operations Portal
              </Link>
            </div>
          </section>
        </Reveal>
      </div>
    </main>
  )
}

interface SectionHeadingProps {
  eyebrow: string
  title: string
  description: string
  id: string
}

function SectionHeading({ eyebrow, title, description, id }: SectionHeadingProps) {
  return (
    <div className="max-w-3xl">
      <p className="eyebrow">{eyebrow}</p>
      <h2
        className="font-display text-ink mt-3 text-2xl font-semibold tracking-[-0.04em] sm:text-3xl lg:text-4xl"
        id={id}
      >
        {title}
      </h2>
      <p className="text-mist mt-3 max-w-2xl text-sm leading-7 sm:text-base">
        {description}
      </p>
    </div>
  )
}
