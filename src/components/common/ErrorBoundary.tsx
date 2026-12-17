import { Component, type ErrorInfo, type ReactNode } from 'react'

interface ErrorBoundaryProps {
  children: ReactNode
}

interface ErrorBoundaryState {
  hasError: boolean
}

export class ErrorBoundary extends Component<ErrorBoundaryProps, ErrorBoundaryState> {
  state: ErrorBoundaryState = { hasError: false }

  static getDerivedStateFromError(): ErrorBoundaryState {
    return { hasError: true }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    console.error('The application encountered an unexpected error.', error, errorInfo)
  }

  render() {
    if (this.state.hasError) {
      return (
        <main className="bg-void flex min-h-screen items-center justify-center p-6">
          <section
            aria-labelledby="error-title"
            className="border-line bg-panel w-full max-w-lg rounded-2xl border p-8 text-center shadow-2xl shadow-black/30"
          >
            <p className="eyebrow text-danger">Something went wrong</p>
            <h1
              id="error-title"
              className="font-display text-ink mt-3 text-2xl font-semibold"
            >
              This page could not be displayed.
            </h1>
            <p className="text-mist mt-3 text-sm leading-6">
              Reload the page to try again. If the problem continues, check the developer
              console for details.
            </p>
            <button
              className="border-neon/70 bg-neon text-void mt-6 min-h-11 rounded-xl border px-4 py-2 text-sm font-semibold transition hover:opacity-90"
              onClick={() => window.location.reload()}
              type="button"
            >
              Reload page
            </button>
          </section>
        </main>
      )
    }

    return this.props.children
  }
}
