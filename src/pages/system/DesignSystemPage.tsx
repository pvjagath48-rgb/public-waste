import { ArrowRight, Bell, Eye, Sparkles } from 'lucide-react'
import { useState } from 'react'
import { AnimatedCounter } from '../../components/common/AnimatedCounter.tsx'
import { Reveal } from '../../components/common/Reveal.tsx'
import {
  Button,
  ButtonLink,
  Card,
  DataTable,
  type DataTableColumn,
  EmptyState,
  ErrorState,
  Modal,
  Notification,
  PageHeader,
  SelectField,
  SkeletonCard,
  Spinner,
  StatusBadge,
  TextField,
} from '../../components/ui/index.ts'

interface PreviewRow {
  id: string
  item: string
  status: string
}

const palette = [
  { name: 'Void', value: '#070a08', token: 'color-void' },
  { name: 'Abyss', value: '#090e0b', token: 'color-abyss' },
  { name: 'Panel', value: '#0d1410', token: 'color-panel' },
  { name: 'Raised', value: '#121b15', token: 'color-panel-raised' },
  { name: 'Emerald', value: '#0b8d58', token: 'color-emerald' },
  { name: 'Neon', value: '#c4ff4d', token: 'color-neon' },
  { name: 'Mist', value: '#a0aca3', token: 'color-mist' },
  { name: 'Line', value: '#202c24', token: 'color-line' },
]

const sampleRows: PreviewRow[] = [
  { id: 'SAMPLE-01', item: 'Static interface example', status: 'Preview' },
  { id: 'SAMPLE-02', item: 'No operational records', status: 'Preview' },
]

const sampleColumns: DataTableColumn<PreviewRow>[] = [
  { key: 'id', header: 'REFERENCE', cell: (row) => row.id },
  { key: 'item', header: 'EXAMPLE', cell: (row) => row.item },
  {
    key: 'status',
    header: 'STATE',
    cell: (row) => <StatusBadge tone="neutral">{row.status}</StatusBadge>,
  },
]

