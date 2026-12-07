import { landmarkImage, sceneOutfit, outfitImage } from './mainImage.ts'
// Code-level checker for Seedance video prompts ("Prompt style — MUST").
// Runs in the browser (live) and on the server (after the AI writes a prompt).

export interface RefItem {
  n: number // @imgN
  kind: 'storyboard' | 'prevframe' | 'character' | 'location' | 'landmark' | 'prop' | 'custom'
  id: string | null
  name: string
  /** character only: the outfit this scene puts them in (absent = main outfit) */
  outfit?: string
  /** character only: that outfit has no picture of its own — the main image is attached and the outfit is given in
   *  words (this is its description) */
  outfitByText?: string
}

export interface ValidationResult {
  errors: string[]
  warnings: string[]
}

/** Shared production-lock checks across all video models (duration budget, lens/focus, lip-sync, stability). */
export function checkProductionLocks(prompt: string, duration: number, warnings: string[]) {
  if (!prompt.trim()) return

  // 1. Duration budget for spoken dialogue + reaction pauses + opening/ending breath (deduplicate repeated quotes)
  const seenQuotes = new Set<string>()
  const quotes: string[] = []
  for (const m of prompt.matchAll(/"([^"\n]{2,300})"|“([^”\n]{2,300})”|\{([^}\n]{2,300})\}/g)) {
    const q = (m[1] ?? m[2] ?? m[3] ?? '').trim()
    const key = q.toLowerCase()
    if (!q || seenQuotes.has(key)) continue
    seenQuotes.add(key)
    quotes.push(q)
  }
  if (quotes.length > 0) {
    const speechSec = quotes.reduce((sum, q) => sum + Math.max(0.9, q.replace(/\s+/g, '').length * 0.12), 0)
    const pauseSec = quotes.length > 1 ? (quotes.length - 1) * 0.5 : 0
    const est = Math.round((speechSec + pauseSec + 1.5) * 10) / 10
    if (est > duration + 0.8) {
      warnings.push(
        `บทพูด ${quotes.length} ช่วงอาจแน่นเกินไปสำหรับ ${duration} วิ (ประเมินจังหวะธรรมชาติ ~${est} วิ) — แนะนำเพิ่มความยาวซีนเป็น ${Math.ceil(est)} วิขึ้นไป หรือแยกเป็นคลิปละ 1 ประโยค (ไม่แนะนำให้เร่งความเร็วพูดภาษาไทย)`,
      )
    }
    if (!/lip[- ]?sync|mouth.*closed|only .*lips move/i.test(prompt)) {
      warnings.push('มีบทพูด แต่ยังไม่ได้ระบุการคุม lip sync / ห้ามคนฟังขยับปาก')
    }
  }

  // 2. Camera lens & focus lock
  if (!/\b\d+\s*mm\b|\blens\b|depth of field|\bfocus\b/i.test(prompt)) {
    warnings.push('ยังไม่ได้ระบุระยะเลนส์หรือการคุมโฟกัส (เช่น 35mm lens, fixed focus)')
  }

  // 3. Temporal / anatomy consistency lock
  if (!/morph|flicker|warp|anatom|distort|clipping|teleport/i.test(prompt)) {
    warnings.push('ยังไม่ได้ระบุข้อห้ามด้านความเสถียร/กายวิภาค (เช่น no morphing, flickering, clipping)')
  }
}

const REQUIRED = ['Generation Goal', 'Reference Asset Roles', 'Event Script']
const RECOMMENDED = ['Visual Style', 'Subjects and Relationships', 'Sound', 'Maintain Consistency']

