import { useCallback, useEffect, useState } from 'react'
import { normalizeAppError } from '../utils/errors.ts'

export function useAsyncResource<T>(
  loader: () => Promise<T>,
  deps: readonly unknown[] = [],
  enabled = true,
) {
  const [revision, setRevision] = useState(0)
  const [state, setState] = useState<{
    data: T | null
    error: string | null
    loading: boolean
  }>({
    data: null,
    error: null,
    loading: enabled,
  })

  const reload = useCallback(() => {
    setRevision((prev) => prev + 1)
  }, [])

  useEffect(() => {
    if (!enabled) return

    let active = true
    void Promise.resolve()
      .then(() => {
        if (active) setState((prev) => ({ ...prev, loading: true, error: null }))
        return loader()
      })
      .then((data) => {
        if (active) setState({ data, error: null, loading: false })
      })
      .catch((error: unknown) => {
        if (active) {
          setState({ data: null, error: normalizeAppError(error), loading: false })
        }
      })

    return () => {
      active = false
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [enabled, revision, ...deps])

  return {
    data: state.data,
    error: state.error,
    loading: state.loading,
    reload,
  }
}
