// Back up a whole series as one .zip and import it again (on this or another computer).
//   series-studio.json  database rows of the series: series, characters/locations/props, episodes, scenes, image &
//                       video generations (costs, prompts) and prompt versions
//   files/...           every file of the series under data/ (images, sheets, storyboards, takes), at its data path
// Not included: the AI chat (messages, attached files), the generation queue, Google Flow jobs, and — unless asked —
// the episode MP4 exports (large, can be made again). Keys and settings are never in a backup.
// Import always makes a NEW series: every id is replaced, so importing twice or next to the original is safe.
import { existsSync, mkdirSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { ZipReader, ZipWriter } from './zip.ts'

const FORMAT = 'series-studio-series'
const VERSION = 1
type Row = Record<string, unknown>

const tmpDir = () => {
  const d = join(D.DATA_DIR, 'tmp')
  mkdirSync(d, { recursive: true })
  return d
}

function walk(dir: string, skip: Set<string>, out: string[] = []) {
  if (!existsSync(dir)) return out
  for (const n of readdirSync(dir)) {
    const p = join(dir, n)
    if (statSync(p).isDirectory()) {
      if (!skip.has(n)) walk(p, skip, out)
    } else out.push(p)
  }
  return out
}

/** Files that go into a backup of this series (relative to data/). */
export function backupFiles(seriesId: string, withExports: boolean) {
  const root = join(D.DATA_DIR, 'series', seriesId)
  const skip = new Set(['chat', ...(withExports ? [] : ['exports'])])
  return walk(root, skip).map((abs) => ({ abs, rel: relative(D.DATA_DIR, abs).split(sep).join('/'), size: statSync(abs).size }))
}

export function backupInfo(seriesId: string) {
  if (!D.getSeries(seriesId)) throw new Error('ไม่พบเรื่อง')
  const sum = (l: { size: number }[]) => l.reduce((s, f) => s + f.size, 0)
  const without = backupFiles(seriesId, false)
  const all = backupFiles(seriesId, true)
  return { files: without.length, bytes: sum(without), exportsBytes: sum(all) - sum(without) }
}

/** Write the backup zip to a temporary file; the caller sends it and deletes it. */
export function buildBackup(seriesId: string, withExports: boolean): { path: string; name: string } {
  const s = D.db.prepare('SELECT * FROM series WHERE id=?').get(seriesId) as Row | undefined
  if (!s) throw new Error('ไม่พบเรื่อง')
  const episodes = D.db.prepare('SELECT * FROM episodes WHERE series_id=?').all(seriesId) as Row[]
  const epIds = episodes.map((e) => String(e.id))
  const scenes = epIds.length ? (D.db.prepare(`SELECT * FROM scenes WHERE episode_id IN (${epIds.map(() => '?').join(',')})`).all(...epIds) as Row[]) : []
  const scIds = scenes.map((x) => String(x.id))
  const manifest = {
    format: FORMAT,
    version: VERSION,
    exportedAt: new Date().toISOString(),
    series: s,
    assets: D.db.prepare('SELECT * FROM assets WHERE series_id=?').all(seriesId) as Row[],
    episodes,
    scenes,
    generations: D.db.prepare('SELECT * FROM generations WHERE series_id=?').all(seriesId) as Row[],
    promptVersions: scIds.length ? (D.db.prepare(`SELECT * FROM prompt_versions WHERE scene_id IN (${scIds.map(() => '?').join(',')})`).all(...scIds) as Row[]) : [],
  }
  const safe = String(s.title).replace(/[\\/:*?"<>|\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 60) || 'series'
  const name = `${safe}-${new Date().toISOString().slice(0, 10)}.zip`
  const path = join(tmpDir(), `${randomUUID()}.zip`)
  const zip = new ZipWriter(path)
  try {
    zip.add('series-studio.json', Buffer.from(JSON.stringify(manifest, null, 1)))
    for (const f of backupFiles(seriesId, withExports)) zip.add(`files/${f.rel}`, readFileSync(f.abs), statSync(f.abs).mtime)
    zip.close()
  } catch (e) {
    try { zip.close() } catch { /* already failed */ }
    rmSync(path, { force: true })
    throw e
  }
  return { path, name }
}

const UUID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi

/** Import a backup zip (already saved to `zipPath`) as a new series. Returns the new series id. */
export function importBackup(zipPath: string): { id: string; title: string; files: number } {
  const zip = new ZipReader(zipPath)
  const written: string[] = []
  let newSid = ''
  try {
    const me = zip.entries.find((e) => e.name === 'series-studio.json')
    if (!me) throw new Error('ไม่ใช่ไฟล์แบ็กอัปของ Series Studio (ไม่มี series-studio.json)')
    const raw = zip.read(me).toString('utf8')
    const m0 = JSON.parse(raw) as { format?: string; version?: number; series?: Row }
    if (m0.format !== FORMAT || !m0.series) throw new Error('ไม่ใช่ไฟล์แบ็กอัปของ Series Studio')
    if ((m0.version ?? 0) > VERSION) throw new Error('ไฟล์นี้มาจาก Series Studio รุ่นใหม่กว่า — อัปเดตแอปก่อน')

    // every id of the series, its items, episodes, scenes, generations and prompt versions gets a new one
    const ids = new Map<string, string>()
    const idOf = (old: unknown) => {
      const k = String(old).toLowerCase()
      if (!ids.has(k)) ids.set(k, randomUUID())
      return ids.get(k)!
    }
    const m1 = JSON.parse(raw) as { series: Row; assets: Row[]; episodes: Row[]; scenes: Row[]; generations?: Row[]; promptVersions?: Row[] }
    for (const r of [m1.series, ...m1.assets, ...m1.episodes, ...m1.scenes, ...(m1.generations ?? []), ...(m1.promptVersions ?? [])]) idOf(r.id)
    const swap = (s: string) => s.replace(UUID, (u) => ids.get(u.toLowerCase()) ?? u)
    const m = JSON.parse(swap(raw)) as typeof m1
    newSid = String(m.series.id)

    // files: only under series/<new id>/, no path tricks
    const root = resolve(D.DATA_DIR, 'series', newSid)
    if (existsSync(root)) throw new Error('มีโฟลเดอร์ของเรื่องนี้อยู่แล้ว')
    let files = 0
    for (const e of zip.entries) {
      if (!e.name.startsWith('files/') || e.name.endsWith('/')) continue
      const rel = swap(e.name.slice('files/'.length))
      const abs = resolve(D.DATA_DIR, rel)
      if (!abs.startsWith(root + sep)) throw new Error(`ไฟล์ในแบ็กอัปอยู่นอกโฟลเดอร์ของเรื่อง: ${e.name}`)
      mkdirSync(dirname(abs), { recursive: true })
      writeFileSync(abs, zip.read(e))
      written.push(abs)
      files++
    }

    // database rows, all or nothing
    const titles = new Set((D.db.prepare('SELECT title FROM series').all() as Row[]).map((r) => String(r.title)))
    let title = String(m.series.title)
    if (titles.has(title)) {
      let n = 1
      while (titles.has(`${title} (นำเข้า${n > 1 ? ` ${n}` : ''})`)) n++
      title = `${title} (นำเข้า${n > 1 ? ` ${n}` : ''})`
    }
    const insert = (table: string, row: Row) => {
      const cols = Object.keys(row)
      D.db.prepare(`INSERT INTO ${table} (${cols.join(',')}) VALUES (${cols.map(() => '?').join(',')})`).run(
        ...cols.map((c) => (row[c] === undefined ? null : (row[c] as string | number | null))),
      )
    }
    const now = new Date().toISOString()
    D.db.exec('BEGIN')
    try {
      insert('series', { ...m.series, title, updated_at: now })
      for (const r of m.assets) insert('assets', r)
      for (const r of m.episodes) insert('episodes', r)
      for (const r of m.scenes) insert('scenes', r)
      for (const r of m.generations ?? []) insert('generations', { ...r, status: r.status === 'running' ? 'error' : r.status })
      for (const r of m.promptVersions ?? []) insert('prompt_versions', r)
      D.db.exec('COMMIT')
    } catch (e) {
      D.db.exec('ROLLBACK')
      throw new Error(`ใส่ข้อมูลไม่สำเร็จ: ${(e as Error).message}`)
    }
    return { id: newSid, title, files }
  } catch (e) {
    for (const f of written) rmSync(f, { force: true })
    if (newSid) rmSync(resolve(D.DATA_DIR, 'series', newSid), { recursive: true, force: true })
    throw e
  } finally {
    zip.close()
  }
}

export const tempZip = () => join(tmpDir(), `${randomUUID()}.zip`)
