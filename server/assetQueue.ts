// Batch prompt writing + sheet generation for a series' characters, locations, or props.
// Mirrors server/queue.ts: users pick items and confirm one price/quota total, then items run ONE AT A TIME per kind
// on the server (so page reloads or tab switches never stop the queue).
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { planImage, startImage, getGeneration, finish, isImageJobActive } from './images.ts'
import { suggestAsset, type SuggestMode } from './prompts.ts'
import { currentAiModelLabel } from './ai.ts'
import type { AssetKind } from '../shared/fields.ts'
import type { Data, ImageRef } from '../shared/types.ts'

export type AssetQueueKind = 'prompt' | 'sheet'
export type AssetQueueStatus = 'queued' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled'
export interface AssetPromptBatchOptions { mode: SuggestMode; note?: string; applyFields: boolean }

const activeAssetPromptJobs = new Set<string>()

D.db.exec(`CREATE TABLE IF NOT EXISTS asset_queue_items (
  id TEXT PRIMARY KEY,
  series_id TEXT NOT NULL,
  asset_kind TEXT NOT NULL,
  asset_id TEXT NOT NULL,
  kind TEXT NOT NULL,
  prompt TEXT NOT NULL,
  usd REAL,
  status TEXT NOT NULL,
  generation_id TEXT,
  error TEXT,
  created_at TEXT NOT NULL,
  started_at TEXT,
  finished_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_asset_queue_series ON asset_queue_items(series_id, asset_kind, created_at);`)

export interface AssetBatchRow {
  assetId: string
  n: number
  name: string
  /** prompt: has sheetPrompt; sheet: already has at least one generated sheet (uploaded refs alone keep has: false so it stays pre-selected) */
  has: boolean
  queued: boolean
  prompt: string
  usd: number | null
  model: string
  refs: number
  mock: boolean
  problems: string[]
}

export interface AssetQueueItem {
  id: string
  seriesId: string
  assetKind: AssetKind
  assetId: string
  assetName: string
  kind: AssetQueueKind
  usd: number | null
  status: AssetQueueStatus
  generationId: string | null
  error: string | null
  createdAt: string
  startedAt: string | null
  finishedAt: string | null
}

type Row = Record<string, unknown>
const toItem = (r: Row): AssetQueueItem => ({
  id: String(r.id),
  seriesId: String(r.series_id),
  assetKind: r.asset_kind as AssetKind,
  assetId: String(r.asset_id),
  assetName: D.getAsset(String(r.asset_id))?.name ?? '(รายการถูกลบ)',
  kind: r.kind as AssetQueueKind,
  usd: (r.usd as number) ?? null,
  status: r.status as AssetQueueStatus,
  generationId: (r.generation_id as string) ?? null,
  error: (r.error as string) ?? null,
  createdAt: String(r.created_at),
  startedAt: (r.started_at as string) ?? null,
  finishedAt: (r.finished_at as string) ?? null,
})
const now = () => new Date().toISOString()
const set = (id: string, p: Partial<{ status: AssetQueueStatus; generation_id: string; error: string; started_at: string; finished_at: string }>) => {
  const keys = Object.keys(p)
  D.db.prepare(`UPDATE asset_queue_items SET ${keys.map((k) => `${k}=?`).join(', ')} WHERE id=?`).run(
    ...keys.map((k) => p[k as keyof typeof p] as string),
    id,
  )
}

