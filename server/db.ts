import { DatabaseSync } from 'node:sqlite'
import { mkdirSync } from 'node:fs'
import { join, dirname } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'
import type { Asset, Data, Episode, ImageRef, Scene, Series, SeriesSummary } from '../shared/types.ts'

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..')
export const DATA_DIR = process.env.SERIES_STUDIO_DATA ?? join(ROOT, 'data')
mkdirSync(DATA_DIR, { recursive: true })

export const db = new DatabaseSync(join(DATA_DIR, 'studio.db'))
db.exec(`
PRAGMA journal_mode = WAL;
PRAGMA foreign_keys = ON;
CREATE TABLE IF NOT EXISTS series (
  id TEXT PRIMARY KEY, title TEXT NOT NULL, cover TEXT,
  data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS assets (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  kind TEXT NOT NULL CHECK (kind IN ('characters','locations','props','audios')),
  name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0,
  data TEXT NOT NULL DEFAULT '{}', images TEXT NOT NULL DEFAULT '[]',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS episodes (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
  number INTEGER NOT NULL, title TEXT NOT NULL,
  data TEXT NOT NULL DEFAULT '{}', created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS scenes (
  id TEXT PRIMARY KEY, episode_id TEXT NOT NULL REFERENCES episodes(id) ON DELETE CASCADE,
  sort INTEGER NOT NULL DEFAULT 0, title TEXT NOT NULL DEFAULT '',
  description TEXT NOT NULL DEFAULT '', dialogue TEXT NOT NULL DEFAULT '',
  duration INTEGER NOT NULL DEFAULT 10,
  character_ids TEXT NOT NULL DEFAULT '[]', location_id TEXT, landmarks TEXT NOT NULL DEFAULT '[]',
  prop_ids TEXT NOT NULL DEFAULT '[]', audio_ids TEXT NOT NULL DEFAULT '[]', notes TEXT NOT NULL DEFAULT '',
  created_at TEXT NOT NULL, updated_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_assets_series ON assets(series_id, kind);
CREATE INDEX IF NOT EXISTS idx_episodes_series ON episodes(series_id);
CREATE INDEX IF NOT EXISTS idx_scenes_episode ON scenes(episode_id);
`)

// migrations
const assetTableSql = (db.prepare(`SELECT sql FROM sqlite_master WHERE type='table' AND name='assets'`).get() as { sql?: string } | undefined)?.sql ?? ''
if (assetTableSql && !assetTableSql.includes("'audios'")) {
  db.exec(`PRAGMA foreign_keys = OFF;
  BEGIN;
  CREATE TABLE assets_new (
    id TEXT PRIMARY KEY, series_id TEXT NOT NULL REFERENCES series(id) ON DELETE CASCADE,
    kind TEXT NOT NULL CHECK (kind IN ('characters','locations','props','audios')),
    name TEXT NOT NULL, sort INTEGER NOT NULL DEFAULT 0,
    data TEXT NOT NULL DEFAULT '{}', images TEXT NOT NULL DEFAULT '[]',
    created_at TEXT NOT NULL, updated_at TEXT NOT NULL
  );
  INSERT INTO assets_new SELECT id, series_id, kind, name, sort, data, images, created_at, updated_at FROM assets;
  DROP TABLE assets;
  ALTER TABLE assets_new RENAME TO assets;
  CREATE INDEX IF NOT EXISTS idx_assets_series ON assets(series_id, kind);
  COMMIT;
  PRAGMA foreign_keys = ON;`)
}
const sceneCols = (db.prepare('PRAGMA table_info(scenes)').all() as { name: string }[]).map((c) => c.name)
if (!sceneCols.includes('data')) db.exec(`ALTER TABLE scenes ADD COLUMN data TEXT NOT NULL DEFAULT '{}'`)
if (!sceneCols.includes('audio_ids')) db.exec(`ALTER TABLE scenes ADD COLUMN audio_ids TEXT NOT NULL DEFAULT '[]'`)

const now = () => new Date().toISOString()
const json = <T>(s: unknown, fallback: T): T => {
  try {
    return s ? (JSON.parse(String(s)) as T) : fallback
  } catch {
    return fallback
  }
}
type Row = Record<string, unknown>

