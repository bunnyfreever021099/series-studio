import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { IconButton } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, XIcon } from '@primer/octicons-react'
import { subscribeLive } from '../live.ts'

/** "image/video finished" event from GET /api/events (server/notify.ts) */
export interface FinishedEvent {
  type: 'generation'
  id: string
  status: 'done' | 'error'
  media: 'image' | 'video'
  what: string
  title: string
  series: string
  url: string
  mock: boolean
  error: string | null
  at: string
}

// per-browser preferences (notification permission is per browser too)
const KEY = 'ss.notify'
export type NotifyPref = { toast: boolean; system: boolean }
export function readNotifyPref(): NotifyPref {
  try {
    const v = JSON.parse(localStorage.getItem(KEY) ?? '{}') as Partial<NotifyPref>
    return { toast: v.toast !== false, system: v.system !== false }
  } catch {
    return { toast: true, system: true }
  }
}
export function writeNotifyPref(p: NotifyPref) {
  try { localStorage.setItem(KEY, JSON.stringify(p)) } catch { /* storage blocked: this session only */ }
  window.dispatchEvent(new Event('ss-notify-pref'))
}
export const systemPermission = (): NotificationPermission | 'unsupported' => ('Notification' in window ? Notification.permission : 'unsupported')

const heading = (e: FinishedEvent) => `${e.what}${e.status === 'done' ? 'เสร็จแล้ว' : 'ไม่สำเร็จ'}${e.mock ? ' (ทดสอบ)' : ''}`

/** Show the OS notification for an event; clicking it brings the app forward on that scene/item. */
export function showSystemNotification(e: FinishedEvent, open: (url: string) => void) {
  if (systemPermission() !== 'granted') return false
  const n = new Notification(heading(e), {
    body: [e.title, e.series].filter(Boolean).join(' · ') + (e.status === 'error' && e.error ? `\n${e.error}` : ''),
    tag: e.id,
  })
  n.onclick = () => {
    window.focus()
    open(e.url)
    n.close()
  }
  return true
}

const BASE_TITLE = document.title
const TOAST_MS = 9000

/**
 * Listens for finished image/video jobs in every series. While the tab is in the background (or the window is not
 * focused) it shows a browser notification and counts unseen results in the tab title; in the app it shows a toast.
 */
export function NotificationsHost() {
  const nav = useNavigate()
  const [toasts, setToasts] = useState<FinishedEvent[]>([])
  const [pref, setPref] = useState(readNotifyPref)
  const unseen = useRef(0)
  const prefRef = useRef(pref)
  prefRef.current = pref

  useEffect(() => {
    const onPref = () => setPref(readNotifyPref())
    window.addEventListener('ss-notify-pref', onPref)
    return () => window.removeEventListener('ss-notify-pref', onPref)
  }, [])

  // back on the tab: clear the "(n)" in the title
  useEffect(() => {
    const seen = () => {
      if (document.visibilityState === 'visible' && document.hasFocus()) {
        unseen.current = 0
        document.title = BASE_TITLE
      }
    }
    document.addEventListener('visibilitychange', seen)
    window.addEventListener('focus', seen)
    return () => {
      document.removeEventListener('visibilitychange', seen)
      window.removeEventListener('focus', seen)
    }
  }, [])

  useEffect(() => {
    // one connection shared by every tab (see live.ts)
    return subscribeLive((m) => {
      if (m.kind !== 'app') return
      const e = m.event as FinishedEvent
      if (!e || e.type !== 'generation') return
      const p = prefRef.current
      const away = document.visibilityState !== 'visible' || !document.hasFocus()
      if (away) {
        unseen.current += 1
        document.title = `(${unseen.current}) ${BASE_TITLE}`
        if (p.system) showSystemNotification(e, (url) => nav(url))
      }
      if (p.toast) {
        setToasts((cur) => [e, ...cur.filter((x) => x.id !== e.id)].slice(0, 4))
        setTimeout(() => setToasts((cur) => cur.filter((x) => x.id !== e.id)), e.status === 'error' ? TOAST_MS * 2 : TOAST_MS)
      }
    })
  }, [nav])

  if (!toasts.length) return null
  return (
    <div className="toasts" role="status" aria-live="polite">
      {toasts.map((e) => (
        <div key={e.id} className={`toast ${e.status}`}>
          <span className="toast-icon">{e.status === 'done' ? <CheckCircleFillIcon size={16} /> : <AlertIcon size={16} />}</span>
          <div className="toast-body">
            <b>{heading(e)}</b>
            <span className="small">{e.title}</span>
            {e.status === 'error' && e.error && <span className="small muted toast-err">{e.error}</span>}
            <Link to={e.url} className="small" onClick={() => setToasts((cur) => cur.filter((x) => x.id !== e.id))}>เปิดดู</Link>
          </div>
          <IconButton size="small" variant="invisible" icon={XIcon} aria-label="ปิด" onClick={() => setToasts((cur) => cur.filter((x) => x.id !== e.id))} />
        </div>
      ))}
    </div>
  )
}