export function DesignSystemPage() {
  const [dialogOpen, setDialogOpen] = useState(false)
  const [notificationOpen, setNotificationOpen] = useState(false)

  return (
    <div className="space-y-12 sm:space-y-16">
      <PageHeader
        description="A reusable visual language for every future product page: deep charcoal surfaces, confident typography, purposeful motion, and accessible interactions."
        eyebrow="Interface standards / v1.0"
        title="The design system."
        actions={
          <ButtonLink
            to="/"
            variant="secondary"
            trailingIcon={<ArrowRight aria-hidden="true" size={15} />}
          >
            Back to overview
          </ButtonLink>
        }
      />

      <div className="border-neon/15 bg-neon/[0.035] text-mist rounded-2xl border px-4 py-3.5 text-sm leading-6 sm:px-5">
        <span className="text-neon font-semibold">Preview mode.</span> Every value and row
        below is a static component example. Nothing is connected to operational services
        or saved.
      </div>

      <Reveal>
        <section aria-labelledby="color-heading">
          <SectionHeading
            description="High-contrast surfaces, restrained borders, and a single luminous accent."
            eyebrow="01 / Color"
            id="color-heading"
            title="Night, with a pulse of green."
          />
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
            {palette.map(({ name, value, token }) => (
              <Card className="p-3 sm:p-4" key={token}>
                <span
                  aria-hidden="true"
                  className="block h-16 rounded-xl border border-white/10"
                  style={{ backgroundColor: value }}
                />
                <span className="text-ink mt-3 block text-sm font-medium">{name}</span>
                <span className="text-muted mt-1 block font-mono text-[0.65rem]">
                  {token}
                </span>
              </Card>
            ))}
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="type-heading">
          <SectionHeading
            description="A compact scale, comfortable reading width, and display typography with a precise, editorial feel."
            eyebrow="02 / Type"
            id="type-heading"
            title="Clear at every size."
          />
          <Card className="grid gap-8 lg:grid-cols-[1.2fr_0.8fr]">
            <div>
              <p className="eyebrow">Display / 48–68</p>
              <p className="font-display text-ink mt-3 text-4xl leading-[1.02] font-semibold tracking-[-0.06em] sm:text-6xl">
                Make room for a better future.
              </p>
            </div>
            <div className="border-line space-y-5 border-t pt-5 lg:border-t-0 lg:border-l lg:pt-0 lg:pl-7">
              <div>
                <p className="eyebrow">Heading / 24</p>
                <p className="font-display text-ink mt-2 text-2xl font-semibold tracking-tight">
                  Built for a living city.
                </p>
              </div>
              <div>
                <p className="eyebrow">Body / 14–16</p>
                <p className="text-mist mt-2 max-w-md text-sm leading-7">
                  Supporting text should feel calm, direct, and easy to scan in both
                  bright outdoor environments and focused dashboards.
                </p>
              </div>
              <p className="text-muted text-xs tracking-[0.16em] uppercase">
                Label / 11 · Letter-spaced
              </p>
            </div>
          </Card>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="controls-heading">
          <SectionHeading
            description="Consistent interactive states with visible focus rings, generous touch targets, and loading feedback."
            eyebrow="03 / Controls"
            id="controls-heading"
            title="Small details, considered."
          />
          <div className="grid gap-4 lg:grid-cols-2">
            <Card>
              <p className="eyebrow">Buttons</p>
              <div className="mt-5 flex flex-wrap items-center gap-3">
                <Button leadingIcon={<Sparkles aria-hidden="true" size={15} />}>
                  Primary
                </Button>
                <Button variant="secondary">Secondary</Button>
                <Button variant="ghost">Quiet</Button>
                <Button variant="danger">Destructive</Button>
                <Button loading variant="secondary">
                  Loading
                </Button>
              </div>
              <div className="border-line mt-5 flex flex-wrap items-center gap-3 border-t pt-5">
                <Button size="sm" variant="secondary">
                  Compact
                </Button>
                <Button size="md" variant="secondary">
                  Standard
                </Button>
                <Button size="lg" variant="secondary">
                  Large target
                </Button>
                <Button disabled variant="secondary">
                  Disabled
                </Button>
              </div>
            </Card>

            <Card>
              <p className="eyebrow">Fields</p>
              <div className="mt-5 grid gap-4 sm:grid-cols-2">
                <TextField
                  autoComplete="off"
                  label="Search preview"
                  placeholder="Type to preview the field"
                  type="search"
                />
                <SelectField
                  label="Example filter"
                  options={[
                    { label: 'All examples', value: 'all' },
                    { label: 'Visual states', value: 'states' },
                    { label: 'Controls', value: 'controls' },
                  ]}
                />
                <TextField
                  error="Example validation message"
                  label="Error state"
                  placeholder="Review this field"
                />
                <TextField
                  hint="A short, helpful explanation."
                  label="Supporting hint"
                  placeholder="Optional information"
                />
              </div>
            </Card>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="surfaces-heading">
          <SectionHeading
            description="Cards provide clear hierarchy; badges make status readable without relying on color alone."
            eyebrow="04 / Surfaces & status"
            id="surfaces-heading"
            title="A quiet, useful hierarchy."
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="glass-panel" interactive>
              <div className="flex items-start justify-between gap-4">
                <div>
                  <p className="eyebrow">Interactive surface</p>
                  <h3 className="font-display text-ink mt-3 text-lg font-semibold">
                    Subtle lift on hover
                  </h3>
                </div>
                <span className="bg-neon/8 text-neon flex size-10 items-center justify-center rounded-xl">
                  <Eye aria-hidden="true" size={18} />
                </span>
              </div>
              <p className="text-mist mt-3 text-sm leading-6">
                This card responds to hover while respecting reduced-motion preferences.
              </p>
            </Card>
            <Card>
              <p className="eyebrow">Status language / sample</p>
              <div className="mt-5 flex flex-wrap gap-2">
                <StatusBadge dot tone="success">
                  Ready
                </StatusBadge>
                <StatusBadge dot tone="warning">
                  Needs attention
                </StatusBadge>
                <StatusBadge dot tone="danger">
                  Blocked
                </StatusBadge>
                <StatusBadge dot tone="info">
                  In progress
                </StatusBadge>
                <StatusBadge>Neutral</StatusBadge>
              </div>
            </Card>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="feedback-heading">
          <SectionHeading
            description="Reusable feedback patterns for loading, empty, error, and confirmation states."
            eyebrow="05 / Feedback"
            id="feedback-heading"
            title="Every state has a voice."
          />
          <div className="grid gap-4 xl:grid-cols-3">
            <Card>
              <p className="eyebrow">Empty state</p>
              <div className="mt-4">
                <EmptyState
                  description="A neutral starting point for a future view with no results."
                  title="Nothing to show yet"
                />
              </div>
            </Card>
            <Card>
              <p className="eyebrow">Error state</p>
              <div className="mt-4">
                <ErrorState description="An example message. There is no request to retry." />
              </div>
            </Card>
            <Card>
              <p className="eyebrow">Loading & skeletons</p>
              <div className="mt-4 grid gap-3">
                <div className="border-line bg-abyss flex min-h-20 items-center gap-3 rounded-xl border px-4">
                  <Spinner label="Loading preview" />
                  <span className="text-mist text-sm">Progress indicator</span>
                </div>
                <SkeletonCard />
              </div>
            </Card>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="data-heading">
          <SectionHeading
            description="Structured information remains readable on small screens through a deliberate horizontal scroll region."
            eyebrow="06 / Data display"
            id="data-heading"
            title="Tables that stay composed."
          />
          <Card className="overflow-hidden p-0">
            <div className="flex flex-col gap-2 px-5 py-5 sm:flex-row sm:items-end sm:justify-between sm:px-6">
              <div>
                <p className="font-display text-ink font-semibold">Table pattern</p>
                <p className="text-muted mt-1 text-xs">
                  Static examples only · no operational records
                </p>
              </div>
              <StatusBadge>2 preview rows</StatusBadge>
            </div>
            <DataTable
              caption="Static design-system data table example"
              columns={sampleColumns}
              getRowKey={(row) => row.id}
              rows={sampleRows}
            />
          </Card>
        </section>
      </Reveal>

      <Reveal>
        <section aria-labelledby="motion-heading">
          <SectionHeading
            description="Motion is used for orientation and feedback—not decoration. System settings can reduce it across the interface."
            eyebrow="07 / Motion"
            id="motion-heading"
            title="Movement with a reason."
          />
          <div className="grid gap-4 md:grid-cols-2">
            <Card className="relative overflow-hidden">
              <div
                aria-hidden="true"
                className="bg-neon/10 absolute -right-10 -bottom-16 size-48 rounded-full blur-3xl"
              />
              <p className="eyebrow">Animated counter · sample</p>
              <p className="font-display text-ink mt-4 text-5xl font-semibold tracking-tight">
                <AnimatedCounter label="motion sample" suffix="%" value={42} />
              </p>
              <p className="text-mist mt-2 text-sm">
                Demonstration value only. Not a service metric.
              </p>
            </Card>
            <Card>
              <p className="eyebrow">Scroll reveal</p>
              <div className="border-line bg-abyss mt-5 rounded-xl border p-4">
                <div className="flex items-center gap-3">
                  <span className="bg-neon/8 text-neon flex size-9 items-center justify-center rounded-lg">
                    <Sparkles aria-hidden="true" size={16} />
                  </span>
                  <div>
                    <p className="text-ink text-sm font-medium">Reduced motion ready</p>
                    <p className="text-muted mt-1 text-xs">
                      Scroll this section into view to preview.
                    </p>
                  </div>
                </div>
              </div>
            </Card>
          </div>
        </section>
      </Reveal>

      <Reveal>
        <section
          aria-labelledby="dialog-heading"
          className="border-neon/15 bg-neon/[0.035] flex flex-col gap-5 rounded-2xl border p-5 sm:flex-row sm:items-center sm:justify-between sm:p-7"
        >
          <div>
            <p className="eyebrow">08 / Overlays</p>
            <h2
              className="font-display text-ink mt-2 text-xl font-semibold"
              id="dialog-heading"
            >
              Dialogs and notifications.
            </h2>
            <p className="text-mist mt-2 max-w-xl text-sm leading-6">
              Preview keyboard-dismissable dialogs, focus return, and live feedback. These
              actions are local to this page.
            </p>
          </div>
          <div className="flex flex-wrap gap-3">
            <Button onClick={() => setDialogOpen(true)} variant="secondary">
              Open modal preview
            </Button>
            <Button
              leadingIcon={<Bell aria-hidden="true" size={15} />}
              onClick={() => setNotificationOpen(true)}
            >
              Show notification
            </Button>
          </div>
        </section>
      </Reveal>

      <Modal
        description="A reusable, responsive dialog with keyboard dismissal and focus return."
        onClose={() => setDialogOpen(false)}
        open={dialogOpen}
        title="Modal preview"
      >
        <p className="text-mist text-sm leading-6">
          This is a local interaction sample. No data will be submitted or saved. Press
          Escape or use the close control to dismiss this dialog.
        </p>
        <div className="mt-6 flex justify-end">
          <Button onClick={() => setDialogOpen(false)} variant="secondary">
            Close preview
          </Button>
        </div>
      </Modal>

      <Notification
        message="This confirmation is a local UI preview. Nothing was sent or saved."
        onDismiss={() => setNotificationOpen(false)}
        open={notificationOpen}
        title="Preview notification"
        tone="success"
      />
    </div>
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
    <div className="mb-5">
      <p className="eyebrow">{eyebrow}</p>
      <h2
        className="font-display text-ink mt-2 text-xl font-semibold tracking-[-0.03em] sm:text-2xl"
        id={id}
      >
        {title}
      </h2>
      <p className="text-mist mt-2 max-w-2xl text-sm leading-6">{description}</p>
    </div>
  )
}