const toSeries = (r: Row): Series => ({
  id: String(r.id), title: String(r.title), cover: (r.cover as string) ?? null,
  data: json<Data>(r.data, {}), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
})
const toAsset = (r: Row): Asset => ({
  id: String(r.id), seriesId: String(r.series_id), kind: r.kind as Asset['kind'], name: String(r.name),
  sort: Number(r.sort), data: json<Data>(r.data, {}), images: json<ImageRef[]>(r.images, []),
  createdAt: String(r.created_at), updatedAt: String(r.updated_at),
})
const toEpisode = (r: Row): Episode => ({
  id: String(r.id), seriesId: String(r.series_id), number: Number(r.number), title: String(r.title),
  data: json<Data>(r.data, {}), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
})
const toScene = (r: Row): Scene => ({
  id: String(r.id), episodeId: String(r.episode_id), sort: Number(r.sort), title: String(r.title),
  description: String(r.description), dialogue: String(r.dialogue), duration: Number(r.duration),
  characterIds: json<string[]>(r.character_ids, []), locationId: (r.location_id as string) ?? null,
  landmarks: json<string[]>(r.landmarks, []), propIds: json<string[]>(r.prop_ids, []), audioIds: json<string[]>(r.audio_ids, []),
  notes: String(r.notes), data: json<Data>(r.data, {}), createdAt: String(r.created_at), updatedAt: String(r.updated_at),
})

// ---------- series ----------
export function listSeries(): SeriesSummary[] {
  const rows = db.prepare('SELECT * FROM series ORDER BY updated_at DESC').all() as Row[]
  const count = db.prepare('SELECT kind, COUNT(*) n FROM assets WHERE series_id = ? GROUP BY kind')
  const eps = db.prepare('SELECT COUNT(*) n FROM episodes WHERE series_id = ?')
  return rows.map((r) => {
    const s = toSeries(r)
    const c = { characters: 0, locations: 0, props: 0, audios: 0, episodes: 0 }
    for (const k of count.all(s.id) as Row[]) c[k.kind as 'characters'] = Number(k.n)
    c.episodes = Number((eps.get(s.id) as Row).n)
    return { ...s, counts: c }
  })
}
export function getSeries(id: string): Series | null {
  const r = db.prepare('SELECT * FROM series WHERE id = ?').get(id) as Row | undefined
  return r ? toSeries(r) : null
}
export function createSeries(title: string): Series {
  const id = randomUUID(), t = now()
  db.prepare('INSERT INTO series (id,title,data,created_at,updated_at) VALUES (?,?,?,?,?)').run(
    id, title, JSON.stringify({ aspect: '16:9', visualStyle: 'Realistic', dialogueLang: 'ไทย' }), t, t,
  )
  return getSeries(id)!
}
export function updateSeries(id: string, patch: { title?: string; cover?: string | null; data?: Data }): Series | null {
  const s = getSeries(id)
  if (!s) return null
  const data = patch.data ? { ...s.data, ...patch.data } : s.data
  db.prepare('UPDATE series SET title=?, cover=?, data=?, updated_at=? WHERE id=?').run(
    patch.title ?? s.title, patch.cover === undefined ? s.cover : patch.cover, JSON.stringify(data), now(), id,
  )
  return getSeries(id)
}
export const deleteSeries = (id: string) => db.prepare('DELETE FROM series WHERE id=?').run(id).changes > 0
const touchSeries = (id: string) => db.prepare('UPDATE series SET updated_at=? WHERE id=?').run(now(), id)

// ---------- assets (characters / locations / props) ----------
export function listAssets(seriesId: string, kind: Asset['kind']): Asset[] {
  return (db.prepare('SELECT * FROM assets WHERE series_id=? AND kind=? ORDER BY sort, created_at').all(seriesId, kind) as Row[]).map(toAsset)
}
export function getAsset(id: string): Asset | null {
  const r = db.prepare('SELECT * FROM assets WHERE id=?').get(id) as Row | undefined
  return r ? toAsset(r) : null
}
export function createAsset(seriesId: string, kind: Asset['kind'], name: string): Asset {
  const id = randomUUID(), t = now()
  const sort = Number((db.prepare('SELECT COALESCE(MAX(sort),0)+1 n FROM assets WHERE series_id=? AND kind=?').get(seriesId, kind) as Row).n)
  db.prepare('INSERT INTO assets (id,series_id,kind,name,sort,created_at,updated_at) VALUES (?,?,?,?,?,?,?)').run(id, seriesId, kind, name, sort, t, t)
  touchSeries(seriesId)
  return getAsset(id)!
}
// set by server/refsync.ts (keeps video prompts numbered like the attached images) and server/history.ts (prompt
// versions); db.ts stays free of that logic. Each module adds its own listeners; they run in the order added.
type Hooks = { afterSceneUpdate?: (id: string, p: Partial<Scene>) => void; afterAssetUpdate?: (id: string, p: { data?: Data }) => void }
const listeners: Hooks[] = []
const hooks: Required<Hooks> = {
  afterSceneUpdate: (id, p) => listeners.forEach((h) => h.afterSceneUpdate?.(id, p)),
  afterAssetUpdate: (id, p) => listeners.forEach((h) => h.afterAssetUpdate?.(id, p)),
}
export const setHooks = (h: Hooks) => void listeners.push(h)