export function validateVideoPrompt(prompt: string, refs: RefItem[], duration: number): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  const lines = prompt.replace(/\r/g, '').split('\n')

  // ---- headings ----
  const sections = new Map<string, string[]>()
  let current: string | null = null
  lines.forEach((raw, i) => {
    const line = raw.trim()
    const m = line.match(/【([^】]+)】/)
    if (m) {
      if (line !== `【${m[1]}】`) errors.push(`บรรทัด ${i + 1}: หัวข้อ 【${m[1]}】 ต้องอยู่บรรทัดเดียวโดยไม่มีข้อความอื่น`)
      current = m[1].trim()
      if (sections.has(current)) warnings.push(`หัวข้อ 【${current}】 ซ้ำ`)
      sections.set(current, [])
      if (i > 0 && lines[i - 1].trim() !== '') warnings.push(`ควรเว้นบรรทัดว่างก่อน 【${current}】`)
      return
    }
    if (current) sections.get(current)!.push(line)
    else if (line) errors.push(`บรรทัด ${i + 1}: มีข้อความก่อนหัวข้อแรก`)
  })
  for (const h of REQUIRED) if (!sections.has(h)) errors.push(`ไม่มีหัวข้อ 【${h}】`)
  for (const h of RECOMMENDED) if (!sections.has(h)) warnings.push(`ไม่มีหัวข้อ 【${h}】 (แนะนำให้มี)`)

  // ---- forbidden parameters ----
  const forbidden: [RegExp, string][] = [
    [/\b(360p|480p|720p|1080p|4k)\b|resolution/i, 'ความละเอียด'],
    [/frame rate|\b\d+\s*fps\b/i, 'frame rate'],
  ]
  for (const [re, what] of forbidden) if (re.test(prompt)) warnings.push(`ระบุ${what}ใน prompt (แอปจะใช้ค่าที่ตั้งใน Settings ตอนเจนผ่านระบบ)`)

  // ---- brand names: Gemini Omni drew an "ARRI" logo from "ARRI 35mm look" (real test 2026-11-29) ----
  const brand = prompt.match(/\b(ARRI|Alexa|RED Komodo|RED V-Raptor|Sony Venice|Canon|Nikon|Kodak|Fujifilm|Panavision|Cooke|Zeiss|Leica|Blackmagic)\b/i)
  if (brand) warnings.push(`มีชื่อยี่ห้อ "${brand[1]}" — โมเดลอาจวาดเป็นโลโก้บนภาพ (เคยเกิดจริง) ควรเขียนเป็นคำบรรยายลุคแทน`)

  // ---- @img mentions ----
  const mentioned = new Set([...prompt.matchAll(/@img(\d+)/gi)].map((m) => Number(m[1])))
  for (const n of mentioned) if (!refs.some((r) => r.n === n)) errors.push(`@img${n} ไม่มีไฟล์แนบ (แนบ ${refs.length} ไฟล์)`)
  const unused = (sections.get('Unused Assets') ?? []).join(' ')
  for (const r of refs) {
    if (!mentioned.has(r.n)) warnings.push(`@img${r.n} (${r.name}) ไม่ได้ใช้ใน prompt`)
    else if (unused.includes(`@img${r.n}`) && !(sections.get('Reference Asset Roles') ?? []).join(' ').includes(`@img${r.n}`))
      warnings.push(`@img${r.n} (${r.name}) อยู่ใน Unused Assets — จะไม่ถูกใช้`)
  }

  // ---- asset roles: one asset per line ----
  for (const line of sections.get('Reference Asset Roles') ?? []) {
    if (!line) continue
    const lead = line.match(/^@img(\d+)\b/i)
    if (!lead) {
      warnings.push(`บรรทัดใน Asset Roles ไม่ได้ขึ้นต้นด้วย @img: "${line.slice(0, 50)}…"`)
      continue
    }
    const others = new Set([...line.matchAll(/@img(\d+)/gi)].map((m) => m[1]).filter((n) => n !== lead[1]))
    if (others.size) warnings.push(`@img${lead[1]}: บรรทัดเดียวพูดถึงหลาย asset (${[...others].map((n) => '@img' + n).join(', ')}) — ควร 1 asset ต่อบรรทัด`)
  }

  // ---- event script: one whole-second range per line, 0 → duration, continuous ----
  const ranges: [number, number][] = []
  for (const line of sections.get('Event Script') ?? []) {
    if (!line) continue
    const m = line.match(/^(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*s\b/i)
    if (!m) {
      errors.push(`Event Script: ทุกบรรทัดต้องขึ้นต้นด้วยช่วงเวลา เช่น "0-4s" — "${line.slice(0, 40)}…"`)
      continue
    }
    const a = Number(m[1]), b = Number(m[2])
    if (!Number.isInteger(a) || !Number.isInteger(b)) errors.push(`ช่วงเวลา ${m[1]}-${m[2]}s ต้องเป็นวินาทีเต็ม`)
    ranges.push([a, b])
  }
  if (ranges.length) {
    if (ranges[0][0] !== 0) errors.push('ช่วงเวลาแรกต้องเริ่มที่ 0')
    for (let i = 0; i < ranges.length; i++) {
      if (ranges[i][1] <= ranges[i][0]) errors.push(`ช่วง ${ranges[i][0]}-${ranges[i][1]}s ไม่ถูกต้อง`)
      if (i > 0 && ranges[i][0] !== ranges[i - 1][1]) errors.push(`ช่วงเวลาไม่ต่อกัน: ${ranges[i - 1][1]}s → ${ranges[i][0]}s`)
    }
    const end = ranges[ranges.length - 1][1]
    if (end !== duration) errors.push(`ช่วงเวลาสุดท้ายจบที่ ${end}s แต่ซีนยาว ${duration}s`)
    if (ranges.length > 5) warnings.push(`มี ${ranges.length} ช่วง — แนะนำราว 3 จังหวะต่อคลิป`)
  }

  checkProductionLocks(prompt, duration, warnings)
  return { errors, warnings }
}

