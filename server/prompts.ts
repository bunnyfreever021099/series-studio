// "สร้าง prompt แนะนำ": asks the chat model (ChatGPT via OAuth) for field suggestions + an image/video prompt,
// grounded in the knowledge base. Nothing is saved here — the web app shows a review dialog first.
import * as D from './db.ts'
import { completeJson } from './ai.ts'
import { knowledgeFor } from './knowledge.ts'
import { ASSET_META, SERIES_FIELDS } from '../shared/fields.ts'
import { sceneRefs, validateForModel, promptStyle, refTag, type RefItem, type ValidationResult } from '../shared/validate.ts'
import { getSettings } from './settings.ts'
import { locationImageKind, sceneOutfit } from '../shared/mainImage.ts'
import { sceneLayout, gridLine, panelFormat, sheetStyle } from '../shared/storyboardLayout.ts'
import type { Asset, Data, Scene, Series } from '../shared/types.ts'

const KNOWLEDGE_BY_KIND = {
  characters: 'character_sheet.md',
  locations: 'location_sheet.md',
  props: 'prop_sheet.md',
} as const

function seriesBrief(s: Series): string {
  const lines = [`Series title: ${s.title}`]
  for (const g of SERIES_FIELDS)
    for (const f of g.fields) {
      const v = s.data[f.key]
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue
      lines.push(`${f.key} (${f.label}): ${Array.isArray(v) ? v.join(', ') : String(v)}`)
    }
  return lines.join('\n')
}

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
  const sheetKind = a.kind === 'locations' ? 'location sheet (isometric cutaway)' : a.kind === 'props' ? 'prop sheet' : 'character sheet'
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
    `Then write the ${sheetKind} image prompt in English following the rules file, using ${mode === 'follow' ? 'the filled-in fields plus your suggestions for the empty ones' : 'your suggested values'}.`,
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
  if (typeof out.prompt !== 'string' || !out.prompt.trim()) throw new Error('AI ไม่ได้เขียน prompt กลับมา')
  return {
    fields,
    prompt: out.prompt.trim(),
    landmarks: Array.isArray(out.landmarks) ? out.landmarks.map(String).filter(Boolean) : undefined,
    notes: typeof out.notes === 'string' ? out.notes : undefined,
  }
}