export function planAssetBatch(seriesId: string, assetKind: AssetKind, kind: AssetQueueKind): {
  kind: AssetQueueKind
  rows: AssetBatchRow[]
  quota: boolean
} {
  if (!D.getSeries(seriesId)) throw new Error('ไม่พบซีรีส์')
  if (assetKind === 'audios') return { kind, rows: [], quota: false }
  const waiting = new Set(
    (
      D.db
        .prepare("SELECT asset_id FROM asset_queue_items WHERE series_id=? AND asset_kind=? AND kind=? AND status IN ('queued','running')")
        .all(seriesId, assetKind, kind) as Row[]
    ).map((r) => String(r.asset_id)),
  )
  const list = D.listAssets(seriesId, assetKind)
  let quota = false
  const rows: AssetBatchRow[] = []

  if (kind === 'prompt') {
    quota = true
    const aiModel = currentAiModelLabel()
    list.forEach((a, i) => {
      const prompt = String(a.data.sheetPrompt ?? '').trim()
      rows.push({
        assetId: a.id,
        n: i + 1,
        name: a.name,
        has: Boolean(prompt),
        queued: waiting.has(a.id),
        prompt,
        usd: null,
        model: aiModel,
        refs: a.images.length,
        mock: false,
        problems: [],
      })
    })
    return { kind, rows, quota }
  }

  list.forEach((a, i) => {
    const base = { assetId: a.id, n: i + 1, name: a.name, queued: waiting.has(a.id) }
    // check generated sheets specifically so assets with only uploaded refs stay pre-selected for sheet generation
    const has = !!((a.data.sheets as ImageRef[] | undefined) ?? []).length
    try {
      const p = planImage('asset', a.id)
      quota ||= p.model.startsWith('chatgpt/')
      rows.push({
        ...base,
        has,
        prompt: p.prompt,
        usd: p.estimate.usd,
        model: p.model,
        refs: p.refs.length,
        mock: p.mock,
        problems: p.problems,
      })
    } catch (e) {
      rows.push({
        ...base,
        has,
        prompt: '',
        usd: null,
        model: '',
        refs: 0,
        mock: false,
        problems: [(e as Error).message],
      })
    }
  })
  return { kind, rows, quota }
}

/** Queue confirmed asset sheet generations (sequentially on server, re-validating prompt right before start). */
export function enqueueAssetSheets(
  seriesId: string,
  assetKind: AssetKind,
  items: { assetId: string; prompt: string; usd: number | null }[],
) {
  if (!D.getSeries(seriesId)) throw new Error('ไม่พบซีรีส์')
  if (assetKind === 'audios') throw new Error('หมวดเสียงไม่รองรับการสร้างแบบชุด')
  const seen = new Set<string>()
  const unique = items.filter((it) => {
    if (!it?.assetId || seen.has(it.assetId)) return false
    seen.add(it.assetId)
    return true
  })
  if (!unique.length) throw new Error('ยังไม่ได้เลือกรายการ')

  const fresh = new Map(planAssetBatch(seriesId, assetKind, 'sheet').rows.map((r) => [r.assetId, r]))
  for (const it of unique) {
    const r = fresh.get(it.assetId)
    if (!r) throw new Error('มีรายการที่ไม่อยู่ในหมวดนี้')
    if (r.queued) throw new Error(`${r.n}. ${r.name} อยู่ในคิวแล้ว`)
    if (r.problems.length) throw new Error(`${r.n}. ${r.name}: ${r.problems.join(' · ')}`)
    if (r.prompt !== it.prompt.trim()) throw new Error(`prompt ของ "${r.name}" เปลี่ยนไประหว่างยืนยัน — เปิดหน้ายืนยันใหม่`)
  }
  const ins = D.db.prepare(
    'INSERT INTO asset_queue_items (id,series_id,asset_kind,asset_id,kind,prompt,usd,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
  )
  unique.forEach((it, i) =>
    ins.run(randomUUID(), seriesId, assetKind, it.assetId, 'sheet', it.prompt.trim(), it.usd, 'queued', new Date(Date.now() + i).toISOString()),
  )
  void tick()
  return listAssetQueue(seriesId, assetKind)
}

