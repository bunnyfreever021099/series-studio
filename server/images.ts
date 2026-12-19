// Image generation through OpenRouter's Image API (POST /api/v1/images).
// Every call is a "generation" row: estimate first, the user confirms in the web app, then it runs.
import { mkdirSync, readFileSync, realpathSync, writeFileSync, existsSync, rmSync } from 'node:fs'
import { join, relative, extname, resolve, sep } from 'node:path'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import * as D from './db.ts'
import * as H from './history.ts'
import { secrets } from './secrets.ts'
import { getSettings, imageProviderOf, type ImageProviderId } from './settings.ts'
import { placeholderPng } from './png.ts'
import type { ImageRef, Scene } from '../shared/types.ts'
import { normalizeVideoMode } from '../shared/validate.ts'
import { mainImage, landmarkImage, landmarkViews, defaultLandmarkPrompt, locationImageKind, locationSheetKind, castImage, sceneOutfit, defaultOutfitPrompt, sceneLocSend, locLayerImage, locLayerPrompt, locImageKind, LOC_LAYERS, isGenLocKind } from '../shared/mainImage.ts'
import { parseSceneCanvas, type CanvasImageOverride, type CanvasRefInput, type SceneCanvas } from '../shared/canvas.ts'
import { viz3dAlbum } from '../shared/viz3d.ts'
import * as OF from './outfits.ts'
import { sceneLayout, sheetStyle, scenePick } from '../shared/storyboardLayout.ts'
import { stripCaptions } from './stripCaptions.ts'
import * as LM from './landmarks.ts'
import { CHATGPT_IMAGE, CHATGPT_MAX_REFS, generateChatGPTImage } from './chatgpt-image.ts'

// Capabilities and prices read from GET /api/v1/images/models/<id>/endpoints (2026-11-29).
export const IMAGE_CAPS: Record<string, {
  maxRefs: number
  quality?: string[]
  resolution?: string[]
  aspects: string[]
  price: (o: { resolution?: string; refs: number }) => number | null // null = token priced
  priceNote: string
}> = {
  // the user's own ChatGPT (Codex) sign-in: no per-image price, uses their plan quota (see chatgpt-image.ts)
  [CHATGPT_IMAGE]: {
    maxRefs: CHATGPT_MAX_REFS,
    quality: ['low', 'medium', 'high'],
    aspects: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9', '4:5', '5:4', '2:1', '1:2'],
    price: () => 0,
    priceNote: 'ไม่ผ่าน OpenRouter — ใช้โควตาแพ็กเกจ ChatGPT ของคุณ · ระบบเลือกขนาดเองได้ (ทดสอบจริง 16:9 → 1672×941) · คุณภาพจริงอาจต่ำกว่าที่ขอ',
  },
  'bytedance-seed/seedream-5-5': {
    maxRefs: 10,
    resolution: ['1K', '1.5K', '2K'],
    aspects: ['1:1', '1:2', '2:1', '2:3', '3:2', '3:4', '4:3', '4:5', '5:4', '9:16', '16:9', '21:9'],
    price: ({ refs }) => 0.02 + 0.008 * refs, // 2K billed $0.02 in a real run 2026-11-29; the $0.035 tier is not one of these resolutions
    priceNote: '$0.02 ต่อภาพ (2K วัดจริง 29 พ.ย.) + $0.008 ต่อภาพอ้างอิง',
  },
  'openai/gpt-image-2.6-sunburst': {
    maxRefs: 16,
    quality: ['low', 'medium', 'high', 'xhigh', 'max'],
    aspects: ['1:1', '3:2', '2:3', '4:3', '3:4', '16:9', '9:16', '21:9', '4:5', '5:4', '2:1', '1:2'],
    price: () => null,
    priceNote: 'คิดตาม token: ภาพที่สร้าง $30/ล้าน token, ภาพอ้างอิง $8/ล้าน token — ราคาขึ้นกับคุณภาพและขนาด',
  },
}

db()
function db() {
  D.db.exec(`CREATE TABLE IF NOT EXISTS generations (
    id TEXT PRIMARY KEY, series_id TEXT NOT NULL, target_kind TEXT NOT NULL, target_id TEXT NOT NULL,
    purpose TEXT NOT NULL, media TEXT NOT NULL, model TEXT NOT NULL, params TEXT NOT NULL DEFAULT '{}',
    prompt TEXT NOT NULL, refs TEXT NOT NULL DEFAULT '[]', mock INTEGER NOT NULL DEFAULT 0,
    status TEXT NOT NULL, estimate REAL, cost REAL, error TEXT, output TEXT,
    created_at TEXT NOT NULL, finished_at TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_gen_series ON generations(series_id, created_at);`)
}

export interface Generation {
  id: string
  seriesId: string
  targetKind: Target
  targetId: string
  purpose: 'sheet' | 'storyboard' | 'landmark' | 'outfit' | 'frame' | 'frame' | 'video'
  media: 'image' | 'video'
  model: string
  params: Record<string, unknown>
  prompt: string
  refs: string[]
  mock: boolean
  status: 'running' | 'done' | 'error'
  estimate: number | null
  cost: number | null
  error: string | null
  output: string | null
  createdAt: string
  finishedAt: string | null
}
type Row = Record<string, unknown>
/** 'landmark' targets one spot of a location: targetId = "<assetId>~<landmark name>" (see landmarks.ts);
 *  'outfit' one costume of a character: targetId = "<assetId>~<outfitId>" (see outfits.ts);
 *  'frame' one scene frame: targetId = "<sceneId>~first" or "<sceneId>~last" */
export type Target = 'asset' | 'scene' | 'landmark' | 'outfit' | 'frame'

export function parseFrameTarget(targetId: string): { scene: Scene; slot: 'first' | 'last' } {
  const i = targetId.lastIndexOf('~')
  if (i < 1) throw new Error('รหัสเฟรมไม่ถูกต้อง')
  const sceneId = targetId.slice(0, i)
  const slot = targetId.slice(i + 1)
  if (slot !== 'first' && slot !== 'last') throw new Error('slot ต้องเป็น first หรือ last')
  const scene = D.getScene(sceneId)
  if (!scene) throw new Error('ไม่พบซีน')
  return { scene, slot }
}

