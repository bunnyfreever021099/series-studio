import { Hono } from 'hono'
import { serve } from '@hono/node-server'
import { serveStatic } from '@hono/node-server/serve-static'
import { mkdirSync, writeFileSync, rmSync, existsSync, copyFileSync } from 'node:fs'
import { basename, dirname, join, extname, relative, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { ASSET_KINDS, type AssetKind } from '../shared/fields.ts'
import type { AudioRef, ImageRef } from '../shared/types.ts'
import { getSettings, updateSettings, IMAGE_MODELS, VIDEO_MODELS, IMAGE_PROVIDERS, VIDEO_PROVIDERS } from './settings.ts'
import { secrets, mask } from './secrets.ts'
import * as OR from './openrouter.ts'
import * as WS from './wavespeed.ts'
import * as AUD from './audios.ts'
import * as AI from './ai.ts'
import * as K from './knowledge.ts'
import * as P from './prompts.ts'
import * as PP from './promptPart.ts'
import * as IMG from './images.ts'
import * as LM from './landmarks.ts'
import * as VIZ from './viz3d.ts'
import type { Viz3dShot } from '../shared/viz3d.ts'
import { parseSceneCanvas, type CanvasImageOverride, type CanvasVideoOverride } from '../shared/canvas.ts'
import * as OF from './outfits.ts'
import * as BK from './backup.ts'
import { createReadStream, createWriteStream, statSync } from 'node:fs'
import { Readable } from 'node:stream'
import { pipeline } from 'node:stream/promises'
import * as ATT from './attachments.ts'
import * as Q from './queue.ts'
import * as AQ from './assetQueue.ts'
import * as EXP from './export.ts'
import * as REV from './review.ts'
import * as CONT from './continuity.ts'
import * as BUD from './budget.ts'
import './refsync.ts' // keeps video prompt @img numbers in step with the attached images
import * as HIST from './history.ts'
import * as NOTE from './notify.ts' // prompt versions (after refsync: its renumbering is recorded too)
import type { LandmarkView, Outfit } from '../shared/mainImage.ts'
import * as VID from './videos.ts'
import * as AG from './agent.ts'
import { thumb } from './thumbs.ts'
import { handleMcp } from './mcp.ts'
import * as ACP from './acp.ts'
import * as FLOW from './flow.ts'
import { streamSSE } from 'hono/streaming'

const app = new Hono()
const PORT = Number(process.env.SERIES_STUDIO_API_PORT ?? 5181)

const isKind = (k: string): k is AssetKind => (ASSET_KINDS as string[]).includes(k)
const notFound = { error: 'ไม่พบข้อมูล' }
const tooLong = (v?: string) => (v?.trim().length ?? 0) > 200
const IMG_EXT = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const IMG_MIME: Record<string, string> = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/webp': '.webp', 'image/gif': '.gif' }

app.onError((err, c) => {
  console.error(err)
  return c.json({ error: err.message }, 500)
})

// ---------- series ----------
app.get('/api/series', (c) => c.json(D.listSeries()))
app.post('/api/series', async (c) => {
  const { title } = await c.req.json<{ title?: string }>()
  if (!title?.trim()) return c.json({ error: 'ต้องใส่ชื่อเรื่อง' }, 400)
  if (tooLong(title)) return c.json({ error: 'ชื่อยาวเกิน 200 ตัวอักษร' }, 400)
  return c.json(D.createSeries(title.trim()), 201)
})
app.get('/api/series/:id', (c) => {
  const s = D.getSeries(c.req.param('id'))
  return s ? c.json(s) : c.json(notFound, 404)
})
app.patch('/api/series/:id', async (c) => {
  const s = D.updateSeries(c.req.param('id'), await c.req.json())
  return s ? c.json(s) : c.json(notFound, 404)
})
app.delete('/api/series/:id', (c) => {
  const id = c.req.param('id')
  const ok = D.deleteSeries(id)
  if (ok) rmSync(join(D.DATA_DIR, 'series', id), { recursive: true, force: true })
  return ok ? c.json({ ok }) : c.json(notFound, 404)
})

const removeOldCover = (seriesId: string, oldCover: string | null, keepAbs?: string) => {
  if (!oldCover) return
  const seriesRoot = resolve(D.DATA_DIR, 'series', seriesId)
  const old = resolve(D.DATA_DIR, oldCover)
  if (old === keepAbs) return
  if (dirname(old) === seriesRoot && basename(old).startsWith('cover_') && existsSync(old)) rmSync(old, { force: true })
}

// Display-only cover image for a series (Home card & Details page only; never sent to AI)
app.post('/api/series/:id/cover', async (c) => {
  const s = D.getSeries(c.req.param('id'))
  if (!s) return c.json(notFound, 404)
  const form = await c.req.formData()
  const raw = form.get('file') ?? form.getAll('files')[0]
  if (!(raw instanceof File)) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const ext = extname(raw.name).toLowerCase() || IMG_MIME[raw.type] || ''
  if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${raw.name || '(ไม่มีชื่อ)'} ไม่ใช่รูปภาพ` }, 400)
  if (raw.size > 25 * 1024 * 1024) return c.json({ error: `ไฟล์ ${raw.name || 'รูปปก'} ใหญ่เกิน 25 MB` }, 400)
  const dir = join(D.DATA_DIR, 'series', s.id)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `cover_${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
  writeFileSync(file, Buffer.from(await raw.arrayBuffer()))
  const rel = relative(D.DATA_DIR, file).split(sep).join('/')
  const updated = D.updateSeries(s.id, { cover: rel })
  removeOldCover(s.id, s.cover, resolve(file))
  return c.json(updated)
})

app.delete('/api/series/:id/cover', (c) => {
  const s = D.getSeries(c.req.param('id'))
  if (!s) return c.json(notFound, 404)
  const updated = D.updateSeries(s.id, { cover: null })
  removeOldCover(s.id, s.cover)
  return c.json(updated)
})

// ---------- backup / move a series as one .zip (see backup.ts) ----------
app.get('/api/series/:sid/backup/info', (c) => {
  try { return c.json(BK.backupInfo(c.req.param('sid'))) } catch (e) { return c.json({ error: (e as Error).message }, 404) }
})
app.get('/api/series/:sid/backup', (c) => {
  let zip: { path: string; name: string }
  try { zip = BK.buildBackup(c.req.param('sid'), c.req.query('exports') === '1') } catch (e) { return c.json({ error: (e as Error).message }, 400) }
  const stream = createReadStream(zip.path)
  stream.on('close', () => rmSync(zip.path, { force: true })) // the zip is only a temporary file
  return new Response(Readable.toWeb(stream) as ReadableStream, {
    headers: {
      'Content-Type': 'application/zip',
      'Content-Length': String(statSync(zip.path).size),
      'Content-Disposition': `attachment; filename="series-backup.zip"; filename*=UTF-8''${encodeURIComponent(zip.name)}`,
    },
  })
})
// body = the .zip file itself (streamed to a temporary file, then imported as a NEW series)
app.post('/api/series/import', async (c) => {
  const body = c.req.raw.body
  if (!body) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const tmp = BK.tempZip()
  try {
    await pipeline(Readable.fromWeb(body as never), createWriteStream(tmp))
    return c.json(BK.importBackup(tmp), 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  } finally {
    rmSync(tmp, { force: true })
  }
})

// ---------- assets ----------
app.get('/api/series/:sid/assets/:kind', (c) => {
  const kind = c.req.param('kind')
  if (!isKind(kind)) return c.json(notFound, 404)
  return c.json(D.listAssets(c.req.param('sid'), kind))
})
app.post('/api/series/:sid/assets/:kind', async (c) => {
  const kind = c.req.param('kind'), sid = c.req.param('sid')
  if (!isKind(kind) || !D.getSeries(sid)) return c.json(notFound, 404)
  const { name } = await c.req.json<{ name?: string }>()
  if (!name?.trim()) return c.json({ error: 'ต้องใส่ชื่อ' }, 400)
  if (tooLong(name)) return c.json({ error: 'ชื่อยาวเกิน 200 ตัวอักษร' }, 400)
  return c.json(D.createAsset(sid, kind, name.trim()), 201)
})
app.get('/api/assets/:id', (c) => {
  const a = D.getAsset(c.req.param('id'))
  return a ? c.json(a) : c.json(notFound, 404)
})
app.patch('/api/assets/:id', async (c) => {
  const a = D.updateAsset(c.req.param('id'), await c.req.json())
  return a ? c.json(a) : c.json(notFound, 404)
})
app.delete('/api/assets/:id', (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || !D.deleteAsset(a.id)) return c.json(notFound, 404)
  rmSync(join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id), { recursive: true, force: true })
  return c.json({ ok: true })
})

// Duplicate an asset (e.g. the same character in another outfit): all fields, uploaded images and
// generated sheets are copied — files too, so deleting from one never breaks the other.
app.post('/api/assets/:id/duplicate', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a) return c.json(notFound, 404)
  const { name } = await c.req.json<{ name?: string }>().catch(() => ({ name: undefined }))
  const n = (name ?? '').trim() || `${a.name} (สำเนา)`
  if (tooLong(n)) return c.json({ error: 'ชื่อยาวเกิน 200 ตัวอักษร' }, 400)
  const b = D.createAsset(a.seriesId, a.kind, n)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, b.id)
  mkdirSync(dir, { recursive: true })
  const moved: Record<string, string> = {}
  const copy = (path: string) => {
    const src = resolve(D.DATA_DIR, path)
    if (!src.startsWith(resolve(D.DATA_DIR)) || !existsSync(src)) return null
    const dst = join(dir, basename(src))
    copyFileSync(src, dst)
    return (moved[path] = relative(D.DATA_DIR, dst))
  }
  const images = a.images.flatMap((i) => { const p = copy(i.path); return p ? [{ ...i, path: p }] : [] })
  const sheets = ((a.data.sheets as ImageRef[] | undefined) ?? []).flatMap((v) => { const p = copy(v.path); return p ? [{ ...v, path: p }] : [] })
  const data: Record<string, unknown> = { ...a.data, sheets }
  const pick = a.data.activeSheet as string | undefined
  data.activeSheet = pick && moved[pick] ? moved[pick] : null
  const views = (a.data.landmarkViews as Record<string, LandmarkView> | undefined) ?? {}
  if (Object.keys(views).length) {
    const lmDir = join(dir, 'landmarks')
    mkdirSync(lmDir, { recursive: true })
    const copyLm = (path: string) => {
      const src = resolve(D.DATA_DIR, path)
      if (!src.startsWith(resolve(D.DATA_DIR)) || !existsSync(src)) return null
      const dst = join(lmDir, basename(src))
      copyFileSync(src, dst)
      return (moved[path] = relative(D.DATA_DIR, dst))
    }
    data.landmarkViews = Object.fromEntries(
      Object.entries(views).map(([n, v]) => {
        const list = (l?: ImageRef[]) => (l ?? []).flatMap((x) => { const p = copyLm(x.path); return p ? [{ ...x, path: p }] : [] })
        return [n, { ...v, images: list(v.images), versions: list(v.versions), active: v.active && moved[v.active] ? moved[v.active] : undefined }]
      }),
    )
  }
  const outfits = (a.data.outfits as Outfit[] | undefined) ?? []
  if (outfits.length) {
    const ofDir = join(dir, 'outfits')
    mkdirSync(ofDir, { recursive: true })
    const copyOf = (path: string) => {
      const src = resolve(D.DATA_DIR, path)
      if (!src.startsWith(resolve(D.DATA_DIR)) || !existsSync(src)) return null
      const dst = join(ofDir, basename(src))
      copyFileSync(src, dst)
      return (moved[path] = relative(D.DATA_DIR, dst))
    }
    const list = (l?: ImageRef[]) => (l ?? []).flatMap((x) => { const p = copyOf(x.path); return p ? [{ ...x, path: p }] : [] })
    data.outfits = outfits.map((o) => ({ ...o, images: list(o.images), versions: list(o.versions), active: o.active && moved[o.active] ? moved[o.active] : undefined }))
  }
  const album = (a.data.viz3dAlbum as Viz3dShot[] | undefined) ?? []
  if (album.length) {
    const vDir = join(dir, 'viz3d')
    mkdirSync(vDir, { recursive: true })
    const copyV = (path: string) => {
      const src = resolve(D.DATA_DIR, path)
      if (!src.startsWith(resolve(D.DATA_DIR)) || !existsSync(src)) return null
      const dst = join(vDir, basename(src))
      copyFileSync(src, dst)
      return (moved[path] = relative(D.DATA_DIR, dst))
    }
    data.viz3dAlbum = album.flatMap((sh) => { const p = copyV(sh.path); return p ? [{ ...sh, path: p }] : [] })
  }
  const auds = (a.data.audioFiles as AudioRef[] | undefined) ?? []
  if (auds.length) {
    data.audioFiles = auds.flatMap((au) => { const p = copy(au.path); return p ? [{ ...au, path: p }] : [] })
    const pickA = a.data.activeAudio as string | undefined
    data.activeAudio = pickA && moved[pickA] ? moved[pickA] : null
  }
  return c.json(D.updateAsset(b.id, { data, images }), 201)
})

