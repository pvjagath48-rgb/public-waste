import { Recycle } from 'lucide-react'
import { Link } from 'react-router-dom'
import { useLanguage } from '../../context/languageContext.ts'

interface BrandMarkProps {
  to?: string
  subtitle?: string
  ariaLabel?: string
  useTranslatedName?: boolean
  compact?: boolean
}

export function BrandMark({
  to = '/',
  subtitle,
  ariaLabel = 'CleanCity home',
  useTranslatedName = false,
  compact = false,
}: BrandMarkProps) {
  const { t } = useLanguage()
  const title = useTranslatedName ? t('brandName') : 'CleanCity'
  const caption = subtitle ?? (useTranslatedName ? t('brandTagline') : 'Municipal ops')

  return (
    <Link aria-label={ariaLabel} className="flex shrink-0 items-center gap-3" to={to}>
      <span className="border-neon/25 bg-neon/10 text-neon relative flex size-10 items-center justify-center rounded-xl border">
        <Recycle aria-hidden="true" size={21} strokeWidth={1.8} />
        <span className="bg-neon absolute -right-0.5 -bottom-0.5 size-2 rounded-full" />
      </span>
      <span>
        <span
          className={`font-display text-ink block font-semibold tracking-tight ${
            compact ? 'text-base' : 'text-[1.05rem]'
          }`}
        >
          {title}
        </span>
        <span className="text-muted mt-0.5 block text-[0.62rem] tracking-[0.15em] uppercase">
          {caption}
        </span>
      </span>
    </Link>
  )
}