function collectSceneAssetRefs(sc: Scene, warnings: string[]) {
  const scAssets = [
    ...sc.characterIds.map((id) => D.getAsset(id)),
    ...(sc.locationId ? [D.getAsset(sc.locationId)] : []),
    ...sc.propIds.map((id) => D.getAsset(id)),
  ].filter((a): a is NonNullable<typeof a> => !!a)
  const refs: { path: string; name: string }[] = []
  const legend: string[] = []
  const KIND = { characters: 'character', locations: 'location', props: 'prop', audios: 'audio' } as const
  for (const a of scAssets) {
    if (a.kind === 'locations') {
      // the layer pictures the scene sends (ticked in the scene's location section), in fixed order: look, isometric, plan
      const send = sceneLocSend(sc, a)
      for (const layer of LOC_LAYERS) {
        if (!send[layer]) continue
        const m = locLayerImage(a, layer)
        if (!m) {
          if (layer === 'look') warnings.push(`${a.name} ยังไม่มีภาพหน้าตา — จะวาดจากคำบรรยายอย่างเดียว`)
          continue
        }
        refs.push({ path: m.path, name: layer === 'look' ? a.name : `${a.name} · ${layer === 'iso' ? 'ภาพทรง' : 'ผัง'}` })
        legend.push(
          layer === 'iso'
            ? `Image ${refs.length}: location "${a.name}" (isometric layout map — preserve exact geometry and object placement, not the camera view)`
            : layer === 'plan'
              ? `Image ${refs.length}: location "${a.name}" (top-down plan seen from directly above — where things are and which way they face, not the camera view)`
              : `Image ${refs.length}: location "${a.name}" (preserve exact layout, object contact, and relative scale; do not mirror)`,
        )
      }
      let attachedLandmarks = 0
      {
        for (const lm of sc.landmarks) {
          const p = landmarkImage(a, lm)
          if (!p) continue
          attachedLandmarks++
          refs.push({ path: p.path, name: `${a.name} · ${lm}` })
          legend.push(
            `Image ${refs.length}: landmark "${lm}" (exact spot inside "${a.name}" — preserve exact layout, object contact, and relative scale; do not mirror)`,
          )
        }
      }
      if (!LOC_LAYERS.some((l) => send[l]) && attachedLandmarks === 0) {
        warnings.push(`${a.name}: ไม่ได้ส่งภาพของสถานที่เลย (ไม่ได้ติ๊กส่งภาพชั้นไหน และไม่มีจุดที่ส่งรูป)`)
      }
      continue
    }
    const outfit = a.kind === 'characters' ? sceneOutfit(sc, a) : null
    const m: { path: string; byText?: boolean } | null = a.kind === 'characters' ? castImage(sc, a) : mainImage(a)
    if (!m) {
      warnings.push(`${a.name} ยังไม่มีภาพหลัก — จะวาดจากคำบรรยายอย่างเดียว`)
    } else {
      const wear = outfit ? `the outfit "${outfit.name}"${outfit.description ? ` (${outfit.description})` : ''}` : ''
      refs.push({ path: m.path, name: outfit && !m.byText ? `${a.name} · ${outfit.name}` : a.name })
      legend.push(
        `Image ${refs.length}: ${KIND[a.kind]} "${a.name}"` +
          (a.kind !== 'characters'
            ? ''
            : !outfit
              ? ' (copy exact face, hair, and outfit)'
              : m.byText
                ? ` — use it only for the face, hair and body; in this scene they wear ${wear}, not the clothes in this image`
                : ` in ${wear} (copy exact face, hair, and outfit)`),
      )
    }
  }
  return { refs, legend }
}
const toGen = (r: Row): Generation => ({
  id: String(r.id), seriesId: String(r.series_id), targetKind: r.target_kind as Generation['targetKind'],
  targetId: String(r.target_id), purpose: r.purpose as Generation['purpose'], media: r.media as Generation['media'],
  model: String(r.model), params: JSON.parse(String(r.params)), prompt: String(r.prompt), refs: JSON.parse(String(r.refs)),
  mock: !!r.mock, status: r.status as Generation['status'], estimate: (r.estimate as number) ?? null, cost: (r.cost as number) ?? null,
  error: (r.error as string) ?? null, output: (r.output as string) ?? null, createdAt: String(r.created_at), finishedAt: (r.finished_at as string) ?? null,
})
export const getGeneration = (id: string) => {
  const r = D.db.prepare('SELECT * FROM generations WHERE id=?').get(id) as Row | undefined
  return r ? toGen(r) : null
}
export function listGenerations(seriesId: string) {
  return (D.db.prepare('SELECT * FROM generations WHERE series_id=? ORDER BY created_at DESC').all(seriesId) as Row[]).map(toGen)
}
export function spendSummary(seriesId: string) {
  const r = D.db.prepare(`SELECT COUNT(*) n, COALESCE(SUM(cost),0) usd FROM generations WHERE series_id=? AND mock=0 AND status='done'`).get(seriesId) as Row
  return { count: Number(r.n), usd: Number(r.usd) }
}

/** Last real cost for the same model + quality/resolution — used as the estimate for token-priced models. */
function lastActual(model: string, key: string) {
  const rows = D.db.prepare(`SELECT params, cost FROM generations WHERE model=? AND mock=0 AND status='done' AND cost IS NOT NULL ORDER BY created_at DESC LIMIT 20`).all(model) as Row[]
  for (const r of rows) {
    const p = JSON.parse(String(r.params)) as Record<string, unknown>
    if (String(p.quality ?? p.resolution ?? '') === key) return Number(r.cost)
  }
  return null
}

// ---------- what to generate for a target ----------