/** Queue selected assets for sequential AI detail filling + sheet prompt authoring. */
export function enqueueAssetPrompts(
  seriesId: string,
  assetKind: AssetKind,
  assetIds: string[],
  opts: AssetPromptBatchOptions,
) {
  if (!D.getSeries(seriesId)) throw new Error('ไม่พบซีรีส์')
  if (assetKind === 'audios') throw new Error('หมวดเสียงไม่รองรับการสร้างแบบชุด')
  const ids = [...new Set(assetIds.filter(Boolean))]
  if (!ids.length) throw new Error('ยังไม่ได้เลือกรายการ')
  const fresh = new Map(planAssetBatch(seriesId, assetKind, 'prompt').rows.map((r) => [r.assetId, r]))
  for (const aid of ids) {
    const r = fresh.get(aid)
    if (!r) throw new Error('มีรายการที่ไม่อยู่ในหมวดนี้')
    if (r.queued) throw new Error(`${r.n}. ${r.name} อยู่ในคิวแล้ว`)
  }
  const note = (opts.note ?? '').trim() || undefined
  const payload = JSON.stringify({
    mode: opts.mode === 'fresh' ? 'fresh' : 'follow',
    ...(note ? { note } : {}),
    applyFields: opts.applyFields !== false,
  })
  const ins = D.db.prepare(
    'INSERT INTO asset_queue_items (id,series_id,asset_kind,asset_id,kind,prompt,usd,status,created_at) VALUES (?,?,?,?,?,?,?,?,?)',
  )
  ids.forEach((aid, i) =>
    ins.run(randomUUID(), seriesId, assetKind, aid, 'prompt', payload, null, 'queued', new Date(Date.now() + i).toISOString()),
  )
  void tick()
  return listAssetQueue(seriesId, assetKind)
}

export function listAssetQueue(seriesId: string, assetKind?: AssetKind): AssetQueueItem[] {
  const kindFilter = assetKind ? ' AND asset_kind=?' : ''
  const params = assetKind ? [seriesId, assetKind] : [seriesId]
  return (
    D.db
      .prepare(
        `SELECT * FROM asset_queue_items WHERE series_id=?${kindFilter} AND (status IN ('queued','running') OR created_at > datetime('now','-2 day')) ORDER BY created_at`,
      )
      .all(...params) as Row[]
  ).map(toItem)
}

/** Cancel waiting items (one, or all of a kind). Already-running jobs finish naturally. */
export function cancelAssetQueue(seriesId: string, assetKind?: AssetKind, id?: string, kind?: AssetQueueKind) {
  if (id) {
    D.db
      .prepare(`UPDATE asset_queue_items SET status='cancelled', finished_at=? WHERE id=? AND series_id=?${assetKind ? ' AND asset_kind=?' : ''} AND status='queued'`)
      .run(now(), id, seriesId, ...(assetKind ? [assetKind] : []))
  } else {
    D.db
      .prepare(
        `UPDATE asset_queue_items SET status='cancelled', finished_at=? WHERE series_id=?${assetKind ? ' AND asset_kind=?' : ''}${kind ? ' AND kind=?' : ''} AND status='queued'`,
      )
      .run(now(), seriesId, ...(assetKind ? [assetKind] : []), ...(kind ? [kind] : []))
  }
  return listAssetQueue(seriesId, assetKind)
}

/** Hide finished items from the asset queue list. */
export function clearAssetQueue(seriesId: string, assetKind?: AssetKind) {
  D.db
    .prepare(`DELETE FROM asset_queue_items WHERE series_id=?${assetKind ? ' AND asset_kind=?' : ''} AND status NOT IN ('queued','running')`)
    .run(seriesId, ...(assetKind ? [assetKind] : []))
  return listAssetQueue(seriesId, assetKind)
}

