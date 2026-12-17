import { Inbox } from 'lucide-react'
import type { ReactNode } from 'react'

interface EmptyStateProps {
  title: string
  description: string
  action?: ReactNode
}

export function EmptyState({ title, description, action }: EmptyStateProps) {
  return (
    <div className="rounded-card border-line-bright bg-panel/70 flex min-h-64 flex-col items-center justify-center border border-dashed px-6 py-10 text-center">
      <span className="border-line bg-panel-raised text-neon flex size-12 items-center justify-center rounded-2xl border">
        <Inbox aria-hidden="true" size={21} />
      </span>
      <h3 className="font-display text-ink mt-4 text-lg font-semibold">{title}</h3>
      <p className="text-mist mt-2 max-w-sm text-sm leading-6">{description}</p>
      {action && <div className="mt-5">{action}</div>}
    </div>
  )
}
