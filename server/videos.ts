// Video generation through OpenRouter's Video API (POST /api/v1/videos → poll → download).
// One clip at a time. Every clip is planned, shown to the user with its price, and only runs after confirmation.
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as D from './db.ts'
import * as H from './history.ts'
import { secrets } from './secrets.ts'
import { getSettings, videoProviderOf, type VideoProviderId } from './settings.ts'
import * as WS from './wavespeed.ts'
import { mainImage, landmarkImage, castImage, mainAudio, locRefImage } from '../shared/mainImage.ts'
import { assertSeriesMediaPath, dataUrl, finish, getGeneration, patchCanvasNodeOutput, type Generation } from './images.ts'
import { maybeAutoReview } from './review.ts'
import { layoutById } from '../shared/storyboardLayout.ts'
import type { CanvasReviewSnapshot, CanvasVideoOverride } from '../shared/canvas.ts'
import { isMvProject, sceneHasSongAudio } from '../shared/fields.ts'
import { sceneRefs, validateForModel, validateI2VPrompt, normalizeVideoMode, refTag, GEMINI_OMNI, WAN_30, MAGI_2, HAPPY_WAN, type RefItem, type ValidationResult, type VideoMode } from '../shared/validate.ts'
import type { ImageRef } from '../shared/types.ts'

const run = promisify(execFile)
const API = 'https://openrouter.ai/api/v1'

// From GET /api/v1/videos/models + model pages (2026-11-29).
const SIZE: Record<string, Record<string, [number, number]>> = {
  '16:9': { '360p': [640, 360], '480p': [854, 480], '720p': [1280, 720], '1080p': [1920, 1080] },
  '9:16': { '360p': [360, 640], '480p': [480, 854], '720p': [720, 1280], '1080p': [1080, 1920] },
  '1:1': { '480p': [640, 640], '720p': [960, 960], '1080p': [1080, 1080] },
}
export const VIDEO_CAPS: Record<string, {
  durations: [number, number]
  resolutions: string[]
  aspects: string[]
  audioOptional: boolean
  perSecond: (res: string, w: number, h: number) => number
  priceNote: string
}> = {
  'bytedance/seedance-2.5': {
    durations: [4, 30],
    resolutions: ['480p', '720p', '1080p'],
    aspects: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    audioOptional: true,
    // video tokens = width × height × 24 fps ÷ 1024 per second; 854×480 → $0.1028/s, matching the model page
    perSecond: (res, w, h) => ((w * h * 24) / 1024) * (res === '1080p' ? 0.0000117 : 0.0000107),
    priceNote: 'คิดตาม video token (กว้าง×สูง×24fps÷1024 ต่อวินาที × $0.0000107) — 480p ≈ $0.103/วิ ตรงกับหน้าโมเดล',
  },
  'google/gemini-omni-1.2-flash': {
    durations: [3, 15],
    resolutions: ['360p', '720p', '1080p', '4K'],
    aspects: ['16:9', '9:16'],
    audioOptional: false,
    perSecond: (res) => ({ '360p': 0.023172, '720p': 0.069504, '1080p': 0.104256, '4K': 0.208512 })[res] ?? 0.104256,
    priceNote: 'ราคาต่อวินาที (รวมเสียง) ตามความละเอียด + ภาพอ้างอิงคิดเป็น input token เล็กน้อย',
  },
  // GET /api/v1/videos/models (2026-12-01): 2–30 s, 480p/720p/1080p, 6 aspects, audio on/off, priced per second.
  // Alibaba API reference: up to 10 reference images, cited as "Image N" in send order; PNG must have no alpha.
  'alibaba/wan-3.0': {
    durations: [2, 30],
    resolutions: ['480p', '720p', '1080p'],
    aspects: ['16:9', '4:3', '1:1', '3:4', '9:16', '21:9'],
    audioOptional: true,
    perSecond: (res) => ({ '480p': 0.05, '720p': 0.1, '1080p': 0.2 })[res] ?? 0.2,
    priceNote: 'ราคาต่อวินาทีตามความละเอียด (OpenRouter: 480p $0.05 · 720p $0.10 · 1080p $0.20)',
  },
  [MAGI_2]: {
    durations: [4, 30],
    resolutions: ['1080p'],
    aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    audioOptional: true,
    perSecond: () => 0.08,
    priceNote: 'WaveSpeed AI · 1080p คงที่ $0.08/วินาที (ไม่คิดค่าเสียงและภาพอ้างอิงเพิ่ม)',
  },
  [HAPPY_WAN]: {
    durations: [2, 45],
    resolutions: ['480p', '720p', '1080p'],
    aspects: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'],
    audioOptional: true,
    perSecond: (res) => ({ '480p': 0.0475, '720p': 0.095, '1080p': 0.19 })[res] ?? 0.095,
    priceNote: 'WaveSpeed AI · ราคาต่อวินาทีตามความละเอียด (480p $0.0475 · 720p $0.095 · 1080p $0.19 · ไม่คิดค่าเสียงและภาพอ้างอิงเพิ่ม)',
  },
}