async function runAssetPromptJob(id: string, assetId: string, rawOpts: string) {
  try {
    let parsed: Partial<AssetPromptBatchOptions> = {}
    try { parsed = JSON.parse(rawOpts) as Partial<AssetPromptBatchOptions> } catch { /* fall back to defaults */ }
    const opts: AssetPromptBatchOptions = {
      mode: parsed.mode === 'fresh' ? 'fresh' : 'follow',
      note: typeof parsed.note === 'string' && parsed.note.trim() ? parsed.note.trim() : undefined,
      applyFields: parsed.applyFields !== false,
    }
    const res = await suggestAsset(assetId, opts.note, opts.mode)
    const a = D.getAsset(assetId)
    if (!a) throw new Error('ไม่พบรายการ (อาจถูกลบไปแล้ว)')
    const patch: Data = { sheetPrompt: res.prompt }
    if (opts.applyFields) {
      Object.assign(patch, res.fields)
      if (a.kind === 'locations' && res.landmarks?.length) {
        if (opts.mode === 'fresh') {
          patch.landmarks = res.landmarks
        } else {
          const existing = ((a.data.landmarks as string[] | undefined) ?? []).map((x) => x.trim()).filter(Boolean)
          const merged = [...existing]
          for (const lm of res.landmarks) {
            const clean = lm.trim()
            if (clean && !merged.includes(clean)) merged.push(clean)
          }
          patch.landmarks = merged
        }
      }
    }
    D.updateAsset(assetId, { data: patch })
    set(id, { status: 'done', finished_at: now() })
  } catch (e) {
    set(id, { status: 'failed', error: (e as Error).message, finished_at: now() })
  } finally {
    activeAssetPromptJobs.delete(id)
    void tick()
  }
}

let ticking = false
async function tick() {
  if (ticking) return
  ticking = true
  try {
    for (const kind of ['prompt', 'sheet'] as AssetQueueKind[]) {
      const run = D.db.prepare("SELECT * FROM asset_queue_items WHERE kind=? AND status='running' LIMIT 1").get(kind) as Row | undefined
      if (run) {
        if (kind === 'prompt') {
          if (activeAssetPromptJobs.has(String(run.id))) continue
          set(String(run.id), {
            status: 'failed',
            error: 'งานเขียน prompt หยุดกลางคัน (server เริ่มใหม่) — กดเริ่มใหม่อีกครั้ง',
            finished_at: now(),
          })
        } else {
          const g = run.generation_id ? getGeneration(String(run.generation_id)) : null
          if (!g) {
            set(String(run.id), { status: 'failed', error: 'ไม่พบงานสร้าง', finished_at: now() })
          } else if (g.status === 'done') {
            set(String(run.id), { status: 'done', finished_at: now() })
          } else if (g.status === 'error') {
            set(String(run.id), { status: 'failed', error: g.error ?? 'สร้างไม่สำเร็จ', finished_at: now() })
          } else if (!isImageJobActive(g.id)) {
            const msg = 'งานสร้างภาพหยุดกลางคัน (server เริ่มใหม่) — กดสร้างใหม่อีกครั้ง'
            finish(g.id, { status: 'error', error: msg })
            set(String(run.id), { status: 'failed', error: msg, finished_at: now() })
          } else {
            continue // still running: one sheet at a time
          }
        }
      }

      const next = D.db.prepare("SELECT * FROM asset_queue_items WHERE kind=? AND status='queued' ORDER BY created_at LIMIT 1").get(kind) as Row | undefined
      if (!next) continue
      const id = String(next.id)
      const assetId = String(next.asset_id)
      try {
        if (kind === 'prompt') {
          set(id, { status: 'running', started_at: now() })
          activeAssetPromptJobs.add(id)
          void runAssetPromptJob(id, assetId, String(next.prompt))
        } else {
          const p = planImage('asset', assetId)
          if (p.problems.length) throw new Error(p.problems.join(' · '))
          if (p.prompt !== next.prompt) throw new Error('prompt เปลี่ยนหลังยืนยัน — ไม่ได้สร้าง ยืนยันใหม่ได้')
          const g = startImage('asset', assetId, p.prompt)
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