export interface ImagePlan {
  targetKind: Target
  targetId: string
  seriesId: string
  purpose: 'sheet' | 'storyboard' | 'landmark' | 'outfit' | 'frame'
  title: string
  provider: ImageProviderId
  model: string
  modelLabel: string
  prompt: string
  aspect: string
  quality?: string
  resolution?: string
  /** location picture: made as a map ('layout') or an atmosphere picture ('photo') */
  locKind?: 'layout' | 'photo'
  refs: { path: string; name: string }[]
  droppedRefs: number
  /** non-blocking notes, e.g. scene assets with no main image */
  warnings: string[]
  estimate: { usd: number | null; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
}

export function assertSeriesMediaPath(seriesId: string, relPath: string): string {
  const clean = String(relPath ?? '').trim()
  if (!clean) throw new Error('พาธไฟล์อ้างอิงว่าง')
  const seriesRoot = resolve(D.DATA_DIR, 'series', seriesId)
  const abs = resolve(D.DATA_DIR, clean)
  if (!abs.startsWith(seriesRoot + sep) || !existsSync(abs)) {
    throw new Error(`ไม่พบไฟล์อ้างอิงในเรื่องนี้: ${clean}`)
  }
  const realRoot = realpathSync(seriesRoot)
  const realAbs = realpathSync(abs)
  if (!realAbs.startsWith(realRoot + sep)) {
    throw new Error(`ไฟล์อ้างอิงอยู่นอกโฟลเดอร์ของเรื่อง: ${clean}`)
  }
  return relative(D.DATA_DIR, abs).split(sep).join('/')
}

export function patchCanvasNodeOutput(rawCanvas: unknown, nodeId: string, outputPath: string, genId: string): SceneCanvas | undefined {
  const canvas = parseSceneCanvas(rawCanvas)
  if (!canvas || !canvas.nodes.some((n) => n.id === nodeId && (n.type === 'storyboard' || n.type === 'video'))) return undefined
  return {
    ...canvas,
    nodes: canvas.nodes.map((n) =>
      n.id === nodeId && (n.type === 'storyboard' || n.type === 'video')
        ? ({ ...n, data: { ...n.data, outputPath, lastGenId: genId } } as typeof n)
        : n,
    ),
  }
}

function buildCanvasStoryboardRefs(
  seriesId: string,
  items: CanvasRefInput[],
  maxRefs: number,
  warnings: string[],
): { refs: { path: string; name: string }[]; legend: string[] } {
  const refs: { path: string; name: string }[] = []
  const legend: string[] = []
  for (const r of items) {
    if (!r.path) {
      warnings.push(`${r.name || 'ภาพอ้างอิง'} ยังไม่มีภาพ — ข้ามจากไฟล์แนบ`)
      continue
    }
    const safePath = assertSeriesMediaPath(seriesId, r.path)
    refs.push({ path: safePath, name: r.name })
    if (refs.length > maxRefs) continue
    const n = refs.length
    if (r.kind === 'character') {
      const wear = r.outfit ? `the outfit "${r.outfit}"${r.outfitByText ? ` (${r.outfitByText})` : ''}` : ''
      legend.push(
        `Image ${n}: character "${r.name}"` +
          (!wear
            ? ' (copy exact face, hair, and outfit)'
            : r.outfitByText
              ? ` — use it only for the face, hair and body; in this scene they wear ${wear}, not the clothes in this image`
              : ` in ${wear} (copy exact face, hair, and outfit)`),
      )
    } else if (r.kind === 'location') {
      legend.push(
        r.locationKind === 'layout'
          ? `Image ${n}: location "${r.name}" (isometric layout map — preserve exact geometry and object placement, not the camera view)`
          : r.locationKind === 'plan'
            ? `Image ${n}: location "${r.name}" (top-down plan seen from directly above — where things are and which way they face, not the camera view)`
            : `Image ${n}: location "${r.name}" (preserve exact layout, object contact, and relative scale; do not mirror)`,
      )
    } else if (r.kind === 'landmark') {
      legend.push(
        `Image ${n}: landmark "${r.name}" (exact spot reference — preserve exact layout, object contact, and relative scale; do not mirror)`,
      )
    } else if (r.kind === 'prop') {
      legend.push(`Image ${n}: prop "${r.name}"`)
    } else if (r.kind === 'prevframe') {
      legend.push(`Image ${n}: the LAST FRAME of the previous scene "${r.name}" — panel 1 continues from this moment (same positions, facing and light)`)
    } else if (r.kind === 'storyboard') {
      legend.push(`Image ${n}: reference storyboard sheet`)
    } else {
      legend.push(`Image ${n}: custom reference image "${r.name}"`)
    }
  }
  return { refs, legend }
}

export function planImage(targetKind: Target, targetId: string, canvas?: CanvasImageOverride): ImagePlan {
  const s = getSettings()
  const caps = IMAGE_CAPS[s.imageModel]
  if (!caps) throw new Error('โมเดลภาพไม่รองรับ')
  const problems: string[] = []
  const warnings: string[] = []
  let seriesId: string, prompt: string, title: string, purpose: ImagePlan['purpose'], refs: { path: string; name: string }[]
  let aspect = '16:9'
  let locKind: 'layout' | 'photo' | null = null

  if (targetKind === 'landmark') {
    const { asset: a, name } = LM.parseLandmarkTarget(targetId)
    seriesId = a.seriesId
    purpose = 'landmark'
    title = `ภาพ landmark · ${name} · ${a.name}`
    const v = landmarkViews(a)[name] ?? {}
    prompt = (v.prompt ?? '').trim() || defaultLandmarkPrompt(a, name)
    aspect = String(D.getSeries(seriesId)?.data.aspect ?? '16:9')
    // the location's main image keeps the spot in the same place; the 3D viz shot locks camera/layout; the spot's own photos show what it looks like
    refs = []
    const m = mainImage(a)
    if (m) refs.push({ path: m.path, name: a.name })
    else warnings.push(`${a.name} ยังไม่มีภาพหลัก — ภาพ landmark อาจไม่เข้ากับสถานที่`)
    const viz3dShot = v.viz3dRef ? viz3dAlbum(a).find((s) => s.path === v.viz3dRef) : undefined
    const hasViz3d = !!(viz3dShot && existsSync(resolve(D.DATA_DIR, viz3dShot.path)))
    if (hasViz3d && viz3dShot) refs.push({ path: viz3dShot.path, name: `มุมกล้อง 3D · ${viz3dShot.name}` })
    for (const i of v.images ?? []) refs.push({ path: i.path, name: `${name} · ${i.name}` })
    if (refs.length)
      prompt = [
        'Reference images:',
        ...refs.map((r, i) => {
          if (i === 0 && m) {
            return `Image 1: the whole location "${a.name}" — ${locationImageKind(a) === 'layout' ? 'isometric layout map (where things are, materials, colours; not the camera view)' : 'photo of the place (keep its look)'}`
          }
          if (hasViz3d && viz3dShot && r.path === viz3dShot.path) {
            return `Image ${i + 1}: 3D blockout camera view of this exact spot "${name}" — follow its EXACT camera angle, perspective, framing and object positions; replace the simple 3D blockout shapes with photorealistic materials, textures and lighting matching the location`
          }
          return `Image ${i + 1}: photo of this spot "${name}"`
        }),
        '',
        prompt,
      ].join('\n')
  } else if (targetKind === 'outfit') {
    const { asset: a, outfit: o } = OF.parseOutfitTarget(targetId)
    seriesId = a.seriesId
    purpose = 'outfit'
    title = `ชุด "${o.name}" · ${a.name}`
    prompt = (o.prompt ?? '').trim() || defaultOutfitPrompt(a, o)
    // the character's main image keeps the same face and body; the outfit's own photos show the clothes
    refs = []
    const m = mainImage(a)
    if (m) refs.push({ path: m.path, name: a.name })
    else warnings.push(`${a.name} ยังไม่มีภาพหลัก — หน้าตาในชุดนี้อาจไม่ตรงกับตัวละคร`)
    for (const i of o.images ?? []) refs.push({ path: i.path, name: `${o.name} · ${i.name}` })
    if (refs.length)
      prompt = [
        'Reference images:',
        ...refs.map((r, i) => (i === 0 && m ? `Image 1: ${a.name} — this exact person (face, hair, body); ignore the clothes in it` : `Image ${i + 1}: the outfit "${o.name}" (clothes to dress them in)`)),
        '',
        prompt,
      ].join('\n')
  } else if (targetKind === 'asset') {
    const a = D.getAsset(targetId)
    if (!a) throw new Error('ไม่พบข้อมูล')
    seriesId = a.seriesId
    purpose = 'sheet'
    title = `${a.kind === 'characters' ? 'sheet ตัวละคร' : a.kind === 'locations' ? 'location sheet' : 'sheet พร็อพ'} · ${a.name}`
    prompt = String(a.data.sheetPrompt ?? '').trim()
    refs = a.images.map((i) => ({ path: i.path, name: i.name })) // user-uploaded reference photos
    if (a.kind === 'locations') {
      // the layer being made (look or isometric, set by the tab the user generates from) has its own prompt;
      // the uploads stay its reference photos as before (plan uploads are not photos of the place, so they are left out)
      locKind = locationSheetKind(a)
      title = `${locKind === 'layout' ? 'ภาพทรง (isometric)' : 'ภาพหน้าตา'} · ${a.name}`
      prompt = locLayerPrompt(a, locKind).trim()
      refs = a.images.filter((i) => locImageKind(a, i.path) !== 'plan').map((i) => ({ path: i.path, name: i.name }))
    }
  } else if (targetKind === 'frame') {
    const { scene: sc, slot } = parseFrameTarget(targetId)
    const ep = D.getEpisode(sc.episodeId)!
    seriesId = ep.seriesId
    purpose = 'frame'
    const mode = normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path)
    title =
      slot === 'first'
        ? mode === 'image'
          ? `ภาพตั้งต้น (Image) · ${sc.title}`
          : `เฟรมเริ่มต้น (Start) · ${sc.title}`
        : `เฟรมสิ้นสุด (End) · ${sc.title}`
    prompt = String(sc.data[slot === 'first' ? 'firstFramePrompt' : 'lastFramePrompt'] ?? '').trim()
    aspect = String(D.getSeries(seriesId)?.data.aspect ?? '16:9')
    const built = collectSceneAssetRefs(sc, warnings)
    refs = built.refs
    const legend = built.legend
    if (slot === 'first') {
      const pf = sc.data.prevFrame as { path?: string; fromTitle?: string } | null | undefined
      if (pf?.path) {
        refs.push({ path: pf.path, name: `เฟรมสุดท้ายของ ${pf.fromTitle ?? 'ซีนก่อนหน้า'}` })
        legend.push(
          `Image ${refs.length}: the LAST FRAME of the previous scene "${pf.fromTitle ?? ''}" — continue directly from this moment (same positions, facing, outfits and light)`,
        )
      }
    } else {
      const ff = sc.data.firstFrame as { path?: string; name?: string } | null | undefined
      if (ff?.path) {
        refs.push({ path: ff.path, name: ff.name ?? 'Start Frame' })
        legend.push(
          `Image ${refs.length}: the START FRAME of this scene — keep the EXACT same characters, outfits, location, lighting and visual style, showing how the scene ends`,
        )
      }
    }
    legend.length = Math.min(legend.length, caps.maxRefs)
    if (prompt && legend.length)
      prompt = [
        'Reference images (copy each character\'s exact face, hair, and outfit from their character image; preserve exact spatial layout, object contact, and relative scale from the location/landmark image — adjust only the camera, never move, resize, or mirror the layout; crop distant room/environment edges out of frame in medium/close-up shots so the background stays at true 1:1 scale; render as ONE single cinematic still frame matching the series visual style — NO storyboard grid, NO split panels, NO text or captions):',
        ...legend,
        '',
        prompt,
      ].join('\n')
  } else {
    const sc = D.getScene(targetId)
    if (!sc) throw new Error('ไม่พบซีน')
    const ep = D.getEpisode(sc.episodeId)!
    seriesId = ep.seriesId
    const isCanvasFrame = canvas?.kind === 'frame'
    purpose = isCanvasFrame ? 'frame' : 'storyboard'
    title = isCanvasFrame
      ? `ภาพเฟรม (Canvas) · ${sc.title}`
      : canvas
        ? `storyboard (Canvas) · ${sc.title}`
        : `storyboard · ${sc.title}`
    prompt = (canvas ? canvas.prompt : String(sc.data.storyboardPrompt ?? '')).trim()
    aspect = String(D.getSeries(seriesId)?.data.aspect ?? '16:9')
    if (!isCanvasFrame) {
      // the grid this scene's storyboard should have; a prompt with another number of panels gets a warning (not blocked)
      const layoutScene = canvas ? { duration: sc.duration, data: { storyboardLayout: canvas.layout || undefined, shotCount: sc.data.shotCount } } : sc
      const { layout, note } = sceneLayout(layoutScene, s.videoModel)
      if (note) warnings.push(note)
      const written = Math.max(0, ...[...prompt.matchAll(/^\s*panel\s+(\d+)\s*[:.]/gim)].map((m) => Number(m[1])))
      if (written && written !== layout.panels)
        warnings.push(`prompt มี ${written} ช่อง แต่ตาราง storyboard ของซีนนี้คือ ${layout.cols}×${layout.rows} (${layout.panels} ช่อง) — ให้ AI เขียนใหม่ หรือเปลี่ยนตาราง`)
    }
    let legend: string[]
    if (canvas) {
      const built = buildCanvasStoryboardRefs(seriesId, canvas.refs, caps.maxRefs, warnings)
      refs = built.refs
      legend = built.legend
    } else {
      const built = collectSceneAssetRefs(sc, warnings)
      refs = built.refs
      legend = built.legend
      // continue from the previous scene: its last frame sets where everyone starts in panel 1
      const pf = sc.data.prevFrame as { path?: string; fromTitle?: string } | null | undefined
      if (pf?.path) {
        refs.push({ path: pf.path, name: `เฟรมสุดท้ายของ ${pf.fromTitle ?? 'ซีนก่อนหน้า'}` })
        legend.push(`Image ${refs.length}: the LAST FRAME of the previous scene "${pf.fromTitle ?? ''}" — panel 1 continues from this moment (same positions, facing and light)`)
      }
    }
    legend.length = Math.min(legend.length, caps.maxRefs) // the rest is dropped below and reported as droppedRefs
    if (prompt && legend.length)
      prompt = [
        isCanvasFrame
          ? 'Reference images (copy each character\'s exact face, hair, and outfit from their character image; preserve exact spatial layout, object contact, and relative scale from the location/landmark image — adjust only the camera, never move, resize, or mirror the layout; crop distant room/environment edges out of frame in medium/close-up shots so the background stays at true 1:1 scale; render as ONE single cinematic still frame matching the series visual style — NO storyboard grid, NO split panels, NO text or captions):'
          : `Reference images (copy each character's shapes, proportions, hairstyle, and outfit silhouette; preserve exact spatial layout, object contact, and relative scale from the location/landmark image — adjust only the camera, never move, resize, or mirror the layout; still render everything as ${sheetStyle(s.videoModel, scenePick(sc)).look}):`,
        ...legend,
        '',
        prompt,
      ].join('\n')
    // panels carry the clip aspect; the sheet itself is a grid, keep it landscape unless the clip is vertical
    if (!isCanvasFrame) aspect = aspect === '9:16' ? '9:16' : '16:9'
  }
  if (!prompt) problems.push('ยังไม่มี prompt — กด "ให้ AI ช่วยเขียน" หรือพิมพ์เองก่อน')
  if (!caps.aspects.includes(aspect)) problems.push(`โมเดลนี้ไม่รองรับสัดส่วน ${aspect}`)
  const usable = refs.slice(0, caps.maxRefs)
  const droppedRefs = refs.length - usable.length
  const provider = imageProviderOf(s.imageModel)
  const viaChatGPT = provider === 'chatgpt'
  const hasKey = viaChatGPT ? secrets.hasPiCredential('openai-codex') : !!secrets.getOpenRouterKey()
  if (!hasKey && !s.mockGeneration)
    problems.push(viaChatGPT ? 'ยังไม่ได้เข้าสู่ระบบ "ChatGPT Codex" (ตั้งค่า → AI ผู้ช่วย)' : 'ยังไม่ได้ใส่ OpenRouter API key (หน้าตั้งค่า)')