export interface VideoPlan {
  sceneId: string
  seriesId: string
  title: string
  provider: VideoProviderId
  model: string
  mode: VideoMode
  resolution: string
  aspect: string
  duration: number
  audio: boolean
  prompt: string
  refs: (RefItem & { path: string | null; note?: string })[]
  frames?: { first: { path: string; name: string } | null; last: { path: string; name: string } | null }
  audioRefs: { n: number; id: string; name: string; path: string | null; duration?: number | null; category?: string }[]
  validation: ValidationResult
  estimate: { usd: number; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
  warnings: string[]
  running: string | null // id of a video generation already running (one at a time)
}

export interface StoryboardVersion extends ImageRef {
  captions?: string | null
  clean?: string
  cleanFailed?: boolean
}

/** Pick the active storyboard version and prefer its caption-stripped copy (`clean`) when it exists on disk. */
export function activeStoryboard(data: Record<string, unknown>): {
  path: string | null
  original: string | null
  cleaned: boolean
  cleanFailed: boolean
} {
  const versions = (data.storyboards as StoryboardVersion[] | undefined) ?? []
  const active = data.activeStoryboard as string | undefined
  const v = (active && versions.find((x) => x.path === active)) || versions[versions.length - 1]
  if (!v) return { path: null, original: null, cleaned: false, cleanFailed: false }
  if (v.clean) {
    const abs = resolve(D.DATA_DIR, v.clean)
    if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs))
      return { path: v.clean, original: v.path, cleaned: true, cleanFailed: false }
    return { path: v.path, original: v.path, cleaned: false, cleanFailed: !!v.captions }
  }
  return { path: v.path, original: v.path, cleaned: false, cleanFailed: !!v.cleanFailed }
}

function resolveCanvasStoryboardRef(data: Record<string, unknown>, safePath: string) {
  const versions = (data.storyboards as StoryboardVersion[] | undefined) ?? []
  const v = versions.find((x) => x.path === safePath || x.clean === safePath)
  if (!v) return { path: safePath, note: undefined as string | undefined, cleanFailed: false }
  if (v.clean) {
    const abs = resolve(D.DATA_DIR, v.clean)
    if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) {
      return { path: v.clean, note: 'ตัดแถบข้อความแล้ว', cleanFailed: false }
    }
    return { path: v.path, note: undefined, cleanFailed: !!v.captions }
  }
  return { path: v.path, note: undefined, cleanFailed: !!v.cleanFailed }
}

