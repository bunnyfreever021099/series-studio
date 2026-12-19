// "สร้าง prompt แนะนำ": asks the chat model (ChatGPT via OAuth) for field suggestions + an image/video prompt,
// grounded in the knowledge base. Nothing is saved here — the web app shows a review dialog first.
import { existsSync, readFileSync } from 'node:fs'
import { extname, resolve } from 'node:path'
import * as D from './db.ts'
import { completeJson, completeJsonWithImages, type Part } from './ai.ts'
import { knowledgeFor } from './knowledge.ts'
import { ASSET_META, MOOD_OPTIONS, SERIES_FIELDS, isMvProject, sceneHasSongAudio, sceneMood } from '../shared/fields.ts'
import { sceneRefs, validateForModel, validateI2VPrompt, normalizeVideoMode, promptStyle, refTag, audioRefTag, type RefItem, type ValidationResult, type VideoMode } from '../shared/validate.ts'
import { toRefItems, type CanvasRefInput } from '../shared/canvas.ts'
import { getSettings } from './settings.ts'
import { locationSheetKind, landmarkImage, castImage, sceneOutfit, mainAudio, sceneLocSend, locLayerImage, locRefKind, LOC_LAYERS, LAYER_KIND } from '../shared/mainImage.ts'
import { sceneLayout, gridLine, panelFormat, sheetStyle, scenePick, panelRule, scenePanelMode } from '../shared/storyboardLayout.ts'
import type { Asset, Data, Scene, Series } from '../shared/types.ts'

const KNOWLEDGE_BY_KIND = {
  characters: 'character_sheet.md',
  locations: 'location_sheet.md',
  props: 'prop_sheet.md',
} as const

interface VisualRef {
  label: string
  path: string
}

function imagePart(relPath: string): Part | null {
  const root = resolve(D.DATA_DIR)
  const abs = resolve(root, relPath)
  if (!abs.startsWith(root) || !existsSync(abs)) return null
  const ext = extname(abs).slice(1).toLowerCase()
  const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
  return { type: 'image', data: readFileSync(abs).toString('base64'), mimeType }
}

async function completeSceneJson<T>(system: string, user: string, visualRefs: VisualRef[]): Promise<T> {
  const parts: Part[] = [{ type: 'text', text: user }]
  const seen = new Set<string>()
  let attached = 0
  for (const ref of visualRefs) {
    if (!ref.path || seen.has(ref.path)) continue
    seen.add(ref.path)
    const img = imagePart(ref.path)
    if (!img) continue
    parts.push({ type: 'text', text: `[Visual Reference: ${ref.label}]` }, img)
    attached++
    if (attached >= 8) break
  }
  if (attached > 0) {
    try {
      return await completeJsonWithImages<T>(system, parts)
    } catch {
      // Fall back to text-only if the selected chat model does not accept image inputs
    }
  }
  return completeJson<T>(system, user)
}

function seriesBrief(s: Series, skip?: Set<string>): string {
  const lines = [`Series title: ${s.title}`]
  for (const g of SERIES_FIELDS)
    for (const f of g.fields) {
      if (skip?.has(f.key)) continue
      const v = s.data[f.key]
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue
      lines.push(`${f.key} (${f.label}): ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    }
  return lines.join('\n')
}

const SCENE_MOOD_KEYS = new Set(['moodTags', 'moodNote'])

function assetBrief(a: Asset): string {
  const meta = ASSET_META[a.kind]
  const lines = [`${meta.single}: ${a.name}`]
  for (const g of meta.fields)
    for (const f of g.fields) {
      const v = a.data[f.key]
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue
      lines.push(`  ${f.key}: ${Array.isArray(v) ? v.join(' | ') : String(v)}`)
    }
  return lines.join('\n')
}


// How a location layer picture is named to the prompt writer: look = a photo of the place, isometric = layout map, plan = top-down plan
type LocPicKind = 'photo' | 'layout' | 'plan' | null | undefined
const locShort = (k: LocPicKind) => (k === 'photo' ? 'location PHOTO' : k === 'plan' ? 'location top-down PLAN' : 'location isometric SHEET')
const locWords = (k: LocPicKind) => (k === 'photo' ? 'photo' : k === 'plan' ? 'top-down plan' : 'isometric layout map')
const locLong = (k: LocPicKind, name: string, tagN: string, short = false) =>
  k === 'photo'
    ? short
      ? `${tagN} = location PHOTO of ${name} (real place photo — use look, light, layout; may be background)`
      : `${tagN} = location PHOTO of ${name} (a normal picture of the real place — use its look, light and layout; it may be the background)`
    : k === 'plan'
      ? `${tagN} = top-down plan of ${name} (seen from directly above — where things are and which way they face; not a background, not the camera view)`
      : short
        ? `${tagN} = location sheet of ${name} (isometric cutaway — layout reference only, not a background)`
        : `${tagN} = location sheet of ${name} (isometric cutaway — layout reference only, not a background)`

export interface AssetSuggestion {
  fields: Data
  prompt: string
  landmarks?: string[]
  notes?: string
}

export type SuggestMode = 'follow' | 'fresh'

/**
 * follow: keep everything the user filled in, write the prompt from it faithfully, only fill empty fields.
 * fresh:  propose a complete new design (every field), the user ticks what to replace.
 */
export async function suggestAsset(assetId: string, userNote?: string, mode: SuggestMode = 'follow'): Promise<AssetSuggestion> {
  const a = D.getAsset(assetId)
  if (!a) throw new Error('ไม่พบข้อมูล')
  const s = D.getSeries(a.seriesId)!
  const meta = ASSET_META[a.kind]
  const fieldList = meta.fields.flatMap((g) => g.fields).filter((f) => f.key !== 'notes' && f.key !== 'landmarks')
  const isEmpty = (v: unknown) => v === undefined || v === '' || (Array.isArray(v) && !v.length)
  const empty = fieldList.filter((f) => isEmpty(a.data[f.key]))
  const filled = fieldList.filter((f) => !isEmpty(a.data[f.key]))
  const targets = mode === 'fresh' ? fieldList : empty
  const others = D.listAssets(a.seriesId, a.kind).filter((x) => x.id !== a.id).map((x) => x.name)
  if (a.kind === 'audios') {
    const system = [
      'You help a Thai creator design audio assets (voice, SFX, ambient, BGM) for an AI-generated series. Reply in JSON.',
      'Field values are written in Thai, short and concrete.',
      'Never contradict the series details or its lore.',
      mode === 'follow'
        ? 'The user\'s filled-in values are FINAL. Only suggest empty fields without contradicting existing values.'
        : 'Propose a complete, coherent audio design.',
    ].join('\n\n')
    const user = [
      '## Series',
      seriesBrief(s),
      '## This audio asset',
      mode === 'follow' ? assetBrief(a) : `${meta.single}: ${a.name}`,
      others.length ? `Other ${meta.label} already in this series: ${others.join(', ')}` : '',
      userNote ? `## User's extra request\n${userNote}` : '',
      '## Task',
      targets.length
        ? `Suggest Thai values for these fields: ${targets.map((f) => `${f.key} (${f.label})`).join(', ')}.`
        : 'All fields are filled; return "fields": {}.',
      'Return: {"fields": {<key>: <Thai value>}, "prompt": "", "notes": "<one short Thai sentence about your choices>"}',
    ]
      .filter(Boolean)
      .join('\n\n')
    const out = await completeJson<AssetSuggestion>(system, user)
    const allowed = new Set(targets.map((f) => f.key))
    const fields: Data = {}
    for (const [k, v] of Object.entries(out.fields ?? {})) if (allowed.has(k) && v !== '' && v != null) fields[k] = v
    return {
      fields,
      prompt: '',
      notes: typeof out.notes === 'string' ? out.notes : undefined,
    }
  }
  // a location picture is written for the layer the user works on (look = atmosphere picture, iso = isometric sheet)
  const locKind = a.kind === 'locations' ? locationSheetKind(a) : null
  const writePrompt = a.kind !== 'locations' || !!locKind
  const sheetKind =
    a.kind === 'locations'
      ? locKind === 'photo'
        ? 'location atmosphere picture (one wide eye-level view of the place; see "Atmosphere picture" in the rules file)'
        : 'location sheet (isometric cutaway)'
      : a.kind === 'props' ? 'prop sheet' : 'character sheet'
  const existingLm = (a.data.landmarks as string[] | undefined) ?? []

  const system = [
    'You help a Thai creator design assets for an AI-generated series. Reply in JSON.',
    'Field values are written in Thai, short and concrete (visible features: shape, colour, length, material). The image prompt is written in English.',
    'Never contradict the series details or its lore. Keep it fitting the series genre and visual style.',
    mode === 'follow'
      ? 'The user\'s filled-in values are FINAL. The image prompt must carry every one of them faithfully (translated to English, same meaning, same colour/length/shape — e.g. "ผมดำ" stays black hair), never change, drop or swap them, and only add detail that does not conflict.'
      : 'Propose a complete, coherent new design. You may replace the user\'s current values; the user will choose which of your values to use.',
    knowledgeFor('pipeline_rules.md', KNOWLEDGE_BY_KIND[a.kind]),
  ].join('\n\n')

  const user = [
    '## Series',
    seriesBrief(s),
    '## This ' + a.kind.slice(0, -1),
    mode === 'follow' ? assetBrief(a) : `${meta.single}: ${a.name}`,
    a.images.length ? `The user uploaded ${a.images.length} reference photo(s) of it; the image model will receive them, so the prompt must say to keep the SAME ${a.kind === 'characters' ? 'person' : a.kind === 'locations' ? 'place style' : 'object'} as the attached image.` : 'No reference photo uploaded.',
    others.length ? `Other ${meta.label} already in this series (keep this one clearly different): ${others.join(', ')}` : '',
    userNote ? `## User's extra request\n${userNote}` : '',
    '## Task',
    mode === 'follow' && filled.length
      ? `Facts that must appear unchanged in the prompt: ${filled.map((f) => `${f.key}=${String(Array.isArray(a.data[f.key]) ? (a.data[f.key] as unknown[]).join(' | ') : a.data[f.key])}`).join('; ')}.`
      : '',
    targets.length
      ? `Suggest values for these fields: ${targets.map((f) => `${f.key} (${f.label})`).join(', ')}.`
      : 'All fields are filled; return "fields": {}.',
    writePrompt
      ? `Then write the ${sheetKind} image prompt in English following the rules file, using ${mode === 'follow' ? 'the filled-in fields plus your suggestions for the empty ones' : 'your suggested values'}.`
      : 'Do NOT write an image prompt yet (the user has not chosen the picture kind); return "prompt": "".',
    a.kind === 'locations'
      ? mode === 'follow'
        ? `Also return "landmarks": a list of 4–10 short Thai landmark names visible in the sheet; keep the user's existing landmarks first, unchanged${existingLm.length ? ` (${existingLm.join(', ')})` : ''}.`
        : 'Also return "landmarks": a list of 4–10 short Thai landmark names visible in your new design.'
      : '',
    'Return: {"fields": {<key>: <Thai value>}, "prompt": "<English image prompt>", ' + (a.kind === 'locations' ? '"landmarks": ["..."], ' : '') + '"notes": "<one short Thai sentence about your choices>"}',
  ]
    .filter(Boolean)
    .join('\n\n')

  const out = await completeJson<AssetSuggestion>(system, user)
  const allowed = new Set(targets.map((f) => f.key))
  const fields: Data = {}
  for (const [k, v] of Object.entries(out.fields ?? {})) if (allowed.has(k) && v !== '' && v != null) fields[k] = v
  if (writePrompt && (typeof out.prompt !== 'string' || !out.prompt.trim())) throw new Error('AI ไม่ได้เขียน prompt กลับมา')
  return {
    fields,
    prompt: writePrompt ? String(out.prompt).trim() : '',
    landmarks: Array.isArray(out.landmarks) ? out.landmarks.map(String).filter(Boolean) : undefined,
    notes: typeof out.notes === 'string' ? out.notes : undefined,
  }
}