export function updateAsset(id: string, patch: { name?: string; data?: Data; images?: ImageRef[] }): Asset | null {
  const a = getAsset(id)
  if (!a) return null
  db.prepare('UPDATE assets SET name=?, data=?, images=?, updated_at=? WHERE id=?').run(
    patch.name ?? a.name, JSON.stringify(patch.data ? { ...a.data, ...patch.data } : a.data),
    JSON.stringify(patch.images ?? a.images), now(), id,
  )
  touchSeries(a.seriesId)
  hooks.afterAssetUpdate(id, patch)
  return getAsset(id)
}
export function deleteAsset(id: string): boolean {
  const a = getAsset(id)
  if (!a) return false
  db.prepare('DELETE FROM assets WHERE id=?').run(id)
  // drop references from scenes of this series
  const scenes = db.prepare('SELECT s.* FROM scenes s JOIN episodes e ON e.id=s.episode_id WHERE e.series_id=?').all(a.seriesId) as Row[]
  for (const r of scenes.map(toScene)) {
    const p: Partial<Scene> = {}
    if (r.characterIds.includes(id)) p.characterIds = r.characterIds.filter((x) => x !== id)
    if (r.propIds.includes(id)) p.propIds = r.propIds.filter((x) => x !== id)
    if (r.audioIds.includes(id)) p.audioIds = r.audioIds.filter((x) => x !== id)
    if (r.locationId === id) Object.assign(p, { locationId: null, landmarks: [] })
    if (Object.keys(p).length) updateScene(r.id, p)
  }
  touchSeries(a.seriesId)
  return true
}