export function planVideo(sceneId: string, canvas?: CanvasVideoOverride): VideoPlan {
  const s = getSettings()
  const caps = VIDEO_CAPS[s.videoModel]
  if (!caps) throw new Error('โมเดลวิดีโอไม่รองรับ')
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const series = D.getSeries(ep.seriesId)!
  const mode: VideoMode = canvas
    ? normalizeVideoMode(canvas.mode)
    : normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path)
  const readFrame = (raw: unknown): { path: string; name: string } | null => {
    if (!raw || typeof raw !== 'object') return null
    const p = (raw as { path?: unknown }).path
    if (typeof p !== 'string' || !p.trim()) return null
    try {
      const safe = assertSeriesMediaPath(series.id, p)
      return { path: safe, name: String((raw as { name?: unknown }).name ?? 'frame') }
    } catch {
      return null
    }
  }
  const frames =
    mode === 'image'
      ? { first: readFrame(canvas ? canvas.frames?.first : sc.data.firstFrame), last: null }
      : mode === 'start-end'
        ? {
            first: readFrame(canvas ? canvas.frames?.first : sc.data.firstFrame),
            last: readFrame(canvas ? canvas.frames?.last : sc.data.lastFrame),
          }
        : undefined

  let refs: (RefItem & { path: string | null; note?: string })[]
  let hasCleanFailedSb = false
  if (mode !== 'reference') {
    refs = []
  } else if (canvas) {
    refs = canvas.refs.map((r, i) => {
      const base: RefItem = {
        n: i + 1,
        kind: r.kind,
        id: r.id,
        name: r.name,
        ...(r.outfit ? { outfit: r.outfit } : {}),
        ...(r.outfitByText ? { outfitByText: r.outfitByText } : {}),
      }
      if (!r.path) return { ...base, path: null }
      const safePath = assertSeriesMediaPath(series.id, r.path)
      if (r.kind === 'storyboard') {
        const sb = resolveCanvasStoryboardRef(sc.data, safePath)
        if (sb.cleanFailed) hasCleanFailedSb = true
        return { ...base, path: sb.path, ...(sb.note ? { note: sb.note } : {}) }
      }
      return { ...base, path: safePath }
    })
  } else {
    const all = [...D.listAssets(series.id, 'characters'), ...D.listAssets(series.id, 'locations'), ...D.listAssets(series.id, 'props')]
    const byId = Object.fromEntries(all.map((a) => [a.id, a]))
    const useSb = sc.data.useStoryboard !== false
    const sb = useSb ? activeStoryboard(sc.data) : { path: null, cleaned: false, cleanFailed: false }
    hasCleanFailedSb = useSb && sb.cleanFailed
    refs = sceneRefs(sc, Object.fromEntries(all.map((a) => [a.id, a.name])), byId).map((r) => ({
      ...r,
      ...(r.kind === 'storyboard' && sb.cleaned ? { note: 'ตัดแถบข้อความแล้ว' } : {}),
      path:
        r.kind === 'storyboard'
          ? sb.path
          : r.kind === 'prevframe'
            ? ((sc.data.prevFrame as { path?: string } | null | undefined)?.path ?? null)
          : r.kind === 'landmark'
            ? (r.id && byId[r.id] ? (landmarkImage(byId[r.id], r.name)?.path ?? null) : null)
            : r.kind === 'character' && r.id && byId[r.id] ? (castImage(sc, byId[r.id])?.path ?? null) // the scene's outfit
            : r.kind === 'location' && r.id && byId[r.id] ? (locRefImage(byId[r.id], r.layer)?.path ?? null) // the layer picture
            : r.id && byId[r.id] ? (mainImage(byId[r.id])?.path ?? null) : null,
    }))
  }
  const prompt = (canvas ? canvas.prompt : String(sc.data.videoPrompt ?? '')).trim()
  const aspect = String(series.data.aspect ?? '16:9')
  const resolution = caps.resolutions.includes(s.videoResolution) ? s.videoResolution : caps.resolutions[0]
  const duration = sc.duration
  const audio = caps.audioOptional ? s.videoAudio : true
  const audioAssets = D.listAssets(series.id, 'audios')
  const audioById = Object.fromEntries(audioAssets.map((a) => [a.id, a]))
  const audioRefs = mode !== 'reference'
    ? []
    : (sc.audioIds ?? []).map((id, i) => {
        const a = audioById[id]
        const f = a ? mainAudio(a) : null
        return {
          n: i + 1,
          id,
          name: a?.name ?? '?',
          path: f?.path ?? null,
          duration: f?.duration ?? null,
          category: typeof a?.data.category === 'string' ? a.data.category : undefined,
        }
      })
  const problems: string[] = []
  const warnings: string[] = []
  const isMv = isMvProject(series.data) || sceneHasSongAudio(sc.audioIds, audioById)
  const validation =
    mode === 'image'
      ? validateI2VPrompt(prompt, duration, false, isMv)
      : mode === 'start-end'
        ? validateI2VPrompt(prompt, duration, true, isMv)
        : validateForModel(s.videoModel, prompt, refs, duration, audioRefs.length, isMv)

  if (!prompt) problems.push('ยังไม่มี prompt วิดีโอ')
  if (validation.errors.length) problems.push(`prompt ไม่ผ่านตัวตรวจ ${validation.errors.length} ข้อ — แก้ก่อน`)
  if (mode === 'image') {
    if (!frames?.first?.path) problems.push('โหมด Image ต้องมีภาพตั้งต้น 1 ภาพก่อน (อัปโหลดหรือสร้างภาพในแท็บ 2)')
  } else if (mode === 'start-end') {
    if (!frames?.first?.path) problems.push('โหมด Start → End ต้องมีภาพเฟรมเริ่มต้น (Start Frame) ก่อน')
    if (!frames?.last?.path) problems.push('โหมด Start → End ต้องมีภาพเฟรมสิ้นสุด (End Frame) ก่อน')
  } else {
    if (hasCleanFailedSb)
      warnings.push('ตัดแถบข้อความใต้ช่องของ storyboard นี้อัตโนมัติไม่สำเร็จ — จะส่งภาพต้นฉบับที่มีข้อความไปให้โมเดลวิดีโอ (โมเดลอาจคัดลอกข้อความเข้าวิดีโอ แนะนำให้สร้าง storyboard ใหม่)')
    if (!canvas && sc.locationId && !refs.some((r) => r.kind === 'location' || r.kind === 'landmark')) {
      warnings.push('ไม่ได้ส่งภาพของสถานที่เลย (ไม่ได้ติ๊กส่งภาพชั้นไหน และไม่มีจุดที่ส่งรูป)')
    }
    for (const r of refs) if (!r.path) problems.push(`${refTag(s.videoModel, r.n) ?? `ภาพที่ ${r.n}`} ยังไม่มีภาพ (${r.kind === 'storyboard' ? 'storyboard' : r.kind === 'prevframe' ? 'เฟรมสุดท้ายของซีนก่อนหน้า — ดึงใหม่' : r.kind === 'custom' ? `ภาพอัปโหลด ${r.name}` : `ภาพหลักของ ${r.name} — อัปโหลดหรือสร้าง sheet ในหน้าของมัน`})`)
    if (s.videoModel === MAGI_2) {
      if (audioRefs.length > 5) problems.push(`MAGI-2 รับไฟล์เสียงอ้างอิงได้ไม่เกิน 5 ไฟล์ (ซีนนี้แนบ ${audioRefs.length})`)
      for (const ar of audioRefs) if (!ar.path) problems.push(`@Audio${ar.n} (${ar.name}) ยังไม่มีไฟล์เสียง — อัปโหลดในหน้าเสียงก่อน`)
    } else if (s.videoModel === HAPPY_WAN) {
      if (refs.length === 0 && audioRefs.length === 0) {
        problems.push('HappyWan Reference-to-Video ต้องแนบภาพหรือเสียงอ้างอิงอย่างน้อย 1 ไฟล์')
      }
      if (audioRefs.length > 10) problems.push(`HappyWan รับไฟล์เสียงอ้างอิงได้ไม่เกิน 10 ไฟล์ (ซีนนี้แนบ ${audioRefs.length})`)
      let totalAudioSec = 0
      for (const ar of audioRefs) {
        if (!ar.path) problems.push(`<Audio ${ar.n}> (${ar.name}) ยังไม่มีไฟล์เสียง — อัปโหลดในหน้าเสียงก่อน`)
        if (ar.duration != null) {
          totalAudioSec += ar.duration
          if (ar.duration < 2 || ar.duration > 45) {
            warnings.push(`<Audio ${ar.n}> (${ar.name}) ยาว ${ar.duration} วิ — HappyWan แนะนำไฟล์เสียงละ 2–45 วิ`)
          }
        }
      }
      if (totalAudioSec > 45) {
        warnings.push(`ความยาวไฟล์เสียงรวมกัน ${totalAudioSec.toFixed(1)} วิ (HappyWan รับรวมไม่เกิน 45 วิ — ส่วนเกินอาจถูกตัดระหว่างประมวลผล)`)
      }
    } else if (audioRefs.length > 0) {
      warnings.push(`โมเดล ${s.videoModel} ไม่รองรับการแนบไฟล์เสียงอ้างอิงตรงๆ — ระบบจะใช้คำบรรยายเสียงใน prompt แทน`)
    }
  }
  if (duration < caps.durations[0] || duration > caps.durations[1]) problems.push(`โมเดลนี้ทำได้ ${caps.durations[0]}–${caps.durations[1]} วิ แต่ซีนยาว ${duration} วิ`)
  if (!caps.aspects.includes(aspect)) problems.push(`โมเดลนี้ไม่รองรับสัดส่วน ${aspect}`)
  // Gemini Omni with reference images: 3–10 s and at most 10 images (Runware docs, reference-driven video)
  const provider = videoProviderOf(s.videoModel)
  if (s.videoModel === GEMINI_OMNI && refs.length && duration > 10) problems.push(`Gemini Omni ที่แนบภาพอ้างอิงทำได้ไม่เกิน 10 วิ แต่ซีนยาว ${duration} วิ`)
  if (s.videoModel === GEMINI_OMNI && refs.length > 10) problems.push(`Gemini Omni รับภาพอ้างอิงได้ไม่เกิน 10 ภาพ (ซีนนี้แนบ ${refs.length})`)
  if (s.videoModel === WAN_30 && refs.length > 10) problems.push(`Wan 3.0 รับภาพอ้างอิงได้ไม่เกิน 10 ภาพ (ซีนนี้แนบ ${refs.length})`)
  if (s.videoModel === MAGI_2 && refs.length > 10) problems.push(`MAGI-2 รับภาพอ้างอิงได้ไม่เกิน 10 ภาพ (ซีนนี้แนบ ${refs.length})`)
  if (s.videoModel === HAPPY_WAN && refs.length > 50) problems.push(`HappyWan รับภาพอ้างอิงได้ไม่เกิน 50 ภาพ (ซีนนี้แนบ ${refs.length})`)
  if (caps.resolutions.length > 1 && s.videoResolution !== resolution) problems.push(`โมเดลนี้ไม่มี ${s.videoResolution} — เปลี่ยนที่หน้าตั้งค่า`)
  const hasKey = provider === 'wavespeed' ? !!secrets.getWavespeedKey() : !!secrets.getOpenRouterKey()
  if (!hasKey && !s.mockGeneration) {
    problems.push(provider === 'wavespeed' ? 'ยังไม่ได้ใส่ WaveSpeed API key (หน้าตั้งค่า)' : 'ยังไม่ได้ใส่ OpenRouter API key')
  }
  const runningRow = D.db.prepare(`SELECT id FROM generations WHERE media='video' AND status='running' LIMIT 1`).get() as { id: string } | undefined

  const [w, h] = SIZE[aspect]?.[resolution] ?? [854, 480]
  const usd = caps.perSecond(resolution, w, h) * duration
  const takes = (sc.data.takes as unknown[] | undefined) ?? []
  const draftRes = caps.resolutions[0]
  if (!s.mockGeneration && takes.length === 0 && caps.resolutions.length > 1 && resolution !== draftRes) {
    const [dw, dh] = SIZE[aspect]?.[draftRes] ?? [854, 480]
    const draftUsd = caps.perSecond(draftRes, dw, dh) * duration
    warnings.push(
      `แนะนำเริ่มจากความละเอียด Draft (${draftRes}, ประมาณ $${draftUsd.toFixed(3)}) ก่อน — ซีนนี้ยังไม่มี take มาก่อน ลองเช็กการแสดงและมุมกล้องในราคาประหยัดก่อนค่อยปรับเป็น ${resolution} (ประมาณ $${usd.toFixed(3)}) ที่หน้าตั้งค่า · กดยืนยันต่อได้เลยถ้าต้องการสร้าง ${resolution} ทันที`,
    )
  }
  return {
    sceneId, seriesId: series.id, title: `${canvas ? '(Canvas) ' : ''}${sc.title} · EP${String(ep.number).padStart(2, '0')}`, provider, model: s.videoModel,
    mode, resolution, aspect, duration, audio, prompt, refs, ...(frames ? { frames } : {}), audioRefs, validation,
    estimate: { usd, basis: `${caps.priceNote} · ${duration} วิ × $${caps.perSecond(resolution, w, h).toFixed(4)}` },
    mock: s.mockGeneration, hasKey, problems, warnings, running: runningRow?.id ?? null,
  }
}

