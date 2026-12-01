// Prompt history: every change to a scene's storyboard or video prompt is kept as a numbered version (v1, v2, …), so
// the user can see what changed, go back, and know which version each storyboard/take was made from.
// - Edits while typing are folded into the newest version for a few minutes, unless that version already made
//   something (then the next change starts a new version).
// - Who changed it: 'edit' (typed in the app), 'ai' (AI suggestion applied), 'agent' (chat proposal approved),
//   'auto' (@img renumbered by refsync), 'restore' (an older version brought back).
// - Each generation stores the version it used in params.promptVersion; the storyboard/take ref copies it.
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import type { Scene } from '../shared/types.ts'

export const PROMPT_FIELDS = ['storyboardPrompt', 'videoPrompt'] as const
export type PromptField = (typeof PROMPT_FIELDS)[number]
export type PromptSource = 'edit' | 'ai' | 'agent' | 'auto' | 'restore'
const SOURCES: PromptSource[] = ['edit', 'ai', 'agent', 'auto', 'restore']
/** typing pauses closer together than this stay one version */
const FOLD_MS = 3 * 60 * 1000

D.db.exec(`CREATE TABLE IF NOT EXISTS prompt_versions (
  id TEXT PRIMARY KEY, scene_id TEXT NOT NULL REFERENCES scenes(id) ON DELETE CASCADE, field TEXT NOT NULL,
  n INTEGER NOT NULL, text TEXT NOT NULL, source TEXT NOT NULL, created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE UNIQUE INDEX IF NOT EXISTS idx_pv_scene ON prompt_versions(scene_id, field, n);`)

export interface PromptVersion { n: number; text: string; source: PromptSource; createdAt: string; updatedAt: string }
type Row = Record<string, unknown>
const toV = (r: Row): PromptVersion => ({
  n: Number(r.n), text: String(r.text), source: r.source as PromptSource, createdAt: String(r.created_at), updatedAt: String(r.updated_at),
})
const latest = (sceneId: string, field: PromptField) => {
  const r = D.db.prepare('SELECT * FROM prompt_versions WHERE scene_id=? AND field=? ORDER BY n DESC LIMIT 1').get(sceneId, field) as Row | undefined
  return r ? toV(r) : null
}
const purposeOf = (field: PromptField) => (field === 'videoPrompt' ? 'video' : 'storyboard')
/** a generation was started from this version */
const used = (sceneId: string, field: PromptField, n: number) =>
  !!D.db.prepare(`SELECT 1 FROM generations WHERE target_kind='scene' AND target_id=? AND purpose=? AND json_extract(params,'$.promptVersion')=? LIMIT 1`).get(sceneId, purposeOf(field), n)

let current: PromptSource | null = null
/** Run a scene update with the source of its prompt change (nested calls keep the outer source). */
export function withSource<T>(src: PromptSource, fn: () => T): T {
  if (current) return fn()
  current = src
  try {
    return fn()
  } finally {
    current = null
  }
}

/** Keep `text` as the newest version of the field; returns its number (null for an empty prompt). */
export function record(sceneId: string, field: PromptField, text: string, source: PromptSource = 'edit'): number | null {
  if (!text.trim()) return null
  const last = latest(sceneId, field)
  if (last && last.text.trim() === text.trim()) return last.n
  const now = new Date().toISOString()
  if (last && source === 'edit' && last.source === 'edit' && Date.now() - Date.parse(last.updatedAt) < FOLD_MS && !used(sceneId, field, last.n)) {
    D.db.prepare('UPDATE prompt_versions SET text=?, updated_at=? WHERE scene_id=? AND field=? AND n=?').run(text, now, sceneId, field, last.n)
    return last.n
  }
  const n = (last?.n ?? 0) + 1
  D.db.prepare('INSERT INTO prompt_versions (id,scene_id,field,n,text,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)').run(
    randomUUID(), sceneId, field, n, text, source, now, now,
  )
  return n
}

/** The version a generation is about to use (the scene's prompt right now); kept apart from later edits. */
export function versionForGeneration(sceneId: string, field: PromptField): number | null {
  const sc = D.getScene(sceneId)
  return sc ? record(sceneId, field, String(sc.data[field] ?? ''), 'edit') : null
}