export interface SceneSuggestion {
  videoMode: VideoMode
  storyboardPrompt: string
  firstFramePrompt?: string
  lastFramePrompt?: string
  videoPrompt: string
  panels: number
  refs: RefItem[]
  validation: ValidationResult
  notes?: string
  moodTags?: string[]
  moodNote?: string
  acting?: Record<string, string>
}

/** What the user (stars + notes) and the take check said about earlier takes of this scene, for the rewrite to fix. */
export function takeLessons(sc: Scene): string {
  const takes = (sc.data.takes as { path: string; name?: string }[] | undefined) ?? []
  const notes = (sc.data.takeNotes as Record<string, { stars: number; note: string }> | undefined) ?? {}
  const reviews = (sc.data.takeReviews as Record<string, { score: number; summary?: string; promptFixes?: string[] }> | undefined) ?? {}
  const lines = takes
    .map((t, i) => {
      const n = notes[t.path]
      const r = reviews[t.path]
      if (!n && !r) return ''
      return [
        `- ${t.name || `take ${i + 1}`}${t.path === sc.data.activeTake ? ' (the one in use)' : ''}:`,
        n?.stars ? `user rating ${n.stars}/5.` : '',
        n?.note?.trim() ? `User note: "${n.note.trim()}".` : '',
        r ? `Automatic check ${r.score}/10${r.summary ? ` - ${r.summary}` : ''}.${r.promptFixes?.length ? ` Suggested fixes: ${r.promptFixes.join('; ')}` : ''}` : '',
      ].filter(Boolean).join(' ')
    })
    .filter(Boolean)
    .slice(-6)
  if (!lines.length) return ''
  return [
    '## Earlier takes of this scene (made from an earlier prompt)',
    'Keep what the user liked and fix what they flagged: write the new prompt so each problem below does not happen again, in positive wording (say what should happen). Do not mention takes, ratings or notes in the prompts.',
    ...lines,
  ].join('\n')
}

const SINGLE_FRAME_SPATIAL_REQUIREMENT =
  'Never rely on vague phrases like "preserve fixed geometry" alone — inspect the attached visual reference(s) (if any) and state concrete scene-specific Spatial Consistency rules: object-to-environment contact/clearance, realistic human proportions & consistent physical scale relative to furniture and architecture (neither enlarged nor shrunk, never calling adult extras "small"), apparent size determined solely by camera distance, background extras kept unobtrusive via defocus rather than reduced physical size, exact key object positions & orientations, character placement/facing & physical boundaries, the explicit world-scale/perspective lock sentences from frame_image.md, and ending with "Adjust only the camera, never the scene layout."'

const STORYBOARD_SPATIAL_REQUIREMENT =
  'a "Spatial Lock:" line with concrete scene-specific Spatial Consistency statements (never vague phrases like "preserve fixed geometry" alone): object-to-environment contact/clearance, realistic human proportions & bidirectional scale relative to furniture/architecture (neither enlarged nor shrunk, apparent size following camera distance — never call adult extras "small"), key object positions & orientations, character placement & physical boundaries, and "Adjust only the camera, never the scene layout."'

function attachedVisualRefsNote(visualRefs: VisualRef[], aspect: string): string {
  if (!visualRefs.length) return ''
  return [
    '## Attached Visual References for Spatial & Appearance Inspection',
    '- **Characters**: Match each character\'s actual face, hair, accessories, and outfit directly from their attached character image (unless a text-only scene outfit override is explicitly given) — if the text field conflicts with the character image, ALWAYS trust the character image.',
    '- **Location / Landmark**: Observe exact object-to-environment contact/gaps, exact seat/object orientations (e.g., chairs facing each other across a table in side/three-quarter view vs. facing the camera), relative scale vs. characters, left/right layout, and blocked zones — explicitly forbid rotating chairs/seats or moving characters into blocked zones just to face the camera. Translate what you actually see into concrete scene-specific Spatial Consistency locks.',
    `- **Aspect Ratio, Perspective & Human-to-Furniture Scale**: Anchor EVERY adult (both leads and background extras) to realistic 1:1 human proportions relative to chairs, tables, counters, and doorways — neither enlarged nor shrunk — with apparent size determined solely by camera distance (someone closer to camera must never look smaller than someone farther away). NEVER call adult characters or extras "small", "tiny", "little", or "miniature"; keep background people unobtrusive strictly via optical defocus, quiet posture, and physical distance, never reduced body size. NEVER mix a wide-room background with medium-shot or close-up characters (which shrinks the room like a dollhouse and distorts scale). In medium/close-up shots (especially in ${aspect}), explicitly state which distant elements (upper ceiling, spotlights, far doorways, side counters) are CROPPED OUT OF FRAME, never push subjects into only "the lower half of the frame" with excess ceiling above, and avoid wide 28–35mm pull-backs in 9:16 unless framing a true wide shot where the full room height and breadth fit naturally at 1:1 scale.`,
  ].join('\n')
}