export function startVideo(sceneId: string, confirmedPrompt: string, confirmedUsd: number, canvas?: CanvasVideoOverride): Generation {
  const plan = planVideo(sceneId, canvas)
  if (plan.running) throw new Error('มีวิดีโอกำลังสร้างอยู่ — สร้างได้ทีละคลิป')
  if (plan.problems.length) throw new Error(plan.problems.join(' · '))
  if (confirmedPrompt.trim() !== plan.prompt) throw new Error('prompt เปลี่ยนไประหว่างยืนยัน — เปิดหน้ายืนยันใหม่')
  if (Math.abs(confirmedUsd - plan.estimate.usd) > 0.0005) throw new Error('ราคาเปลี่ยนไประหว่างยืนยัน — เปิดหน้ายืนยันใหม่')
  const id = randomUUID()
  let canvasExtra: Record<string, unknown> = {}
  if (canvas) {
    const origSb = canvas.refs.find((r) => r.kind === 'storyboard' && r.path)
    const sbp = canvas.storyboardContext?.prompt?.trim() ?? ''
    const panelNums = [...sbp.matchAll(/^\s*panel\s+(\d+)\s*[:.]/gim)].map((m) => Number(m[1]))
    const sbPanels = panelNums.length ? Math.max(...panelNums) : canvas.storyboardContext?.layout ? layoutById(canvas.storyboardContext.layout)?.panels : undefined
    const canvasReview: CanvasReviewSnapshot = {
      prompt: plan.prompt,
      storyboardPath: origSb?.path ? assertSeriesMediaPath(plan.seriesId, origSb.path) : null,
      ...(sbp ? { storyboardPrompt: sbp } : {}),
      ...(sbPanels ? { storyboardPanels: sbPanels } : {}),
      refs: canvas.refs
        .filter((r): r is typeof r & { path: string } => r.kind !== 'storyboard' && !!r.path)
        .map((r) => ({
          kind: r.kind,
          name: r.name,
          path: assertSeriesMediaPath(plan.seriesId, r.path),
          ...(r.outfit ? { outfit: r.outfit } : {}),
          ...(r.outfitByText ? { outfitByText: r.outfitByText } : {}),
        })),
    }
    canvasExtra = { canvasNodeId: canvas.nodeId, canvasReview }
  }
  const params = {
    provider: plan.provider, mode: plan.mode, resolution: plan.resolution, aspect: plan.aspect, duration: plan.duration, audio: plan.audio,
    ...(canvas ? canvasExtra : { promptVersion: H.versionForGeneration(sceneId, 'videoPrompt') }),
  }
  D.db.prepare(`INSERT INTO generations (id,series_id,target_kind,target_id,purpose,media,model,params,prompt,refs,mock,status,estimate,created_at)
    VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
    id, plan.seriesId, 'scene', sceneId, 'video', 'video', plan.model, JSON.stringify(params), plan.prompt,
    JSON.stringify(plan.refs.map((r) => r.path)), plan.mock ? 1 : 0, 'running', plan.estimate.usd, new Date().toISOString(),
  )
  void (plan.mock ? runMock(id, plan) : submit(id, plan)).catch((e: Error) => finish(id, { status: 'error', error: e.message }))
  return getGeneration(id)!
}

function setParams(id: string, patch: Record<string, unknown>) {
  const g = getGeneration(id)!
  D.db.prepare('UPDATE generations SET params=? WHERE id=?').run(JSON.stringify({ ...g.params, ...patch }), id)
}

/** Wan 3.0 / HappyWan reject PNGs with an alpha channel: send those as JPEG copies (kept in data/tmp). */
export async function opaqueRef(path: string, model: string) {
  if ((model !== WAN_30 && model !== HAPPY_WAN) || !/\.png$/i.test(path)) return path
  const abs = resolve(D.DATA_DIR, path)
  const head = readFileSync(abs).subarray(0, 26)
  if (head[25] !== 4 && head[25] !== 6) return path // PNG colour type 4/6 = has alpha
  const dir = join(D.DATA_DIR, 'tmp', 'refs')
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `${createHash('sha1').update(abs).digest('hex').slice(0, 16)}.jpg`)
  if (!existsSync(out)) await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', abs, '-vf', 'format=rgb24', '-q:v', '2', out])
  return relative(D.DATA_DIR, out)
}

async function submit(id: string, plan: VideoPlan) {
  if (plan.provider === 'wavespeed') {
    if (plan.model === HAPPY_WAN) {
      if (plan.mode !== 'reference') {
        const firstP = await opaqueRef(plan.frames!.first!.path, plan.model)
        const lastP = plan.mode === 'start-end' && plan.frames?.last?.path ? await opaqueRef(plan.frames.last.path, plan.model) : undefined
        const { jobId } = await WS.submitHappyWanI2V({
          prompt: plan.prompt,
          firstImageAbsPath: resolve(D.DATA_DIR, firstP),
          ...(lastP ? { lastImageAbsPath: resolve(D.DATA_DIR, lastP) } : {}),
          resolution: plan.resolution,
          duration: plan.duration,
          aspect: plan.aspect,
          audio: plan.audio,
        })
        setParams(id, { jobId })
        await pollWavespeed(id, jobId, plan.estimate.usd)
        return
      }
      const refPaths = await Promise.all(plan.refs.map((r) => opaqueRef(r.path!, plan.model)))
      const imageAbsPaths = refPaths.map((p) => resolve(D.DATA_DIR, p))
      const audioAbsPaths = plan.audioRefs.filter((a) => a.path).map((a) => resolve(D.DATA_DIR, a.path!))
      const { jobId } = await WS.submitHappyWan({
        prompt: plan.prompt,
        imageAbsPaths,
        audioAbsPaths,
        resolution: plan.resolution,
        duration: plan.duration,
        aspect: plan.aspect,
        audio: plan.audio,
      })
      setParams(id, { jobId }) // stored so polling can resume after a server restart
      await pollWavespeed(id, jobId, plan.estimate.usd)
      return
    }
    if (plan.mode !== 'reference') {
      const { jobId } = await WS.submitMagi2I2V({
        prompt: plan.prompt,
        firstImageAbsPath: resolve(D.DATA_DIR, plan.frames!.first!.path),
        lastImageAbsPath: plan.mode === 'start-end' && plan.frames?.last?.path ? resolve(D.DATA_DIR, plan.frames.last.path) : undefined,
        duration: plan.duration,
        aspect: plan.aspect,
        audio: plan.audio,
      })
      setParams(id, { jobId })
      await pollWavespeed(id, jobId, plan.estimate.usd)
      return
    }
    const imageAbsPaths = plan.refs.map((r) => resolve(D.DATA_DIR, r.path!))
    const audioAbsPaths = plan.audioRefs.filter((a) => a.path).map((a) => resolve(D.DATA_DIR, a.path!))
    const { jobId } = await WS.submitMagi2({
      prompt: plan.prompt,
      imageAbsPaths,
      audioAbsPaths,
      duration: plan.duration,
      aspect: plan.aspect,
      audio: plan.audio,
    })
    setParams(id, { jobId }) // stored so polling can resume after a server restart
    await pollWavespeed(id, jobId, plan.estimate.usd)
    return
  }
  const body: Record<string, unknown> = {
    model: plan.model,
    prompt: plan.prompt,
    duration: plan.duration,
    resolution: plan.resolution,
    aspect_ratio: plan.aspect,
    generate_audio: plan.audio,
  }
  if (plan.mode !== 'reference') {
    const firstP = await opaqueRef(plan.frames!.first!.path, plan.model)
    const frameImages: Record<string, unknown>[] = [
      { type: 'image_url', image_url: { url: dataUrl(firstP) }, frame_type: 'first_frame' },
    ]
    if (plan.mode === 'start-end' && plan.frames?.last?.path) {
      const lastP = await opaqueRef(plan.frames.last.path, plan.model)
      frameImages.push({ type: 'image_url', image_url: { url: dataUrl(lastP) }, frame_type: 'last_frame' })
    }
    body.frame_images = frameImages
  } else {
    const refPaths = await Promise.all(plan.refs.map((r) => opaqueRef(r.path!, plan.model)))
    body.input_references = refPaths.map((p) => ({ type: 'image_url', image_url: { url: dataUrl(p) } }))
  }
  const r = await fetch(`${API}/videos`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${secrets.getOpenRouterKey()}`, 'Content-Type': 'application/json', 'X-Title': 'Series Studio' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  })
  const json = (await r.json().catch(() => ({}))) as { id?: string; error?: { message?: string } }
  if (!r.ok || !json.id) throw new Error(`OpenRouter ${r.status}: ${json.error?.message ?? 'ส่งงานไม่สำเร็จ'}`)
  setParams(id, { jobId: json.id }) // stored so polling can resume after a server restart
  await poll(id, json.id)
}