export type LocationImageMode = 'both' | 'main' | 'landmark'

export function normalizeLocationImageMode(raw: unknown): LocationImageMode {
  if (raw === 'main' || raw === 'landmark') return raw
  return 'both'
}

/** Fixed reference order for a scene: storyboard (unless switched off), characters, location, props. */
export function sceneRefs(
  scene: { characterIds: string[]; locationId: string | null; propIds: string[]; landmarks?: string[]; data?: Record<string, unknown> },
  names: Record<string, string>,
  /** assets by id: with it, the scene's landmarks that have their own picture are attached after the location */
  assets?: Record<string, { id?: string; data: Record<string, unknown> }>,
): RefItem[] {
  const out: RefItem[] = []
  const mode = normalizeVideoMode(scene.data?.videoMode, !!(scene.data?.lastFrame as { path?: string } | null | undefined)?.path)
  if (mode === 'reference' && scene.data?.useStoryboard !== false) out.push({ n: 1, kind: 'storyboard', id: null, name: 'storyboard' })
  // last frame of the previous scene ("continue from the previous scene")
  const pf = scene.data?.prevFrame as { path?: string; fromTitle?: string } | null | undefined
  if (pf?.path) out.push({ n: out.length + 1, kind: 'prevframe', id: null, name: pf.fromTitle ?? 'ซีนก่อนหน้า' })
  for (const id of scene.characterIds) {
    const a = assets?.[id]
    // the outfit this scene puts the character in (same @img place; only the picture and the words change)
    const outfit = a ? sceneOutfit(scene, { id, data: a.data }) : null
    const byText = outfit && !outfitImage({ data: a!.data }, outfit.id)
    out.push({
      n: out.length + 1, kind: 'character', id, name: names[id] ?? '?',
      ...(outfit ? { outfit: outfit.name } : {}),
      ...(byText ? { outfitByText: outfit.description?.trim() || outfit.name } : {}),
    })
  }
  if (scene.locationId) {
    const locMode = normalizeLocationImageMode(scene.data?.locationImageMode)
    if (locMode !== 'landmark') {
      out.push({ n: out.length + 1, kind: 'location', id: scene.locationId, name: names[scene.locationId] ?? '?' })
    }
    const loc = assets?.[scene.locationId]
    if (loc && locMode !== 'main') {
      for (const lm of scene.landmarks ?? []) if (landmarkImage(loc, lm)) out.push({ n: out.length + 1, kind: 'landmark', id: scene.locationId, name: lm })
    }
  }
  for (const id of scene.propIds) out.push({ n: out.length + 1, kind: 'prop', id, name: names[id] ?? '?' })
  return out
}

export const GEMINI_OMNI = 'google/gemini-omni-1.2-flash'

/**
 * Checker for Gemini Omni Flash 1.2 prompts (knowledge/video_prompt_gemini_omni.md): plain prose, images named in
 * words (no @img, no 【】), optional [a-bs] timecode lines running 0 → clip length, an audio layer and exclusions.
 */