  const quality = caps.quality ? s.imageQuality : undefined
  const resolution = caps.resolution ? s.imageResolution : undefined
  let usd = caps.price({ resolution, refs: usable.length })
  let basis = caps.priceNote
  if (usd === null) {
    usd = lastActual(s.imageModel, String(quality ?? ''))
    basis = usd !== null ? `ราคาจริงครั้งล่าสุดของโมเดลนี้ที่คุณภาพ ${quality}` : `${caps.priceNote} — ยังไม่มีราคาจริงที่คุณภาพ ${quality} (จะบันทึกหลังเจนครั้งแรก)`
  }
  return {
    targetKind, targetId, seriesId, purpose, title, provider, model: s.imageModel,
    modelLabel: s.imageModel, prompt, aspect, quality, resolution, ...(locKind ? { locKind } : {}), refs: usable, droppedRefs,
    estimate: { usd, basis }, mock: s.mockGeneration, hasKey, problems, warnings,
  }
}

// ---------- run ----------
const DIMS: Record<string, [number, number]> = { '16:9': [1280, 720], '9:16': [720, 1280], '1:1': [1024, 1024] }

export function startImage(targetKind: Target, targetId: string, confirmedPrompt: string, canvas?: CanvasImageOverride): Generation {
  const plan = planImage(targetKind, targetId, canvas)
  if (plan.problems.length) throw new Error(plan.problems.join(' · '))
  if (confirmedPrompt.trim() !== plan.prompt) throw new Error('prompt เปลี่ยนไประหว่างยืนยัน — เปิดหน้ายืนยันใหม่')
  const id = randomUUID()
  const params: Record<string, unknown> = { aspect: plan.aspect }
  if (plan.quality) params.quality = plan.quality
  if (plan.resolution) params.resolution = plan.resolution
  if (plan.locKind) params.locKind = plan.locKind
  if (targetKind === 'scene') {
    if (!canvas) params.promptVersion = H.versionForGeneration(targetId, 'storyboardPrompt')
    else params.canvasNodeId = canvas.nodeId
    if (canvas?.kind === 'frame') {
      params.canvasFrame = true
      params.caption = false
    } else {
      // the sheet's style (from the video model) and grid: captioned sheets get a no-text copy for the video model
      const sc = D.getScene(targetId)!
      const layoutScene = canvas ? { duration: sc.duration, data: { storyboardLayout: canvas.layout || undefined, shotCount: sc.data.shotCount } } : sc
      params.caption = sheetStyle(getSettings().videoModel, scenePick(sc)).caption
      params.gridRows = sceneLayout(layoutScene, getSettings().videoModel).layout.rows
    }
  }
  D.db.prepare(`INSERT INTO generations (id,series_id,target_kind,target_id,purpose,media,model,params,prompt,refs,mock,status,estimate,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, plan.seriesId, targetKind, targetId, plan.purpose, 'image', plan.model, JSON.stringify(params), plan.prompt,
    JSON.stringify(plan.refs.map((r) => r.path)), plan.mock ? 1 : 0, 'running', plan.estimate.usd, new Date().toISOString(),
  )
  activeImageJobs.add(id)
  void run(id, plan)
    .catch((e: Error) => finish(id, { status: 'error', error: e.message }))
    .finally(() => activeImageJobs.delete(id))
  return getGeneration(id)!
}

const activeImageJobs = new Set<string>()
export const isImageJobActive = (id: string) => activeImageJobs.has(id)

/** After a server restart: in-flight image HTTP requests cannot resume, so mark orphaned 'running' image rows as error. */
export function recoverStuckImageJobs() {
  const rows = D.db.prepare(`SELECT id FROM generations WHERE media='image' AND status='running'`).all() as { id: string }[]
  for (const { id } of rows) {
    if (!activeImageJobs.has(id)) {
      finish(id, { status: 'error', error: 'server เริ่มใหม่ระหว่างสร้างภาพ — กดสร้างใหม่อีกครั้ง' })
    }
  }
}

/** 'finished' (generation id) after every image/video job ends, done or failed — read by notify.ts */
export const generationEvents = new EventEmitter()
generationEvents.setMaxListeners(50)

export function finish(id: string, p: { status: 'done' | 'error'; cost?: number | null; error?: string; output?: string }) {
  D.db.prepare('UPDATE generations SET status=?, cost=?, error=?, output=?, finished_at=? WHERE id=?').run(
    p.status, p.cost ?? null, p.error ?? null, p.output ?? null, new Date().toISOString(), id,
  )
  generationEvents.emit('finished', id)
}

export function dataUrl(path: string) {
  const abs = resolve(D.DATA_DIR, path)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) throw new Error(`ไม่พบไฟล์อ้างอิง ${path}`)
  const ext = extname(abs).slice(1).toLowerCase()
  const mime = ext === 'jpg' ? 'image/jpeg' : `image/${ext}`
  return `data:${mime};base64,${readFileSync(abs).toString('base64')}`
}

async function run(id: string, plan: ImagePlan) {
  let bytes: Buffer
  let ext = 'png'
  let cost: number | null = 0
  if (plan.mock) {
    await new Promise((r) => setTimeout(r, 1500))
    const [w, h] = DIMS[plan.aspect] ?? [1280, 720]
    bytes = placeholderPng(w, h)
  } else if (plan.model === CHATGPT_IMAGE) {
    const out = await generateChatGPTImage({
      prompt: plan.prompt,
      aspect: plan.aspect,
      quality: plan.quality ?? 'high',
      references: plan.refs.map((r) => dataUrl(r.path)),
    })
    bytes = out.bytes
    ext = out.ext
    cost = 0 // ChatGPT plan quota, not money
  } else {
    const body: Record<string, unknown> = {
      model: plan.model,
      prompt: plan.prompt,
      aspect_ratio: plan.aspect,
      n: 1,
      response_format: 'b64_json',
    }
    if (plan.quality) body.quality = plan.quality
    if (plan.resolution) body.resolution = plan.resolution
    body.output_format = 'png'
    if (plan.refs.length) body.input_references = plan.refs.map((r) => ({ type: 'image_url', image_url: { url: dataUrl(r.path) } }))
    const r = await fetch('https://openrouter.ai/api/v1/images', {
      method: 'POST',
      headers: { Authorization: `Bearer ${secrets.getOpenRouterKey()}`, 'Content-Type': 'application/json', 'X-Title': 'Series Studio' },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(10 * 60_000),
    })
    const json = (await r.json().catch(() => ({}))) as {
      data?: { b64_json?: string; url?: string; media_type?: string }[]
      usage?: { cost?: number }
      error?: { message?: string }
    }
    if (!r.ok) throw new Error(`OpenRouter ${r.status}: ${json.error?.message ?? 'ผิดพลาด'}`)
    const img = json.data?.[0]
    if (!img) throw new Error('OpenRouter ไม่ได้ส่งภาพกลับมา')
    if (img.b64_json) bytes = Buffer.from(img.b64_json, 'base64')
    else if (img.url) bytes = Buffer.from(await (await fetch(img.url)).arrayBuffer())
    else throw new Error('ไม่มีข้อมูลภาพในผลลัพธ์')
    ext = img.media_type?.split('/')[1]?.replace('jpeg', 'jpg') ?? 'png'
    cost = typeof json.usage?.cost === 'number' ? json.usage.cost : null
  }

  if (plan.targetKind === 'landmark') return saveLandmark(id, plan, bytes, ext, cost)
  if (plan.targetKind === 'outfit') return saveOutfit(id, plan, bytes, ext, cost)
  if (plan.targetKind === 'frame') return saveFrame(id, plan, bytes, ext, cost)
  // save + attach as a new version
  const dir =
    plan.targetKind === 'asset'
      ? join(D.DATA_DIR, 'series', plan.seriesId, D.getAsset(plan.targetId)!.kind, plan.targetId)
      : join(D.DATA_DIR, 'series', plan.seriesId, 'scenes', plan.targetId)
  mkdirSync(dir, { recursive: true })
  const listKey = plan.purpose === 'sheet' ? 'sheets' : 'storyboards'
  const activeKey = plan.purpose === 'sheet' ? 'activeSheet' : 'activeStoryboard'
  const target = plan.targetKind === 'asset' ? D.getAsset(plan.targetId) : D.getScene(plan.targetId)
  if (!target) throw new Error('ข้อมูลถูกลบระหว่างเจน')
  const gp = getGeneration(id)?.params ?? {}
  const canvasNodeId = typeof gp.canvasNodeId === 'string' && gp.canvasNodeId ? gp.canvasNodeId : undefined
  if (plan.targetKind === 'scene' && gp.canvasFrame) {
    const framesDir = join(dir, 'frames')
    mkdirSync(framesDir, { recursive: true })
    const frameFile = join(framesDir, `canvas_${Date.now()}_${randomUUID().slice(0, 8)}${plan.mock ? '_mock' : ''}.${ext}`)
    writeFileSync(frameFile, bytes)
    const fresh = D.getScene(plan.targetId)
    if (!fresh) throw new Error('ข้อมูลถูกลบระหว่างเจน')
    const curFrames = ((fresh.data.canvasFrames as ImageRef[] | undefined) ?? []).slice()
    const frameRef = {
      path: relative(D.DATA_DIR, frameFile),
      name: `canvas frame ${curFrames.length + 1}`,
      addedAt: new Date().toISOString(),
      genId: id,
      model: plan.model,
      cost,
      mock: plan.mock,
      ...(canvasNodeId ? { canvasNodeId } : {}),
    }
    curFrames.push(frameRef)
    const patchedCanvas = canvasNodeId ? patchCanvasNodeOutput(fresh.data.canvas, canvasNodeId, frameRef.path, id) : undefined
    D.updateScene(plan.targetId, { data: { canvasFrames: curFrames, ...(patchedCanvas ? { canvas: patchedCanvas } : {}) } })
    finish(id, { status: 'done', cost, output: frameRef.path })
    return
  }
  const versions = ((target.data[listKey] as ImageRef[] | undefined) ?? []).slice()
  const file = join(dir, `${plan.purpose}_v${versions.length + 1}${plan.mock ? '_mock' : ''}.${ext}`)
  writeFileSync(file, bytes)
  const ref: ImageRef & { genId: string; model: string; cost: number | null; mock: boolean; canvasNodeId?: string } = {
    path: relative(D.DATA_DIR, file),
    name: `v${versions.length + 1}`,
    addedAt: new Date().toISOString(),
    genId: id,
    model: plan.model,
    cost,
    mock: plan.mock,
    ...(canvasNodeId ? { canvasNodeId } : {}),
    ...(plan.targetKind === 'scene' ? { promptVersion: (gp.promptVersion as number | null | undefined) ?? null } : {}),
    // a location picture remembers what it was made as (map or atmosphere picture), chosen before generating
    ...(plan.targetKind === 'asset' && isGenLocKind(gp.locKind) ? { locKind: gp.locKind } : {}),
  }
  // a storyboard with caption strips: also save a copy without them; the video model gets that one
  if (plan.targetKind === 'scene' && gp.caption && !plan.mock) {
    const clean = file.replace(/(\.\w+)$/, '_clean.png')
    const removed = await stripCaptions(file, clean, Number(gp.gridRows) || undefined).catch(() => null)
    Object.assign(ref, removed ? { captions: gp.caption, clean: relative(D.DATA_DIR, clean) } : { captions: gp.caption, cleanFailed: true })
  }
  const fresh = plan.targetKind === 'asset' ? D.getAsset(plan.targetId) : D.getScene(plan.targetId)
  if (!fresh) throw new Error('ข้อมูลถูกลบระหว่างเจน')
  const freshVersions = ((fresh.data[listKey] as ImageRef[] | undefined) ?? []).slice()
  freshVersions.push(ref)
  const patchedCanvas = plan.targetKind === 'scene' && canvasNodeId ? patchCanvasNodeOutput(fresh.data.canvas, canvasNodeId, ref.path, id) : undefined
  const data: Record<string, unknown> = {
    [listKey]: freshVersions,
    [activeKey]: ref.path,
    ...(patchedCanvas ? { canvas: patchedCanvas } : {}),
  }
  if (plan.targetKind === 'asset') D.updateAsset(plan.targetId, { data })
  else D.updateScene(plan.targetId, { data })
  finish(id, { status: 'done', cost, output: ref.path })
}

function saveLandmark(id: string, plan: ImagePlan, bytes: Buffer, ext: string, cost: number | null) {
  const { asset: a, name } = LM.parseLandmarkTarget(plan.targetId)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id, 'landmarks')
  mkdirSync(dir, { recursive: true })
  const n = ((landmarkViews(a)[name]?.versions ?? []).length) + 1
  const file = join(dir, `${randomUUID().slice(0, 8)}_v${n}${plan.mock ? '_mock' : ''}.${ext}`)
  writeFileSync(file, bytes)
  const ref = { path: relative(D.DATA_DIR, file), name: `v${n}`, addedAt: new Date().toISOString(), genId: id, model: plan.model, cost, mock: plan.mock }
  LM.updateView(a.id, name, (v) => ({ ...v, versions: [...(v.versions ?? []), ref], active: ref.path }))
  finish(id, { status: 'done', cost, output: ref.path })
}

function saveOutfit(id: string, plan: ImagePlan, bytes: Buffer, ext: string, cost: number | null) {
  const { asset: a, outfit: o } = OF.parseOutfitTarget(plan.targetId)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id, 'outfits')
  mkdirSync(dir, { recursive: true })
  const n = (o.versions ?? []).length + 1
  const file = join(dir, `${o.id}_v${n}${plan.mock ? '_mock' : ''}.${ext}`)
  writeFileSync(file, bytes)
  const ref = { path: relative(D.DATA_DIR, file), name: `v${n}`, addedAt: new Date().toISOString(), genId: id, model: plan.model, cost, mock: plan.mock }
  OF.updateOutfit(a.id, o.id, (x) => ({ ...x, versions: [...(x.versions ?? []), ref], active: ref.path }))
  finish(id, { status: 'done', cost, output: ref.path })
}

function saveFrame(id: string, plan: ImagePlan, bytes: Buffer, ext: string, cost: number | null) {
  const { scene, slot } = parseFrameTarget(plan.targetId)
  const ep = D.getEpisode(scene.episodeId)!
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', scene.id, 'frames')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${slot}_gen_${Date.now()}_${randomUUID().slice(0, 8)}${plan.mock ? '_mock' : ''}.${ext}`)
  writeFileSync(file, bytes)
  const key = slot === 'first' ? 'firstFrame' : 'lastFrame'
  const ref = {
    path: relative(D.DATA_DIR, file),
    name: slot === 'first' ? 'Start (AI)' : 'End (AI)',
    addedAt: new Date().toISOString(),
    source: 'generated' as const,
    genId: id,
    model: plan.model,
    cost,
    mock: plan.mock,
  }
  D.updateScene(scene.id, { data: { [key]: ref } })
  finish(id, { status: 'done', cost, output: ref.path })
}