// ---------- episodes ----------
export function listEpisodes(seriesId: string): Episode[] {
  return (db.prepare('SELECT * FROM episodes WHERE series_id=? ORDER BY number, created_at').all(seriesId) as Row[]).map(toEpisode)
}
export function getEpisode(id: string): Episode | null {
  const r = db.prepare('SELECT * FROM episodes WHERE id=?').get(id) as Row | undefined
  return r ? toEpisode(r) : null
}
export function createEpisode(seriesId: string, title: string): Episode {
  const id = randomUUID(), t = now()
  const number = Number((db.prepare('SELECT COALESCE(MAX(number),0)+1 n FROM episodes WHERE series_id=?').get(seriesId) as Row).n)
  db.prepare('INSERT INTO episodes (id,series_id,number,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id, seriesId, number, title, t, t)
  touchSeries(seriesId)
  return getEpisode(id)!
}
export function updateEpisode(id: string, patch: { title?: string; number?: number; data?: Data }): Episode | null {
  const e = getEpisode(id)
  if (!e) return null
  db.prepare('UPDATE episodes SET title=?, number=?, data=?, updated_at=? WHERE id=?').run(
    patch.title ?? e.title, patch.number ?? e.number, JSON.stringify(patch.data ? { ...e.data, ...patch.data } : e.data), now(), id,
  )
  touchSeries(e.seriesId)
  return getEpisode(id)
}
export function deleteEpisode(id: string): boolean {
  const e = getEpisode(id)
  if (!e) return false
  db.prepare('DELETE FROM episodes WHERE id=?').run(id)
  touchSeries(e.seriesId)
  return true
}

// ---------- scenes ----------
export function listScenes(episodeId: string): Scene[] {
  return (db.prepare('SELECT * FROM scenes WHERE episode_id=? ORDER BY sort, created_at').all(episodeId) as Row[]).map(toScene)
}
export function getScene(id: string): Scene | null {
  const r = db.prepare('SELECT * FROM scenes WHERE id=?').get(id) as Row | undefined
  return r ? toScene(r) : null
}
export function createScene(episodeId: string, title: string): Scene {
  const id = randomUUID(), t = now()
  const sort = Number((db.prepare('SELECT COALESCE(MAX(sort),0)+1 n FROM scenes WHERE episode_id=?').get(episodeId) as Row).n)
  db.prepare('INSERT INTO scenes (id,episode_id,sort,title,created_at,updated_at) VALUES (?,?,?,?,?,?)').run(id, episodeId, sort, title, t, t)
  return getScene(id)!
}
export function updateScene(id: string, p: Partial<Scene>): Scene | null {
  const s = getScene(id)
  if (!s) return null
  const m = { ...s, ...p, data: p.data ? { ...s.data, ...p.data } : s.data }
  m.duration = Math.max(1, Math.floor(Number(m.duration) || 1)) // whole seconds, rounded down
  db.prepare(`UPDATE scenes SET sort=?, title=?, description=?, dialogue=?, duration=?, character_ids=?,
    location_id=?, landmarks=?, prop_ids=?, audio_ids=?, notes=?, data=?, updated_at=? WHERE id=?`).run(
    m.sort, m.title, m.description, m.dialogue, m.duration, JSON.stringify(m.characterIds), m.locationId,
    JSON.stringify(m.landmarks), JSON.stringify(m.propIds), JSON.stringify(m.audioIds), m.notes, JSON.stringify(m.data), now(), id,
  )
  hooks.afterSceneUpdate(id, p)
  return getScene(id)
}
export const deleteScene = (id: string) => db.prepare('DELETE FROM scenes WHERE id=?').run(id).changes > 0
export function reorderScenes(episodeId: string, ids: string[]) {
  const st = db.prepare('UPDATE scenes SET sort=? WHERE id=? AND episode_id=?')
  ids.forEach((id, i) => st.run(i + 1, id, episodeId))
  return listScenes(episodeId)
}

/** Every scene of a series (all episodes). */
export function listSeriesScenes(seriesId: string): Scene[] {
  return (db.prepare('SELECT s.* FROM scenes s JOIN episodes e ON e.id=s.episode_id WHERE e.series_id=?').all(seriesId) as Row[]).map(toScene)
}

// One-time move to the simpler location model (idempotent; writes rows directly, without scene hooks, because the
// images a scene sends stay exactly the same):
// - a location's "this image is a map / a photo" choice is kept per image (data.imageKinds[path]) instead of one flag;
// - a scene no longer has the "overall only" mode: its ticked spots were not sent then, so they are unticked;
// - the sent-images picker no longer keeps its own switch for the location: a switched-off location picture becomes
//   "do not send the overall picture". (A switched-off spot key, landmark:<id>:<name>, is the scene's "ส่งรูป" box and
//   stays as it is — an earlier version of this block unticked those spots on every start.)
{
  const locs = db.prepare(`SELECT * FROM assets WHERE kind='locations'`).all() as Row[]
  for (const a of locs.map(toAsset)) {
    const k = a.data.mainImageKind
    if (k === undefined) continue
    const sheets = (a.data.sheets as ImageRef[] | undefined) ?? []
    const picked = a.data.activeSheet as string | undefined
    const main =
      (picked && (sheets.some((v) => v.path === picked) || a.images.some((v) => v.path === picked)) && picked) ||
      sheets[sheets.length - 1]?.path ||
      a.images[0]?.path
    const { mainImageKind: _old, ...rest } = a.data
    const imageKinds = { ...((rest.imageKinds as Record<string, string> | undefined) ?? {}) }
    if (main && (k === 'layout' || k === 'photo') && !imageKinds[main]) imageKinds[main] = k
    db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify({ ...rest, imageKinds }), a.id)
  }
  const scenes = db.prepare('SELECT * FROM scenes WHERE location_id IS NOT NULL').all() as Row[]
  for (const s of scenes.map(toScene)) {
    let landmarks = s.landmarks
    const data = { ...s.data }
    let changed = false
    if (data.locationImageMode === 'main') {
      data.locationImageMode = 'both'
      landmarks = []
      changed = true
    }
    const off = Array.isArray(data.refOff) ? (data.refOff as string[]) : []
    const locOff = off.filter((k) => /^location:[^:]+$/.test(k))
    if (locOff.length) {
      if (locOff.includes(`location:${s.locationId}`)) data.locationImageMode = 'landmark'
      data.refOff = off.filter((k) => !locOff.includes(k))
      changed = true
    }
    if (changed) db.prepare('UPDATE scenes SET landmarks=?, data=? WHERE id=?').run(JSON.stringify(landmarks), JSON.stringify(data), s.id)
  }
}

