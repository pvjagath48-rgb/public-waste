import { AlertCircle, CheckCircle2, Info } from 'lucide-react'
import type { ReactNode } from 'react'

type BannerTone = 'error' | 'success' | 'info'

interface FormMessageBannerProps {
  tone?: BannerTone
  children: ReactNode
  className?: string
}

const bannerStyles: Record<BannerTone, string> = {
  error: 'border-danger/25 bg-danger/5 text-danger',
  success: 'border-neon/25 bg-neon/5 text-neon',
  info: 'border-info/25 bg-info/5 text-info',
}

export function FormMessageBanner({
  tone = 'error',
  children,
  className = '',
}: FormMessageBannerProps) {
  const Icon = tone === 'error' ? AlertCircle : tone === 'success' ? CheckCircle2 : Info

  return (
    <div
      className={`flex items-start gap-2.5 rounded-xl border px-3.5 py-2.5 text-sm leading-6 ${bannerStyles[tone]} ${className}`}
      role={tone === 'error' ? 'alert' : 'status'}
    >
      <Icon aria-hidden="true" className="mt-0.5 shrink-0" size={16} />
      <div className="min-w-0 flex-1">{children}</div>
    </div>
  )
}
