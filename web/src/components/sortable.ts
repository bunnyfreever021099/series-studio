import { useRef, useState } from 'react'

/**
 * Pointer-based drag-to-reorder for a list or a grid (mouse, pen and touch).
 * Items carry data-sort-id. A press only becomes a drag after the pointer moves 6px, so plain
 * clicks still work; the click that ends a drag is swallowed. While dragging, `order` is the
 * live preview; `onCommit` receives the final order once, on release.
 */
export function useSortable(ids: string[], onCommit: (ids: string[]) => void) {
  const [preview, setPreview] = useState<string[] | null>(null)
  const [dragId, setDragId] = useState<string | null>(null)
  const s = useRef<{ id: string; x: number; y: number; started: boolean; order: string[] } | null>(null)
  const order = preview ?? ids

  const end = (commit: boolean) => {
    const st = s.current
    s.current = null
    document.body.classList.remove('sorting')
    setDragId(null)
    setPreview(null)
    if (st?.started) {
      // swallow the click that follows a drag
      const stop = (e: Event) => { e.stopPropagation(); e.preventDefault() }
      window.addEventListener('click', stop, { capture: true, once: true })
      setTimeout(() => window.removeEventListener('click', stop, { capture: true }), 0)
      if (commit && st.order.join() !== ids.join()) onCommit(st.order)
    }
  }

  const handlers = (id: string) => ({
    'data-sort-id': id,
    onPointerDown: (e: React.PointerEvent<HTMLElement>) => {
      if (e.button !== 0) return
      // touch drags only from the grip, so swiping a card still scrolls the page
      if (e.pointerType === 'touch' && !(e.target as HTMLElement).closest('[data-grip]')) return
      if ((e.target as HTMLElement).closest('input, textarea, select, [data-no-drag]')) return
      // capture only once a drag starts: capturing now would retarget the click away from inner buttons
      s.current = { id, x: e.clientX, y: e.clientY, started: false, order: ids }
    },
    onPointerMove: (e: React.PointerEvent<HTMLElement>) => {
      const st = s.current
      if (!st) return
      if (!st.started) {
        if (Math.hypot(e.clientX - st.x, e.clientY - st.y) < 6) return
        st.started = true
        e.currentTarget.setPointerCapture(e.pointerId)
        document.body.classList.add('sorting')
        setDragId(st.id)
      }
      autoScroll(e.clientY)
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>('[data-sort-id]')
      const overId = over?.dataset.sortId
      if (!over || !overId || overId === st.id) return
      const from = st.order.indexOf(st.id)
      const to = st.order.indexOf(overId)
      if (from < 0 || to < 0) return
      // move only once the pointer passes the middle of the target (no flip-flop between items of different size)
      const r = over.getBoundingClientRect()
      const me = document.querySelector<HTMLElement>(`[data-sort-id="${st.id}"]`)?.getBoundingClientRect()
      const sameRow = me && Math.abs(me.top - r.top) < r.height / 2
      const past = sameRow
        ? (to > from ? e.clientX > r.left + r.width / 2 : e.clientX < r.left + r.width / 2)
        : (to > from ? e.clientY > r.top + r.height / 2 : e.clientY < r.top + r.height / 2)
      if (!past) return
      const next = st.order.filter((x) => x !== st.id)
      next.splice(to, 0, st.id)
      st.order = next
      setPreview(next)
    },
    onPointerUp: () => { if (s.current?.started) end(true); else s.current = null },
    onPointerCancel: () => end(false),
    onLostPointerCapture: () => { if (s.current) end(true) },
  })

  /** Keyboard move for the grip: ↑/← earlier, ↓/→ later. */
  const keyMove = (id: string, e: React.KeyboardEvent) => {
    const d = e.key === 'ArrowUp' || e.key === 'ArrowLeft' ? -1 : e.key === 'ArrowDown' || e.key === 'ArrowRight' ? 1 : 0
    if (!d) return
    e.preventDefault()
    const i = ids.indexOf(id)
    const j = i + d
    if (j < 0 || j >= ids.length) return
    const next = [...ids]
    ;[next[i], next[j]] = [next[j], next[i]]
    onCommit(next)
  }

  return { order, dragId, handlers, keyMove }
}

function autoScroll(y: number) {
  const box = document.querySelector<HTMLElement>('.content')
  if (!box) return
  const r = box.getBoundingClientRect()
  const edge = 60
  if (y < r.top + edge) box.scrollBy(0, -12)
  else if (y > r.bottom - edge) box.scrollBy(0, 12)
}
