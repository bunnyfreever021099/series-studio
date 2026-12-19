// Storyboard sheet layouts: a fixed set of grids (columns × rows), each panel with the clip's aspect ratio, read left
// to right, top to bottom. A panel is one key moment (beat); a video shot may cover several consecutive panels.
//
// Limits per video model (what the makers state):
// - Seedance 2.5: at most 15 panels (BytePlus docs: more, e.g. 18, can freeze or play events out of order).
// - Wan 3.0: Alibaba's guide shows a 3×3 (9-panel) storyboard; nothing larger is documented.
// - Gemini Omni 1.2 Flash: storyboards are supported, no grid or panel limit is stated — kept to 9 like Wan.
// Which layout suits which clip length is a production guideline (not a rule from the makers).
import { promptStyle } from './validate.ts'

export interface Layout { id: string; cols: number; rows: number; panels: number; /** suggested clip length, seconds */ fits: [number, number] }

export const LAYOUTS: Layout[] = [
  { id: '2x1', cols: 2, rows: 1, panels: 2, fits: [4, 6] },
  { id: '2x2', cols: 2, rows: 2, panels: 4, fits: [8, 10] },
  { id: '3x2', cols: 3, rows: 2, panels: 6, fits: [12, 15] },
  { id: '4x2', cols: 4, rows: 2, panels: 8, fits: [16, 20] },
  { id: '3x3', cols: 3, rows: 3, panels: 9, fits: [18, 30] },
  { id: '5x3', cols: 5, rows: 3, panels: 15, fits: [30, 30] },
]
export const DEFAULT_LAYOUT = '3x2'

/**
 * Shot count picked by the user (data.shotCount). When set, each storyboard panel is the first frame of one shot, so
 * the sheet has exactly that many panels (tested with Gemini Omni in Flow: 3 panels for 3 shots gave all
 * three cuts; 6 panels for 3 shots lost a shot). Works with any video model.
 */
export const SHOT_COUNTS = [1, 2, 3, 4] as const
const SHOT_LAYOUTS: Record<number, Layout> = {
  1: { id: '1x1', cols: 1, rows: 1, panels: 1, fits: [3, 15] },
  2: { id: '2x1', cols: 2, rows: 1, panels: 2, fits: [3, 15] },
  3: { id: '3x1', cols: 3, rows: 1, panels: 3, fits: [3, 15] },
  4: { id: '2x2', cols: 2, rows: 2, panels: 4, fits: [3, 15] },
}
export function sceneShotCount(scene?: { data?: Record<string, unknown> } | null): number | null {
  const n = Number(scene?.data?.shotCount)
  return SHOT_LAYOUTS[n] ? n : null
}
/** data.storyboardLayout: '' = automatic by length · SPLIT_BY_SHOTS = automatic by the shot count (tab 1) · a grid id = set by the user */
export const SPLIT_BY_SHOTS = 'shots'
export const SPLIT_BY_LENGTH = 'length'
/** how the storyboard is split: the user's pick, or — when never picked — by shots if the script has a shot count, else by length */
export function sceneSplit(scene?: { data?: Record<string, unknown> } | null): string {
  const v = String(scene?.data?.storyboardLayout ?? '')
  if (v) return v
  return sceneShotCount(scene) ? SPLIT_BY_SHOTS : SPLIT_BY_LENGTH
}
export type PanelMode = 'beat' | 'shot'
/** 'shot' only when the user split the storyboard by shots and the scene has a shot count */
export const scenePanelMode = (scene?: { data?: Record<string, unknown> } | null): PanelMode =>
  sceneSplit(scene) === SPLIT_BY_SHOTS && sceneShotCount(scene) ? 'shot' : 'beat'
/** the grid used for a shot count: 1 → 1 column × 1 row, 2 → 2×1, 3 → 3×1, 4 → 2×2 */
export const shotLayout = (n: number): Layout | undefined => SHOT_LAYOUTS[n]

export function maxPanels(model: string) {
  return promptStyle(model) === 'seedance' ? 15 : 9
}
export const layoutsFor = (model: string) => LAYOUTS.filter((l) => l.panels <= maxPanels(model))
export const layoutById = (id: string | undefined) => LAYOUTS.find((l) => l.id === id)

/** Layout for a clip length: up to 6 s → 2×1, up to 10 → 2×2, up to 15 → 3×2, up to 20 → 4×2, up to 29 → 3×3, 30 → 5×3 —
 *  then the largest one the model allows. */