export interface MadeFrom { kind: 'storyboard' | 'take'; name: string; path: string; inUse: boolean }
export interface PromptHistory { field: PromptField; current: number | null; versions: (PromptVersion & { made: MadeFrom[] })[] }

export function history(sceneId: string, field: PromptField): PromptHistory {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const versions = (D.db.prepare('SELECT * FROM prompt_versions WHERE scene_id=? AND field=? ORDER BY n DESC').all(sceneId, field) as Row[]).map(toV)
  const list = field === 'videoPrompt' ? 'takes' : 'storyboards'
  const active = sc.data[field === 'videoPrompt' ? 'activeTake' : 'activeStoryboard']
  const refs = (sc.data[list] as { path: string; name?: string; genId?: string; promptVersion?: number }[] | undefined) ?? []
  // older generations (before versions existed) are matched by their prompt text
  const gens = new Map(
    (D.db.prepare(`SELECT id, prompt, params FROM generations WHERE target_kind='scene' AND target_id=? AND purpose=?`).all(sceneId, purposeOf(field)) as Row[]).map(
      (g) => [String(g.id), { prompt: String(g.prompt), v: (JSON.parse(String(g.params)) as { promptVersion?: number }).promptVersion }],
    ),
  )
  const versionOf = (r: (typeof refs)[number]) => {
    if (r.promptVersion) return r.promptVersion
    const g = r.genId ? gens.get(r.genId) : undefined
    if (g?.v) return g.v
    if (g) return versions.find((v) => g.prompt.trim().endsWith(v.text.trim()))?.n ?? null
    return null
  }
  const cur = String(sc.data[field] ?? '').trim()
  return {
    field,
    current: versions.find((v) => v.text.trim() === cur)?.n ?? null,
    versions: versions.map((v) => ({
      ...v,
      made: refs
        .filter((r) => versionOf(r) === v.n)
        .map((r) => ({ kind: field === 'videoPrompt' ? 'take' : 'storyboard', name: r.name ?? '', path: r.path, inUse: r.path === active })),
    })),
  }
}

/** Bring an older version back as the current prompt (it becomes a new version itself, marked 'restore'). */
export function restore(sceneId: string, field: PromptField, n: number): Scene {
  const r = D.db.prepare('SELECT * FROM prompt_versions WHERE scene_id=? AND field=? AND n=?').get(sceneId, field, n) as Row | undefined
  if (!r) throw new Error('ไม่พบเวอร์ชันนี้')
  const sc = withSource('restore', () => D.updateScene(sceneId, { data: { [field]: String(r.text) } }))
  if (!sc) throw new Error('ไม่พบซีน')
  return sc
}

/** db hook: any update that writes a prompt field adds/extends a version. */
function afterSceneUpdate(id: string, p: Partial<Scene> & { promptSource?: string }) {
  if (!p.data) return
  const src = current ?? (SOURCES.includes(p.promptSource as PromptSource) ? (p.promptSource as PromptSource) : 'edit')
  for (const f of PROMPT_FIELDS) if (f in p.data) record(id, f, String(p.data[f] ?? ''), src)
}

/** Once at start: today's prompt of every scene without history becomes its v1. */
function baseline() {
  const rows = D.db.prepare('SELECT id, data, updated_at FROM scenes').all() as Row[]
  const has = D.db.prepare('SELECT 1 FROM prompt_versions WHERE scene_id=? AND field=? LIMIT 1')
  const ins = D.db.prepare('INSERT INTO prompt_versions (id,scene_id,field,n,text,source,created_at,updated_at) VALUES (?,?,?,?,?,?,?,?)')
  for (const r of rows) {
    const data = JSON.parse(String(r.data)) as Record<string, unknown>
    for (const f of PROMPT_FIELDS) {
      const text = String(data[f] ?? '')
      if (text.trim() && !has.get(String(r.id), f)) ins.run(randomUUID(), String(r.id), f, 1, text, 'edit', String(r.updated_at), String(r.updated_at))
    }
  }
}

D.setHooks({ afterSceneUpdate })
baseline()