/** Delete one generated version (file + list entry). If it was the pick, the pick falls back to the default. */
export function deleteVersion(targetKind: Target, targetId: string, path: string) {
  if (targetKind === 'outfit') {
    const { asset, outfit } = OF.parseOutfitTarget(targetId)
    return OF.deletePicture(asset.id, outfit.id, path)
  }
  if (targetKind === 'landmark') {
    const { asset, name } = LM.parseLandmarkTarget(targetId)
    return LM.deletePicture(asset.id, name, path)
  }
  const target = targetKind === 'asset' ? D.getAsset(targetId) : D.getScene(targetId)
  if (!target) throw new Error('ไม่พบข้อมูล')
  const listKey = targetKind === 'asset' ? 'sheets' : 'storyboards'
  const activeKey = targetKind === 'asset' ? 'activeSheet' : 'activeStoryboard'
  const versions = (target.data[listKey] as (ImageRef & { clean?: string })[] | undefined) ?? []
  const doomed = versions.find((v) => v.path === path)
  if (!doomed) throw new Error('ไม่พบภาพนี้')
  const left = versions.filter((v) => v.path !== path)
  const data: Record<string, unknown> = { [listKey]: left }
  if (target.data[activeKey] === path) data[activeKey] = targetKind === 'scene' ? (left[left.length - 1]?.path ?? null) : null
  for (const p of [path, doomed.clean]) {
    if (!p) continue
    const abs = resolve(D.DATA_DIR, p)
    if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
  }
  return targetKind === 'asset' ? D.updateAsset(targetId, { data }) : D.updateScene(targetId, { data })
}