export function validateGeminiPrompt(prompt: string, refs: RefItem[], duration: number): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  const lines = prompt.replace(/\r/g, '').split('\n').map((l) => l.trim())

  if (/@img\d+/i.test(prompt)) errors.push('Gemini Omni ไม่ใช้ @img — อ้างถึงภาพด้วยคำบรรยาย เช่น "the woman in the character sheet with waist-length black hair"')
  if (/【[^】]+】/.test(prompt)) errors.push('Gemini Omni ไม่ใช้หัวข้อ 【】 — เขียนเป็นประโยคต่อกัน (หัวข้อแบบ Seedance)')

  const forbidden: [RegExp, string][] = [
    [/\b(360p|480p|720p|1080p|4k)\b|resolution/i, 'ความละเอียด'],
    [/frame rate|\b\d+\s*fps\b/i, 'frame rate'],
  ]
  for (const [re, what] of forbidden) if (re.test(prompt)) warnings.push(`ระบุ${what}ใน prompt (แอปจะใช้ค่าที่ตั้งใน Settings ตอนเจนผ่านระบบ)`)

  const brand = prompt.match(/\b(ARRI|Alexa|RED Komodo|RED V-Raptor|Sony Venice|Canon|Nikon|Kodak|Fujifilm|Panavision|Cooke|Zeiss|Leica|Blackmagic)\b/i)
  if (brand) warnings.push(`มีชื่อยี่ห้อ "${brand[1]}" — Gemini เคยวาดเป็นโลโก้บนภาพจริง ควรเขียนเป็นคำบรรยายลุคแทน`)

  // timecodes: one per line, whole seconds, back to back from 0 to the clip length
  const ranges: [number, number][] = []
  lines.forEach((l, i) => {
    const m = l.match(/^\[(\d+(?:\.\d+)?)\s*-\s*(\d+(?:\.\d+)?)\s*s\]/i)
    if (m) {
      const a = Number(m[1]), b = Number(m[2])
      if (!Number.isInteger(a) || !Number.isInteger(b)) errors.push(`บรรทัด ${i + 1}: ช่วง [${m[1]}-${m[2]}s] ต้องเป็นวินาทีเต็ม`)
      ranges.push([a, b])
    } else if (/\[\d+\s*-\s*\d+\s*s\]/i.test(l)) errors.push(`บรรทัด ${i + 1}: timecode ต้องอยู่ต้นบรรทัด บรรทัดละช่วง`)
  })
  if (ranges.length) {
    if (ranges[0][0] !== 0) errors.push('timecode แรกต้องเริ่มที่ 0')
    for (let i = 0; i < ranges.length; i++) {
      if (ranges[i][1] <= ranges[i][0]) errors.push(`ช่วง [${ranges[i][0]}-${ranges[i][1]}s] ไม่ถูกต้อง`)
      if (i > 0 && ranges[i][0] !== ranges[i - 1][1]) errors.push(`timecode ไม่ต่อกัน: ${ranges[i - 1][1]}s → ${ranges[i][0]}s`)
    }
    const end = ranges[ranges.length - 1][1]
    if (end !== duration) errors.push(`timecode สุดท้ายจบที่ ${end}s แต่ซีนยาว ${duration}s`)
    if (ranges.length > 4) warnings.push(`มี ${ranges.length} ช็อต — คลิปไม่เกิน 10 วิ แนะนำไม่เกิน 4 ช็อต`)
  } else if (!/single continuous shot|one continuous shot|no (scene )?cuts|cut to/i.test(prompt))
    warnings.push('ยังไม่ได้กำหนดการตัดภาพ — เขียน "Single continuous shot with no scene cuts" หรือแบ่ง timecode [0-3s] …')

  // every attached image should be named in words; every story name should appear
  if (refs.some((r) => r.kind === 'storyboard') && !/storyboard/i.test(prompt)) warnings.push('มี storyboard แนบอยู่ แต่ prompt ไม่ได้บอกว่าใช้ทำอะไร')
  if (refs.some((r) => r.kind === 'location') && !/location sheet|location photo|location image|the location/i.test(prompt)) warnings.push('มีภาพสถานที่แนบอยู่ แต่ prompt ไม่ได้บอกว่าใช้เป็นสถานที่')
  if (refs.some((r) => r.kind === 'prevframe') && !/previous (scene|shot|clip)|last frame|continu/i.test(prompt)) warnings.push('แนบเฟรมสุดท้ายของซีนก่อนหน้าอยู่ แต่ prompt ไม่ได้บอกให้เริ่มต่อจากภาพนั้น')
  // names may be romanised (e.g. Thai names written in English letters), so count the reference sentences instead of matching names
  const count = (re: RegExp) => (prompt.match(re) ?? []).length
  const chars = refs.filter((r) => r.kind === 'character').length
  const props = refs.filter((r) => r.kind === 'prop').length
  if (chars && count(/character sheet|character image|character reference/gi) < chars) warnings.push(`แนบภาพตัวละคร ${chars} ภาพ แต่ prompt บอกว่าใครคือใครไม่ครบ — ควรมีประโยคละคน เช่น "Lea is the woman in the character sheet with …"`)
  if (props && count(/prop image|prop sheet|prop reference/gi) < props) warnings.push(`แนบภาพพร็อพ ${props} ภาพ แต่ prompt อ้างถึงไม่ครบ — ควรมีประโยคละชิ้น เช่น "The shears are the ones in the prop image …"`)

  if (!/\baudio\b|\bsound\b|\bmusic\b/i.test(prompt)) warnings.push('ไม่มีส่วนเสียง (Audio: …) — ไม่กำหนด โมเดลจะเลือกเพลงและเสียงเอง')
  if (!/no subtitles/i.test(prompt)) warnings.push('ควรปิดท้ายด้วย "No subtitles." กันซับขึ้นในภาพ')
  if (!/no on-screen text/i.test(prompt)) warnings.push('ควรปิดท้ายด้วย "No on-screen text."')

  checkProductionLocks(prompt, duration, warnings)
  return { errors, warnings }
}

