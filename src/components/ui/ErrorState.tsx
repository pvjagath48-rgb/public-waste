import { AlertTriangle, RotateCcw } from 'lucide-react'
import { Button } from './Button.tsx'

interface ErrorStateProps {
  title?: string
  description: string
  onRetry?: () => void
}

export function ErrorState({
  title = 'This section could not be loaded',
  description,
  onRetry,
}: ErrorStateProps) {
  return (
    <div
      className="rounded-card border-danger/20 bg-danger/[0.04] border px-6 py-8 text-center"
      role="alert"
    >
      <span className="bg-danger/10 text-danger mx-auto flex size-11 items-center justify-center rounded-xl">
        <AlertTriangle aria-hidden="true" size={20} />
      </span>
      <h3 className="text-ink mt-4 font-semibold">{title}</h3>
      <p className="text-mist mx-auto mt-2 max-w-md text-sm leading-6">{description}</p>
      {onRetry && (
        <Button
          className="mt-5"
          leadingIcon={<RotateCcw aria-hidden="true" size={15} />}
          onClick={onRetry}
          variant="secondary"
        >
          Try again
        </Button>
      )}
    </div>
  )
}