export function autoLayout(duration: number, model: string): Layout {
  const ok = layoutsFor(model)
  const want = duration <= 6 ? '2x1' : duration <= 10 ? '2x2' : duration <= 15 ? '3x2' : duration <= 20 ? '4x2' : duration < 30 ? '3x3' : '5x3'
  return ok.find((l) => l.id === want) ?? ok[ok.length - 1] ?? layoutById(DEFAULT_LAYOUT)!
}

/**
 * The layout of a scene's storyboard: one panel per shot when the user set a shot count; otherwise the grid picked in
 * the scene (data.storyboardLayout), else automatic by clip length. A pick the video model does not allow falls back
 * to automatic, and says so.
 */
export function sceneLayout(scene: { duration: number; data?: Record<string, unknown> }, model: string): { layout: Layout; auto: boolean; note: string | null } {
  const shots = sceneShotCount(scene)
  if (sceneSplit(scene) === SPLIT_BY_SHOTS) {
    if (shots) return { layout: SHOT_LAYOUTS[shots], auto: true, note: null }
    const layout = autoLayout(scene.duration, model)
    return { layout, auto: true, note: `ยังไม่ได้ใส่จำนวนช็อตในแท็บ "บทและองค์ประกอบ" — ใช้แบ่งตามความยาวไปก่อน (${layout.panels} ช่อง)` }
  }
  const picked = layoutById(scene.data?.storyboardLayout as string | undefined)
  if (picked && picked.panels <= maxPanels(model)) return { layout: picked, auto: false, note: null }
  const layout = autoLayout(scene.duration, model)
  return {
    layout,
    auto: true,
    note: picked ? `ตารางที่เลือกไว้ (${picked.cols}×${picked.rows}) เกินที่โมเดลวิดีโอนี้รองรับ (${maxPanels(model)} ช่อง) — ใช้ ${layout.cols}×${layout.rows} แทน` : null,
  }
}

/** Advice when the clip length is far from what the layout suits (never blocks). */
export function layoutAdvice(layout: Layout, duration: number): string | null {
  const [a, b] = layout.fits
  if (duration < a - 1) return `${layout.panels} ช่องค่อนข้างแน่นสำหรับคลิป ${duration} วิ (เหมาะกับ ${a === b ? a : `${a}–${b}`} วิ) — ช่องหลังๆ อาจถูกข้าม`
  if (duration > b + 2) return `${layout.panels} ช่องน้อยไปสำหรับคลิป ${duration} วิ (เหมาะกับ ${a === b ? a : `${a}–${b}`} วิ) — โมเดลอาจเติมเหตุการณ์เอง`
  return null
}

// ---------------------------------------------------------------- drawing style per video model
// Follows each maker's own storyboard example: Seedance (ByteDance) — clean line art with a printed strip under every
// panel giving shot size, angle, composition and camera move; Wan 3.0 (Alibaba) — soft pencil with light shading and
// no text; Gemini Omni (Google) — pencil sketch with a short handwritten story line under every panel.
// Caption strips are for the people and the image model; the app crops them off before the sheet goes to the video
// model (server/stripCaptions.ts), so no text reaches the video.
export type CaptionKind = 'camera' | 'story' | null
export interface SheetStyle { id: StyleId; caption: CaptionKind; look: string; label: string }
export type StyleId = 'lineart' | 'pencil' | 'sketch-story' | 'photo' | 'photo-camera'
/** Styles a scene can pick (data.storyboardStyle); empty = the look that follows the video model. */
export const STYLE_OPTIONS: { id: StyleId; label: string }[] = [
  { id: 'photo', label: 'ภาพจริง (โฟโต้เรียล สี) ไม่มีข้อความ' },
  { id: 'photo-camera', label: 'ภาพจริง (โฟโต้เรียล สี) มีแถบบอกช็อตใต้ช่อง' },
  { id: 'lineart', label: 'ลายเส้นขาวดำสะอาด มีแถบบอกช็อตใต้ช่อง' },
  { id: 'pencil', label: 'ดินสอแรเงาอ่อน ไม่มีข้อความ' },
  { id: 'sketch-story', label: 'สเก็ตช์ดินสอ มีคำบรรยายเรื่องใต้ช่อง' },
]
const STYLES: Record<StyleId, SheetStyle> = {
  lineart: { id: 'lineart', caption: 'camera', look: 'clean black-and-white line art, no colour, no shading beyond simple hatching', label: 'ลายเส้นสะอาด มีแถบบอกช็อตใต้ช่อง' },
  pencil: { id: 'pencil', caption: null, look: 'soft pencil sketch with light grey shading, no colour', label: 'ดินสอแรเงาอ่อน ไม่มีข้อความ' },
  'sketch-story': { id: 'sketch-story', caption: 'story', look: 'loose pencil sketch with light hatching, no colour', label: 'สเก็ตช์ดินสอ มีคำบรรยายเรื่องใต้ช่อง' },
  photo: { id: 'photo', caption: null, look: 'photorealistic full-colour cinematic film stills, real people, real lighting and lenses', label: 'ภาพจริง (โฟโต้เรียล สี) ไม่มีข้อความ' },
  'photo-camera': { id: 'photo-camera', caption: 'camera', look: 'photorealistic full-colour cinematic film stills, real people, real lighting and lenses', label: 'ภาพจริง (โฟโต้เรียล สี) มีแถบบอกช็อตใต้ช่อง' },
}
export const isStyleId = (v: unknown): v is StyleId => typeof v === 'string' && v in STYLES
/** The style a scene picked, if any (empty/unknown = follow the video model). */
export const scenePick = (scene?: { data?: Record<string, unknown> } | null): StyleId | undefined => {
  const v = scene?.data?.storyboardStyle
  return isStyleId(v) ? v : undefined
}
export function sheetStyle(model: string, pick?: string | null): SheetStyle {
  if (isStyleId(pick)) return STYLES[pick]
  const st = promptStyle(model)
  const base = st === 'wan' || st === 'magi2' || st === 'happywan' ? STYLES.pencil : st === 'gemini' ? STYLES['sketch-story'] : STYLES.lineart
  const tail = st === 'wan' ? ' (ตามตัวอย่าง Wan)' : st === 'magi2' ? ' (เหมาะกับ MAGI-2)' : st === 'happywan' ? ' (เหมาะกับ HappyWan)' : st === 'gemini' ? ' (ตามตัวอย่าง Gemini)' : ' (ตามตัวอย่าง Seedance)'
  return { ...base, label: base.label + tail }
}

