import { useRef } from 'react'

/**
 * A vertical drag handle for a side panel. `edge` says which edge of the panel it sits on:
 * 'end' = panel is to the left (sidebar), 'start' = panel is to the right (chat).
 * Drag, or focus it and use ←/→ (Shift = bigger steps), Home/End; double-click resets.
 */
export default function Resizer({
  label, edge, value, min, max, reset, onChange, style,
}: {
  label: string
  edge: 'start' | 'end'
  value: number
  min: number
  max: number
  reset: number
  onChange: (w: number) => void
  style?: React.CSSProperties
}) {
  const drag = useRef<{ x: number; w: number } | null>(null)
  const clamp = (w: number) => Math.round(Math.min(Math.max(w, min), Math.max(min, max)))
  const dir = edge === 'end' ? 1 : -1

  return (
    <div
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      aria-valuenow={value}
      aria-valuemin={min}
      aria-valuemax={Math.max(min, max)}
      tabIndex={0}
      className="resizer"
      style={style}
      title={`${label} — ลากเพื่อปรับ · ดับเบิลคลิกเพื่อคืนค่า`}
      onPointerDown={(e) => {
        if (e.button !== 0) return
        e.preventDefault()
        e.currentTarget.setPointerCapture(e.pointerId)
        drag.current = { x: e.clientX, w: value }
        document.body.classList.add('resizing')
      }}
      onPointerMove={(e) => {
        if (!drag.current) return
        onChange(clamp(drag.current.w + dir * (e.clientX - drag.current.x)))
      }}
      onPointerUp={(e) => {
        drag.current = null
        e.currentTarget.releasePointerCapture(e.pointerId)
        document.body.classList.remove('resizing')
      }}
      onPointerCancel={() => {
        drag.current = null
        document.body.classList.remove('resizing')
      }}
      onDoubleClick={() => onChange(clamp(reset))}
      onKeyDown={(e) => {
        const step = e.shiftKey ? 64 : 16
        if (e.key === 'ArrowRight') onChange(clamp(value + dir * step))
        else if (e.key === 'ArrowLeft') onChange(clamp(value - dir * step))
        else if (e.key === 'Home') onChange(clamp(min))
        else if (e.key === 'End') onChange(clamp(max))
        else return
        e.preventDefault()
      }}
    />
  )
}
