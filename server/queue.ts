// Batch generation for an episode: storyboards and videos for many scenes from one confirmation.
// The user confirms a list (each scene's exact prompt and price, and the total). Items then run ONE AT A TIME per kind:
// one storyboard image at a time, one video at a time (the app's rule). Right before an item starts it is planned
// again; if its prompt or price is no longer what the user confirmed, or it has a problem, it is skipped, not run.
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { planImage, startImage, getGeneration, finish, isImageJobActive } from './images.ts'
import { planVideo, startVideo } from './videos.ts'
import type { ImageRef } from '../shared/types.ts'

export type QueueKind = 'storyboard' | 'video'
export type QueueStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled'

D.db.exec(`CREATE TABLE IF NOT EXISTS queue_items (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL, episode_id TEXT NOT NULL, scene_id TEXT NOT NULL, kind TEXT NOT NULL,
  prompt TEXT NOT NULL, usd REAL, status TEXT NOT NULL, generation_id TEXT, error TEXT,
  created_at TEXT NOT NULL, started_at TEXT, finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_queue_ep ON queue_items(episode_id, created_at);`)

export interface QueueItem {
  id: string
  episodeId: string
  sceneId: string
  sceneTitle: string
  kind: QueueKind
  usd: number | null
  status: QueueStatus
  generationId: string | null
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}
type Row = Record<string, unknown>
const toItem = (r: Row): QueueItem => ({
  id: String(r.id), episodeId: String(r.episode_id), sceneId: String(r.scene_id), sceneTitle: D.getScene(String(r.scene_id))?.title ?? '(ซีนถูกลบ)',
  kind: r.kind as QueueKind, usd: (r.usd as number) ?? null, status: r.status as QueueStatus, generationId: (r.generation_id as string) ?? null,
  error: (r.error as string) ?? null, createdAt: String(r.created_at), startedAt: (r.started_at as string) ?? null, finishedAt: (r.finished_at as string) ?? null,
})
const now = () => new Date().toISOString()
const set = (id: string, p: Partial<{ status: QueueStatus; generation_id: string; error: string; started_at: string; finished_at: string }>) => {
  const keys = Object.keys(p)
  D.db.prepare(`UPDATE queue_items SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(...keys.map((k) => p[k as keyof typeof p] as string), id)
}

// ---------------------------------------------------------------- plan a batch (nothing runs)
export interface BatchRow {
  sceneId: string
  n: number
  title: string
  /** already has a storyboard / a video: not ticked by default */
  has: boolean
  queued: boolean
  prompt: string
  usd: number | null
  model: string
  refs: number
  mock: boolean
  problems: string[]
}

export function planBatch(episodeId: string, kind: QueueKind): { kind: QueueKind; rows: BatchRow[]; quota: boolean } {
  const ep = D.getEpisode(episodeId)
  if (!ep) throw new Error('ไม่พบตอน')
  const waiting = new Set(
    (D.db.prepare("SELECT scene_id FROM queue_items WHERE episode_id=? AND kind=? AND status IN ('queued','running')").all(episodeId, kind) as Row[]).map((r) => String(r.scene_id)),
  )
  let quota = false
  const rows: BatchRow[] = []
  D.listScenes(episodeId).forEach((sc, i) => {
    const base = { sceneId: sc.id, n: i + 1, title: sc.title, queued: waiting.has(sc.id) }
    try {
      if (kind === 'storyboard') {
        if (sc.data.useStoryboard === false) return // this scene does not use a storyboard
        const p = planImage('scene', sc.id)
        quota ||= p.model.startsWith('chatgpt/')
        rows.push({
          ...base, has: !!((sc.data.storyboards as ImageRef[] | undefined) ?? []).length, prompt: p.prompt,
          usd: p.estimate.usd, model: p.model, refs: p.refs.length, mock: p.mock, problems: p.problems,
        })
      } else {
        const p = planVideo(sc.id)
        rows.push({
          ...base, has: !!((sc.data.takes as ImageRef[] | undefined) ?? []).length, prompt: p.prompt,
          usd: p.estimate.usd, model: p.model, refs: p.refs.length, mock: p.mock, problems: p.problems,
        })
      }
    } catch (e) {
      rows.push({ ...base, has: false, prompt: '', usd: null, model: '', refs: 0, mock: false, problems: [(e as Error).message] })
    }
  })
  return { kind, rows, quota }
}

/** Queue the scenes the user confirmed, each with the exact prompt and price they saw. */
export function enqueue(episodeId: string, kind: QueueKind, items: { sceneId: string; prompt: string; usd: number | null }[]) {
  const ep = D.getEpisode(episodeId)
  if (!ep) throw new Error('ไม่พบตอน')
  if (!items.length) throw new Error('ยังไม่ได้เลือกซีน')
  const fresh = new Map(planBatch(episodeId, kind).rows.map((r) => [r.sceneId, r]))
  for (const it of items) {
    const r = fresh.get(it.sceneId)
    if (!r) throw new Error('มีซีนที่ไม่อยู่ในตอนนี้')
    if (r.queued) throw new Error(`ซีน ${r.n} อยู่ในคิวแล้ว`)
    if (r.problems.length) throw new Error(`ซีน ${r.n}: ${r.problems.join(' · ')}`)
    if (r.prompt !== it.prompt.trim()) throw new Error(`prompt ของซีน ${r.n} เปลี่ยนไประหว่างยืนยัน — เปิดหน้ายืนยันใหม่`)
    if (kind === 'video' && Math.abs((r.usd ?? 0) - (it.usd ?? 0)) > 0.0005) throw new Error(`ราคาของซีน ${r.n} เปลี่ยนไป — เปิดหน้ายืนยันใหม่`)
  }
  const ins = D.db.prepare('INSERT INTO queue_items (id,series_id,episode_id,scene_id,kind,prompt,usd,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)')
  items.forEach((it, i) => ins.run(randomUUID(), ep.seriesId, episodeId, it.sceneId, kind, it.prompt.trim(), it.usd, 'queued', new Date(Date.now() + i).toISOString()))
  void tick()
  return listQueue(episodeId)
}

export function listQueue(episodeId: string) {
  return (D.db.prepare("SELECT * FROM queue_items WHERE episode_id=? AND (status IN ('queued','running') OR created_at > datetime('now','-2 day')) ORDER BY created_at").all(episodeId) as Row[]).map(toItem)
}

/** Cancel waiting items (one, or all of a kind). A running generation is not stopped. */
export function cancel(episodeId: string, id?: string, kind?: QueueKind) {
  if (id) D.db.prepare("UPDATE queue_items SET status='cancelled', finished_at=? WHERE id=? AND episode_id=? AND status='queued'").run(now(), id, episodeId)
  else D.db.prepare(`UPDATE queue_items SET status='cancelled', finished_at=? WHERE episode_id=? AND status='queued'${kind ? ' AND kind=?' : ''}`).run(now(), episodeId, ...(kind ? [kind] : []))
  return listQueue(episodeId)
}

/** Hide finished items from the list. */
export function clearFinished(episodeId: string) {
  D.db.prepare("DELETE FROM queue_items WHERE episode_id=? AND status NOT IN ('queued','running')").run(episodeId)
  return listQueue(episodeId)
}

// ---------------------------------------------------------------- the runner
let ticking = false
async function tick() {
  if (ticking) return
  ticking = true
  try {
    for (const kind of ['storyboard', 'video'] as QueueKind[]) {
      // follow the running item of this kind
      const run = D.db.prepare("SELECT * FROM queue_items WHERE kind=? AND status='running' LIMIT 1").get(kind) as Row | undefined
      if (run) {
        const g = run.generation_id ? getGeneration(String(run.generation_id)) : null
        if (!g) set(String(run.id), { status: 'failed', error: 'ไม่พบงานสร้าง', finished_at: now() })
        else if (g.status === 'done') set(String(run.id), { status: 'done', finished_at: now() })
        else if (g.status === 'error') set(String(run.id), { status: 'failed', error: g.error ?? 'สร้างไม่สำเร็จ', finished_at: now() })
        else if (kind === 'storyboard' && !isImageJobActive(g.id)) {
          const msg = 'งานสร้างภาพหยุดกลางคัน (server เริ่มใหม่) — กดสร้างใหม่อีกครั้ง'
          finish(g.id, { status: 'error', error: msg })
          set(String(run.id), { status: 'failed', error: msg, finished_at: now() })
        }
        continue // still running: one at a time
      }
      const next = D.db.prepare("SELECT * FROM queue_items WHERE kind=? AND status='queued' ORDER BY created_at LIMIT 1").get(kind) as Row | undefined
      if (!next) continue
      const id = String(next.id)
      const sceneId = String(next.scene_id)
      try {
        if (kind === 'storyboard') {
          const p = planImage('scene', sceneId)
          if (p.problems.length) throw new Error(p.problems.join(' · '))
          if (p.prompt !== next.prompt) throw new Error('prompt เปลี่ยนหลังยืนยัน — ไม่ได้สร้าง ยืนยันใหม่ได้')
          const g = startImage('scene', sceneId, p.prompt)
          set(id, { status: 'running', generation_id: g.id, started_at: now() })
        } else {
          const p = planVideo(sceneId)
          if (p.running) continue // a video started elsewhere (e.g. the scene's own button): wait for it
          if (p.problems.length) throw new Error(p.problems.join(' · '))
          if (p.prompt !== next.prompt) throw new Error('prompt เปลี่ยนหลังยืนยัน — ไม่ได้สร้าง ยืนยันใหม่ได้')
          if (Math.abs(p.estimate.usd - Number(next.usd ?? 0)) > 0.0005) throw new Error('ราคาเปลี่ยนหลังยืนยัน — ไม่ได้สร้าง ยืนยันใหม่ได้')
          const g = startVideo(sceneId, p.prompt, p.estimate.usd)
          set(id, { status: 'running', generation_id: g.id, started_at: now() })
        }
      } catch (e) {
        set(id, { status: 'skipped', error: (e as Error).message, finished_at: now() })
      }
    }
  } finally {
    ticking = false
  }
}
setInterval(() => void tick(), 3000).unref()
