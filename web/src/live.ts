// One live connection to the server for ALL open tabs of the app.
//
// A browser allows only ~6 connections to one host at a time (HTTP/1.1, counted across every tab). Each tab used to
// keep two or three event streams open, so with a few tabs every other request (data, pictures, page files) waited
// forever. Now one tab — the leader, chosen with a Web Lock — keeps the single stream /api/stream open and passes
// each event to the other tabs over a BroadcastChannel. When the leader tab closes, another tab takes over.

export type LiveMsg =
  | { kind: 'app'; event: unknown }
  | { kind: 'series'; sid: string; event: unknown }

type Fn = (m: LiveMsg) => void

const listeners = new Set<Fn>()
const LOCK = 'series-studio-live-leader'
const CHANNEL = 'series-studio-live'
let started = false
let channel: BroadcastChannel | null = null

const deliver = (m: LiveMsg) => {
  for (const f of listeners) {
    try { f(m) } catch { /* one listener's error must not stop the others */ }
  }
}

/** Open the stream in this tab (the leader); returns when the tab closes or the stream cannot be kept. */
function lead(): Promise<void> {
  return new Promise<void>(() => {
    const open = () => {
      const es = new EventSource('/api/stream')
      es.onmessage = (e) => {
        let m: LiveMsg
        try { m = JSON.parse(e.data) as LiveMsg } catch { return }
        deliver(m)
        channel?.postMessage(m)
      }
      // EventSource retries a dropped connection by itself, but gives up on an error reply (e.g. 502 while the
      // server restarts): then open a new one a little later
      es.onerror = () => {
        if (es.readyState === EventSource.CLOSED) setTimeout(open, 3000)
      }
    }
    open()
    // the promise never settles: the lock (the leadership) is held until this tab closes
  })
}

function start() {
  if (started) return
  started = true
  const canShare = typeof BroadcastChannel !== 'undefined' && typeof navigator !== 'undefined' && !!navigator.locks
  if (!canShare) {
    // very old browser: this tab keeps its own stream
    void lead()
    return
  }
  channel = new BroadcastChannel(CHANNEL)
  channel.onmessage = (e) => deliver(e.data as LiveMsg)
  // waits until no other tab leads, then this tab leads for as long as it is open
  void navigator.locks.request(LOCK, () => lead())
}

/** Listen to every live event (all tabs share one connection). Returns a function that stops listening. */
export function subscribeLive(fn: Fn): () => void {
  listeners.add(fn)
  start()
  return () => { listeners.delete(fn) }
}