export function buildScenePrompt(sceneId: string, userNote?: string, mode: SuggestMode = 'follow') {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const s = D.getSeries(ep.seriesId)!
  const all = [...D.listAssets(s.id, 'characters'), ...D.listAssets(s.id, 'locations'), ...D.listAssets(s.id, 'props')]
  const byId = Object.fromEntries(all.map((a) => [a.id, a]))
  const names = Object.fromEntries(all.map((a) => [a.id, a.name]))
  const refs = sceneRefs(sc, names, byId)
  const loc = sc.locationId ? byId[sc.locationId] : null
  const locLandmarks = (loc?.data.landmarks as string[] | undefined) ?? []
  const locSend = loc ? sceneLocSend(sc, loc) : { look: false, iso: false, plan: false }
  const aspect = String(s.data.aspect ?? '16:9')
  // the video prompt follows the rules of the model chosen in Settings
  const model = getSettings().videoModel
  const style = promptStyle(model)
  const gemini = style === 'gemini'
  const wan = style === 'wan'
  const magi2 = style === 'magi2'
  const happywan = style === 'happywan'
  const modelName = gemini ? 'Gemini Omni Flash 1.2' : wan ? 'Wan 3.0' : magi2 ? 'MAGI-2 Reference-to-Video' : happywan ? 'HappyWan Reference-to-Video' : 'Seedance 2.5'
  const rulesFile = gemini ? 'video_prompt_gemini_omni.md' : wan ? 'video_prompt_wan.md' : magi2 ? 'video_prompt_magi2.md' : happywan ? 'video_prompt_happywan.md' : 'video_prompt_rules.md'
  const audioAssets = D.listAssets(s.id, 'audios')
  const audioById = Object.fromEntries(audioAssets.map((a) => [a.id, a]))
  const isMv = isMvProject(s.data) || sceneHasSongAudio(sc.audioIds, audioById)
  const audioLines = (sc.audioIds ?? []).map((id, i) => {
    const a = audioById[id]
    if (!a) return ''
    const f = mainAudio(a)
    const aTag = audioRefTag(model, i + 1)
    const tag = aTag ? `${aTag} = ` : ''
    const dur = f?.duration ? ` (${f.duration}s)` : ''
    return `${tag}${a.name}${dur}\n${assetBrief(a)}`
  }).filter(Boolean)
  // how the numbered reference list names image n: "@img3" (Seedance) or "Image 3" (Wan / MAGI-2)
  const tag = (n: number) => refTag(model, n) ?? `Image ${n}`
  // storyboard grid: picked in the scene, or automatic by clip length within what the video model follows
  const { layout } = sceneLayout(sc, model)
  const grid = `${layout.panels} panels, ${layout.cols} columns × ${layout.rows} rows`

  // Check the scene's own mood/acting fields (not series fallback) so AI suggests filling empty scene fields too
  const ownMoodTags = Array.isArray(sc.data.moodTags) ? sc.data.moodTags.map((x) => String(x).trim()).filter(Boolean) : []
  const ownMoodNote = typeof sc.data.moodNote === 'string' ? sc.data.moodNote.trim() : ''
  const ownActing: Record<string, string> = {}
  if (sc.data.acting && typeof sc.data.acting === 'object' && !Array.isArray(sc.data.acting)) {
    for (const [k, v] of Object.entries(sc.data.acting as Record<string, unknown>)) {
      const cue = typeof v === 'string' ? v.trim() : String(v ?? '').trim()
      if (cue) ownActing[k] = cue
    }
  }
  const castById = Object.fromEntries(sc.characterIds.filter((id) => byId[id]).map((id) => [id, byId[id].name]))
  const suggestMoodTags = mode === 'fresh' || ownMoodTags.length === 0
  const suggestMoodNote = mode === 'fresh' || !ownMoodNote
  const suggestActingIds = sc.characterIds.filter((id) => byId[id] && (mode === 'fresh' || !ownActing[id]))

  const mood = sceneMood(sc.data, s.data)
  const hasMood = !!(mood.tags.length || mood.note || sc.characterIds.some((id) => mood.acting[id]) || suggestMoodTags || suggestMoodNote || suggestActingIds.length)
  const hasFirstFrame = !!(sc.data.firstFrame as { path?: string } | null | undefined)?.path
  const hasLastFrame = !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path
  const videoMode = normalizeVideoMode(sc.data.videoMode, hasLastFrame)

  const visualRefs: VisualRef[] = []
  const off = new Set(Array.isArray(sc.data.refOff) ? (sc.data.refOff as string[]) : []) // images the user switched off for this scene
  for (const id of sc.characterIds) {
    const a = byId[id]
    if (!a || off.has(`character:${id}`)) continue
    const m = castImage(sc, a)
    if (m && !m.byText) {
      visualRefs.push({
        label: `Character "${a.name}" (exact face, hair, and outfit to match)`,
        path: m.path,
      })
    }
  }
  if (loc) {
    for (const layer of LOC_LAYERS) {
      if (!locSend[layer]) continue
      const m = locLayerImage(loc, layer)
      if (m) visualRefs.push({ label: `Location "${loc.name}" (${locWords(LAYER_KIND[layer])})`, path: m.path })
    }
  }
  if (loc) {
    for (const lm of sc.landmarks) {
      if (off.has(`landmark:${loc.id}:${lm}`)) continue
      const p = landmarkImage(loc, lm)
      if (p) visualRefs.push({ label: `Landmark "${lm}" inside "${loc.name}"`, path: p.path })
    }
  }
  const pfPath = (sc.data.prevFrame as { path?: string } | null | undefined)?.path
  if (pfPath && !off.has('prevframe')) visualRefs.push({ label: 'Previous scene last frame', path: pfPath })

  const system = [
    `You are a film director and ${modelName} prompt writer for a Thai creator. Reply in JSON.`,
    videoMode === 'image'
      ? 'You suggest empty/requested directing fields ("moodTags", "moodNote", per-character "acting" in Thai) and write two English prompts for ONE scene (= one video clip in single-Image Image-to-Video mode): a single still-frame image prompt ("firstFramePrompt") for the starting frame, and a motion-focused Image-to-Video prompt ("videoPrompt").'
      : videoMode === 'start-end'
        ? 'You suggest empty/requested directing fields ("moodTags", "moodNote", per-character "acting" in Thai) and write three English prompts for ONE scene (= one video clip in Start → End Image-to-Video mode): "firstFramePrompt" for the opening frame, "lastFramePrompt" for the closing frame, and "videoPrompt" for the smooth transition between them.'
        : `You suggest empty/requested directing fields ("moodTags", "moodNote", per-character "acting" in Thai) and write two English prompts for ONE scene (= one video clip): a storyboard sheet image prompt and the ${modelName} video prompt.`,
    isMv
      ? 'This is a MUSIC VIDEO (MV) scene: treat any lines written under scene dialogue/lyrics as sung lyrics ALREADY recorded in the attached master song track — direct singing & lip-sync word-for-word, NEVER spoken dialogue, and never invent lyrics. If empty, the clip is instrumental only with mouths naturally closed.'
      : 'Use ONLY the dialogue the user wrote, word for word. Do not invent dialogue. If there is no dialogue, the characters do not speak.',
    'Story facts come only from the series, episode and scene text. Do not add characters that are not in the scene.',
    'Keep every videoPrompt concise, complete, and clear — do NOT pad, repeat details already shown in attached reference images/frames, or pile up long negative-keyword lists that confuse the video model. State each rule once.',
    mode === 'follow'
      ? 'In follow mode, any scene Mood & Tone or character acting cues already filled in by the user are FINAL — keep them faithfully, suggest only the empty directing fields requested below, and match the generated prompts to all of them.'
      : 'In fresh mode, propose a cohesive new scene Mood & Tone, atmosphere/lighting/sound note, and per-character acting cues that elevate the scene, and align the generated prompts with them.',
    (() => {
      const imageRules = videoMode === 'reference' ? 'storyboard.md' : 'frame_image.md'
      const extraMv = isMv ? ['mv_music_video.md'] : []
      return gemini || wan || magi2 || happywan
        ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', imageRules, rulesFile, ...extraMv)
        : knowledgeFor('pipeline_rules.md', 'shot_direction.md', imageRules, rulesFile, ...extraMv, 'video_prompt_examples.md')
    })(),
  ].join('\n\n')

  const refLines = refs.map((r) => {
    if (gemini) {
      // Gemini names images in words, never by number: give the writer what each image shows
      const a = r.id ? byId[r.id] : null
      const worn = a && r.kind === 'character' ? sceneOutfit(sc, a) : null // the outfit sheet shows these clothes
      const look = a ? [a.data.hair, worn ? `${worn.name}: ${worn.description ?? ''}` : a.data.outfit, a.data.description].filter((v) => typeof v === 'string' && v).join('; ') : ''
      if (r.kind === 'storyboard') return `Image ${r.n} (in send order): the ${scenePick(sc)?.startsWith('photo') ? 'photorealistic' : 'pencil-sketch'} storyboard sheet you are designing now`
      if (r.kind === 'prevframe') return `Image ${r.n} (in send order): the LAST FRAME of the previous scene "${r.name}" — this clip starts right where that one ended`
      if (r.kind === 'landmark') return `Image ${r.n} (in send order): picture of the landmark "${r.name}" — one spot inside the location ${loc?.name ?? ''}`
      if (r.kind === 'location')
        return `Image ${r.n} (in send order): ${locShort(locRefKind(r.layer))} of ${r.name}${look ? ` — shows: ${look}` : ''}`
      return `Image ${r.n} (in send order): ${r.kind} main image of ${r.name}${look ? ` — shows: ${look}` : ''}`
    }
    if (r.kind === 'storyboard') return `${tag(r.n)} = the ${scenePick(sc)?.startsWith('photo') ? 'photorealistic colour' : scenePick(sc) === 'pencil' || scenePick(sc) === 'sketch-story' || (!scenePick(sc) && (wan || magi2 || happywan)) ? 'soft pencil' : 'line-art'} storyboard sheet you are designing now (${grid}, read left to right, top to bottom; one panel per key moment)`
    if (r.kind === 'prevframe') return `${tag(r.n)} = the LAST FRAME of the previous scene "${r.name}" — start this clip continuing from it (same positions, facing, outfits and light)`
    if (r.kind === 'character')
      return `${tag(r.n)} = character sheet of ${r.name}` +
        (!r.outfit ? '' : r.outfitByText
          ? ` (main-outfit picture: use it only for the face, hair and body; in this scene they wear the outfit "${r.outfit}": ${r.outfitByText} — describe these clothes in the prompt)`
          : ` in the outfit "${r.outfit}" (this sheet shows the clothes worn in this scene)`)
    if (r.kind === 'landmark') return `${tag(r.n)} = picture of the landmark "${r.name}" (one spot inside ${loc?.name ?? 'the location'} — the exact look of that spot; use it when the action is there)`
    if (r.kind === 'location') return locLong(locRefKind(r.layer), r.name, tag(r.n))
    return `${tag(r.n)} = prop sheet of ${r.name}`
  })

  const moodTasks = [
    suggestMoodTags
      ? `"moodTags": 1–3 mood tags for this scene (array of strings — prefer fitting tags from [${MOOD_OPTIONS.join(', ')}], or add a concise Thai+English tag if needed).`
      : '',
    suggestMoodNote
      ? `"moodNote": 1–2 concise Thai sentences describing this scene's atmosphere, lighting temperature/direction, color palette, pacing, and ambient sound.`
      : '',
    suggestActingIds.length
      ? `"acting": JSON object mapping EACH listed character id to a short observable Thai acting/emotion cue (intention, gaze, posture, listening reaction): ${suggestActingIds.map((id) => `${id} (${castById[id]})`).join(', ')}.`
      : '',
  ].filter(Boolean)

  const returnFields = [
    ...(suggestMoodTags ? ['"moodTags": ["..."]'] : []),
    ...(suggestMoodNote ? ['"moodNote": "..."'] : []),
    ...(suggestActingIds.length ? [`"acting": {${suggestActingIds.map((id) => `"${id}": "..."`).join(', ')}}`] : []),
    ...(videoMode === 'reference'
      ? [`"panels": ${layout.panels}`, '"storyboardPrompt": "..."']
      : videoMode === 'image'
        ? ['"firstFramePrompt": "..."']
        : ['"firstFramePrompt": "..."', '"lastFramePrompt": "..."']),
    '"videoPrompt": "..."',
    '"notes": "..."',
  ]

  const user = [
    '## Series', seriesBrief(s, SCENE_MOOD_KEYS),
    `## Episode ${ep.number}: ${ep.title}`, String(ep.data.synopsis ?? ''),
    `## Scene: ${sc.title}`,
    `Clip length: ${sc.duration} s (whole seconds). Aspect: ${aspect} (explicitly include clip duration pacing and ${aspect} framing/composition in the video prompt so it works standalone in external generators too).`,
    `What happens:\n${sc.description || '(not written)'}`,
    isMv
      ? `Lyrics / Singing lines in this clip (already recorded in the attached song track — direct singing & lip-sync, NOT spoken dialogue; if empty, instrumental only):\n${sc.dialogue || '(instrumental — no vocals/lyrics)'}`
      : `Dialogue (exact, Thai with phonetic spelling):\n${sc.dialogue || '(no dialogue)'}`,
    sc.notes ? `Notes: ${sc.notes}` : '',
    (mode === 'follow' && (mood.tags.length || mood.note))
      ? [
          `## Mood, Tone & Emotional Direction (${mood.inherited ? 'from series default — use as baseline, and propose scene-tailored suggestions for empty scene fields below' : 'scene override — use this instead of series default mood'})`,
          mood.tags.length ? `Mood tags: ${mood.tags.join(', ')}` : '',
          mood.note ? `Atmosphere / Lighting / Color / Sound note: ${mood.note}` : '',
          'Translate this mood concretely across the scene: character expressions, gaze, posture, pacing, light temperature, color palette, and ambient audio cues (never leave the cast or place flat/detached).',
        ].filter(Boolean).join('\n')
      : '',
    '## Cast in this scene',
    sc.characterIds
      .map((id) => {
        const a = byId[id]
        if (!a) return ''
        const o = sceneOutfit(sc, a)
        const act = mode === 'follow' ? mood.acting[a.id] : ''
        return (
          assetBrief(a) +
          (o ? `\n  IN THIS SCENE wears the outfit "${o.name}"${o.description ? `: ${o.description}` : ''} (replaces the main outfit and accessories above; describe these clothes)` : '') +
          (act ? `\n  ACTING / EMOTION IN THIS SCENE: ${act}` : '')
        )
      })
      .join('\n\n') || '(none)',
    '## Location',
    loc
      ? [
          assetBrief(loc),
          !LOC_LAYERS.some((l) => locSend[l] && locLayerImage(loc, l))
            ? sc.landmarks.some((lm) => landmarkImage(loc, lm))
              ? 'Scene setting: Landmark-only image mode (no picture of the whole location is attached; use the attached landmark picture(s) for visuals and the text above for context).'
              : 'No picture of the location is attached; describe it from the text.'
            : `Attached pictures of the whole location: ${LOC_LAYERS.filter((l) => locSend[l] && locLayerImage(loc, l)).map((l) => locWords(LAYER_KIND[l])).join(', ')}.`,
          locLandmarks.length
            ? `Landmarks used in this scene: ${sc.landmarks.join(', ') || '(none chosen by the user)'}`
            : 'This location has NO landmark list: do not invent named landmarks; place people relative to what the location image/text shows (e.g. "by the window", "at the counter").',
        ].join('\n')
      : '(none)',
    '## Props', sc.propIds.map((id) => (byId[id] ? assetBrief(byId[id]) : '')).join('\n\n') || '(none)',
    audioLines.length
      ? (isMv && (magi2 || happywan)
          ? `## Master Audio attached to the MV (${audioRefTag(model, 1)} — contains the music AND any vocals)\nInstruct the model to play ${audioRefTag(model, 1)} verbatim from 0s to ${sc.duration}s at its original tempo/pitch as the SOLE soundtrack & vocal track (do NOT generate new music, spoken dialogue, or loud SFX; direct singing/lip-sync to it)`
          : magi2
            ? '## Audio attached to the video (cite each as "@AudioN" in 【Reference Asset Roles】 and 【Sound】)'
            : happywan
              ? '## Audio attached to the video, in send order (cite each as "<Audio N>" exactly as numbered here — never @img)'
              : '## Audio in this scene (describe these sounds in 【Sound】 / Audio section)') + '\n' + audioLines.join('\n\n')
      : '',
    videoMode === 'image'
      ? '## Video Mode: Image (Single Starting Frame → Video)\nDo NOT use @img or @Image tags in videoPrompt. The user can upload or generate ONE still frame from the scene\'s character/location/prop references, and the video model animates directly from that single image.'
      : videoMode === 'start-end'
        ? '## Video Mode: Start → End (Start Frame + End Frame → Video)\nDo NOT use @img or @Image tags in videoPrompt. The video starts on the locked Start Frame and transitions smoothly to end on the locked End Frame.'
        : gemini
          ? '## Images attached to the video (name each one in plain words in the prompt — never write @img or a number)'
          : wan
            ? '## Images attached to the video, in send order (cite each as "Image N" exactly as numbered here — never @img)'
            : happywan
              ? '## Images attached to the video, in send order (cite each as "<Image N>" exactly as numbered here — never @img)'
              : magi2
                ? '## Images attached to the video, in send order (cite each as "@ImageN" exactly as numbered here — never @img)'
                : '## Attached references for the video (fixed numbering — use exactly these, no others)',
    videoMode === 'image'
      ? (hasFirstFrame ? 'Starting Image: locked.' : '(Starting Image not uploaded/generated yet)')
      : videoMode === 'start-end'
        ? `Start Frame: ${hasFirstFrame ? 'locked' : 'not uploaded/generated yet'} · End Frame: ${hasLastFrame ? 'locked' : 'not uploaded/generated yet'}`
        : refLines.join('\n'),
    takeLessons(sc),
    attachedVisualRefsNote(visualRefs, aspect),
    userNote ? `## User's extra request\n${userNote}` : '',
    '## Task',
    moodTasks.length
      ? `0. Suggest these empty directing fields in Thai, then use those exact Mood & Tone and acting cues when writing the prompts so fields and prompts match:\n   - ${moodTasks.join('\n   - ')}`
      : '',
    gemini
      ? `1. Decide the shots: either one continuous shot, or up to 4 shots with whole-second timecodes covering 0-${sc.duration}s.`
      : wan
        ? `1. Decide the shots: "Generate single shot." or shots of 2-5 s each with whole-second ranges covering 0-${sc.duration}s.`
        : happywan
          ? `1. Decide the shots: "Generate single shot." or shots of 2-6 s each with whole-second ranges covering 0-${sc.duration}s.`
          : magi2
            ? `1. Decide the shots: either a single continuous shot or whole-second timeline beats (e.g. 0-3s, 3-${sc.duration}s) covering 0-${sc.duration}s.`
            : `1. Decide the shots (about 3 beats, max 5 shots, whole-second ranges covering 0-${sc.duration}s).`,
    videoMode === 'image'
      ? `2. "firstFramePrompt": English prompt for ONE single cinematic still frame depicting the opening moment (0s) of this scene, following frame_image.md. Match the series Visual Style, Mood & Tone, characters (with scene outfits), location/landmarks, props, and camera framing. ${SINGLE_FRAME_SPATIAL_REQUIREMENT} Write ONLY the scene description (the app automatically attaches reference images above it). NO storyboard grid, NO split panels, NO text or captions.`
      : videoMode === 'start-end'
        ? `2. "firstFramePrompt" & "lastFramePrompt": English prompts for TWO single cinematic still frames — "firstFramePrompt" at the START (0s) and "lastFramePrompt" at the END (${sc.duration}s) of this scene, following frame_image.md. Keep the exact same characters, outfits, location, lighting temperature, and series Visual Style across both frames, while changing pose, expression, spatial position, and camera framing to show how the scene begins and ends. In BOTH prompts, ${SINGLE_FRAME_SPATIAL_REQUIREMENT} so camera/action changes without moving or resizing the scene layout. Write ONLY the scene descriptions (the app automatically attaches reference images; and when generating the End Frame, it also attaches the Start Frame). NO storyboard grid, NO split panels, NO text or captions.`
        : `2. "storyboardPrompt": English prompt for ONE storyboard sheet (${sheetStyle(model, scenePick(sc)).look}) with EXACTLY ${layout.panels} panels (${layout.cols} columns × ${layout.rows} rows), following storyboard.md. Start with this sentence word for word: "${gridLine(layout, aspect, model, scenePick(sc))}" Then one line per panel, "Panel 1" to "Panel ${layout.panels}", in this form: ${panelFormat(model, scenePick(sc))} — ${panelRule(scenePanelMode(sc), sc.duration)}.${hasMood ? " Convey the scene Mood & Tone and each character's emotional expression, gaze, posture, and atmospheric shadow/composition in the panels." : ''}${sheetStyle(model, scenePick(sc)).caption ? ' Put the short English caption ONLY in the strip under each picture; never put names, numbers or text inside the pictures themselves (the app crops the caption strips off before sending the sheet to the video model).' : ' No text, letters, numbers or captions anywhere in the image.'} After the Characters line, inspect the attached location/landmark image(s) (if any) and include ${STORYBOARD_SPATIAL_REQUIREMENT} ${scenePanelMode(sc) === 'shot' ? 'The video prompt has exactly one shot per panel.' : 'Each video shot covers one or more consecutive panels; say in the video prompt which panels each shot covers.'}`,
    videoMode === 'image'
      ? `3. "videoPrompt": concise English Image-to-Video prompt (no @img or @Image tags). The attached still image already locks subject, setting, and style — describe ONLY motion/acting over 0-${sc.duration}s (${aspect}), one clear camera move (or static shot), brief start → end beat, exact dialogue (or "No dialogue."), sound, and "No subtitles. No on-screen text."`
      : videoMode === 'start-end'
        ? `3. "videoPrompt": concise English Start-to-End prompt (no @img or @Image tags). Start Frame (0s) and End Frame (${sc.duration}s) already lock subject, setting, and style — describe ONLY the smooth motion, camera move, acting beats, dialogue (or "No dialogue."), and sound bridging them in ${aspect}. End with "No subtitles. No on-screen text."`
        : wan
          ? `3. "videoPrompt": concise, complete Wan 3.0 prompt following video_prompt_wan.md (1–2 sentence overview; 1 crisp job per "Image N"; "Shot N [a-bs]" or "0-Ns:" beats ending at ${sc.duration}s, or "Generate a single shot, one continuous take."; exact dialogue or "No dialogue."; sound matching mood; look/consistency without camera brand names; "No subtitles. No on-screen text."). Never pad or repeat details shown in images.`
          : happywan
            ? `3. "videoPrompt": concise, complete HappyWan prompt following video_prompt_happywan.md (short reference roles for each "<Image N>" / "<Audio N>"; 1-sentence ${aspect} ${sc.duration}s story; timed beats "0-4s:" / "Shot 1 [0-4s]:" ending at ${sc.duration}s or "One continuous take, no cuts."; Look; Sound with exact dialogue/speaker or "No dialogue."; brief Rules ending with "No subtitles. No on-screen text."). Never pad or repeat image details.`
            : magi2
              ? `3. "videoPrompt": concise MAGI-2 prompt following video_prompt_magi2.md (crisp Seedance-style 【heading】 sections — 1–3 sentences each; "@ImageN" / "@AudioN" per line; whole-second 【Event Script】 ending at ${sc.duration}s; Observable 【Emotion】 & 【Sound】; 【Maintain Consistency】 ending with "No subtitles. No on-screen text."; no camera brands or redundant image descriptions).`
              : gemini
                ? `3. "videoPrompt": Gemini Omni prompt following video_prompt_gemini_omni.md (plain prose, short — the proven prompt was about 150 words: the storyboard sentence (how its panels map to the shots), one short line per character, one line of invariants for this clip (one copy of each recurring object and where it is, each character appears once per shot, postures that carry across cuts), then [a-bs] lines ending at ${sc.duration}s, each holding only action and the dialogue spoken in that shot, one line of look matching Mood & Tone, one line of sound, then "No subtitles. No on-screen text."). Mention only the images listed above; never re-describe what the panels show.`
                : `3. "videoPrompt": concise Seedance 2.5 prompt following video_prompt_rules.md (each 【heading】 on its own line, 1–3 crisp sentences per section, 1 "@imgN" per role line, whole-second 【Event Script】 ending at ${sc.duration}s, concise acting/mood/sound matching Mood & Tone, no brand names, never re-describe outfit/room details already in attached sheets).`,
    videoMode === 'reference' && scenePanelMode(sc) === 'shot' && sc.data.useStoryboard !== false
      ? `The storyboard is ONE PANEL = ONE SHOT: write exactly ${layout.panels} shots (one timecode range per panel, in order); each shot starts at its panel's picture, and each shot after the first says it is a hard cut to the Nth panel. Never merge two panels into one shot.`
      : '',
    '4. "notes": one short Thai sentence.',
    `Return: {${returnFields.join(', ')}}`,
  ]
    .filter(Boolean)
    .join('\n\n')

  return { system, user, sc, refs, visualRefs, model, layout, suggestMoodTags, suggestMoodNote, suggestActingIds, castById, videoMode, isMv }
}

