// Outfits of a character (one person, several costumes — e.g. work clothes and pyjamas).
// Stored on the character as data.outfits[] = { id, name, description, images, versions, active, prompt } (see
// shared/mainImage.ts); a scene picks one per character in scene.data.outfits[<character id>] = <outfit id>.
// Image generation targets an outfit as targetKind 'outfit' with targetId "<assetId>~<outfitId>".
import { existsSync, rmSync } from 'node:fs'
import { resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { outfitList, type Outfit } from '../shared/mainImage.ts'

export const outfitTarget = (assetId: string, outfitId: string) => `${assetId}~${outfitId}`

export function parseOutfitTarget(id: string) {
  const i = id.indexOf('~')
  if (i < 1) throw new Error('ไม่พบชุด')
  const a = D.getAsset(id.slice(0, i))
  if (!a || a.kind !== 'characters') throw new Error('ไม่พบตัวละคร')
  const outfit = outfitList(a).find((o) => o.id === id.slice(i + 1))
  if (!outfit) throw new Error('ไม่พบชุดนี้ (อาจถูกลบไปแล้ว)')
  return { asset: a, outfit }
}

const character = (assetId: string) => {
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'characters') throw new Error('ไม่พบตัวละคร')
  return a
}
const cleanName = (name: unknown) => {
  const n = String(name ?? '').trim()
  if (!n) throw new Error('ใส่ชื่อชุดก่อน')
  if (n.length > 80) throw new Error('ชื่อชุดยาวเกิน 80 ตัวอักษร')
  return n
}

/** Read-modify-write one outfit on the latest copy of the character. */
export function updateOutfit(assetId: string, outfitId: string, change: (o: Outfit) => Outfit) {
  const a = character(assetId)
  const list = outfitList(a)
  const i = list.findIndex((o) => o.id === outfitId)
  if (i < 0) throw new Error('ไม่พบชุดนี้')
  const next = list.slice()
  next[i] = change({ ...list[i] })
  return D.updateAsset(assetId, { data: { outfits: next } })!
}

export function createOutfit(assetId: string, p: { name: string; description?: string }) {
  const a = character(assetId)
  const name = cleanName(p.name)
  if (outfitList(a).some((o) => o.name === name)) throw new Error(`มีชุด "${name}" อยู่แล้ว`)
  const o: Outfit = { id: randomUUID().slice(0, 8), name, description: String(p.description ?? '').slice(0, 4000) }
  return D.updateAsset(assetId, { data: { outfits: [...outfitList(a), o] } })!
}

export function editOutfit(assetId: string, outfitId: string, p: { name?: string; description?: string; prompt?: string }) {
  const a = character(assetId)
  if (p.name !== undefined) {
    const n = cleanName(p.name)
    if (outfitList(a).some((o) => o.name === n && o.id !== outfitId)) throw new Error(`มีชุด "${n}" อยู่แล้ว`)
  }
  if (p.prompt !== undefined && p.prompt.length > 20_000) throw new Error('prompt ยาวเกินไป')
  return updateOutfit(assetId, outfitId, (o) => ({
    ...o,
    ...(p.name !== undefined ? { name: cleanName(p.name) } : {}),
    ...(p.description !== undefined ? { description: String(p.description).slice(0, 4000) } : {}),
    ...(p.prompt !== undefined ? { prompt: p.prompt } : {}),
  }))
}

const removeFile = (path: string) => {
  const abs = resolve(D.DATA_DIR, path)
  if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
}

/** Scenes that put this character in this outfit. */
export function scenesUsing(assetId: string, outfitId: string) {
  const a = character(assetId)
  const rows = D.db.prepare(
    `SELECT s.id FROM scenes s JOIN episodes e ON e.id=s.episode_id WHERE e.series_id=? AND json_extract(s.data, '$.outfits."' || ? || '"')=?`,
  ).all(a.seriesId, assetId, outfitId) as { id: string }[]
  return rows.map((r) => D.getScene(r.id)!).filter(Boolean)
}

/** Delete an outfit and its pictures; scenes that used it go back to the main outfit. */
export function deleteOutfit(assetId: string, outfitId: string) {
  const a = character(assetId)
  const o = outfitList(a).find((x) => x.id === outfitId)
  if (!o) throw new Error('ไม่พบชุดนี้')
  for (const sc of scenesUsing(assetId, outfitId)) {
    const map = { ...((sc.data.outfits as Record<string, string> | undefined) ?? {}) }
    delete map[assetId]
    D.updateScene(sc.id, { data: { outfits: map } })
  }
  for (const x of [...(o.images ?? []), ...(o.versions ?? [])]) removeFile(x.path)
  return D.updateAsset(assetId, { data: { outfits: outfitList(a).filter((x) => x.id !== outfitId) } })!
}

/** Delete one picture (upload or generated). If it was the pick, the pick falls back to the default. */
export function deletePicture(assetId: string, outfitId: string, path: string) {
  return updateOutfit(assetId, outfitId, (o) => {
    if (![...(o.images ?? []), ...(o.versions ?? [])].some((x) => x.path === path)) throw new Error('ไม่พบภาพนี้')
    removeFile(path)
    o.images = (o.images ?? []).filter((x) => x.path !== path)
    o.versions = (o.versions ?? []).filter((x) => x.path !== path)
    if (o.active === path) delete o.active
    return o
  })
}

export function setPicked(assetId: string, outfitId: string, path: string) {
  return updateOutfit(assetId, outfitId, (o) => {
    if (![...(o.images ?? []), ...(o.versions ?? [])].some((x) => x.path === path)) throw new Error('ไม่พบภาพนี้')
    o.active = path
    return o
  })
}

/** Put a character in an outfit for one scene ('' / null = main outfit). */
export function setSceneOutfit(sceneId: string, assetId: string, outfitId: string | null) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const a = character(assetId)
  if (outfitId && !outfitList(a).some((o) => o.id === outfitId)) throw new Error('ไม่พบชุดนี้')
  const map = { ...((sc.data.outfits as Record<string, string> | undefined) ?? {}) }
  if (outfitId) map[assetId] = outfitId
  else delete map[assetId]
  return D.updateScene(sceneId, { data: { outfits: map } })!
}
