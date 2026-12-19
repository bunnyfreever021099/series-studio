// Pictures of a location's landmarks (one spot inside the place, e.g. "the window sofa").
// Stored on the location asset as data.landmarkViews[<landmark name>] = { images, versions, active, prompt }:
// uploads and generated pictures, the picked main image, and the prompt used to generate one.
// Image generation targets a landmark as targetKind 'landmark' with targetId "<assetId>~<landmark name>".
import { existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import * as D from './db.ts'
import { landmarkViews, type LandmarkView } from '../shared/mainImage.ts'

export const landmarkTarget = (assetId: string, name: string) => `${assetId}~${name}`

export function parseLandmarkTarget(id: string) {
  const i = id.indexOf('~')
  if (i < 1) throw new Error('ไม่พบ landmark')
  const assetId = id.slice(0, i)
  const name = id.slice(i + 1)
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'locations') throw new Error('ไม่พบสถานที่')
  if (!name.trim()) throw new Error('ไม่พบ landmark')
  return { asset: a, name }
}

/** Read-modify-write one landmark's view on the latest copy of the location. */
export function updateView(assetId: string, name: string, change: (v: LandmarkView) => LandmarkView | null) {
  const a = D.getAsset(assetId)
  if (!a) throw new Error('ไม่พบสถานที่')
  const all = { ...landmarkViews(a) }
  const next = change({ ...(all[name] ?? {}) })
  if (next) all[name] = next
  else delete all[name]
  return D.updateAsset(assetId, { data: { landmarkViews: all } })!
}

const removeFile = (path: string) => {
  const abs = resolve(D.DATA_DIR, path)
  if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
}

/** Delete one picture (upload or generated). If it was the pick, the pick falls back to the default. */
export function deletePicture(assetId: string, name: string, path: string) {
  return updateView(assetId, name, (v) => {
    const inUp = (v.images ?? []).some((x) => x.path === path)
    const inGen = (v.versions ?? []).some((x) => x.path === path)
    if (!inUp && !inGen) throw new Error('ไม่พบภาพนี้')
    removeFile(path)
    v.images = (v.images ?? []).filter((x) => x.path !== path)
    v.versions = (v.versions ?? []).filter((x) => x.path !== path)
    if (v.active === path) delete v.active
    return v
  })
}

export function setPicked(assetId: string, name: string, path: string) {
  return updateView(assetId, name, (v) => {
    if (![...(v.images ?? []), ...(v.versions ?? [])].some((x) => x.path === path)) throw new Error('ไม่พบภาพนี้')
    v.active = path
    return v
  })
}

/** Move a landmark's pictures to another name (after the landmark was renamed). Fails if the new name has pictures. */
export function moveView(assetId: string, from: string, to: string) {
  const a = D.getAsset(assetId)
  if (!a) throw new Error('ไม่พบสถานที่')
  const all = { ...landmarkViews(a) }
  if (!all[from]) throw new Error('ไม่พบภาพของ landmark นี้')
  const target = all[to]
  if (target && ((target.images ?? []).length || (target.versions ?? []).length)) throw new Error(`"${to}" มีภาพอยู่แล้ว`)
  all[to] = { ...all[from], prompt: all[from].prompt ?? target?.prompt }
  delete all[from]
  return D.updateAsset(assetId, { data: { landmarkViews: all } })!
}

/** Delete every picture of one landmark (e.g. one that was removed from the list). */
export function dropView(assetId: string, name: string) {
  const a = D.getAsset(assetId)
  const v = a ? landmarkViews(a)[name] : undefined
  for (const x of [...(v?.images ?? []), ...(v?.versions ?? [])]) removeFile(x.path)
  return updateView(assetId, name, () => null)
}

const relabel = <T extends { landmark?: string }>(list: unknown, from: string, to: string | null): T[] | undefined =>
  Array.isArray(list)
    ? (list as T[]).map((x) => {
        if (x?.landmark !== from) return x
        if (to) return { ...x, landmark: to }
        const { landmark: _gone, ...rest } = x
        return rest as T
      })
    : undefined

/**
 * Rename one spot everywhere it is used: the location's list, its pictures and prompt, the 3D scene and album
 * labels, and every scene of the series that ticked it (through updateScene, so their prompts stay numbered right).
 */