async function pollWavespeed(id: string, jobId: string, fallbackCost: number | null) {
  const { bytes, cost } = await WS.pollPrediction(jobId, (status) => setParams(id, { remoteStatus: status }))
  await saveTake(id, bytes, cost ?? fallbackCost)
}

async function poll(id: string, jobId: string) {
  const headers = { Authorization: `Bearer ${secrets.getOpenRouterKey()}` }
  const started = Date.now()
  for (;;) {
    await new Promise((res) => setTimeout(res, 8000))
    const r = await fetch(`${API}/videos/${jobId}`, { headers, signal: AbortSignal.timeout(30_000) }).catch(() => null)
    if (!r) continue
    const j = (await r.json().catch(() => ({}))) as { status?: string; error?: string | { message?: string }; usage?: { cost?: number } }
    if (r.status === 404) throw new Error('OpenRouter ไม่พบงานนี้แล้ว')
    setParams(id, { remoteStatus: j.status })
    if (j.status === 'completed') {
      const v = await fetch(`${API}/videos/${jobId}/content`, { headers, signal: AbortSignal.timeout(300_000) })
      if (!v.ok) throw new Error(`โหลดวิดีโอไม่สำเร็จ (${v.status})`)
      await saveTake(id, Buffer.from(await v.arrayBuffer()), typeof j.usage?.cost === 'number' ? j.usage.cost : null)
      return
    }
    if (j.status === 'failed' || j.status === 'cancelled' || j.status === 'expired') {
      const msg = typeof j.error === 'string' ? j.error : j.error?.message
      throw new Error(`งาน ${j.status}${msg ? `: ${msg}` : ''} (งานที่ล้มเหลวไม่ถูกคิดเงิน)`)
    }
    if (Date.now() - started > 45 * 60_000) throw new Error('รอเกิน 45 นาที — ตรวจที่ OpenRouter')
  }
}