export const WAN_30 = 'alibaba/wan-3.0'
export const MAGI_2 = 'sand-ai/magi-2/reference-to-video'

/** How a video model's prompt names the attached images: '@img3' (Seedance), '@Image3' (MAGI-2), 'Image 3' (Wan), or in words (Gemini). */
export type PromptStyle = 'seedance' | 'wan' | 'gemini' | 'magi2'
export const promptStyle = (model: string): PromptStyle =>
  model === GEMINI_OMNI ? 'gemini' : model === WAN_30 ? 'wan' : model === MAGI_2 ? 'magi2' : 'seedance'
/** The tag of image n for a model (null = images are named in words). */
export const refTag = (model: string, n: number) => {
  const st = promptStyle(model)
  return st === 'seedance' ? `@img${n}` : st === 'magi2' ? `@Image${n}` : st === 'wan' ? `Image ${n}` : null
}

/**
 * Checker for Wan 3.0 prompts (knowledge/video_prompt_wan.md, after Alibaba's wan3.0 prompt guide): images cited as
 * "Image N" in the order they are sent, optional "Shot N [a-bs]" lines running 0 → clip length, an explicit dialogue
 * line or "No dialogue", and a negative list at the end. Up to 20,000 characters.
 */
export function validateWanPrompt(prompt: string, refs: RefItem[], duration: number): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (/@img\d+/i.test(prompt)) errors.push('Wan 3.0 ไม่ใช้ @img — อ้างถึงภาพด้วย "Image 1", "Image 2" ตามลำดับภาพที่แนบ')
  if (/【[^】]+】/.test(prompt)) errors.push('Wan 3.0 ไม่ใช้หัวข้อ 【】 (หัวข้อแบบ Seedance) — เขียนเป็นย่อหน้าตามสูตร Wan')
  if (prompt.length > 20000) errors.push(`prompt ยาว ${prompt.length} ตัวอักษร — Wan รับได้ไม่เกิน 20,000 (เกินจะถูกตัดทิ้ง)`)

  // every attached image cited as Image N; no number outside the list
  const cited = new Set([...prompt.matchAll(/\bImage\s+(\d+)\b/g)].map((m) => Number(m[1])))
  for (const n of cited) if (n < 1 || n > refs.length) errors.push(`มี "Image ${n}" แต่แนบภาพแค่ ${refs.length} ภาพ`)
  const single = refs.length === 1 && /reference image/i.test(prompt)
  for (const r of refs) if (!cited.has(r.n) && !single) warnings.push(`ยังไม่ได้บอกว่า Image ${r.n} (${r.name}) ใช้ทำอะไร`)
  const sb = refs.find((r) => r.kind === 'storyboard')
  if (sb && !new RegExp(`(storyboard|Image ${sb.n}\\b)[^.]*(only|guidance|guide)|(only|guidance)[^.]*(storyboard|Image ${sb.n}\\b)`, 'i').test(prompt))
    warnings.push('มี storyboard แนบอยู่ — ควรบอกว่า "use Image N only as shot guidance; do not generate video from it as a single image"')
  if (refs.some((r) => r.kind === 'prevframe') && !/previous (scene|shot|clip)|last frame|continu/i.test(prompt))
    warnings.push('แนบเฟรมสุดท้ายของซีนก่อนหน้าอยู่ แต่ prompt ไม่ได้บอกให้เริ่มต่อจากภาพนั้น')

  // shots: "Shot 1 [0-3s]" / "Shot 1 (00:00-00:03)" / "[0-3s]" — whole seconds, back to back from 0 to the clip length
  const sec = (t: string) => (t.includes(':') ? t.split(':').reduce((a, x) => a * 60 + Number(x), 0) : Number(t))
  const ranges = [...prompt.matchAll(/[[(]\s*(\d+(?::\d+)?(?:\.\d+)?)\s*s?\s*-\s*(\d+(?::\d+)?(?:\.\d+)?)\s*s?\s*[\])]/g)].map((m) => [sec(m[1]), sec(m[2])] as [number, number])
  if (ranges.length) {
    if (ranges[0][0] !== 0) errors.push('ช่วงเวลาแรกต้องเริ่มที่ 0')
    for (let i = 0; i < ranges.length; i++) {
      const [a, b] = ranges[i]
      if (!Number.isInteger(a) || !Number.isInteger(b)) errors.push(`ช่วง ${a}-${b}s ต้องเป็นวินาทีเต็ม`)
      if (b <= a) errors.push(`ช่วง ${a}-${b}s ไม่ถูกต้อง`)
      if (i > 0 && a !== ranges[i - 1][1]) errors.push(`ช่วงเวลาไม่ต่อกัน: ${ranges[i - 1][1]}s → ${a}s`)
      if (b - a < 2 || b - a > 5) warnings.push(`ช่วง ${a}-${b}s ยาว ${b - a} วิ — Wan แนะนำช็อตละ 2–5 วิ`)
    }
    const end = ranges[ranges.length - 1][1]
    if (end !== duration) errors.push(`ช่วงเวลาสุดท้ายจบที่ ${end}s แต่ซีนยาว ${duration}s`)
  } else if (!/single shot|one continuous shot|continuous shot|no cuts/i.test(prompt))
    warnings.push('ยังไม่ได้กำหนดช็อต — เขียน "Generate single shot." หรือแบ่ง "Shot 1 [0-3s] …"')

  if (!/"[^"]+"|“[^”]+”|no dialogue/i.test(prompt)) warnings.push('ไม่มีบทพูดและไม่ได้เขียน "No dialogue" — Wan จะตัดสินใจเองว่าจะให้ตัวละครพูดไหม')
  if (!/no subtitles/i.test(prompt)) warnings.push('ควรมี "No subtitles" ในรายการสิ่งที่ไม่ต้องการ กันซับขึ้นในภาพ')
  checkProductionLocks(prompt, duration, warnings)
  return { errors, warnings }
}