// Upload reference images to an asset: multipart field "files"
app.post('/api/assets/:id/images', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a) return c.json(notFound, 404)
  const form = await c.req.formData()
  const files = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!files.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id)
  mkdirSync(dir, { recursive: true })
  const added: ImageRef[] = []
  for (const f of files) {
    const ext = extname(f.name).toLowerCase()
    if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${f.name} ไม่ใช่รูปภาพ` }, 400)
    const file = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
    writeFileSync(file, Buffer.from(await f.arrayBuffer()))
    added.push({ path: relative(D.DATA_DIR, file), name: f.name, addedAt: new Date().toISOString() })
  }
  return c.json(D.updateAsset(a.id, { images: [...a.images, ...added] }))
})
app.delete('/api/assets/:id/images', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a) return c.json(notFound, 404)
  const { path } = await c.req.json<{ path: string }>()
  const abs = resolve(D.DATA_DIR, path)
  if (a.images.some((i) => i.path === path) && abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
  return c.json(D.updateAsset(a.id, { images: a.images.filter((i) => i.path !== path) }))
})

// ---------- audio asset files (upload / pick active / delete) ----------
app.post('/api/assets/:id/audio-files', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || a.kind !== 'audios') return c.json(notFound, 404)
  const form = await c.req.formData()
  const files = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!files.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, 'audios', a.id)
  mkdirSync(dir, { recursive: true })
  const list = ((a.data.audioFiles as AudioRef[] | undefined) ?? []).slice()
  for (const f of files) {
    const ext = extname(f.name).toLowerCase()
    if (!ATT.AUDIO_EXT.has(ext)) return c.json({ error: `ไฟล์ ${f.name} ไม่ใช่ไฟล์เสียงที่รองรับ` }, 400)
    const file = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
    writeFileSync(file, Buffer.from(await f.arrayBuffer()))
    const meta = await ATT.audioMeta(file)
    list.push({
      path: relative(D.DATA_DIR, file),
      name: f.name,
      addedAt: new Date().toISOString(),
      duration: meta.duration,
      size: meta.size,
    })
  }
  const activeAudio = (a.data.activeAudio as string | undefined) || list[0]?.path || null
  return c.json(D.updateAsset(a.id, { data: { audioFiles: list, activeAudio } }))
})
app.put('/api/assets/:id/audio-files/active', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || a.kind !== 'audios') return c.json(notFound, 404)
  const { path } = await c.req.json<{ path: string }>()
  const list = (a.data.audioFiles as AudioRef[] | undefined) ?? []
  if (!list.some((x) => x.path === path)) return c.json({ error: 'ไม่พบไฟล์เสียงนี้' }, 404)
  return c.json(D.updateAsset(a.id, { data: { activeAudio: path } }))
})
app.delete('/api/assets/:id/audio-files', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || a.kind !== 'audios') return c.json(notFound, 404)
  const { path } = await c.req.json<{ path: string }>()
  const list = (a.data.audioFiles as AudioRef[] | undefined) ?? []
  const abs = resolve(D.DATA_DIR, path)
  if (list.some((x) => x.path === path) && abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
  const next = list.filter((x) => x.path !== path)
  const activeAudio = a.data.activeAudio === path ? (next[next.length - 1]?.path ?? null) : (a.data.activeAudio ?? null)
  return c.json(D.updateAsset(a.id, { data: { audioFiles: next, activeAudio } }))
})

// ---------- landmark pictures (one spot of a location; see landmarks.ts) ----------
app.post('/api/assets/:id/landmarks/images', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || a.kind !== 'locations') return c.json(notFound, 404)
  const form = await c.req.formData()
  const name = String(form.get('name') ?? '').trim()
  if (!name) return c.json({ error: 'ไม่ได้ระบุ landmark' }, 400)
  const files = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!files.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id, 'landmarks')
  mkdirSync(dir, { recursive: true })
  const added: ImageRef[] = []
  for (const f of files) {
    const ext = extname(f.name).toLowerCase()
    if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${f.name} ไม่ใช่รูปภาพ` }, 400)
    const file = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
    writeFileSync(file, Buffer.from(await f.arrayBuffer()))
    added.push({ path: relative(D.DATA_DIR, file), name: f.name, addedAt: new Date().toISOString() })
  }
  return c.json(LM.updateView(a.id, name, (v) => ({ ...v, images: [...(v.images ?? []), ...added] })))
})
// ---------- outfits of a character (see outfits.ts) ----------
app.post('/api/assets/:id/outfits', async (c) => {
  try { return c.json(OF.createOutfit(c.req.param('id'), await c.req.json<{ name: string; description?: string }>()), 201) }
  catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.patch('/api/assets/:id/outfits/:oid', async (c) => {
  try { return c.json(OF.editOutfit(c.req.param('id'), c.req.param('oid'), await c.req.json<{ name?: string; description?: string; prompt?: string }>())) }
  catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.get('/api/assets/:id/outfits/:oid/scenes', (c) => {
  try { return c.json(OF.scenesUsing(c.req.param('id'), c.req.param('oid')).map((s) => ({ id: s.id, title: s.title, episodeId: s.episodeId }))) }
  catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.delete('/api/assets/:id/outfits/:oid', (c) => {
  try { return c.json(OF.deleteOutfit(c.req.param('id'), c.req.param('oid'))) }
  catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.post('/api/assets/:id/outfits/:oid/images', async (c) => {
  try {
    const { asset: a, outfit: o } = OF.parseOutfitTarget(OF.outfitTarget(c.req.param('id'), c.req.param('oid')))
    const form = await c.req.formData()
    const files = form.getAll('files').filter((f): f is File => f instanceof File)
    if (!files.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
    const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id, 'outfits')
    mkdirSync(dir, { recursive: true })
    const added: ImageRef[] = []
    for (const f of files) {
      const ext = extname(f.name).toLowerCase()
      if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${f.name} ไม่ใช่รูปภาพ` }, 400)
      const file = join(dir, `${o.id}_${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
      writeFileSync(file, Buffer.from(await f.arrayBuffer()))
      added.push({ path: relative(D.DATA_DIR, file), name: f.name, addedAt: new Date().toISOString() })
    }
    return c.json(OF.updateOutfit(a.id, o.id, (x) => ({ ...x, images: [...(x.images ?? []), ...added] })))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// which outfit a character wears in one scene ({ characterId, outfitId: '' = main outfit })
app.put('/api/scenes/:id/outfit', async (c) => {
  try {
    const { characterId, outfitId } = await c.req.json<{ characterId: string; outfitId: string | null }>()
    return c.json(OF.setSceneOutfit(c.req.param('id'), String(characterId), outfitId || null))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// prompt / rename (move pictures) / drop all pictures of one landmark / link 3D viz shot
app.patch('/api/assets/:id/landmarks', async (c) => {
  const a = D.getAsset(c.req.param('id'))
  if (!a || a.kind !== 'locations') return c.json(notFound, 404)
  try {
    const b = await c.req.json<{ name: string; prompt?: string; moveTo?: string; drop?: boolean; viz3dRef?: string | null; renameTo?: string; remove?: boolean}>()
    const name = String(b.name ?? '')
    if (!name) return c.json({ error: 'ไม่ได้ระบุ landmark' }, 400)
    if (typeof b.renameTo === 'string') return c.json(LM.renameSpot(a.id, name, b.renameTo))
    if (b.remove) return c.json(LM.deleteSpot(a.id, name))
    if (b.drop) return c.json(LM.dropView(a.id, name))
    if (b.moveTo) return c.json(LM.moveView(a.id, name, String(b.moveTo)))
    if (b.viz3dRef !== undefined) {
      return c.json(LM.updateView(a.id, name, (v) => {
        if (b.viz3dRef === null || b.viz3dRef === '') {
          const { viz3dRef: _drop, ...rest } = v
          return rest
        }
        return { ...v, viz3dRef: String(b.viz3dRef) }
      }))
    }
    if (typeof b.prompt === 'string') {
      if (b.prompt.length > 20_000) return c.json({ error: 'prompt ยาวเกินไป' }, 400)
      return c.json(LM.updateView(a.id, name, (v) => ({ ...v, prompt: b.prompt })))
    }
    return c.json({ error: 'ไม่มีอะไรให้เปลี่ยน' }, 400)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- location 3D viz (Three.js scene JSON + captured album shots) ----------
app.put('/api/assets/:id/viz3d', async (c) => {
  try {
    const { scene3d } = await c.req.json<{ scene3d: unknown }>()
    return c.json(VIZ.saveScene3D(c.req.param('id'), scene3d))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/assets/:id/viz3d', (c) => {
  try { return c.json(VIZ.deleteScene3D(c.req.param('id'))) }
  catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.post('/api/assets/:id/viz3d/generate', async (c) => {
  try {
    const { note } = await c.req.json<{ note?: string }>().catch(() => ({ note: undefined }))
    const scene3d = await VIZ.generateLocation3D(c.req.param('id'), note)
    return c.json(VIZ.saveScene3D(c.req.param('id'), scene3d))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/assets/:id/viz3d/shots', async (c) => {
  try {
    const form = await c.req.formData()
    const file = form.get('file')
    if (!(file instanceof File)) return c.json({ error: 'ไม่มีไฟล์ภาพ' }, 400)
    const name = String(form.get('name') ?? '').trim()
    const landmark = String(form.get('landmark') ?? '').trim() || undefined
    const camera = JSON.parse(String(form.get('camera') ?? '{}')) as Viz3dShot['camera']
    const bytes = Buffer.from(await file.arrayBuffer())
    return c.json(VIZ.saveViz3dShot(c.req.param('id'), { name, pngBytes: bytes, camera, landmark }), 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/assets/:id/viz3d/shots', async (c) => {
  try {
    const { path } = await c.req.json<{ path: string }>()
    return c.json(VIZ.deleteViz3dShot(c.req.param('id'), path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- episodes ----------
app.get('/api/series/:sid/episodes', (c) => c.json(D.listEpisodes(c.req.param('sid'))))
app.post('/api/series/:sid/episodes', async (c) => {
  const sid = c.req.param('sid')
  if (!D.getSeries(sid)) return c.json(notFound, 404)
  const { title } = await c.req.json<{ title?: string }>()
  if (!title?.trim()) return c.json({ error: 'ต้องใส่ชื่อตอน' }, 400)
  if (tooLong(title)) return c.json({ error: 'ชื่อยาวเกิน 200 ตัวอักษร' }, 400)
  return c.json(D.createEpisode(sid, title.trim()), 201)
})
app.get('/api/episodes/:id', (c) => {
  const e = D.getEpisode(c.req.param('id'))
  return e ? c.json(e) : c.json(notFound, 404)
})
app.patch('/api/episodes/:id', async (c) => {
  const e = D.updateEpisode(c.req.param('id'), await c.req.json())
  return e ? c.json(e) : c.json(notFound, 404)
})
app.delete('/api/episodes/:id', (c) => (D.deleteEpisode(c.req.param('id')) ? c.json({ ok: true }) : c.json(notFound, 404)))

// ---------- scenes ----------
app.get('/api/episodes/:eid/scenes', (c) => c.json(D.listScenes(c.req.param('eid'))))
app.post('/api/episodes/:eid/scenes', async (c) => {
  const eid = c.req.param('eid')
  if (!D.getEpisode(eid)) return c.json(notFound, 404)
  const { title } = await c.req.json<{ title?: string }>()
  return c.json(D.createScene(eid, title?.trim() || 'ซีนใหม่'), 201)
})
app.put('/api/episodes/:eid/scenes/order', async (c) => {
  const { ids } = await c.req.json<{ ids: string[] }>()
  return c.json(D.reorderScenes(c.req.param('eid'), ids))
})
app.patch('/api/scenes/:id', async (c) => {
  const s = D.updateScene(c.req.param('id'), await c.req.json())
  return s ? c.json(s) : c.json(notFound, 404)
})
app.delete('/api/scenes/:id', (c) => (D.deleteScene(c.req.param('id')) ? c.json({ ok: true }) : c.json(notFound, 404)))
app.post('/api/scenes/:id/frames', async (c) => {
  const sc = D.getScene(c.req.param('id'))
  if (!sc) return c.json(notFound, 404)
  const ep = D.getEpisode(sc.episodeId)!
  const form = await c.req.formData()
  const slot = String(form.get('slot') ?? '')
  if (slot !== 'first' && slot !== 'last') return c.json({ error: 'slot ต้องเป็น first หรือ last' }, 400)
  const file = form.get('file')
  if (!(file instanceof File)) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const ext = extname(file.name).toLowerCase() || IMG_MIME[file.type] || ''
  if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${file.name || '(ไม่มีชื่อ)'} ไม่ใช่รูปภาพ` }, 400)
  if (file.size > 25 * 1024 * 1024) return c.json({ error: `ไฟล์ ${file.name} ใหญ่เกิน 25 MB` }, 400)
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id, 'frames')
  mkdirSync(dir, { recursive: true })
  const dst = join(dir, `${slot}_${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
  writeFileSync(dst, Buffer.from(await file.arrayBuffer()))
  const key = slot === 'first' ? 'firstFrame' : 'lastFrame'
  const rel = relative(D.DATA_DIR, dst)
  return c.json(D.updateScene(sc.id, { data: { [key]: { path: rel, name: file.name || `${slot}${ext}`, source: 'upload' } } }), 201)
})
app.delete('/api/scenes/:id/frames', async (c) => {
  const sc = D.getScene(c.req.param('id'))
  if (!sc) return c.json(notFound, 404)
  const ep = D.getEpisode(sc.episodeId)!
  const { slot } = await c.req.json<{ slot?: string }>()
  if (slot !== 'first' && slot !== 'last') return c.json({ error: 'slot ต้องเป็น first หรือ last' }, 400)
  const key = slot === 'first' ? 'firstFrame' : 'lastFrame'
  const cur = sc.data[key] as { path?: string } | null | undefined
  if (cur?.path) {
    const ownDir = resolve(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id, 'frames')
    const abs = resolve(D.DATA_DIR, cur.path)
    if (abs.startsWith(ownDir + '/') && existsSync(abs)) rmSync(abs)
  }
  return c.json(D.updateScene(sc.id, { data: { [key]: null } }))
})
app.post('/api/scenes/:id/storyboards', async (c) => {
  const form = await c.req.formData()
  const files = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!files.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const items: { name: string; bytes: Buffer; ext: string }[] = []
  for (const f of files) {
    const ext = extname(f.name).toLowerCase() || IMG_MIME[f.type] || ''
    if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${f.name || '(ไม่มีชื่อ)'} ไม่ใช่รูปภาพ` }, 400)
    if (f.size > 25 * 1024 * 1024) return c.json({ error: `ไฟล์ ${f.name} ใหญ่เกิน 25 MB` }, 400)
    items.push({ name: f.name || `storyboard${ext}`, bytes: Buffer.from(await f.arrayBuffer()), ext })
  }
  try {
    return c.json(IMG.uploadStoryboards(c.req.param('id'), items), 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/scenes/:id/storyboards/strip', async (c) => {
  try {
    const { path } = await c.req.json<{ path: string }>()
    return c.json(await IMG.stripStoryboardCaptions(c.req.param('id'), path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/scenes/:id/storyboards/clean', async (c) => {
  try {
    const { path } = await c.req.json<{ path: string }>()
    return c.json(IMG.clearStoryboardClean(c.req.param('id'), path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.put('/api/scenes/:id/canvas', async (c) => {
  const sc = D.getScene(c.req.param('id'))
  if (!sc) return c.json(notFound, 404)
  const body = await c.req.json<{ canvas?: unknown }>().catch(() => ({ canvas: undefined }))
  const canvas = parseSceneCanvas(body.canvas)
  if (!canvas) return c.json({ error: 'รูปแบบข้อมูล Canvas ไม่ถูกต้อง' }, 400)
  return c.json(D.updateScene(sc.id, { data: { canvas } }))
})
app.post('/api/scenes/:id/canvas/images', async (c) => {
  const sc = D.getScene(c.req.param('id'))
  if (!sc) return c.json(notFound, 404)
  const ep = D.getEpisode(sc.episodeId)
  if (!ep) return c.json(notFound, 404)
  const form = await c.req.formData()
  const raw = form.get('file') ?? form.getAll('files')[0]
  if (!(raw instanceof File)) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  const ext = extname(raw.name).toLowerCase() || IMG_MIME[raw.type] || ''
  if (!IMG_EXT.has(ext)) return c.json({ error: `ไฟล์ ${raw.name || '(ไม่มีชื่อ)'} ไม่ใช่รูปภาพ` }, 400)
  if (raw.size > 25 * 1024 * 1024) return c.json({ error: `ไฟล์ ${raw.name || 'ภาพอ้างอิง'} ใหญ่เกิน 25 MB` }, 400)
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id, 'canvas')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `img_${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
  writeFileSync(file, Buffer.from(await raw.arrayBuffer()))
  const rel = relative(D.DATA_DIR, file).split(sep).join('/')
  return c.json({ path: rel, name: raw.name || `canvas${ext}` }, 201)
})
app.get('/api/scenes/:id/part-refs', (c) => {
  try {
    return c.json(PP.scenePartRefs(c.req.param('id')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/scenes/:id/suggest-part', async (c) => {
  try {
    const body = await c.req.json<{ target: PP.PartTarget; note?: string }>()
    if (body.target !== 'video' && body.target !== 'storyboard') return c.json({ error: 'target ต้องเป็น video หรือ storyboard' }, 400)
    return c.json(await PP.suggestScenePart(c.req.param('id'), body))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/scenes/:id/canvas/suggest', async (c) => {
  try {
    const body = await c.req.json<P.CanvasSuggestRequest>()
    return c.json(await P.suggestSceneForCanvas(c.req.param('id'), body))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- settings ----------
app.get('/api/settings', async (c) =>
  c.json({
    settings: getSettings(),
    imageProviders: IMAGE_PROVIDERS,
    videoProviders: VIDEO_PROVIDERS,
    imageModels: IMAGE_MODELS,
    videoModels: VIDEO_MODELS,
    chatProviders: AI.CHAT_PROVIDERS,
    openrouterKey: mask(secrets.getOpenRouterKey()),
    wavespeedKey: mask(secrets.getWavespeedKey()),
    chat: await AI.chatStatus(),
    // for the "connect another agent" box: where outside agents reach the MCP server
    mcp: { url: `http://127.0.0.1:${PORT}/mcp`, appDir: D.ROOT },
  }),
)
app.patch('/api/settings', async (c) => {
  try {
    const patch = await c.req.json<Record<string, unknown>>()
    const out = updateSettings(patch)
    if ('chatAgent' in patch || 'chatAgentCommand' in patch) ACP.stopAll() // the next message starts the newly chosen agent
    return c.json(out)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.put('/api/settings/openrouter-key', async (c) => {
  const { key } = await c.req.json<{ key: string | null }>()
  await secrets.setOpenRouterKey(key?.trim() || null)
  return c.json({ openrouterKey: mask(secrets.getOpenRouterKey()) })
})
app.post('/api/settings/openrouter-key/test', async (c) => {
  try {
    return c.json({ ok: true, ...(await OR.checkKey()) })
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message })
  }
})
app.put('/api/settings/wavespeed-key', async (c) => {
  const { key } = await c.req.json<{ key: string | null }>()
  await secrets.setWavespeedKey(key?.trim() || null)
  return c.json({ wavespeedKey: mask(secrets.getWavespeedKey()) })
})
app.post('/api/settings/wavespeed-key/test', async (c) => {
  try {
    return c.json({ ok: true, ...(await WS.checkKey()) })
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message })
  }
})
app.get('/api/audio-models', (c) => c.json(AUD.AUDIO_MODELS))
app.post('/api/generate/audio/:id/plan', async (c) => {
  try {
    return c.json(AUD.planAudio(c.req.param('id'), await c.req.json<AUD.AudioGenInput>()))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/generate/audio/:id', async (c) => {
  const b = await c.req.json<AUD.AudioGenInput & { confirm?: boolean }>()
  if (b.confirm !== true) return c.json({ error: 'ต้องกดยืนยันก่อนสร้างเสียง' }, 400)
  try {
    return c.json(AUD.startAudio(c.req.param('id'), b), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

app.get('/api/catalog', async (c) => {
  try {
    return c.json(await OR.modelCatalog())
  } catch (e) {
    return c.json({ error: (e as Error).message }, 502)
  }
})

// ---------- ChatGPT sign-in ----------
const isChatProvider = (p: string): p is AI.ChatProviderId => AI.CHAT_PROVIDERS.some((x) => x.id === p)
app.post('/api/chat-auth/:provider/login', async (c) => {
  const p = c.req.param('provider')
  if (!isChatProvider(p)) return c.json(notFound, 404)
  return c.json(await AI.startLogin(p))
})
app.get('/api/chat-auth/login', (c) => c.json(AI.loginStatus()))
app.post('/api/chat-auth/login/manual', async (c) => {
  try {
    AI.submitManualCode((await c.req.json<{ input: string }>()).input)
    return c.json({ ok: true })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/chat-auth/login', (c) => {
  AI.cancelLogin()
  return c.json({ ok: true })
})
app.post('/api/chat-auth/:provider/logout', async (c) => {
  const p = c.req.param('provider')
  if (!isChatProvider(p)) return c.json(notFound, 404)
  await AI.logout(p)
  return c.json(await AI.chatStatus())
})
app.get('/api/chat-auth/:provider/models', async (c) => {
  const p = c.req.param('provider')
  if (!isChatProvider(p)) return c.json(notFound, 404)
  return c.json(await AI.listChatModels(p))
})
app.post('/api/chat-auth/test', async (c) => {
  try {
    const text = await AI.complete('Reply in Thai, one short sentence.', 'ทดสอบการเชื่อมต่อ: ทักทายสั้นๆ และบอกชื่อโมเดลของคุณ')
    return c.json({ ok: true, text })
  } catch (e) {
    return c.json({ ok: false, error: (e as Error).message })
  }
})

// ---------- knowledge base ----------
app.get('/api/knowledge', (c) => c.json(K.listKnowledge()))
app.get('/api/knowledge/sources/check', (c) => c.json(K.checkSources()))
app.post('/api/knowledge/sources/:source/accept', (c) => {
  try {
    return c.json(K.acceptSource(c.req.param('source')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/knowledge/:name', (c) => {
  try {
    return c.json({ name: c.req.param('name'), content: K.readKnowledge(c.req.param('name')), history: K.knowledgeHistory(c.req.param('name')).length })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 404)
  }
})
app.put('/api/knowledge/:name', async (c) => {
  try {
    const { content } = await c.req.json<{ content: string }>()
    return c.json(K.writeKnowledge(c.req.param('name'), content))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/knowledge/:name/history', (c) => {
  try {
    return c.json(K.knowledgeHistory(c.req.param('name')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 404)
  }
})

// ---------- AI suggestions (nothing is saved; the web app asks the user first) ----------
app.post('/api/assets/:id/suggest', async (c) => {
  try {
    const { note, mode } = await c.req.json<{ note?: string; mode?: string }>().catch(() => ({ note: undefined, mode: undefined }))
    return c.json(await P.suggestAsset(c.req.param('id'), note, mode === 'fresh' ? 'fresh' : 'follow'))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/scenes/:id/suggest', async (c) => {
  try {
    const { note, mode } = await c.req.json<{ note?: string; mode?: string }>().catch(() => ({ note: undefined, mode: undefined }))
    return c.json(await P.suggestScene(c.req.param('id'), note, mode === 'fresh' ? 'fresh' : 'follow'))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- image generation (phase 3) ----------
const isTarget = (k: string): k is IMG.Target => k === 'asset' || k === 'scene' || k === 'landmark' || k === 'outfit' || k === 'frame'
app.get('/api/generate/image/:kind/:id/plan', (c) => {
  const k = c.req.param('kind')
  if (!isTarget(k)) return c.json(notFound, 404)
  try {
    return c.json(IMG.planImage(k, c.req.param('id')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/generate/image/:kind/:id/plan', async (c) => {
  const k = c.req.param('kind')
  if (!isTarget(k)) return c.json(notFound, 404)
  try {
    const { canvas } = await c.req.json<{ canvas?: CanvasImageOverride }>().catch(() => ({ canvas: undefined }))
    return c.json(IMG.planImage(k, c.req.param('id'), canvas))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// Spends money unless mock mode is on. The web app only calls this from the confirm dialog.
app.post('/api/generate/image/:kind/:id', async (c) => {
  const k = c.req.param('kind')
  if (!isTarget(k)) return c.json(notFound, 404)
  try {
    const { prompt, confirm, canvas } = await c.req.json<{ prompt: string; confirm: boolean; canvas?: CanvasImageOverride }>()
    if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
    return c.json(IMG.startImage(k, c.req.param('id'), prompt, canvas), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/generations/:id', (c) => {
  const g = IMG.getGeneration(c.req.param('id'))
  return g ? c.json(g) : c.json(notFound, 404)
})
app.get('/api/series/:sid/generations', (c) =>
  c.json({ items: IMG.listGenerations(c.req.param('sid')), spend: IMG.spendSummary(c.req.param('sid')) }),
)
app.delete('/api/generate/image/:kind/:id/version', async (c) => {
  const k = c.req.param('kind')
  if (!isTarget(k)) return c.json(notFound, 404)
  try {
    return c.json(IMG.deleteVersion(k, c.req.param('id'), (await c.req.json<{ path: string }>()).path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.put('/api/generate/image/:kind/:id/active', async (c) => {
  const k = c.req.param('kind')
  if (!isTarget(k)) return c.json(notFound, 404)
  try {
    return c.json(IMG.setActive(k, c.req.param('id'), (await c.req.json<{ path: string }>()).path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- video generation (phase 4) ----------
app.get('/api/generate/video/:sceneId/plan', (c) => {
  try {
    return c.json(VID.planVideo(c.req.param('sceneId')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/generate/video/:sceneId/plan', async (c) => {
  try {
    const { canvas } = await c.req.json<{ canvas?: CanvasVideoOverride }>().catch(() => ({ canvas: undefined }))
    return c.json(VID.planVideo(c.req.param('sceneId'), canvas))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// Spends money unless mock mode is on. Requires the exact prompt and price the user saw.
app.post('/api/generate/video/:sceneId', async (c) => {
  try {
    const { prompt, usd, confirm, canvas } = await c.req.json<{ prompt: string; usd: number; confirm: boolean; canvas?: CanvasVideoOverride }>()
    if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
    return c.json(VID.startVideo(c.req.param('sceneId'), prompt, usd, canvas), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/scenes/:id/generations', (c) =>
  c.json(IMG.listGenerations(D.getEpisode(D.getScene(c.req.param('id'))?.episodeId ?? '')?.seriesId ?? '').filter((g) => g.targetId === c.req.param('id'))),
)
// ---- prompt history (storyboard / video prompt versions)
app.get('/api/scenes/:id/prompt-history', (c) => {
  const f = c.req.query('field') as HIST.PromptField
  if (!HIST.PROMPT_FIELDS.includes(f)) return c.json({ error: 'field ต้องเป็น storyboardPrompt หรือ videoPrompt' }, 400)
  try { return c.json(HIST.history(c.req.param('id'), f)) } catch (e) { return c.json({ error: (e as Error).message }, 404) }
})
app.post('/api/scenes/:id/prompt-history/restore', async (c) => {
  const { field, n } = await c.req.json<{ field: HIST.PromptField; n: number }>()
  if (!HIST.PROMPT_FIELDS.includes(field)) return c.json({ error: 'field ไม่ถูกต้อง' }, 400)
  try { return c.json(HIST.restore(c.req.param('id'), field, Number(n))) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.put('/api/scenes/:id/take-note', async (c) => {
  try {
    const { path, stars, note } = await c.req.json<{ path: string; stars?: number; note?: string }>()
    return c.json(VID.setTakeNote(c.req.param('id'), path, { stars, note }))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.put('/api/scenes/:id/active-take', async (c) => {
  try {
    return c.json(VID.setActiveTake(c.req.param('id'), (await c.req.json<{ path: string }>()).path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- AI assistant chat (phase 5) ----------
app.get('/api/series/:sid/chat', (c) => c.json(AG.chatHistory(c.req.param('sid'))))
app.delete('/api/series/:sid/chat', (c) => {
  AG.clearChat(c.req.param('sid'))
  ACP.stopAgent(c.req.param('sid')) // a cleared chat also starts the outside agent afresh
  return c.json({ ok: true })
})
// ---- model + thought level picker in the chat box: the built-in assistant (ChatGPT, global settings) or the ACP agent's own lists
async function chatModels(sid: string) {
  const st = getSettings()
  if (st.chatAgent === 'builtin') {
    const list = await AI.listChatModels(st.chatProvider)
    const levels = AI.chatThinkingLevels()
    return {
      agentId: 'builtin', label: 'AI ในแอป', running: true, known: true, offers: list.length > 0, current: st.chatModel || null,
      options: list.map((m) => ({ id: m.id, name: m.name })),
      thought: levels.length ? { current: levels.some((l) => l.id === st.chatThinking) ? st.chatThinking : 'low', options: levels } : null,
    }
  }
  return ACP.agentModels(sid)
}
app.get('/api/series/:sid/chat/models', async (c) => {
  try { return c.json(await chatModels(c.req.param('sid'))) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
// body: { model } or { thought }
app.post('/api/series/:sid/chat/model', async (c) => {
  const sid = c.req.param('sid')
  const { model, thought } = await c.req.json<{ model?: string; thought?: string }>()
  try {
    if (getSettings().chatAgent === 'builtin') {
      if (model !== undefined) {
        const list = await AI.listChatModels(getSettings().chatProvider)
        if (!list.some((m) => m.id === model)) throw new Error(`ไม่มีโมเดล ${model}`)
        updateSettings({ chatModel: model })
      }
      if (thought !== undefined) {
        if (!AI.chatThinkingLevels().some((l) => l.id === thought)) throw new Error(`โมเดลนี้ไม่มีระดับการคิด ${thought}`)
        updateSettings({ chatThinking: thought })
      }
      return c.json(await chatModels(sid))
    }
    if (model !== undefined) await ACP.chooseAgentOption(sid, 'model', String(model))
    if (thought !== undefined) await ACP.chooseAgentOption(sid, 'thought', String(thought))
    return c.json(await chatModels(sid))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// open the ACP agent without a message, to read its model list
app.post('/api/series/:sid/chat/agent/start', async (c) => {
  try { return c.json(await ACP.warmAgent(c.req.param('sid'))) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
app.post('/api/series/:sid/chat/stop', (c) => {
  AG.stopChat(c.req.param('sid'))
  void ACP.cancelAcp(c.req.param('sid'))
  return c.json({ ok: true })
})
// files for the next chat message (multipart field "files"); returns their paths to send with the message
app.post('/api/series/:sid/chat/files', async (c) => {
  const sid = c.req.param('sid')
  if (!D.getSeries(sid)) return c.json(notFound, 404)
  const form = await c.req.formData()
  const list = form.getAll('files').filter((f): f is File => f instanceof File)
  if (!list.length) return c.json({ error: 'ไม่มีไฟล์' }, 400)
  if (list.length > ATT.MAX_FILES) return c.json({ error: `แนบได้ไม่เกิน ${ATT.MAX_FILES} ไฟล์` }, 400)
  try {
    const out = []
    for (const f of list) out.push(ATT.save(sid, f.name, Buffer.from(await f.arrayBuffer())))
    return c.json(out)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.post('/api/series/:sid/chat', async (c) => {
  const sid = c.req.param('sid')
  if (!D.getSeries(sid)) return c.json(notFound, 404)
  const { text, page, skills: asked, files: rawFiles } = await c.req.json<{ text: string; page?: string; skills?: string[]; files?: { path: string; name: string }[] }>()
  if (!text?.trim()) return c.json({ error: 'ข้อความว่าง' }, 400)
  // files uploaded first through /chat/files; only this series' chat folder
  const files = (Array.isArray(rawFiles) ? rawFiles : []).map((f) => ({ path: String(f.path), name: String(f.name ?? f.path) }))
  if (files.length > ATT.MAX_FILES) return c.json({ error: `แนบได้ไม่เกิน ${ATT.MAX_FILES} ไฟล์ต่อข้อความ` }, 400)
  try {
    for (const f of files) ATT.check(sid, f.path)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
  // skills = knowledge files picked with "/" in the chat box
  const known = new Set(K.listKnowledge().map((k) => k.name))
  const skills = [...new Set((Array.isArray(asked) ? asked : []).map(String))]
  const unknown = skills.filter((s) => !known.has(s))
  if (unknown.length) return c.json({ error: `ไม่พบ skill ${unknown.join(', ')}` }, 400)
  if (skills.length > 6) return c.json({ error: 'แนบ skill ได้ไม่เกิน 6 อันต่อข้อความ' }, 400)
  return streamSSE(c, async (sse) => {
    const emit = (e: AG.ChatEvent) => void sse.writeSSE({ data: JSON.stringify(e) })
    if (getSettings().chatAgent === 'builtin') await AG.runChat(sid, text.trim(), page ?? '', emit, skills, files)
    else await ACP.runAcpChat(sid, text.trim(), page ?? '', emit, skills, files)
  })
})
// ---------- batch generation for an episode (see server/queue.ts) ----------
const isQueueKind = (k: unknown): k is Q.QueueKind => k === 'prompt' || k === 'storyboard' || k === 'video'
app.get('/api/episodes/:id/batch/:kind', (c) => {
  const k = c.req.param('kind')
  if (!isQueueKind(k)) return c.json(notFound, 404)
  try {
    return c.json(Q.planBatch(c.req.param('id'), k))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// Spends money (or quota) unless mock mode is on. The web app only calls this from the batch confirm dialog.
app.post('/api/episodes/:id/batch/:kind', async (c) => {
  const k = c.req.param('kind')
  if (!isQueueKind(k)) return c.json(notFound, 404)
  try {
    if (k === 'prompt') {
      const { sceneIds, mode, note, applyMood, confirm } = await c.req.json<{
        sceneIds: string[]
        mode?: string
        note?: string
        applyMood?: boolean
        confirm: boolean
      }>()
      if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
      return c.json(
        Q.enqueuePrompts(c.req.param('id'), Array.isArray(sceneIds) ? sceneIds : [], {
          mode: mode === 'fresh' ? 'fresh' : 'follow',
          note: typeof note === 'string' ? note : undefined,
          applyMood: applyMood !== false,
        }),
        202,
      )
    }
    const { items, confirm } = await c.req.json<{ items: { sceneId: string; prompt: string; usd: number | null }[]; confirm: boolean }>()
    if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
    return c.json(Q.enqueue(c.req.param('id'), k, Array.isArray(items) ? items : []), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// ---- episode budget (read-only: warns, never blocks a generation)
app.get('/api/episodes/:id/budget', (c) => {
  try { return c.json(BUD.episodeBudget(c.req.param('id'))) } catch (e) { return c.json({ error: (e as Error).message }, 404) }
})
app.put('/api/episodes/:id/budget', async (c) => {
  const { usd } = await c.req.json<{ usd: number | null }>()
  try { return c.json(BUD.setBudget(c.req.param('id'), usd)) } catch (e) { return c.json({ error: (e as Error).message }, 400) }
})
// what the episode of this scene would have used after one more job costing ?usd=
app.get('/api/scenes/:id/budget', (c) => {
  const ep = BUD.sceneEpisode(c.req.param('id'))
  if (!ep) return c.json(notFound, 404)
  return c.json({ episodeId: ep, ...BUD.afterJob(ep, Number(c.req.query('usd') ?? 0) || 0) })
})
app.get('/api/episodes/:id/queue', (c) => c.json(Q.listQueue(c.req.param('id'))))
app.post('/api/episodes/:id/queue/cancel', async (c) => {
  const b = await c.req.json<{ id?: string; kind?: string }>().catch(() => ({}) as { id?: string; kind?: string })
  return c.json(Q.cancel(c.req.param('id'), b.id, isQueueKind(b.kind) ? b.kind : undefined))
})
app.post('/api/episodes/:id/queue/clear', (c) => c.json(Q.clearFinished(c.req.param('id'))))

// ---------- batch generation for assets (characters / locations / props: see server/assetQueue.ts) ----------
const isAssetQueueKind = (k: unknown): k is AQ.AssetQueueKind => k === 'prompt' || k === 'sheet'
app.get('/api/series/:sid/assets/:kind/batch/:qkind', (c) => {
  const kind = c.req.param('kind')
  const qkind = c.req.param('qkind')
  if (!isKind(kind) || !isAssetQueueKind(qkind)) return c.json(notFound, 404)
  try {
    return c.json(AQ.planAssetBatch(c.req.param('sid'), kind, qkind))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// Spends money (or quota) unless mock mode is on. The web app only calls this from the asset batch confirm dialog.
app.post('/api/series/:sid/assets/:kind/batch/:qkind', async (c) => {
  const sid = c.req.param('sid')
  const kind = c.req.param('kind')
  const qkind = c.req.param('qkind')
  if (!isKind(kind) || !isAssetQueueKind(qkind)) return c.json(notFound, 404)
  try {
    if (qkind === 'prompt') {
      const { assetIds, mode, note, applyFields, confirm } = await c.req.json<{
        assetIds: string[]
        mode?: string
        note?: string
        applyFields?: boolean
        confirm: boolean
      }>()
      if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
      return c.json(
        AQ.enqueueAssetPrompts(sid, kind, Array.isArray(assetIds) ? assetIds : [], {
          mode: mode === 'fresh' ? 'fresh' : 'follow',
          note: typeof note === 'string' ? note : undefined,
          applyFields: applyFields !== false,
        }),
        202,
      )
    }
    const { items, confirm } = await c.req.json<{ items: { assetId: string; prompt: string; usd: number | null }[]; confirm: boolean }>()
    if (confirm !== true) return c.json({ error: 'ต้องยืนยันก่อน' }, 400)
    return c.json(AQ.enqueueAssetSheets(sid, kind, Array.isArray(items) ? items : []), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/series/:sid/assets/:kind/queue', (c) => {
  const kind = c.req.param('kind')
  if (!isKind(kind)) return c.json(notFound, 404)
  return c.json(AQ.listAssetQueue(c.req.param('sid'), kind))
})
app.post('/api/series/:sid/assets/:kind/queue/cancel', async (c) => {
  const kind = c.req.param('kind')
  if (!isKind(kind)) return c.json(notFound, 404)
  const b = await c.req.json<{ id?: string; kind?: string }>().catch(() => ({}) as { id?: string; kind?: string })
  return c.json(AQ.cancelAssetQueue(c.req.param('sid'), kind, b.id, isAssetQueueKind(b.kind) ? b.kind : undefined))
})
app.post('/api/series/:sid/assets/:kind/queue/clear', (c) => {
  const kind = c.req.param('kind')
  if (!isKind(kind)) return c.json(notFound, 404)
  return c.json(AQ.clearAssetQueue(c.req.param('sid'), kind))
})

// ---------- continue from the previous scene (see server/continuity.ts) ----------
app.get('/api/scenes/:id/prev-frame', (c) => {
  const sc = D.getScene(c.req.param('id'))
  if (!sc) return c.json(notFound, 404)
  const { prev, clip } = CONT.previousClip(sc)
  const cur = (sc.data.prevFrame as CONT.PrevFrame | null | undefined) ?? null
  // out of date: the previous scene now ends with another take than the one the frame came from
  return c.json({ prev: prev ? { id: prev.id, title: prev.title } : null, clip, current: cur, stale: !!cur && cur.fromTake !== clip })
})
app.post('/api/scenes/:id/prev-frame', async (c) => {
  try {
    return c.json(await CONT.grabPrevFrame(c.req.param('id')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/scenes/:id/prev-frame', (c) => {
  try {
    return c.json(CONT.dropPrevFrame(c.req.param('id')))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- check a take against its storyboard (see server/review.ts); uses the ChatGPT sign-in ----------
app.post('/api/scenes/:id/review', async (c) => {
  try {
    const { path } = await c.req.json<{ path: string }>()
    return c.json(await REV.reviewTake(c.req.param('id'), String(path)))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- whole-episode player + export (see server/export.ts) ----------
app.get('/api/episodes/:id/clips', (c) => c.json(EXP.episodeClips(c.req.param('id'))))
app.get('/api/episodes/:id/export', (c) => c.json({ job: EXP.getJob(c.req.param('id')), files: EXP.listExports(c.req.param('id')) }))
app.post('/api/episodes/:id/export', async (c) => {
  try {
    const body = await c.req.json<{ masterAudioId?: string | null }>().catch(() => ({}))
    return c.json(EXP.startExport(c.req.param('id'), body), 202)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.delete('/api/episodes/:id/export', async (c) => {
  try {
    return c.json(EXP.deleteExport(c.req.param('id'), (await c.req.json<{ path: string }>()).path))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- Google Flow hand-off (see server/flow.ts and extension/) ----------
app.get('/api/flow/ping', (c) => c.json({ app: 'series-studio', ok: true }))
app.post('/api/scenes/:id/flow-job', (c) => {
  try {
    return c.json(FLOW.createJob(c.req.param('id')), 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
app.get('/api/flow/jobs', (c) => c.json(FLOW.listJobs()))
app.get('/api/flow/jobs/:id/refs/:i', (c) => {
  const r = FLOW.refImage(c.req.param('id'), Number(c.req.param('i')))
  return r ? c.body(new Uint8Array(r.bytes), 200, { 'Content-Type': r.type }) : c.json(notFound, 404)
})
app.post('/api/flow/jobs/:id/cancel', (c) => {
  FLOW.cancelJob(c.req.param('id'))
  return c.json({ ok: true })
})
// the finished clip, as the raw request body (video/mp4)
app.post('/api/flow/jobs/:id/result', async (c) => {
  try {
    const ref = FLOW.attachResult(c.req.param('id'), Buffer.from(await c.req.arrayBuffer()))
    return c.json(ref, 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})
// import a downloaded video as a take (Flow download, or any other source)
app.post('/api/scenes/:id/takes', async (c) => {
  try {
    const form = await c.req.formData()
    const f = form.get('file')
    if (!(f instanceof File)) return c.json({ error: 'ไม่มีไฟล์' }, 400)
    if (!/^video\//.test(f.type) && !/\.(mp4|mov|webm)$/i.test(f.name)) return c.json({ error: 'ต้องเป็นไฟล์วิดีโอ' }, 400)
    return c.json(FLOW.addTake(c.req.param('id'), Buffer.from(await f.arrayBuffer()), 'import'), 201)
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- outside agents (ACP) ----------
app.get('/api/acp/agents', (c) => c.json(ACP.listAgents()))
app.get('/api/series/:sid/permissions', (c) => c.json(ACP.pendingAsks(c.req.param('sid'))))
app.post('/api/permissions/:id', async (c) => {
  const { optionId } = await c.req.json<{ optionId: string | null }>()
  try {
    ACP.answerPermission(c.req.param('id'), optionId ?? null)
    return c.json({ ok: true })
  } catch (e) {
    return c.json({ error: (e as Error).message }, 404)
  }
})
app.get('/api/series/:sid/proposals', (c) => c.json(AG.listProposals(c.req.param('sid'))))
// live events for one series (proposal cards from MCP agents, decisions) — the chat panel listens
app.get('/api/series/:sid/events', (c) => {
  const sid = c.req.param('sid')
  return streamSSE(c, async (sse) => {
    const h = (e: unknown) => void sse.writeSSE({ data: JSON.stringify(e) })
    AG.seriesEvents.on(sid, h)
    const ping = setInterval(() => void sse.writeSSE({ event: 'ping', data: '' }), 25_000)
    await new Promise<void>((resolve) => sse.onAbort(() => resolve()))
    clearInterval(ping)
    AG.seriesEvents.off(sid, h)
  })
})

// every open tab of the app: "image/video finished" events for notifications (server/notify.ts)
app.get('/api/events', (c) =>
  streamSSE(c, async (sse) => {
    const h = (e: unknown) => void sse.writeSSE({ data: JSON.stringify(e) })
    NOTE.appEvents.on('event', h)
    const ping = setInterval(() => void sse.writeSSE({ event: 'ping', data: '' }), 25_000)
    await new Promise<void>((resolve) => sse.onAbort(() => resolve()))
    clearInterval(ping)
    NOTE.appEvents.off('event', h)
  }),
)

// ONE live stream for the whole app: notification events and every series' events (proposal cards, permissions…).
// The browser keeps only one of these open for all its tabs (web/src/live.ts): a browser allows ~6 connections to
// one host, and one long-lived stream per feature per tab used them all up, leaving every other request pending.
app.get('/api/stream', (c) =>
  streamSSE(c, async (sse) => {
    const onApp = (e: unknown) => void sse.writeSSE({ data: JSON.stringify({ kind: 'app', event: e }) })
    const onSeries = (sid: string, e: unknown) => void sse.writeSSE({ data: JSON.stringify({ kind: 'series', sid, event: e }) })
    NOTE.appEvents.on('event', onApp)
    AG.seriesEvents.on('*', onSeries)
    const ping = setInterval(() => void sse.writeSSE({ event: 'ping', data: '' }), 25_000)
    await new Promise<void>((resolve) => sse.onAbort(() => resolve()))
    clearInterval(ping)
    NOTE.appEvents.off('event', onApp)
    AG.seriesEvents.off('*', onSeries)
  }),
)

// ---------- MCP (for outside agents; see server/mcp.ts) ----------
app.all('/mcp', (c) => handleMcp(c.req.raw))
app.post('/api/proposals/:id/:decision', async (c) => {
  const d = c.req.param('decision')
  if (d !== 'approve' && d !== 'reject') return c.json(notFound, 404)
  try {
    const body = await c.req.json<{ generationId?: string }>().catch(() => ({}) as { generationId?: string })
    return c.json(AG.decideProposal(c.req.param('id'), d === 'approve', body.generationId))
  } catch (e) {
    return c.json({ error: (e as Error).message }, 400)
  }
})

// ---------- files ----------
// /thumbs/<width>/<path under data>: small WebP for cards and grids; falls back to the original file
app.get('/thumbs/:w/*', async (c) => {
  const w = Number(c.req.param('w'))
  const rel = decodeURIComponent(c.req.path.replace(/^\/thumbs\/\d+\//, ''))
  try {
    const t = await thumb(w, rel)
    if (!t) return c.json(notFound, 404)
    const since = c.req.header('if-modified-since')
    if (since && Math.floor(t.mtime.getTime() / 1000) <= Math.floor(new Date(since).getTime() / 1000)) return c.body(null, 304)
    return c.body(new Uint8Array(t.body), 200, { 'Content-Type': 'image/webp', 'Last-Modified': t.mtime.toUTCString(), 'Cache-Control': 'no-cache' })
  } catch {
    return c.redirect(`/files/${rel.split('/').map(encodeURIComponent).join('/')}`)
  }
})
app.use('/files/*', serveStatic({ root: relative(process.cwd(), D.DATA_DIR), rewriteRequestPath: (p) => p.replace(/^\/files/, '') }))

// production: serve built web app
if (process.env.NODE_ENV === 'production') {
  const dist = relative(process.cwd(), join(D.ROOT, 'dist'))
  app.use('/*', serveStatic({ root: dist }))
  app.get('*', serveStatic({ path: join(dist, 'index.html') }))
}

IMG.recoverStuckImageJobs()
VID.resumeVideoJobs()
// outside agents are child processes: end them with the server
for (const sig of ['SIGINT', 'SIGTERM'] as const) process.once(sig, () => { ACP.stopAll(); process.exit(0) })

serve({ fetch: app.fetch, port: PORT, hostname: '127.0.0.1' }, () =>
  console.log(`Series Studio server: http://127.0.0.1:${PORT}  (data: ${D.DATA_DIR})`),
)