async function runMock(id: string, plan: VideoPlan) {
  const [w, h] = SIZE[plan.aspect]?.[plan.resolution] ?? [854, 480]
  const tmp = join(D.DATA_DIR, `mock_${id}.mp4`)
  await new Promise((r) => setTimeout(r, 2000))
  await run('ffmpeg', [
    '-y', '-loglevel', 'error', '-f', 'lavfi', '-i', `testsrc2=size=${w}x${h}:rate=24:duration=${plan.duration}`,
    '-f', 'lavfi', '-i', `sine=frequency=440:duration=${plan.duration}`,
    '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-shortest', tmp,
  ])
  const { readFileSync, rmSync } = await import('node:fs')
  const bytes = readFileSync(tmp)
  rmSync(tmp)
  await saveTake(id, bytes, 0)
}

async function saveTake(id: string, bytes: Buffer, cost: number | null) {
  const g = getGeneration(id)!
  const sc = D.getScene(g.targetId)
  if (!sc) throw new Error('ซีนถูกลบระหว่างสร้าง')
  const dir = join(D.DATA_DIR, 'series', g.seriesId, 'scenes', sc.id)
  mkdirSync(dir, { recursive: true })
  const takes = ((sc.data.takes as ImageRef[] | undefined) ?? []).slice()
  const file = join(dir, `take${takes.length + 1}${g.mock ? '_mock' : ''}.mp4`)
  writeFileSync(file, bytes)
  const canvasNodeId = typeof g.params.canvasNodeId === 'string' && g.params.canvasNodeId ? g.params.canvasNodeId : undefined
  const ref = {
    path: relative(D.DATA_DIR, file), name: `take ${takes.length + 1}`, addedAt: new Date().toISOString(),
    genId: id, model: g.model, cost, mock: g.mock, params: g.params, promptVersion: (g.params.promptVersion as number | null | undefined) ?? null,
    ...(canvasNodeId ? { canvasNodeId } : {}),
  }
  takes.push(ref)
  const patchedCanvas = canvasNodeId ? patchCanvasNodeOutput(sc.data.canvas, canvasNodeId, ref.path, id) : undefined
  D.updateScene(sc.id, { data: { takes, activeTake: ref.path, ...(patchedCanvas ? { canvas: patchedCanvas } : {}) } })
  maybeAutoReview(sc.id, ref.path)
  finish(id, { status: 'done', cost, output: ref.path })
}