/**
 * Checker for MAGI-2 Reference-to-Video prompts: images cited as "@Image1", "@Image2" in send order,
 * structured sections + optional timeline ranges (0-3s) running 0 → duration, up to 15,000 characters.
 */
export function validateMagi2Prompt(prompt: string, refs: RefItem[], duration: number, audioCount = 0): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []
  if (/@img\d+/i.test(prompt)) errors.push('MAGI-2 ใช้ @Image1, @Image2 (ไม่ใช่ @img) ตามลำดับภาพที่แนบ')
  if (prompt.length > 15000) errors.push(`prompt ยาว ${prompt.length} ตัวอักษร — MAGI-2 รับได้ไม่เกิน 15,000`)

  const brand = prompt.match(/\b(ARRI|Alexa|RED Komodo|RED V-Raptor|Sony Venice|Canon|Nikon|Kodak|Fujifilm|Panavision|Cooke|Zeiss|Leica|Blackmagic)\b/i)
  if (brand) warnings.push(`มีชื่อยี่ห้อ "${brand[1]}" — โมเดลอาจวาดเป็นโลโก้บนภาพ ควรเขียนเป็นคำบรรยายลุคแทน`)

  const cited = new Set(
    [...prompt.matchAll(/@image_?(\d+)\b|\bImage\s+(\d+)\b/gi)].map((m) => Number(m[1] ?? m[2])),
  )
  for (const n of cited) if (n < 1 || n > refs.length) errors.push(`มี "@Image${n}" แต่แนบภาพแค่ ${refs.length} ภาพ`)
  const single = refs.length === 1 && /reference image/i.test(prompt)
  for (const r of refs) if (!cited.has(r.n) && !single) warnings.push(`ยังไม่ได้บอกว่า @Image${r.n} (${r.name}) ใช้ทำอะไร`)

  const audioCited = new Set([...prompt.matchAll(/@audio_?(\d+)\b/gi)].map((m) => Number(m[1])))
  for (const n of audioCited) if (n < 1 || n > audioCount) errors.push(`มี "@Audio${n}" แต่แนบไฟล์เสียงแค่ ${audioCount} ไฟล์`)
  for (let n = 1; n <= audioCount; n++) {
    if (!audioCited.has(n)) warnings.push(`แนบไฟล์เสียง @Audio${n} ไว้ แต่ยังไม่ได้อ้างถึงใน prompt`)
  }

  const sb = refs.find((r) => r.kind === 'storyboard')
  if (sb && !/storyboard|guidance|guide/i.test(prompt))
    warnings.push(`มี storyboard แนบอยู่ (@Image${sb.n}) — ควรบอกให้ใช้เป็นแนวทางช็อตเท่านั้น ไม่วาดกรอบหรือสไตล์สเก็ตช์`)
  if (refs.some((r) => r.kind === 'prevframe') && !/previous (scene|shot|clip)|last frame|continu/i.test(prompt))
    warnings.push('แนบเฟรมสุดท้ายของซีนก่อนหน้าอยู่ แต่ prompt ไม่ได้บอกให้เริ่มต่อจากภาพนั้น')

  const lines = prompt.replace(/\r/g, '').split('\n').map((l) => l.trim())
  const ranges: [number, number][] = []
  for (const l of lines) {
    const m = l.match(/^(?:shot\s*\d+\s*)?[[(]?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*s\s*[\])]?(?:\s*[:\-–]|$)/i)
    if (m) ranges.push([Number(m[1]), Number(m[2])])
  }
  if (ranges.length) {
    if (ranges[0][0] !== 0) errors.push('ช่วงเวลาแรกต้องเริ่มที่ 0')
    for (let i = 0; i < ranges.length; i++) {
      const [a, b] = ranges[i]
      if (!Number.isInteger(a) || !Number.isInteger(b)) errors.push(`ช่วง ${a}-${b}s ต้องเป็นวินาทีเต็ม`)
      if (b <= a) errors.push(`ช่วง ${a}-${b}s ไม่ถูกต้อง`)
      if (i > 0 && a !== ranges[i - 1][1]) errors.push(`ช่วงเวลาไม่ต่อกัน: ${ranges[i - 1][1]}s → ${a}s`)
    }
    const end = ranges[ranges.length - 1][1]
    if (end !== duration) errors.push(`ช่วงเวลาสุดท้ายจบที่ ${end}s แต่ซีนยาว ${duration}s`)
  }

  if (!/no subtitles/i.test(prompt)) warnings.push('ควรระบุ "No subtitles." กันซับขึ้นในภาพ')
  checkProductionLocks(prompt, duration, warnings)
  return { errors, warnings }
}