/** Normalize LLM-suggested moodTags, moodNote and acting cues (accepting exact id or character-name keys). */
export function normalizeSceneMoodSuggestion(
  raw: { moodTags?: unknown; moodNote?: unknown; acting?: unknown },
  opts: { suggestMoodTags: boolean; suggestMoodNote: boolean; suggestActingIds: string[]; castById: Record<string, string> },
): { moodTags?: string[]; moodNote?: string; acting?: Record<string, string> } {
  const out: { moodTags?: string[]; moodNote?: string; acting?: Record<string, string> } = {}
  if (opts.suggestMoodTags) {
    const rawTags = Array.isArray(raw.moodTags)
      ? raw.moodTags
      : typeof raw.moodTags === 'string'
        ? raw.moodTags.split(/[,;\n]+/)
        : []
    const seen = new Set<string>()
    const tags: string[] = []
    for (const x of rawTags) {
      const t = String(x ?? '').trim()
      if (!t || seen.has(t)) continue
      seen.add(t)
      tags.push(t)
      if (tags.length >= 6) break
    }
    if (tags.length) out.moodTags = tags
  }
  if (opts.suggestMoodNote && typeof raw.moodNote === 'string') {
    const note = raw.moodNote.trim()
    if (note) out.moodNote = note
  }
  if (opts.suggestActingIds.length && raw.acting && typeof raw.acting === 'object' && !Array.isArray(raw.acting)) {
    const allowed = new Set(opts.suggestActingIds)
    const byLowerName = new Map<string, string>()
    for (const id of opts.suggestActingIds) {
      const n = opts.castById[id]?.trim().toLowerCase()
      if (n && !byLowerName.has(n)) byLowerName.set(n, id)
    }
    const acting: Record<string, string> = {}
    for (const [k, v] of Object.entries(raw.acting as Record<string, unknown>)) {
      const val = typeof v === 'string' ? v.trim() : String(v ?? '').trim()
      if (!val) continue
      const id = allowed.has(k) ? k : byLowerName.get(k.trim().toLowerCase())
      if (id) acting[id] = val
    }
    if (Object.keys(acting).length) out.acting = acting
  }
  return out
}

