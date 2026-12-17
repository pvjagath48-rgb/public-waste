import type { ReactNode } from 'react'
import { Card } from '../../ui/Card.tsx'

interface SectionPanelProps {
  title: string
  description?: string
  actions?: ReactNode
  children: ReactNode
  className?: string
}

export function SectionPanel({
  title,
  description,
  actions,
  children,
  className = '',
}: SectionPanelProps) {
  return (
    <Card className={`grid gap-4 ${className}`}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 className="font-display text-ink text-lg font-semibold">{title}</h2>
          {description && <p className="text-mist mt-1 text-sm">{description}</p>}
        </div>
        {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
      </div>
      {children}
    </Card>
  )
}