/** After a server restart: keep polling real jobs that were still running; mock jobs are marked failed. */
export function resumeVideoJobs() {
  const rows = D.db.prepare(`SELECT id FROM generations WHERE media='video' AND status='running'`).all() as { id: string }[]
  for (const { id } of rows) {
    const g = getGeneration(id)!
    const jobId = g.params.jobId as string | undefined
    const provider = (g.params.provider as VideoProviderId | undefined) ?? 'openrouter'
    if (g.mock || !jobId) {
      finish(id, { status: 'error', error: 'server เริ่มใหม่ระหว่างส่งงาน — ถ้าไม่ใช่โหมดทดสอบ ตรวจที่ผู้ให้บริการว่ามีงานค้างไหม' })
      continue
    }
    const p = provider === 'wavespeed' ? pollWavespeed(id, jobId, g.estimate) : poll(id, jobId)
    void p.catch((e: Error) => finish(id, { status: 'error', error: e.message }))
  }
}

export interface TakeNote { stars: number; note: string; at: string }
/** The user's own verdict on a take: 0–5 stars (0 = none) and a short note on what is wrong or right. Stored on the
 *  scene as data.takeNotes[<take path>]; the AI prompt rewrite reads them (prompts.ts) to fix what went wrong. */
export function setTakeNote(sceneId: string, path: string, p: { stars?: number; note?: string }) {
  const sc = D.getScene(sceneId)
  if (!sc || !((sc.data.takes as ImageRef[] | undefined) ?? []).some((t) => t.path === path)) throw new Error('ไม่พบ take นี้')
  const all = { ...((sc.data.takeNotes as Record<string, TakeNote> | undefined) ?? {}) }
  const cur = all[path] ?? { stars: 0, note: '', at: '' }
  const stars = p.stars === undefined ? cur.stars : Math.round(Number(p.stars))
  if (!Number.isFinite(stars) || stars < 0 || stars > 5) throw new Error('ดาวต้องเป็น 0–5')
  const note = p.note === undefined ? cur.note : String(p.note).slice(0, 2000)
  if (!stars && !note.trim()) delete all[path]
  else all[path] = { stars, note, at: new Date().toISOString() }
  return D.updateScene(sceneId, { data: { takeNotes: all } })
}

export function setActiveTake(sceneId: string, path: string) {
  const sc = D.getScene(sceneId)
  if (!sc || !((sc.data.takes as ImageRef[] | undefined) ?? []).some((t) => t.path === path)) throw new Error('ไม่พบ take นี้')
  return D.updateScene(sceneId, { data: { activeTake: path } })
}