/** Pick which version is used (later attached to the video). */
export function setActive(targetKind: Target, targetId: string, path: string) {
  if (targetKind === 'outfit') {
    const { asset, outfit } = OF.parseOutfitTarget(targetId)
    return OF.setPicked(asset.id, outfit.id, path)
  }
  if (targetKind === 'landmark') {
    const { asset, name } = LM.parseLandmarkTarget(targetId)
    return LM.setPicked(asset.id, name, path)
  }
  if (targetKind === 'asset') {
    const a = D.getAsset(targetId)
    // main image: any generated sheet or any uploaded reference image
    if (!a || !(((a.data.sheets as ImageRef[] | undefined) ?? []).some((v) => v.path === path) || a.images.some((v) => v.path === path))) throw new Error('ไม่พบภาพนี้')
    return D.updateAsset(targetId, { data: { activeSheet: path } })
  }
  const s = D.getScene(targetId)
  if (!s || !((s.data.storyboards as ImageRef[] | undefined) ?? []).some((v) => v.path === path)) throw new Error('ไม่พบเวอร์ชันนี้')
  return D.updateScene(targetId, { data: { activeStoryboard: path } })
}

/** Attach user-uploaded storyboard images to a scene and set the last one as active. */
export function uploadStoryboards(sceneId: string, files: { name: string; bytes: Buffer; ext: string }[]) {
  if (!files.length) throw new Error('ไม่มีไฟล์')
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id)
  mkdirSync(dir, { recursive: true })
  const versions = ((sc.data.storyboards as (ImageRef & Record<string, unknown>)[] | undefined) ?? []).slice()
  for (const f of files) {
    const file = join(dir, `storyboard_upload_${Date.now()}_${randomUUID().slice(0, 8)}${f.ext}`)
    writeFileSync(file, f.bytes)
    versions.push({
      path: relative(D.DATA_DIR, file),
      name: `v${versions.length + 1}`,
      originalName: f.name,
      addedAt: new Date().toISOString(),
      source: 'upload' as const,
      cost: null,
      mock: false,
    })
  }
  return D.updateScene(sceneId, { data: { storyboards: versions, activeStoryboard: versions[versions.length - 1].path } })!
}