export async function suggestScene(sceneId: string, userNote?: string, mode: SuggestMode = 'follow'): Promise<SceneSuggestion> {
  const { system, user, sc, refs, visualRefs, model, suggestMoodTags, suggestMoodNote, suggestActingIds, castById, videoMode, isMv } = buildScenePrompt(sceneId, userNote, mode)

  type RawSceneOut = {
    panels?: number
    storyboardPrompt?: string
    firstFramePrompt?: string
    lastFramePrompt?: string
    videoPrompt: string
    notes?: string
    moodTags?: unknown
    moodNote?: unknown
    acting?: unknown
  }
  const check = (vp: string) =>
    videoMode === 'reference'
      ? validateForModel(model, vp, refs, sc.duration, (sc.audioIds ?? []).length, isMv)
      : validateI2VPrompt(vp, sc.duration, videoMode === 'start-end', isMv)
  let out = await completeSceneJson<RawSceneOut>(system, user, visualRefs)
  let validation = check(out.videoPrompt ?? '')

  // one repair round when the code checker finds hard errors
  if (validation.errors.length) {
    const fix = [
      user,
      '## Your previous videoPrompt',
      out.videoPrompt,
      '## The checker found these errors — fix them and return the full JSON again',
      validation.errors.join('\n'),
    ].join('\n\n')
    const repaired = await completeJson<RawSceneOut>(system, fix)
    out = {
      ...repaired,
      ...(repaired.moodTags === undefined ? { moodTags: out.moodTags } : {}),
      ...(repaired.moodNote === undefined ? { moodNote: out.moodNote } : {}),
      ...(repaired.acting === undefined ? { acting: out.acting } : {}),
    }
    validation = check(out.videoPrompt ?? '')
  }
  if (!out.videoPrompt) throw new Error('AI ตอบกลับไม่ครบ')
  if (videoMode === 'reference' && !out.storyboardPrompt) throw new Error('AI ตอบกลับไม่ครบ (ขาด storyboardPrompt)')
  if (videoMode !== 'reference' && !out.firstFramePrompt) throw new Error('AI ตอบกลับไม่ครบ (ขาด firstFramePrompt)')
  if (videoMode === 'start-end' && !out.lastFramePrompt) throw new Error('AI ตอบกลับไม่ครบ (ขาด lastFramePrompt)')
  const suggestedMood = normalizeSceneMoodSuggestion(out, { suggestMoodTags, suggestMoodNote, suggestActingIds, castById })
  return {
    videoMode,
    storyboardPrompt: (out.storyboardPrompt ?? '').trim(),
    ...(out.firstFramePrompt ? { firstFramePrompt: out.firstFramePrompt.trim() } : {}),
    ...(out.lastFramePrompt ? { lastFramePrompt: out.lastFramePrompt.trim() } : {}),
    videoPrompt: out.videoPrompt.trim(),
    panels: videoMode === 'reference' ? (Number(out.panels) || 0) : 0,
    refs,
    validation,
    notes: out.notes,
    ...suggestedMood,
  }
}

