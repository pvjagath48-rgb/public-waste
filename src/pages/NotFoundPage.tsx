import { Link } from 'react-router-dom'

export function NotFoundPage() {
  return (
    <section className="mx-auto max-w-xl py-20 text-center">
      <p className="eyebrow text-danger">Error 404</p>
      <h1 className="font-display text-ink mt-2 text-3xl font-semibold tracking-tight">
        Page not found
      </h1>
      <p className="text-mist mt-3 text-sm leading-6">
        The address may be incorrect, or the page may not exist yet.
      </p>
      <Link
        className="border-neon/70 bg-neon text-void mt-6 inline-flex min-h-11 items-center rounded-xl border px-4 py-2.5 text-sm font-semibold hover:opacity-90"
        to="/"
      >
        Go to overview
      </Link>
    </section>
  )
}
