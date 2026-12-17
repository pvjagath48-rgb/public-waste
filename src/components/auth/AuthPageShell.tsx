import type { ReactNode } from 'react'
import { Card } from '../ui/Card.tsx'

interface AuthPageShellProps {
  eyebrow: string
  title: string
  description: string
  wide?: boolean
  children: ReactNode
}

export function AuthPageShell({
  eyebrow,
  title,
  description,
  wide = false,
  children,
}: AuthPageShellProps) {
  return (
    <main className="mx-auto grid min-h-[65vh] max-w-5xl place-items-center px-4 py-14 sm:px-7 sm:py-18">
      <Card
        className={`w-full px-5 py-8 sm:px-9 sm:py-10 ${wide ? 'max-w-5xl' : 'max-w-xl'}`}
      >
        <p className="text-neon text-[0.65rem] font-semibold tracking-[0.18em] uppercase">
          {eyebrow}
        </p>
        <h1 className="font-display text-ink mt-3 text-3xl font-semibold tracking-[-0.045em] sm:text-4xl">
          {title}
        </h1>
        <p className="text-mist mt-3 text-sm leading-6">{description}</p>
        <div className="mt-7">{children}</div>
      </Card>
    </main>
  )
}