export interface SceneSuggestion {
  storyboardPrompt: string
  videoPrompt: string
  panels: number
  refs: RefItem[]
  validation: ValidationResult
  notes?: string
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

export async function suggestScene(sceneId: string, userNote?: string): Promise<SceneSuggestion> {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const s = D.getSeries(ep.seriesId)!
  const all = [...D.listAssets(s.id, 'characters'), ...D.listAssets(s.id, 'locations'), ...D.listAssets(s.id, 'props')]
  const byId = Object.fromEntries(all.map((a) => [a.id, a]))
  const names = Object.fromEntries(all.map((a) => [a.id, a.name]))
  const refs = sceneRefs(sc, names, byId)
  const loc = sc.locationId ? byId[sc.locationId] : null
  const locKind = loc ? locationImageKind(loc) : null // 'photo' | 'layout' | null (no image)
  const locLandmarks = (loc?.data.landmarks as string[] | undefined) ?? []
  const aspect = String(s.data.aspect ?? '16:9')
  // the video prompt follows the rules of the model chosen in Settings
  const model = getSettings().videoModel
  const style = promptStyle(model)
  const gemini = style === 'gemini'
  const wan = style === 'wan'
  const magi2 = style === 'magi2'
  const modelName = gemini ? 'Gemini Omni Flash 1.2' : wan ? 'Wan 3.0' : magi2 ? 'MAGI-2 Reference-to-Video' : 'Seedance 2.5'
  const rulesFile = gemini ? 'video_prompt_gemini_omni.md' : wan ? 'video_prompt_wan.md' : magi2 ? 'video_prompt_magi2.md' : 'video_prompt_rules.md'
  // how the numbered reference list names image n: "@img3" (Seedance) or "Image 3" (Wan / MAGI-2)
  const tag = (n: number) => refTag(model, n) ?? `Image ${n}`
  // storyboard grid: picked in the scene, or automatic by clip length within what the video model follows
  const { layout } = sceneLayout(sc, model)
  const grid = `${layout.panels} panels, ${layout.cols} columns × ${layout.rows} rows`

  const system = [
    `You are a film director and ${modelName} prompt writer for a Thai creator. Reply in JSON.`,
    `You write two things for ONE scene (= one video clip): a storyboard sheet image prompt and the ${modelName} video prompt.`,
    'Use ONLY the dialogue the user wrote, word for word. Do not invent dialogue. If there is no dialogue, the characters do not speak.',
    'Story facts come only from the series, episode and scene text. Do not add characters that are not in the scene.',
    gemini || wan || magi2
      ? knowledgeFor('pipeline_rules.md', 'shot_direction.md', 'storyboard.md', rulesFile)
      : knowledgeFor('pipeline_rules.md', 'shot_direction.md', 'storyboard.md', rulesFile, 'video_prompt_examples.md'),
  ].join('\n\n')

  const refLines = refs.map((r) => {
    if (gemini) {
      // Gemini names images in words, never by number: give the writer what each image shows
      const a = r.id ? byId[r.id] : null
      const worn = a && r.kind === 'character' ? sceneOutfit(sc, a) : null // the outfit sheet shows these clothes
      const look = a ? [a.data.hair, worn ? `${worn.name}: ${worn.description ?? ''}` : a.data.outfit, a.data.description].filter((v) => typeof v === 'string' && v).join('; ') : ''
      if (r.kind === 'storyboard') return `Image ${r.n} (in send order): the pencil-sketch storyboard sheet you are designing now`
      if (r.kind === 'prevframe') return `Image ${r.n} (in send order): the LAST FRAME of the previous scene "${r.name}" — this clip starts right where that one ended`
      if (r.kind === 'landmark') return `Image ${r.n} (in send order): picture of the landmark "${r.name}" — one spot inside the location ${loc?.name ?? ''}`
      if (r.kind === 'location')
        return `Image ${r.n} (in send order): ${locKind === 'photo' ? 'location PHOTO' : 'location SHEET (isometric cutaway layout)'} of ${r.name}${look ? ` — shows: ${look}` : ''}`
      return `Image ${r.n} (in send order): ${r.kind} main image of ${r.name}${look ? ` — shows: ${look}` : ''}`
    }
    if (r.kind === 'storyboard') return `${tag(r.n)} = the ${wan || magi2 ? 'soft pencil' : 'line-art'} storyboard sheet you are designing now (${grid}, read left to right, top to bottom; one panel per key moment)`
    if (r.kind === 'prevframe') return `${tag(r.n)} = the LAST FRAME of the previous scene "${r.name}" — start this clip continuing from it (same positions, facing, outfits and light)`
    if (r.kind === 'character')
      return `${tag(r.n)} = character sheet of ${r.name}` +
        (!r.outfit ? '' : r.outfitByText
          ? ` (main-outfit picture: use it only for the face, hair and body; in this scene they wear the outfit "${r.outfit}": ${r.outfitByText} — describe these clothes in the prompt)`
          : ` in the outfit "${r.outfit}" (this sheet shows the clothes worn in this scene)`)
    if (r.kind === 'landmark') return `${tag(r.n)} = picture of the landmark "${r.name}" (one spot inside ${loc?.name ?? 'the location'} — the exact look of that spot; use it when the action is there)`
    if (r.kind === 'location')
      return locKind === 'photo'
        ? `${tag(r.n)} = location PHOTO of ${r.name} (a normal picture of the real place — use its look, light and layout; it may be the background)`
        : `${tag(r.n)} = location sheet of ${r.name} (isometric cutaway — layout reference only, not a background)`
    return `${tag(r.n)} = prop sheet of ${r.name}`
  })

  const user = [
    '## Series', seriesBrief(s),
    `## Episode ${ep.number}: ${ep.title}`, String(ep.data.synopsis ?? ''),
    `## Scene: ${sc.title}`,
    `Clip length: ${sc.duration} s (whole seconds). Aspect: ${aspect} (do NOT write these in the video prompt).`,
    `What happens:\n${sc.description || '(not written)'}`,
    `Dialogue (exact, Thai with phonetic spelling):\n${sc.dialogue || '(no dialogue)'}`,
    sc.notes ? `Notes: ${sc.notes}` : '',
    '## Cast in this scene',
    sc.characterIds
      .map((id) => {
        const a = byId[id]
        if (!a) return ''
        const o = sceneOutfit(sc, a)
        return assetBrief(a) + (o ? `\n  IN THIS SCENE wears the outfit "${o.name}"${o.description ? `: ${o.description}` : ''} (replaces the main outfit and accessories above; describe these clothes)` : '')
      })
      .join('\n\n') || '(none)',
    '## Location',
    loc
      ? [
          assetBrief(loc),
          locKind === 'photo' ? 'Its main image is a PHOTO of the place (not an isometric sheet).' : locKind === 'layout' ? 'Its main image is an isometric location SHEET (layout only).' : 'It has no image; describe it from the text.',
          locLandmarks.length
            ? `Landmarks used in this scene: ${sc.landmarks.join(', ') || '(not chosen — pick fitting ones from the list)'}`
            : 'This location has NO landmark list: do not invent named landmarks; place people relative to what the location image/text shows (e.g. "by the window", "at the counter").',
        ].join('\n')
      : '(none)',
    '## Props', sc.propIds.map((id) => (byId[id] ? assetBrief(byId[id]) : '')).join('\n\n') || '(none)',
    gemini
      ? '## Images attached to the video (name each one in plain words in the prompt — never write @img or a number)'
      : wan
        ? '## Images attached to the video, in send order (cite each as "Image N" exactly as numbered here — never @img)'
        : magi2
          ? '## Images attached to the video, in send order (cite each as "@ImageN" exactly as numbered here — never @img)'
          : '## Attached references for the video (fixed numbering — use exactly these, no others)',
    refLines.join('\n'),
    takeLessons(sc),
    userNote ? `## User's extra request\n${userNote}` : '',
    '## Task',
    gemini
      ? `1. Decide the shots: either one continuous shot, or up to 4 shots with whole-second timecodes covering 0-${sc.duration}s.`
      : wan
        ? `1. Decide the shots: "Generate single shot." or shots of 2-5 s each with whole-second ranges covering 0-${sc.duration}s.`
        : magi2
          ? `1. Decide the shots: either a single continuous shot or whole-second timeline beats (e.g. 0-3s, 3-${sc.duration}s) covering 0-${sc.duration}s.`
          : `1. Decide the shots (about 3 beats, max 5 shots, whole-second ranges covering 0-${sc.duration}s).`,
    sc.data.useStoryboard === false
      ? '2. This scene uses NO storyboard image (single continuous shot is fine). Return "storyboardPrompt": "" and do not mention a storyboard in the video prompt.'
      : `2. "storyboardPrompt": English prompt for ONE storyboard sheet (${sheetStyle(model).look}) with EXACTLY ${layout.panels} panels (${layout.cols} columns × ${layout.rows} rows), following storyboard.md. Start with this sentence word for word: "${gridLine(layout, aspect, model)}" Then one line per panel, "Panel 1" to "Panel ${layout.panels}", in this form: ${panelFormat(model)} — one key moment each, spread evenly over the ${sc.duration} seconds.${sheetStyle(model).caption ? ' Put the short English caption ONLY in the strip under each picture; never put names, numbers or text inside the pictures themselves (the app crops the caption strips off before sending the sheet to the video model).' : ' No text, letters, numbers or captions anywhere in the image.'} Each video shot covers one or more consecutive panels; say in the video prompt which panels each shot covers.`,
    wan
      ? `3. "videoPrompt": the Wan 3.0 prompt following video_prompt_wan.md exactly (overall description; what each "Image N" is for; "Shot N [a-bs]" lines ending at ${sc.duration}s or "Generate single shot."; dialogue lines or "No dialogue."; sound; style and mood from the series Visual Style; negative list ending with no subtitles).`
      : magi2
        ? `3. "videoPrompt": the MAGI-2 Reference-to-Video prompt following video_prompt_magi2.md exactly (Seedance-style 【heading】 sections in order: 【Generation Goal】, 【Visual Style】, 【Reference Asset Roles】 with one "@ImageN" per line, 【Subjects and Relationships】, 【Event Script】 ending at ${sc.duration}s, 【Emotion】, 【Sound】, 【Maintain Consistency】 ending with "No subtitles. No on-screen text.", 【Final Tone】; no camera brand names).`
        : gemini
          ? `3. "videoPrompt": the Gemini Omni prompt following video_prompt_gemini_omni.md exactly (plain prose: one reference sentence per attached image, then subject, action, setting, camera, lighting, audio, exclusions; timecode lines [a-bs] ending at ${sc.duration}s if there are several shots). The look must follow the series Visual Style, written in words without brand names.`
          : `3. "videoPrompt": the Seedance prompt following video_prompt_rules.md exactly (headings each on their own line, one asset per line, one time range per line, Event Script ends at ${sc.duration}s). Visual Style must use the series Visual Style line when given.`,
    '4. "notes": one short Thai sentence.',
    `Return: {"panels": ${sc.data.useStoryboard === false ? 0 : layout.panels}, "storyboardPrompt": "...", "videoPrompt": "...", "notes": "..."}`,
  ]
    .filter(Boolean)
    .join('\n\n')

  let out = await completeJson<{ panels: number; storyboardPrompt: string; videoPrompt: string; notes?: string }>(system, user)
  let validation = validateForModel(model, out.videoPrompt ?? '', refs, sc.duration)

  // one repair round when the code checker finds hard errors
  if (validation.errors.length) {
    const fix = [
      user,
      '## Your previous videoPrompt',
      out.videoPrompt,
      '## The checker found these errors — fix them and return the full JSON again',
      validation.errors.join('\n'),
    ].join('\n\n')
    out = await completeJson(system, fix)
    validation = validateForModel(model, out.videoPrompt ?? '', refs, sc.duration)
  }
  if (!out.videoPrompt || (sc.data.useStoryboard !== false && !out.storyboardPrompt)) throw new Error('AI ตอบกลับไม่ครบ')
  return {
    storyboardPrompt: (out.storyboardPrompt ?? '').trim(),
    videoPrompt: out.videoPrompt.trim(),
    panels: Number(out.panels) || 0,
    refs,
    validation,
    notes: out.notes,
  }
}