/** Crop caption strips from an existing storyboard version (generated or uploaded) into a `_clean.png` copy for video models. */
export async function stripStoryboardCaptions(sceneId: string, path: string) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const versions = ((sc.data.storyboards as (ImageRef & Record<string, unknown>)[] | undefined) ?? []).slice()
  const idx = versions.findIndex((v) => v.path === path)
  if (idx < 0) throw new Error('ไม่พบภาพนี้')
  const abs = resolve(D.DATA_DIR, path)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) throw new Error('ไม่พบไฟล์ภาพ')
  const rows = sceneLayout(sc, getSettings().videoModel).layout.rows
  let cleanAbs = abs.replace(/(\.[^.]+)$/, '_clean.png')
  if (cleanAbs === abs) cleanAbs = `${abs}_clean.png`
  let removed = await stripCaptions(abs, cleanAbs, rows).catch(() => null)
  if (!removed) removed = await stripCaptions(abs, cleanAbs).catch(() => null)
  if (!removed)
    throw new Error('ไม่พบแถบข้อความใต้ช่องในภาพนี้ — ตรวจว่าตาราง storyboard ด้านบนมีจำนวนแถวตรงกับภาพ หรือภาพนี้ไม่มีแถบข้อความ')
  const { cleanFailed: _drop, ...rest } = versions[idx]
  versions[idx] = { ...rest, clean: relative(D.DATA_DIR, cleanAbs) }
  return D.updateScene(sceneId, { data: { storyboards: versions } })!
}

/** Remove a storyboard version's `_clean.png` copy so the video model uses the original image as-is. */
export function clearStoryboardClean(sceneId: string, path: string) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const versions = ((sc.data.storyboards as (ImageRef & Record<string, unknown>)[] | undefined) ?? []).slice()
  const idx = versions.findIndex((v) => v.path === path)
  if (idx < 0) throw new Error('ไม่พบภาพนี้')
  const cleanRel = versions[idx].clean
  if (typeof cleanRel === 'string' && cleanRel) {
    const abs = resolve(D.DATA_DIR, cleanRel)
    if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
  }
  const { clean: _dropClean, cleanFailed: _dropFailed, ...rest } = versions[idx]
  versions[idx] = rest
  return D.updateScene(sceneId, { data: { storyboards: versions } })!
}