export interface CanvasSuggestRequest {
  target: 'storyboard' | 'frame' | 'video'
  videoMode?: VideoMode
  frameRole?: 'first' | 'last'
  hasFirstFrame?: boolean
  hasLastFrame?: boolean
  refs: CanvasRefInput[]
  layout?: string
  mode?: 'fresh' | 'adapt'
  currentPrompt?: string
  storyboardContext?: { prompt?: string; layout?: string }
  userNote?: string
}

export interface CanvasSuggestResponse {
  storyboardPrompt?: string
  videoPrompt?: string
  panels?: number
  refs: RefItem[]
  validation?: ValidationResult
  notes?: string
}

export function buildCanvasScenePrompt(sceneId: string, body: CanvasSuggestRequest) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const s = D.getSeries(ep.seriesId)!
  const all = [...D.listAssets(s.id, 'characters'), ...D.listAssets(s.id, 'locations'), ...D.listAssets(s.id, 'props')]
  const byId = Object.fromEntries(all.map((a) => [a.id, a]))
  const audioAssets = D.listAssets(s.id, 'audios')
  const audioById = Object.fromEntries(audioAssets.map((a) => [a.id, a]))
  const isMv = isMvProject(s.data) || sceneHasSongAudio(sc.audioIds, audioById)
  const model = getSettings().videoModel
  const style = promptStyle(model)
  const gemini = style === 'gemini'
  const wan = style === 'wan'
  const magi2 = style === 'magi2'
  const happywan = style === 'happywan'
  const modelName = gemini ? 'Gemini Omni Flash 1.2' : wan ? 'Wan 3.0' : magi2 ? 'MAGI-2 Reference-to-Video' : happywan ? 'HappyWan Reference-to-Video' : 'Seedance 2.5'
  const rulesFile = gemini ? 'video_prompt_gemini_omni.md' : wan ? 'video_prompt_wan.md' : magi2 ? 'video_prompt_magi2.md' : happywan ? 'video_prompt_happywan.md' : 'video_prompt_rules.md'
  const tag = (n: number) => refTag(model, n) ?? `Image ${n}`
  const canvasAudioLines = (sc.audioIds ?? []).map((id, i) => {
    const a = audioById[id]
    if (!a) return ''
    const f = mainAudio(a)
    const aTag = audioRefTag(model, i + 1)
    const tagStr = aTag ? `${aTag} = ` : ''
    const dur = f?.duration ? ` (${f.duration}s)` : ''
    return `${tagStr}${a.name}${dur}\n${assetBrief(a)}`
  }).filter(Boolean)

  const refs = toRefItems(body.refs ?? [])
  const rawByN = new Map((body.refs ?? []).map((r, i) => [i + 1, r]))
  const layoutScene = body.layout ? { duration: sc.duration, data: { storyboardLayout: body.layout, shotCount: sc.data.shotCount } } : sc
  const { layout } = sceneLayout(layoutScene, model)
  const grid = `${layout.panels} panels, ${layout.cols} columns × ${layout.rows} rows`
  const hasSbRef = refs.some((r) => r.kind === 'storyboard')
  const aspect = String(s.data.aspect ?? '16:9')
  const mood = sceneMood(sc.data, s.data)
  const hasMood = !!(mood.tags.length || mood.note || sc.characterIds.some((id) => mood.acting[id]))
  const adapt = body.mode === 'adapt' && !!body.currentPrompt?.trim()
  const isFrame = body.target === 'frame'
  const videoMode: VideoMode = body.target === 'video' ? normalizeVideoMode(body.videoMode) : 'reference'
  const isI2V = body.target === 'video' && videoMode !== 'reference'

  const refLines = refs.map((r) => {
    const raw = rawByN.get(r.n)
    if (body.target === 'storyboard' || isFrame) {
      if (r.kind === 'character') {
        return `Image ${r.n}: character "${r.name}"` + (!r.outfit ? '' : r.outfitByText ? ` (main sheet only — wear "${r.outfit}": ${r.outfitByText})` : ` in outfit "${r.outfit}"`)
      }
      if (r.kind === 'location') {
        return `Image ${r.n}: location "${r.name}" (${locShort(raw?.locationKind)})`
      }
      if (r.kind === 'landmark') return `Image ${r.n}: landmark "${r.name}"`
      if (r.kind === 'prop') return `Image ${r.n}: prop "${r.name}"`
      if (r.kind === 'prevframe') return `Image ${r.n}: the LAST FRAME of previous scene "${r.name}"`
      if (r.kind === 'storyboard') return `Image ${r.n}: reference storyboard sheet`
      return `Image ${r.n}: user-provided custom reference image "${r.name}"`
    }

    if (gemini) {
      const a = r.id ? byId[r.id] : null
      const worn = a && r.kind === 'character' ? sceneOutfit(sc, a) : null
      const look = a ? [a.data.hair, worn ? `${worn.name}: ${worn.description ?? ''}` : a.data.outfit, a.data.description].filter((v) => typeof v === 'string' && v).join('; ') : ''
      if (r.kind === 'storyboard') return `Image ${r.n} (in send order): storyboard sheet (${body.storyboardContext?.prompt ? 'panels provided below' : 'user-uploaded visual shot guide'})`
      if (r.kind === 'prevframe') return `Image ${r.n} (in send order): the LAST FRAME of the previous scene "${r.name}" — this clip starts right where that one ended`
      if (r.kind === 'landmark') return `Image ${r.n} (in send order): picture of the landmark "${r.name}"`
      if (r.kind === 'location') return `Image ${r.n} (in send order): ${locShort(raw?.locationKind)} of ${r.name}${look ? ` — shows: ${look}` : ''}`
      if (r.kind === 'custom') return `Image ${r.n} (in send order): user-provided custom reference image "${r.name}" — match its visual subject/framing/mood as appropriate`
      return `Image ${r.n} (in send order): ${r.kind} main image of ${r.name}${look ? ` — shows: ${look}` : ''}`
    }

    if (r.kind === 'storyboard') {
      return `${tag(r.n)} = storyboard sheet (${body.storyboardContext?.layout ? `${body.storyboardContext.layout}` : 'shot guidance'})${body.storyboardContext?.prompt ? ' — panels listed below' : ' (user-uploaded storyboard image; no text captions provided)'}`
    }
    if (r.kind === 'prevframe') return `${tag(r.n)} = the LAST FRAME of the previous scene "${r.name}" — start this clip continuing from it (same positions, facing, outfits and light)`
    if (r.kind === 'character') {
      return `${tag(r.n)} = character sheet of ${r.name}` +
        (!r.outfit ? '' : r.outfitByText
          ? ` (main-outfit picture: use it only for face, hair and body; in this scene they wear "${r.outfit}": ${r.outfitByText} — describe these clothes in the prompt)`
          : ` in the outfit "${r.outfit}" (this sheet shows the clothes worn in this scene)`)
    }
    if (r.kind === 'landmark') return `${tag(r.n)} = picture of landmark "${r.name}"`
    if (r.kind === 'location') return locLong(raw?.locationKind, r.name, tag(r.n), true)
    if (r.kind === 'prop') return `${tag(r.n)} = prop sheet of ${r.name}`
    return `${tag(r.n)} = user-provided custom reference image "${r.name}" (integrate this reference cleanly into the scene)`
  })

  const visualRefs: VisualRef[] = []
  for (const r of body.refs ?? []) {
    if (!r.path) continue
    if (r.kind === 'character') {
      if (!r.outfitByText) {
        visualRefs.push({
          label: `Character "${r.name}" (exact face, hair, and outfit to match)`,
          path: r.path,
        })
      }
      continue
    }
    if (r.kind === 'location' || r.kind === 'landmark' || r.kind === 'prevframe' || r.kind === 'custom' || (body.target === 'video' && r.kind === 'storyboard')) {
      visualRefs.push({
        label: r.kind === 'location' ? `Location "${r.name}" (${locWords(r.locationKind)})` : `${r.kind}: ${r.name}`,
        path: r.path,
      })
    }
  }
  const ffPath = (sc.data.firstFrame as { path?: string } | null | undefined)?.path
  if (isFrame && body.frameRole === 'last' && ffPath) {
    visualRefs.push({ label: 'Start Frame (0s)', path: ffPath })
  }

  const wiredCharIds = [...new Set((body.refs ?? []).filter((r) => r.kind === 'character' && r.id).map((r) => r.id!))]
  const castIds = [...new Set([...wiredCharIds, ...sc.characterIds])]
  const wiredLocIds = [...new Set((body.refs ?? []).filter((r) => r.kind === 'location' && r.id).map((r) => r.id!))]
  const locIds = [...new Set([...wiredLocIds, ...(sc.locationId ? [sc.locationId] : [])])]
  const wiredPropIds = [...new Set((body.refs ?? []).filter((r) => r.kind === 'prop' && r.id).map((r) => r.id!))]
  const propIds = [...new Set([...wiredPropIds, ...sc.propIds])]

  const extraMv = isMv ? ['mv_music_video.md'] : []
  const kb =
    body.target === 'storyboard'
      ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', 'storyboard.md')
      : isFrame
        ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', 'frame_image.md')
        : isI2V
          ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', ...extraMv)
        : gemini || wan || magi2 || happywan
          ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', ...(hasSbRef ? ['storyboard.md'] : []), rulesFile, ...extraMv)
          : knowledgeFor('pipeline_rules.md', 'shot_direction.md', ...(hasSbRef ? ['storyboard.md'] : []), rulesFile, ...extraMv, 'video_prompt_examples.md')

  const system = [
    body.target === 'storyboard'
      ? 'You are a film director and storyboard prompt writer for a Thai creator working inside Canvas Mode. Reply in JSON.'
      : isFrame
        ? 'You are a film director and cinematic still-frame prompt writer for a Thai creator working inside Canvas Mode. Reply in JSON.'
        : isI2V
          ? 'You are a film director and Image-to-Video motion prompt writer for a Thai creator working inside Canvas Mode. Reply in JSON.'
          : `You are a film director and ${modelName} prompt writer for a Thai creator working inside Canvas Mode. Reply in JSON.`,
    isMv
      ? 'This is a MUSIC VIDEO (MV) scene: treat any lines written under scene dialogue/lyrics as sung lyrics ALREADY recorded in the attached master song track — direct singing & lip-sync word-for-word, NEVER spoken dialogue, and never invent lyrics. If empty, the clip is instrumental only with mouths naturally closed.'
      : 'Use ONLY the dialogue the user wrote, word for word. Do not invent dialogue.',
    'Keep series/scene Mood & Tone and acting cues faithfully; do not invent fields outside the requested JSON keys.',
    'Keep every videoPrompt concise, complete, and clear — do NOT pad, repeat details already shown in attached reference images/frames, or pile up long negative-keyword lists that confuse the video model. State each rule once.',
    adapt
      ? 'The user chose ADAPT mode: revise the existing prompt in this node so it matches the wired references below, while preserving the user\'s beats, timing, and artistic choices.'
      : 'Write a fresh, cohesive prompt matching the scene context and ONLY the exact wired references listed below.',
    kb,
  ].join('\n\n')

  const sbSection =
    isI2V
      ? videoMode === 'image'
        ? `## Video Mode: Image (Single Starting Image → Video)\nDo NOT use @img or @Image tags. Starting Image wired: ${body.hasFirstFrame ? 'yes' : 'not yet'}.`
        : `## Video Mode: Start → End (Start Frame + End Frame → Video)\nDo NOT use @img or @Image tags. Start Frame wired: ${body.hasFirstFrame ? 'yes' : 'not yet'} · End Frame wired: ${body.hasLastFrame ? 'yes' : 'not yet'}.`
      : body.target === 'video' && hasSbRef
        ? body.storyboardContext?.prompt
          ? [
              `## Wired Storyboard Sheet${body.storyboardContext.layout ? ` (${body.storyboardContext.layout})` : ''}`,
              'Use these storyboard panel beats cleanly and say in the video prompt which panels each video shot covers:',
              body.storyboardContext.prompt,
            ].join('\n')
          : '## Wired Storyboard Sheet\nA storyboard image is wired without panel text captions; align shots smoothly over 0–' + sc.duration + 's without inventing panel caption text.'
        : body.target === 'video'
          ? '## No Storyboard Attached (Direct Reference-to-Video)\nDo NOT mention a storyboard sheet in the video prompt. Drive all camera work, blocking, and action directly from the scene text and the wired reference images.'
          : ''

  const user = [
    '## Series', seriesBrief(s, SCENE_MOOD_KEYS),
    `## Episode ${ep.number}: ${ep.title}`, String(ep.data.synopsis ?? ''),
    `## Scene: ${sc.title}`,
    `Clip length: ${sc.duration} s (whole seconds). Aspect: ${aspect} (explicitly include clip duration pacing and ${aspect} framing/composition in the video prompt so it works standalone in external generators too).`,
    `What happens:\n${sc.description || '(not written)'}`,
    isMv
      ? `Lyrics / Singing lines in this clip (already recorded in the attached song track — direct singing & lip-sync, NOT spoken dialogue; if empty, instrumental only):\n${sc.dialogue || '(instrumental — no vocals/lyrics)'}`
      : `Dialogue (exact, Thai with phonetic spelling):\n${sc.dialogue || '(no dialogue)'}`,
    sc.notes ? `Notes: ${sc.notes}` : '',
    mood.tags.length || mood.note
      ? [
          `## Mood & Tone (${mood.inherited ? 'series default' : 'scene setting'})`,
          mood.tags.length ? `Mood tags: ${mood.tags.join(', ')}` : '',
          mood.note ? `Note: ${mood.note}` : '',
        ].filter(Boolean).join('\n')
      : '',
    '## Cast Context',
    castIds
      .map((id) => {
        const a = byId[id]
        if (!a) return ''
        const wire = refs.find((r) => r.kind === 'character' && r.id === id)
        const act = mood.acting[id]
        return (
          assetBrief(a) +
          (wire?.outfit ? `\n  WIRED OUTFIT IN THIS NODE: "${wire.outfit}"${wire.outfitByText ? ` (${wire.outfitByText})` : ''}` : '') +
          (act ? `\n  ACTING / EMOTION IN THIS SCENE: ${act}` : '')
        )
      })
      .filter(Boolean)
      .join('\n\n') || '(none)',
    '## Locations & Props Context',
    [...locIds, ...propIds].map((id) => (byId[id] ? assetBrief(byId[id]) : '')).filter(Boolean).join('\n\n') || '(none)',
    canvasAudioLines.length
      ? (isMv && (magi2 || happywan)
          ? `## Master Audio attached to the MV (${audioRefTag(model, 1)} — contains the music AND any vocals)\nInstruct the model to play ${audioRefTag(model, 1)} verbatim from 0s to ${sc.duration}s at its original tempo/pitch as the SOLE soundtrack & vocal track (do NOT generate new music, spoken dialogue, or loud SFX; direct singing/lip-sync to it)`
          : magi2
            ? '## Audio attached to the video (cite each as "@AudioN" in 【Reference Asset Roles】 and 【Sound】)'
            : happywan
              ? '## Audio attached to the video, in send order (cite each as "<Audio N>" exactly as numbered here — never @img)'
              : '## Audio in this scene (describe these sounds in 【Sound】 / Audio section)') + '\n' + canvasAudioLines.join('\n\n')
      : '',
    `## Wired Inputs for this ${body.target === 'storyboard' ? 'Storyboard' : isFrame ? 'Frame Image' : 'Video'} Node (${refs.length} image(s) in exact order)`,
    refLines.length ? refLines.join('\n') : '(no images wired — text-only prompt)',
    sbSection,
    takeLessons(sc),
    attachedVisualRefsNote(visualRefs, aspect),
    adapt ? `## Existing Prompt in This Node (to adapt)\n${body.currentPrompt!.trim()}` : '',
    body.userNote ? `## User's extra request\n${body.userNote}` : '',
    '## Task',
    body.target === 'storyboard'
      ? `Write "storyboardPrompt": English prompt for ONE storyboard sheet (${sheetStyle(model, scenePick(sc)).look}) with EXACTLY ${layout.panels} panels (${grid}), following storyboard.md. Start with this sentence word for word: "${gridLine(layout, aspect, model, scenePick(sc))}" Then one line per panel, "Panel 1" to "Panel ${layout.panels}", in this form: ${panelFormat(model, scenePick(sc))} — ${panelRule(scenePanelMode(sc), sc.duration)}.${hasMood ? ' Reflect Mood & Tone and character acting.' : ''}${sheetStyle(model, scenePick(sc)).caption ? ' Put captions ONLY in the strip under each picture.' : ' No text or labels anywhere in the image.'} After the Characters line, inspect the attached visual reference(s) (if any) and include ${STORYBOARD_SPATIAL_REQUIREMENT}\nReturn JSON: {"panels": ${layout.panels}, "storyboardPrompt": "...", "notes": "<one short Thai sentence>"}`
      : isFrame
        ? `Write "storyboardPrompt": English prompt for ONE single cinematic still frame at the ${body.frameRole === 'last' ? `END (${sc.duration}s)` : 'START (0s)'} of this scene, following frame_image.md. Match the series Visual Style, Mood & Tone, and the wired reference images (keep exact character faces/outfits, location, and props). ${SINGLE_FRAME_SPATIAL_REQUIREMENT} NO storyboard grid, NO split panels, NO text or captions.\nReturn JSON: {"storyboardPrompt": "...", "notes": "<one short Thai sentence>"}`
        : isI2V
          ? `Write a concise, complete "videoPrompt" for ${videoMode === 'start-end' ? 'Start-to-End' : 'single-image'} Image-to-Video (no @img or @Image tags). The attached frame(s) already define subject, place, and style — describe ONLY motion, one camera move (or static), acting, exact dialogue (or "No dialogue."), and sound ${videoMode === 'start-end' ? `bridging Start Frame (0s) to End Frame (${sc.duration}s)` : `over 0-${sc.duration}s`}. End with "No subtitles. No on-screen text."\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`
          : wan
            ? `Write a concise, complete "videoPrompt" following video_prompt_wan.md for ONLY the wired inputs above ("Image N" in exact order; omit unwired refs). End beats at ${sc.duration}s or "Generate a single shot, one continuous take." Include dialogue verbatim or "No dialogue.", sound, and end with "No subtitles. No on-screen text." without padding.\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`
            : happywan
              ? `Write a concise, complete "videoPrompt" following video_prompt_happywan.md for ONLY the wired inputs above ("<Image N>" and "<Audio N>" in exact order; omit unwired refs; no 【】 headings). End beats at ${sc.duration}s or "One continuous take, no cuts." Include Sound (dialogue or "No dialogue.") and brief Rules ending with "No subtitles. No on-screen text." without padding.\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`
              : magi2
                ? `Write a concise, complete "videoPrompt" following video_prompt_magi2.md for ONLY the wired inputs above ("@ImageN" and "@AudioN" in exact order; omit unwired refs; 1–3 crisp sentences per 【heading】). End Event Script at ${sc.duration}s and Maintain Consistency with "No subtitles. No on-screen text.".\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`
                : gemini
                  ? `Write the "videoPrompt" following video_prompt_gemini_omni.md in plain prose, short (the proven prompt was about 150 words), referencing ONLY wired images in words (no @img, no 【】). Write [a-bs] lines ending at ${sc.duration}s. Add one line of invariants (one copy of each recurring object and where it is, each character once per shot, postures that carry across cuts). Put dialogue inside the shot where it is spoken. End with sound and "No subtitles. No on-screen text.".\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`
                  : `Write a concise, complete "videoPrompt" following video_prompt_rules.md for ONLY the wired inputs above ("@imgN" in exact order; omit unwired refs; 1–3 crisp sentences per 【heading】). Headings on their own lines, one asset per line, Event Script whole-second ranges ending at ${sc.duration}s.\nReturn JSON: {"videoPrompt": "...", "notes": "<one short Thai sentence>"}`,
    body.target === 'video' && scenePanelMode(sc) === 'shot' && refs.some((r) => r.kind === 'storyboard')
      ? `The storyboard is ONE PANEL = ONE SHOT: write exactly as many shots as it has panels (one timecode range per panel, in order); each shot after the first says it is a hard cut to the Nth panel. Never merge two panels into one shot.`
      : '',
  ]
    .filter(Boolean)
    .join('\n\n')

  return { system, user, sc, refs, visualRefs, model, layout, videoMode, isMv }
}

