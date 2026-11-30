// Google Flow hand-off. Flow has no public API, so the app never calls it: it prepares a "Flow job" (the scene's
// video prompt + reference images) that the Series Studio Chrome extension (extension/) shows beside Flow. The
// extension fills Flow's prompt box and attaches the images in the user's own signed-in tab; the USER presses
// Generate (Flow is protected by reCAPTCHA and its terms; nothing here automates that). The finished clip comes
// back as a take — through the extension, or by importing a downloaded file.
import { randomUUID } from 'node:crypto'
import { mkdirSync, readFileSync, writeFileSync, existsSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import * as D from './db.ts'
import { planVideo } from './videos.ts'
import { maybeAutoReview } from './review.ts'
import type { ImageRef } from '../shared/types.ts'

D.db.exec(`CREATE TABLE IF NOT EXISTS flow_jobs (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL, scene_id TEXT NOT NULL, prompt TEXT NOT NULL, refs TEXT NOT NULL,
  status TEXT NOT NULL, result TEXT, created_at TEXT NOT NULL, done_at TEXT
)`)

export interface FlowJob {
  id: string
  seriesId: string
  sceneId: string
  prompt: string
  refs: { name: string; path: string }[]
  status: 'waiting' | 'done' | 'cancelled'
  result: string | null
  createdAt: string
}
type Row = Record<string, unknown>
const toJob = (r: Row): FlowJob => ({
  id: String(r.id), seriesId: String(r.series_id), sceneId: String(r.scene_id), prompt: String(r.prompt),
  refs: JSON.parse(String(r.refs)), status: r.status as FlowJob['status'], result: (r.result as string) ?? null, createdAt: String(r.created_at),
})
const getJob = (id: string) => {
  const r = D.db.prepare('SELECT * FROM flow_jobs WHERE id=?').get(id) as Row | undefined
  return r ? toJob(r) : null
}

/** Make a job from the scene's current video prompt and the references the video would get. */
export function createJob(sceneId: string): FlowJob {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const prompt = String(sc.data.videoPrompt ?? '').trim()
  if (!prompt) throw new Error('ซีนนี้ยังไม่มี prompt วิดีโอ')
  const plan = planVideo(sceneId)
  const refs = plan.refs.filter((r) => r.path).map((r) => ({ name: r.kind === 'storyboard' ? 'storyboard' : r.name, path: r.path! }))
  const id = randomUUID()
  D.db.prepare('INSERT INTO flow_jobs (id,series_id,scene_id,prompt,refs,status,created_at) VALUES (?,?,?,?,?,?,?)').run(
    id, plan.seriesId, sceneId, prompt, JSON.stringify(refs), 'waiting', new Date().toISOString(),
  )
  return getJob(id)!
}

/** Jobs for the extension: waiting ones first, plus a few recent finished ones. */
export function listJobs() {
  const rows = (D.db.prepare("SELECT * FROM flow_jobs WHERE status='waiting' OR created_at > datetime('now','-1 day') ORDER BY created_at DESC LIMIT 30").all() as Row[]).map(toJob)
  return rows.map((j) => {
    const sc = D.getScene(j.sceneId)
    const ep = sc ? D.getEpisode(sc.episodeId) : null
    const s = D.getSeries(j.seriesId)
    return {
      ...j,
      title: `${s?.title ?? '?'} · EP${String(ep?.number ?? 0).padStart(2, '0')} · ${sc?.title ?? '(ซีนถูกลบ)'}`,
      duration: sc?.duration ?? null,
      aspect: String(s?.data.aspect ?? '16:9'),
      refs: j.refs.map((r, i) => ({ name: r.name, url: `/api/flow/jobs/${j.id}/refs/${i}` })),
    }
  })
}

export function refImage(jobId: string, i: number): { bytes: Buffer; type: string } | null {
  const j = getJob(jobId)
  const r = j?.refs[i]
  if (!r) return null
  const abs = resolve(D.DATA_DIR, r.path)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) return null
  const ext = abs.split('.').pop()!.toLowerCase()
  return { bytes: readFileSync(abs), type: ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : `image/${ext}` }
}

export function cancelJob(id: string) {
  D.db.prepare("UPDATE flow_jobs SET status='cancelled', done_at=? WHERE id=? AND status='waiting'").run(new Date().toISOString(), id)
}

/** Add a video file to a scene as a new take (from Flow or any import) and make it the active one. */
export function addTake(sceneId: string, bytes: Buffer, source: string) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  if (bytes.length < 1000) throw new Error('ไฟล์วิดีโอว่างหรือเล็กผิดปกติ')
  const ep = D.getEpisode(sc.episodeId)!
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id)
  mkdirSync(dir, { recursive: true })
  const takes = ((sc.data.takes as ImageRef[] | undefined) ?? []).slice()
  const file = join(dir, `take${takes.length + 1}_${source}.mp4`)
  writeFileSync(file, bytes)
  const ref = { path: relative(D.DATA_DIR, file), name: `take ${takes.length + 1}`, addedAt: new Date().toISOString(), model: source, cost: null, mock: false, params: { source } }
  takes.push(ref)
  D.updateScene(sc.id, { data: { takes, activeTake: ref.path } })
  maybeAutoReview(sc.id, ref.path)
  return ref
}

export function attachResult(jobId: string, bytes: Buffer) {
  const j = getJob(jobId)
  if (!j) throw new Error('ไม่พบงาน')
  const ref = addTake(j.sceneId, bytes, 'flow')
  D.db.prepare("UPDATE flow_jobs SET status='done', result=?, done_at=? WHERE id=?").run(ref.path, new Date().toISOString(), jobId)
  return ref
}
