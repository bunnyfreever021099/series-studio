import { useCallback, useEffect, useRef, useState } from 'react'

/** Load data with an async loader; returns [data, reload, setData, error]. */
export function useLoad<T>(loader: () => Promise<T>, deps: unknown[]) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = useCallback(() => {
    setError(null)
    return loader()
      .then((d) => {
        setData(d)
        return d
      })
      .catch((e: Error) => {
        setError(e.message)
        return null
      })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  useEffect(() => {
    setData(null)
    void reload()
  }, [reload])
  return { data, reload, setData, error }
}

export type SaveState = 'idle' | 'saving' | 'saved' | 'error'

// Edits not yet on the server, across all forms — used to warn before leaving the page.
const unsaved = new Set<object>()
if (typeof window !== 'undefined')
  window.addEventListener('beforeunload', (e) => {
    if (unsaved.size) e.preventDefault()
  })

/**
 * Debounced autosave. Call `queue(patch)`; patches merge until the save fires.
 * Saves run one at a time, in order. A failed save keeps its patch (merged under newer edits)
 * and retries with back-off, so a network blip never drops what the user typed.
 */
export function useAutosave<P extends object>(save: (patch: P) => Promise<unknown>, delay = 600) {
  const [state, setState] = useState<SaveState>('idle')
  const pending = useRef<P | null>(null)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const chain = useRef<Promise<void>>(Promise.resolve())
  const failures = useRef(0)
  const token = useRef({})
  const saveRef = useRef(save)
  saveRef.current = save

  const flush = useCallback((): Promise<void> => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    chain.current = chain.current.then(async () => {
      const p = pending.current
      if (!p) return
      pending.current = null
      setState('saving')
      try {
        await saveRef.current(p)
        failures.current = 0
        if (!pending.current) {
          unsaved.delete(token.current)
          setState('saved')
        }
      } catch {
        // keep the failed edits; anything typed since is newer and wins
        pending.current = pending.current ? mergeDeep(p, pending.current) : p
        failures.current += 1
        setState('error')
        const wait = Math.min(30_000, 2000 * 2 ** (failures.current - 1))
        timer.current = setTimeout(() => void flush(), wait)
      }
    })
    return chain.current
  }, [])

  const queue = useCallback(
    (patch: P) => {
      pending.current = mergeDeep(pending.current ?? ({} as P), patch)
      unsaved.add(token.current)
      setState('saving')
      if (timer.current) clearTimeout(timer.current)
      timer.current = setTimeout(() => void flush(), delay)
    },
    [delay, flush],
  )

  useEffect(() => () => void flush(), [flush]) // save on unmount
  return { state, queue, flush }
}

function mergeDeep<T extends object>(a: T, b: T): T {
  const out: Record<string, unknown> = { ...(a as Record<string, unknown>) }
  for (const [k, v] of Object.entries(b)) {
    const prev = out[k]
    out[k] =
      v && typeof v === 'object' && !Array.isArray(v) && prev && typeof prev === 'object' && !Array.isArray(prev)
        ? mergeDeep(prev as object, v as object)
        : v
  }
  return out as T
}

/** True while a CSS media query matches (re-renders on change). */
export function useMedia(query: string) {
  const [match, setMatch] = useState(() => window.matchMedia(query).matches)
  useEffect(() => {
    const m = window.matchMedia(query)
    const h = () => setMatch(m.matches)
    h()
    m.addEventListener('change', h)
    return () => m.removeEventListener('change', h)
  }, [query])
  return match
}