/** Pick the checker for the video model in Settings. */
export function validateForModel(model: string, prompt: string, refs: RefItem[], duration: number, audioCount = 0): ValidationResult {
  const st = promptStyle(model)
  return st === 'gemini'
    ? validateGeminiPrompt(prompt, refs, duration)
    : st === 'wan'
      ? validateWanPrompt(prompt, refs, duration)
      : st === 'magi2'
        ? validateMagi2Prompt(prompt, refs, duration, audioCount)
        : validateVideoPrompt(prompt, refs, duration)
}

export type VideoMode = 'reference' | 'image' | 'start-end'

export function normalizeVideoMode(raw: unknown, hasLastFrame = false): VideoMode {
  if (raw === 'image') return 'image'
  if (raw === 'start-end') return 'start-end'
  if (raw === 'i2v') return hasLastFrame ? 'start-end' : 'image'
  return 'reference'
}

/** Checker for Image (1 frame) and Start → End (2 frames) Image-to-Video prompts. */
export function validateI2VPrompt(prompt: string, duration: number, hasLastFrame = false): ValidationResult {
  const errors: string[] = []
  const warnings: string[] = []

  if (/@img\d+|@image_?\d+/i.test(prompt)) {
    warnings.push(
      hasLastFrame
        ? 'โหมด Start → End ไม่ต้องอ้าง @img หรือ @Image — บรรยายการเคลื่อนไหวจากเฟรมเริ่มต้นไปยังเฟรมสิ้นสุดได้เลย'
        : 'โหมด Image ไม่ต้องอ้าง @img หรือ @Image — บรรยายการเคลื่อนไหวต่อจากภาพตั้งต้นได้เลย',
    )
  }

  const forbidden: [RegExp, string][] = [
    [/\b(360p|480p|720p|1080p|4k)\b|resolution/i, 'ความละเอียด'],
    [/frame rate|\b\d+\s*fps\b/i, 'frame rate'],
  ]
  for (const [re, what] of forbidden) if (re.test(prompt)) warnings.push(`ระบุ${what}ใน prompt (แอปจะใช้ค่าที่ตั้งใน Settings ตอนเจนผ่านระบบ)`)

  const brand = prompt.match(/\b(ARRI|Alexa|RED Komodo|RED V-Raptor|Sony Venice|Canon|Nikon|Kodak|Fujifilm|Panavision|Cooke|Zeiss|Leica|Blackmagic)\b/i)
  if (brand) warnings.push(`มีชื่อยี่ห้อ "${brand[1]}" — โมเดลอาจวาดเป็นโลโก้บนภาพ ควรเขียนเป็นคำบรรยายลุคแทน`)

  const lines = prompt.replace(/\r/g, '').split('\n').map((l) => l.trim())
  const ranges: [number, number][] = []
  for (const l of lines) {
    const m = l.match(/^(?:shot\s*\d+\s*)?[[(]?\s*(\d+(?:\.\d+)?)\s*[-–]\s*(\d+(?:\.\d+)?)\s*s\s*[\])]?(?:\s*[:\-–]|$)/i)
    if (m) ranges.push([Number(m[1]), Number(m[2])])
  }
  if (ranges.length) {
    if (ranges[0][0] !== 0) errors.push('ช่วงเวลาแรกต้องเริ่มที่ 0')
    for (let i = 0; i < ranges.length; i++) {
      const [a, b] = ranges[i]
      if (!Number.isInteger(a) || !Number.isInteger(b)) errors.push(`ช่วง ${a}-${b}s ต้องเป็นวินาทีเต็ม`)
      if (b <= a) errors.push(`ช่วง ${a}-${b}s ไม่ถูกต้อง`)
      if (i > 0 && a !== ranges[i - 1][1]) errors.push(`ช่วงเวลาไม่ต่อกัน: ${ranges[i - 1][1]}s → ${a}s`)
    }
    const end = ranges[ranges.length - 1][1]
    if (end !== duration) errors.push(`ช่วงเวลาสุดท้ายจบที่ ${end}s แต่ซีนยาว ${duration}s`)
  }

  if (hasLastFrame && !/end|final|last|transition|arrive|reach/i.test(prompt)) {
    warnings.push('โหมด Start → End มีภาพเฟรมสิ้นสุด — แนะนำให้บรรยายจุดจบการเคลื่อนไหวให้สอดคล้องกับภาพปลายทาง')
  }
  if (!/no subtitles/i.test(prompt)) warnings.push('ควรระบุ "No subtitles." กันซับขึ้นในภาพ')
  checkProductionLocks(prompt, duration, warnings)
  return { errors, warnings }
}