/** The grid sentence the storyboard prompt must start with (word for word). */
export function gridLine(l: Layout, aspect: string, model: string, pick?: string | null) {
  const grid = `${l.panels} panels in a ${l.cols}×${l.rows} grid (${l.cols} columns, ${l.rows} rows), read left to right, top to bottom, each picture ${aspect}`
  const { id, caption } = sheetStyle(model, pick)
  if (id === 'photo' || id === 'photo-camera') {
    const cap = caption === 'camera'
      ? ' At the bottom of each frame, under the picture and separated from it by a thin line, a narrow white caption strip with ONE line of small printed English text giving the shot size, camera angle, composition and camera move. No other text, numbers or labels anywhere in the pictures.'
      : ' No text, letters, numbers, captions or labels anywhere.'
    return `A photorealistic full-colour cinematic storyboard sheet, ${grid}, every panel a real film still with natural skin, real fabrics, true lighting and lens depth of field (NOT a drawing, sketch, illustration or line art), each panel inside a thin black frame with white gutters between frames.${cap}`
  }
  if (caption === 'camera')
    return `A clean black-and-white line-art storyboard sheet, ${grid}, each panel inside a thin black box with white gutters between boxes. At the bottom of each box, under the picture and separated from it by a thin line, a narrow caption strip with ONE line of small printed English text giving the shot size, camera angle, composition and camera move. No other text, numbers or labels anywhere in the pictures.`
  if (caption === 'story')
    return `A pencil-sketch storyboard sheet, ${grid}, each picture inside a thin black frame. Directly under each frame, one short handwritten English caption line telling that moment of the story, with clear white space before the next row. No text, numbers or labels inside the pictures.`
  return `A soft pencil storyboard sheet with light grey shading, ${grid}, each picture inside a thin black frame with white gutters between frames. No text, letters, numbers, captions or labels anywhere.`
}

/** What one panel stands for, as told to the storyboard prompt writer. */
export function panelRule(mode: PanelMode, duration: number) {
  return mode === 'shot'
    ? 'ONE PANEL = ONE SHOT: each panel is the first frame of one separate camera shot and shows only what that shot sees at its start (no object or person that is not in that shot yet); a recurring object or character keeps one copy and the same place in every panel'
    : `one key moment each, spread evenly over the ${duration} seconds`
}

/** How each "Panel N:" line is written for the model's style. */
export function panelFormat(model: string, pick?: string | null) {
  const { caption } = sheetStyle(model, pick)
  if (caption === 'camera') return 'Panel N: <what is drawn>. Caption: Shot: <size> · Angle: <angle> · Composition: <composition> · Camera: <move>'
  if (caption === 'story') return 'Panel N: <what is drawn>. Caption: "<one short sentence about this moment>"'
  return 'Panel N: <what is drawn>'
}
