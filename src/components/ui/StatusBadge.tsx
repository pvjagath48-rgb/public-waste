import type { ReactNode } from 'react'

export type StatusTone = 'success' | 'warning' | 'danger' | 'neutral' | 'info'

interface StatusBadgeProps {
  children: ReactNode
  tone?: StatusTone
  dot?: boolean
  className?: string
}

const tones: Record<StatusTone, string> = {
  success: 'border-neon/25 bg-neon/10 text-neon',
  warning: 'border-warning/30 bg-warning/10 text-warning',
  danger: 'border-danger/30 bg-danger/10 text-danger',
  neutral: 'border-line-bright bg-panel-raised text-mist',
  info: 'border-info/25 bg-info/10 text-info',
}

export function StatusBadge({
  children,
  tone = 'neutral',
  dot = false,
  className = '',
}: StatusBadgeProps) {
  return (
    <span
      className={`inline-flex min-h-7 items-center gap-2 rounded-full border px-2.5 py-1 text-[0.68rem] font-semibold tracking-wide ${tones[tone]} ${className}`}
    >
      {dot && (
        <span
          aria-hidden="true"
          className={`size-1.5 rounded-full ${
            tone === 'success'
              ? 'bg-neon'
              : tone === 'warning'
                ? 'bg-warning'
                : tone === 'danger'
                  ? 'bg-danger'
                  : tone === 'info'
                    ? 'bg-info'
                    : 'bg-muted'
          }`}
        />
      )}
      {children}
    </span>
  )
}