export function renameSpot(assetId: string, from: string, to: string) {
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'locations') throw new Error('ไม่พบสถานที่')
  const clean = to.trim()
  if (!clean) throw new Error('ชื่อจุดว่างไม่ได้')
  if (clean.includes('~')) throw new Error('ชื่อจุดใช้เครื่องหมาย ~ ไม่ได้')
  const list = ((a.data.landmarks as string[] | undefined) ?? []).map((x) => x.trim()).filter(Boolean)
  if (!list.includes(from)) throw new Error('ไม่พบจุดนี้')
  if (clean === from) return a
  if (list.includes(clean)) throw new Error(`มีจุดชื่อ "${clean}" อยู่แล้ว`)
  const views = { ...landmarkViews(a) }
  if (views[clean]) throw new Error(`มีภาพของ "${clean}" ค้างอยู่ — ลบหรือย้ายภาพนั้นก่อน`)
  if (views[from]) {
    views[clean] = views[from]
    delete views[from]
  }
  const s3d = a.data.scene3d as { objects?: unknown; cameras?: unknown } | undefined
  const data: Record<string, unknown> = {
    landmarks: list.map((x) => (x === from ? clean : x)),
    landmarkViews: views,
  }
  if (s3d) data.scene3d = { ...s3d, ...(Array.isArray(s3d.objects) ? { objects: relabel(s3d.objects, from, clean) } : {}), ...(Array.isArray(s3d.cameras) ? { cameras: relabel(s3d.cameras, from, clean) } : {}) }
  if (Array.isArray(a.data.viz3dAlbum)) data.viz3dAlbum = relabel(a.data.viz3dAlbum, from, clean)
  // A rename changes no picture: rename the spot in the scenes and in their remembered sent-image list first, without
  // hooks, so the prompt auto-renumbering (refsync) sees the same images before and after and leaves prompts alone.
  // Canvas image nodes that point at the spot, and the app's own quoted mention of it in prompts ("<name>"), follow too.
  const oldKey = `landmark:${assetId}:${from}`
  const quoted = JSON.stringify(from)
  for (const sc of D.listSeriesScenes(a.seriesId)) {
    const ticks = sc.locationId === assetId && sc.landmarks.includes(from)
    const canvas = sc.data.canvas === undefined ? undefined : relabelSource(sc.data.canvas, assetId, from, clean)
    const canvasChanged = canvas !== undefined && JSON.stringify(canvas) !== JSON.stringify(sc.data.canvas)
    const quotes = sc.locationId === assetId && ['videoPrompt', 'storyboardPrompt', 'firstFramePrompt', 'lastFramePrompt'].some((f) => typeof sc.data[f] === 'string' && (sc.data[f] as string).includes(quoted))
    const offList = Array.isArray(sc.data.refOff) ? (sc.data.refOff as string[]) : []
    const picOff = offList.includes(oldKey) // the scene's "send picture" box for this spot is off
    if (!ticks && !canvasChanged && !quotes && !picOff) continue
    const data: Record<string, unknown> = { ...sc.data }
    if (picOff) data.refOff = offList.map((k) => (k === oldKey ? `landmark:${assetId}:${clean}` : k))
    if (canvasChanged) data.canvas = canvas
    if (ticks) {
      const snap = Array.isArray(sc.data.videoRefs) ? (sc.data.videoRefs as { key: string; name: string }[]) : null
      if (snap) data.videoRefs = snap.map((r) => (r.key === oldKey ? { ...r, key: `landmark:${assetId}:${clean}`, name: clean } : r))
    }
    if (quotes) {
      for (const f of ['videoPrompt', 'storyboardPrompt', 'firstFramePrompt', 'lastFramePrompt']) {
        if (typeof data[f] === 'string') data[f] = (data[f] as string).split(quoted).join(JSON.stringify(clean))
      }
    }
    D.writeSceneSpotsRaw(sc.id, ticks ? sc.landmarks.map((x) => (x === from ? clean : x)) : sc.landmarks, data)
  }
  return D.updateAsset(assetId, { data })!
}

/** Remove one spot: from the list, its pictures (files deleted), 3D labels, and every scene that ticked it. */
export function deleteSpot(assetId: string, name: string) {
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'locations') throw new Error('ไม่พบสถานที่')
  const key = `landmark:${assetId}:${name}`
  for (const sc of D.listSeriesScenes(a.seriesId)) {
    const off = Array.isArray(sc.data.refOff) ? (sc.data.refOff as string[]) : []
    const ticks = sc.locationId === assetId && sc.landmarks.includes(name)
    if (!ticks && !off.includes(key)) continue
    D.updateScene(sc.id, {
      ...(ticks ? { landmarks: sc.landmarks.filter((x) => x !== name) } : {}),
      ...(off.includes(key) ? { data: { refOff: off.filter((k) => k !== key) } } : {}),
    })
  }
  if (landmarkViews(a)[name]) dropView(assetId, name)
  const fresh = D.getAsset(assetId)!
  const s3d = fresh.data.scene3d as { objects?: unknown; cameras?: unknown } | undefined
  const data: Record<string, unknown> = {
    landmarks: ((fresh.data.landmarks as string[] | undefined) ?? []).filter((x) => x.trim() && x !== name),
  }
  if (s3d) data.scene3d = { ...s3d, ...(Array.isArray(s3d.objects) ? { objects: relabel(s3d.objects, name, null) } : {}), ...(Array.isArray(s3d.cameras) ? { cameras: relabel(s3d.cameras, name, null) } : {}) }
  if (Array.isArray(fresh.data.viz3dAlbum)) data.viz3dAlbum = relabel(fresh.data.viz3dAlbum, name, null)
  return D.updateAsset(assetId, { data })!
}

/** Deep copy of a scene canvas with every image source of this location's spot `from` pointing at `to`. */
function relabelSource(v: unknown, assetId: string, from: string, to: string): unknown {
  if (Array.isArray(v)) return v.map((x) => relabelSource(x, assetId, from, to))
  if (!v || typeof v !== 'object') return v
  const o = v as Record<string, unknown>
  const out: Record<string, unknown> = {}
  for (const [k, x] of Object.entries(o)) out[k] = relabelSource(x, assetId, from, to)
  if (o.assetId === assetId && o.landmark === from) out.landmark = to
  return out
}