// One-time move to the location layers (look / isometric / plan; idempotent: marked by data.layersV on the location
// and data.locSend on the scene). Written directly, without hooks, because every scene keeps sending the same picture:
// - every picture of a location gets its layer written down (data.imageKinds), using the same rule the app used;
// - the picture that stood for the location becomes the pick of its layer (data.locPicks), its prompt the prompt of that kind;
// - a scene sends that same layer (data.locSend), or nothing if it sent no overall picture; when that layer is the
//   isometric one, its remembered image list and its canvas location boxes are relabelled to it, so no prompt is rewritten.
{
  const legacyMain = (a: Asset) => {
    const sheets = (a.data.sheets as ImageRef[] | undefined) ?? []
    const picked = a.data.activeSheet as string | undefined
    if (picked && (sheets.some((v) => v.path === picked) || a.images.some((v) => v.path === picked))) return picked
    return sheets[sheets.length - 1]?.path ?? a.images[0]?.path ?? null
  }
  const kindOf = (a: Asset, path: string): string => {
    const chosen = (a.data.imageKinds as Record<string, string> | undefined)?.[path]
    if (chosen === 'photo' || chosen === 'layout' || chosen === 'plan') return chosen
    const made = ((a.data.sheets as (ImageRef & { locKind?: string })[] | undefined) ?? []).find((v) => v.path === path)?.locKind
    if (made === 'photo' || made === 'layout') return made
    return a.images.some((i) => i.path === path) ? 'photo' : 'layout'
  }
  const mainLayer = new Map<string, 'look' | 'iso' | null>()
  for (const a of (db.prepare(`SELECT * FROM assets WHERE kind='locations'`).all() as Row[]).map(toAsset)) {
    const main = legacyMain(a)
    const layer = main ? (kindOf(a, main) === 'layout' ? 'iso' : 'look') : null
    mainLayer.set(a.id, layer)
    if (a.data.layersV === 1) continue
    const imageKinds: Record<string, string> = { ...((a.data.imageKinds as Record<string, string> | undefined) ?? {}) }
    for (const p of [...a.images.map((i) => i.path), ...((a.data.sheets as ImageRef[] | undefined) ?? []).map((v) => v.path)]) imageKinds[p] = kindOf(a, p)
    const locPicks = { ...((a.data.locPicks as Record<string, string> | undefined) ?? {}) }
    if (main && layer && !locPicks[layer]) locPicks[layer] = main
    const sheetPrompts = { ...((a.data.sheetPrompts as Record<string, string> | undefined) ?? {}) }
    const legacyPrompt = typeof a.data.sheetPrompt === 'string' ? a.data.sheetPrompt : ''
    if (legacyPrompt.trim()) {
      const pk = a.data.sheetPromptKind === 'photo' || a.data.sheetPromptKind === 'layout' ? a.data.sheetPromptKind : /isometric|cutaway|diorama/i.test(legacyPrompt) ? 'layout' : 'photo'
      if (sheetPrompts[pk] === undefined) sheetPrompts[pk] = legacyPrompt
    }
    const data = { ...a.data, imageKinds, locPicks, sheetPrompts, sheetKind: layer === 'iso' ? 'layout' : 'photo', layersV: 1 }
    db.prepare('UPDATE assets SET data=? WHERE id=?').run(JSON.stringify(data), a.id)
  }
  for (const sc of (db.prepare('SELECT * FROM scenes WHERE location_id IS NOT NULL').all() as Row[]).map(toScene)) {
    if (sc.data.locSend && typeof sc.data.locSend === 'object') continue
    const layer = mainLayer.get(sc.locationId!) ?? null
    const sendsMain = sc.data.locationImageMode !== 'landmark'
    const data: Data = { ...sc.data, locSend: { look: sendsMain && layer === 'look', iso: sendsMain && layer === 'iso', plan: false } }
    if (sendsMain && layer === 'iso') {
      const key = `location:${sc.locationId}`
      if (Array.isArray(data.videoRefs)) data.videoRefs = (data.videoRefs as { key: string }[]).map((r) => (r.key === key ? { ...r, key: `${key}:iso`, layer: 'iso' } : r))
      const cv = data.canvas as { nodes?: { data?: { source?: Record<string, unknown> } }[] } | undefined
      if (cv && Array.isArray(cv.nodes)) {
        data.canvas = {
          ...cv,
          nodes: cv.nodes.map((n) => {
            const src = n.data?.source
            return src && src.kind === 'asset' && src.assetKind === 'locations' && src.assetId === sc.locationId && !src.landmark && !src.viz3dPath && !src.layer
              ? { ...n, data: { ...n.data, source: { ...src, layer: 'iso' } } }
              : n
          }),
        }
      }
    }
    db.prepare('UPDATE scenes SET data=? WHERE id=?').run(JSON.stringify(data), sc.id)
  }
}

/** Write a scene's spot list and data without the after-update hooks (for renames that change no image). */
export function writeSceneSpotsRaw(id: string, landmarks: string[], data: Data) {
  db.prepare('UPDATE scenes SET landmarks=?, data=?, updated_at=? WHERE id=?').run(JSON.stringify(landmarks), JSON.stringify(data), now(), id)
}
