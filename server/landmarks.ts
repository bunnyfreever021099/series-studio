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