export async function suggestSceneForCanvas(sceneId: string, body: CanvasSuggestRequest): Promise<CanvasSuggestResponse> {
  const { system, user, sc, refs, visualRefs, model, layout, videoMode, isMv } = buildCanvasScenePrompt(sceneId, body)
  if (body.target === 'storyboard' || body.target === 'frame') {
    const out = await completeSceneJson<{ panels?: number; storyboardPrompt?: string; notes?: string }>(system, user, visualRefs)
    if (!out.storyboardPrompt?.trim()) throw new Error('AI ไม่ได้เขียน prompt กลับมา')
    return {
      storyboardPrompt: out.storyboardPrompt.trim(),
      ...(body.target === 'storyboard' ? { panels: Number(out.panels) || layout.panels } : {}),
      refs,
      notes: typeof out.notes === 'string' ? out.notes : undefined,
    }
  }

  const check = (vp: string) =>
    videoMode !== 'reference'
      ? validateI2VPrompt(vp, sc.duration, videoMode === 'start-end', isMv)
      : validateForModel(model, vp, refs, sc.duration, (sc.audioIds ?? []).length, isMv)

  let out = await completeSceneJson<{ videoPrompt?: string; notes?: string }>(system, user, visualRefs)
  let validation = check(out.videoPrompt ?? '')
  if (validation.errors.length) {
    const fix = [
      user,
      '## Your previous videoPrompt',
      out.videoPrompt ?? '',
      '## The checker found these errors — fix them and return the full JSON again',
      validation.errors.join('\n'),
    ].join('\n\n')
    out = await completeJson<{ videoPrompt?: string; notes?: string }>(system, fix)
    validation = check(out.videoPrompt ?? '')
  }
  if (!out.videoPrompt?.trim()) throw new Error('AI ไม่ได้เขียน prompt วิดีโอกลับมา')
  return {
    videoPrompt: out.videoPrompt.trim(),
    refs,
    validation,
    notes: typeof out.notes === 'string' ? out.notes : undefined,
  }
}
