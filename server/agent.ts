// AI assistant in the right-hand chat. It can read the whole series and PROPOSE changes;
// every write becomes a proposal card that the user approves or rejects. It cannot generate images or videos.
import { mkdirSync, copyFileSync, existsSync, statSync, rmSync } from 'node:fs'
import { join, relative, extname, basename } from 'node:path'
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AssistantMessage, Context, Message, Tool, ToolCall } from '@earendil-works/pi-ai'
import * as D from './db.ts'
import { streamChat } from './ai.ts'
import { knowledgeFor, listKnowledge, readKnowledge } from './knowledge.ts'
import { ASSET_META, EPISODE_FIELDS, SERIES_FIELDS, isMvProject, sceneHasSongAudio, sceneMood, type AssetKind } from '../shared/fields.ts'
import type { Data, Scene } from '../shared/types.ts'
import * as H from './history.ts'
import { mainImage, landmarkImage, locationImageKind, outfitList, outfitImage, audioFiles, mainAudio, locRefKind, locLayerImage } from '../shared/mainImage.ts'
import { sceneRefs, validateForModel, validateI2VPrompt, normalizeVideoMode, promptStyle, refTag, audioRefTag } from '../shared/validate.ts'
import { sceneLayout, gridLine, panelFormat, sheetStyle, scenePick, panelRule, scenePanelMode } from '../shared/storyboardLayout.ts'
import { getSettings } from './settings.ts'
import { withSkills, type FileRef } from '../shared/skills.ts'
import * as ATT from './attachments.ts'
import { planImage, getGeneration, type Target } from './images.ts'
import { planVideo } from './videos.ts'
import { landmarkTarget } from './landmarks.ts'
import * as VIZ from './viz3d.ts'
import { normalizeScene3D, SCENE3D_SCHEMA_GUIDE, viz3dAlbum } from '../shared/viz3d.ts'
import { episodeBudget, seriesBudget } from './budget.ts'

D.db.exec(`
CREATE TABLE IF NOT EXISTS chat_messages (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL, seq INTEGER NOT NULL, message TEXT NOT NULL, created_at TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS idx_chat_series ON chat_messages(series_id, seq);
CREATE TABLE IF NOT EXISTS proposals (
  id TEXT PRIMARY KEY, series_id TEXT NOT NULL, tool TEXT NOT NULL, args TEXT NOT NULL, summary TEXT NOT NULL,
  before TEXT, status TEXT NOT NULL, result TEXT, created_at TEXT NOT NULL, decided_at TEXT
);
CREATE INDEX IF NOT EXISTS idx_prop_series ON proposals(series_id, created_at);
`)
// where a proposal came from: null = the built-in chat, otherwise e.g. "mcp:claude-code"
if (!(D.db.prepare('PRAGMA table_info(proposals)').all() as { name: string }[]).some((c) => c.name === 'source'))
  D.db.exec('ALTER TABLE proposals ADD COLUMN source TEXT')

/** Live events per series (proposal cards from MCP clients, decisions) for the web app's event stream. */
export const seriesEvents = new EventEmitter()
seriesEvents.setMaxListeners(100)
// every series event is also sent as '*' (series id, event), for the app's one shared live stream (/api/stream)
{
  const baseEmit = seriesEvents.emit.bind(seriesEvents)
  seriesEvents.emit = ((name: string | symbol, ...args: unknown[]) => {
    const r = baseEmit(name, ...args)
    if (name !== '*') baseEmit('*', name, ...args)
    return r
  }) as typeof seriesEvents.emit
}

// ---------------------------------------------------------------- tools
const KIND_OF: Record<string, AssetKind> = { character: 'characters', location: 'locations', prop: 'props', audio: 'audios' }
const fieldKeys = (groups: { fields: { key: string }[] }[]) => groups.flatMap((g) => g.fields.map((f) => f.key))
const fieldDoc = (groups: { fields: { key: string; label: string; type: string }[] }[]) =>
  groups.flatMap((g) => g.fields.map((f) => `${f.key} (${f.label}${f.type === 'chips' || f.type === 'list' ? ', array of strings' : ''})`)).join('; ')

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const str = (description: string) => ({ type: 'string', description })
const fieldsParam = (doc: string) => ({ type: 'object', description: `Field values in Thai. Allowed keys: ${doc}`, additionalProperties: true })

export const TOOLS: Tool[] = [
  { name: 'get_overview', description: 'Read the whole series: details, every character/location/prop with all fields, episodes and scenes with ids.', parameters: obj({}) },
  { name: 'propose_update_series', description: 'Propose changes to the series title or details (logline, synopsis, genres, lore, visual style…).', parameters: obj({ title: str('New title (optional)'), fields: fieldsParam(fieldDoc(SERIES_FIELDS)) }) },
  ...(['character', 'location', 'prop', 'audio'] as const).flatMap((k) => [
    {
      name: `propose_create_${k}`,
      description: `Propose a new ${k} for the series.`,
      parameters: obj({
        name: str(`${k} name`),
        fields: fieldsParam(fieldDoc(ASSET_META[KIND_OF[k]].fields)),
        ...(k === 'audio'
          ? { attachFromChat: str('optional path of an audio file attached in chat to save into this audio asset') }
          : { sheetPrompt: str('English image prompt for its sheet (optional; read_knowledge-style rules: get_prompt_guide is for scenes only)') }),
      }, ['name']),
    },
    {
      name: `propose_update_${k}`,
      description: `Propose changes to an existing ${k} (use its id from get_overview). Only include fields that change.`,
      parameters: obj({
        id: str(`${k} id`),
        name: str('new name (optional)'),
        fields: fieldsParam(fieldDoc(ASSET_META[KIND_OF[k]].fields)),
        ...(k === 'audio'
          ? { attachFromChat: str('optional path of an audio file attached in chat to save into this audio asset') }
          : { sheetPrompt: str('new English image prompt for its sheet (optional)') }),
      }, ['id']),
    },
  ]),
  { name: 'propose_create_episode', description: 'Propose a new episode.', parameters: obj({ title: str('episode title (Thai)'), synopsis: str('episode synopsis (Thai)') }, ['title']) },
  { name: 'propose_update_episode', description: 'Propose changes to an episode.', parameters: obj({ id: str('episode id'), title: str('new title'), synopsis: str('new synopsis') }, ['id']) },
  {
    name: 'propose_create_scene',
    description: 'Propose a new scene at the end of an existing episode. Only ids of EXISTING characters/locations/props can be used.',
    parameters: obj(
      {
        episodeId: str('episode id'),
        title: str('scene title (Thai)'),
        description: str('what happens (Thai)'),
        dialogue: str('dialogue lines "Name: Thai text (phonetic)" — only if the user asked for dialogue'),
        duration: { type: 'integer', description: 'whole seconds, 4–15 is typical' },
        characterIds: { type: 'array', items: { type: 'string' } },
        outfits: { type: 'object', additionalProperties: { type: 'string' }, description: 'which outfit each character wears in this scene: { "<character id>": "<outfit id>" } — "" = the main outfit. Outfit ids are in get_overview (characters[].outfits).' },
        moodTags: { type: 'array', items: { type: 'string' }, description: 'optional mood/tone tags for this scene (overrides series default when moodTags or moodNote is set)' },
        moodNote: str('optional atmosphere, lighting, color tone, pacing and ambient sound note for this scene'),
        acting: { type: 'object', additionalProperties: { type: 'string' }, description: 'optional per-character emotion/acting cue in this scene: { "<character id>": "<cue>" }' },
        locationId: str('location id'),
        landmarks: { type: 'array', items: { type: 'string' }, description: 'landmark names of that location' },
        propIds: { type: 'array', items: { type: 'string' } },
        audioIds: { type: 'array', items: { type: 'string' }, description: 'audio asset ids used in this scene' },
      },
      ['episodeId', 'title', 'description'],
    ),
  },
  {
    name: 'propose_update_scene',
    description: 'Propose changes to a scene. Only include what changes.',
    parameters: obj({
      id: str('scene id'), title: str(''), description: str(''), dialogue: str(''), duration: { type: 'integer' },
      characterIds: { type: 'array', items: { type: 'string' } }, locationId: str(''), landmarks: { type: 'array', items: { type: 'string' } },
      propIds: { type: 'array', items: { type: 'string' } },
      audioIds: { type: 'array', items: { type: 'string' }, description: 'audio asset ids used in this scene' },
      outfits: { type: 'object', additionalProperties: { type: 'string' }, description: 'which outfit each character wears in this scene: { "<character id>": "<outfit id>" } — "" = the main outfit. Outfit ids are in get_overview (characters[].outfits).' },
      moodTags: { type: 'array', items: { type: 'string' }, description: 'mood/tone tags for this scene ([] removes scene tags)' },
      moodNote: str('atmosphere, lighting, color tone, pacing and ambient sound note for this scene ("" clears)'),
      acting: { type: 'object', additionalProperties: { type: 'string' }, description: 'per-character emotion/acting cue in this scene: { "<character id>": "<cue>" } — "" removes that character\'s cue' },
      storyboardPrompt: str('English storyboard image prompt — call get_prompt_guide(kind "storyboard") first and follow its rules'),
      videoPrompt: str('video prompt for the video model in Settings — call get_prompt_guide(kind "video") first and follow its rules and reference numbering'),
    }, ['id']),
  },
  {
    name: 'propose_generate_image',
    description:
      'Propose generating ONE image: an item\'s sheet (character/location/prop), a scene\'s storyboard, a landmark picture, or a character outfit sheet. The user sees a card and approves in the same cost dialog as the app\'s own button (model, price, references, exact prompt). The prompt used is the one saved in the app — put it in first with a proposal if needed.',
    parameters: obj({
      target: { type: 'string', enum: ['sheet', 'storyboard', 'landmark', 'outfit'] },
      id: str('character/location/prop id for sheet, landmark or outfit; scene id for storyboard'),
      landmark: str('landmark name (target landmark only)'),
      outfit: str('outfit id of that character (target outfit only; from get_overview characters[].outfits)'),
    }, ['target', 'id']),
  },
  {
    name: 'propose_generate_video',
    description:
      'Propose generating the video of ONE scene with the video model in Settings. The user approves in the app\'s cost dialog (model, length, resolution, price, references, prompt check). Only one video runs at a time.',
    parameters: obj({ sceneId: str('scene id') }, ['sceneId']),
  },
  {
    name: 'propose_update_location_3d',
    description: `Propose creating or updating a location's optional Three.js 3D blockout scene (scene3d).\n${SCENE3D_SCHEMA_GUIDE}`,
    parameters: obj({
      id: str('location id'),
      scene3d: { type: 'object', description: 'LocationScene3D JSON object (version, kind, bounds, background, floorColor, lights, objects, cameras)' },
      note: str('short Thai summary of what changed'),
    }, ['id', 'scene3d']),
  },
  {
    name: 'view_item_image',
    description:
      'Look at an image of the series: the main image of a character/location/prop, a landmark picture (id = location id + landmark), or a scene\'s current storyboard (id = scene id). Use it to compare with images the user attached.',
    parameters: obj({ id: str('character / location / prop / scene id'), landmark: str('landmark name (only with a location id)') }, ['id']),
  },
  {
    name: 'get_prompt_guide',
    description:
      'Before writing a scene\'s storyboard or video prompt: the rules to follow, the images the app will attach (in order, with numbering), clip length, aspect, current video model and the current prompt.',
    parameters: obj({ sceneId: str('scene id'), kind: { type: 'string', enum: ['storyboard', 'video'] } }, ['sceneId', 'kind']),
  },
  {
    name: 'get_episode_budget',
    description:
      'Read real spending, running/queued commitments, estimated cost to finish remaining scenes, retake average and budget status (ok/near/over) in USD. Pass episodeId for one episode, or omit it for every episode in the series. Read-only.',
    parameters: obj({ episodeId: str('episode id from get_overview (optional; omit for all episodes in the series)') }),
  },
]

const BUILTIN_READ_TOOLS: Tool[] = [
  {
    name: 'read_knowledge',
    description: 'Read a detailed reference guide from the app knowledge base (e.g. camera_and_lighting.md for 22 camera moves, lighting setups, color palettes, pacing & sequence review; acting_and_staging.md for performance plans, acting repairs & spatial blocking; character_sheet.md / location_sheet.md / prop_sheet.md for asset sheet rules).',
    parameters: obj({ name: str('knowledge filename, e.g. camera_and_lighting.md or acting_and_staging.md') }, ['name']),
  },
]

export const CHAT_TOOLS: Tool[] = [...TOOLS, ...BUILTIN_READ_TOOLS]

/** What a prompt writer needs for one scene: rules + the exact attachments the app will send. */
export function promptGuide(seriesId: string, sceneId: string, kind: 'storyboard' | 'video') {
  const sc = D.getScene(sceneId)
  const ep = sc ? D.getEpisode(sc.episodeId) : null
  if (!sc || !ep || ep.seriesId !== seriesId) return { error: `no scene ${sceneId} in this series — call get_overview for ids` }
  const s = D.getSeries(seriesId)!
  const aspect = String(s.data.aspect ?? '16:9')
  // the storyboard grid of this scene (picked in the scene, or automatic by clip length for the video model)
  const { layout } = sceneLayout(sc, getSettings().videoModel)
  const vm = getSettings().videoModel
  const st = sheetStyle(vm, scenePick(sc))
  const storyboardGrid = { panels: layout.panels, columns: layout.cols, rows: layout.rows, style: st.look, captionStrip: st.caption, firstSentence: gridLine(layout, aspect, vm, scenePick(sc)), panelLine: panelFormat(vm, scenePick(sc)) }
  const all = [...D.listAssets(seriesId, 'characters'), ...D.listAssets(seriesId, 'locations'), ...D.listAssets(seriesId, 'props')]
  const byId = Object.fromEntries(all.map((a) => [a.id, a]))
  const mood = sceneMood(sc.data, s.data)
  const actingByName = Object.fromEntries(
    sc.characterIds
      .filter((id) => mood.acting[id])
      .map((id) => [byId[id]?.name ?? id, mood.acting[id]]),
  )
  const moodAndTone = {
    ...(mood.tags.length ? { tags: mood.tags } : {}),
    ...(mood.note ? { note: mood.note } : {}),
    ...(mood.inherited ? { inheritedFromSeries: true } : {}),
    ...(Object.keys(actingByName).length ? { acting: actingByName } : {}),
  }
  const hasMood = Object.keys(moodAndTone).length > 0
  if (kind === 'storyboard') {
    const plan = planImage('scene', sceneId)
    return {
      kind, scene: sc.title, duration: sc.duration, clipAspect: aspect,
      storyboardGrid,
      ...(hasMood ? { moodAndTone } : {}),
      attachedImages: plan.refs.map((r, i) => `Image ${i + 1}: ${r.name}`),
      missingMainImages: plan.warnings,
      note: `The app writes the numbered image legend above your prompt by itself: do not write image numbers. Write ONLY the English storyboard prompt: start with storyboardGrid.firstSentence word for word, then exactly ${layout.panels} lines written like storyboardGrid.panelLine, "Panel 1" to "Panel ${layout.panels}" (${panelRule(scenePanelMode(sc), sc.duration)}). ${hasMood ? "Reflect moodAndTone in each character's facial expression, gaze, posture and shadow/mood framing. " : ''}${st.caption ? 'Put the short English caption ONLY in the strip under each picture; never put names, numbers or text inside the pictures themselves (the app crops the caption strips off before sending the sheet to the video model).' : 'Include NO text, letters, numbers or captions anywhere in the image.'}`,
      currentPrompt: String(sc.data.storyboardPrompt ?? ''),
      rules: knowledgeFor('storyboard.md'),
    }
  }
  const model = getSettings().videoModel
  const style = promptStyle(model)
  const gemini = style === 'gemini'
  const refs = sceneRefs(sc, Object.fromEntries(all.map((a) => [a.id, a.name])), byId)
  const audioById = Object.fromEntries(D.listAssets(seriesId, 'audios').map((a) => [a.id, a]))
  const isMv = isMvProject(s.data) || sceneHasSongAudio(sc.audioIds, audioById)
  const attachedAudios = (sc.audioIds ?? []).map((id, i) => {
    const a = audioById[id]
    const f = a ? mainAudio(a) : null
    const aTag = audioRefTag(model, i + 1)
    return {
      ...(aTag ? { tag: aTag } : { order: i + 1 }),
      name: a?.name ?? id,
      category: typeof a?.data.category === 'string' ? a.data.category : undefined,
      description: typeof a?.data.description === 'string' ? a.data.description : undefined,
      duration: f?.duration ?? null,
    }
  })
  const hasFirstFrame = !!(sc.data.firstFrame as { path?: string } | null | undefined)?.path
  const hasLastFrame = !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path
  const videoMode = normalizeVideoMode(sc.data.videoMode, hasLastFrame)
  const modelRulesFile = gemini
    ? 'video_prompt_gemini_omni.md'
    : style === 'wan'
      ? 'video_prompt_wan.md'
      : style === 'happywan'
        ? 'video_prompt_happywan.md'
        : style === 'magi2'
          ? 'video_prompt_magi2.md'
          : 'video_prompt_rules.md'
  return {
    kind, projectMode: isMv ? 'mv' : 'series', scene: sc.title, duration: sc.duration, aspect, videoModel: model, videoMode,
    ...(videoMode !== 'reference' ? {} : { storyboardGrid: { panels: layout.panels, columns: layout.cols, rows: layout.rows, note: 'each shot covers one or more consecutive panels — say which' } }),
    ...(hasMood ? { moodAndTone } : {}),
    ...(videoMode !== 'reference'
      ? {
          i2vFrames: {
            firstFrame: hasFirstFrame,
            ...(videoMode === 'start-end' ? { lastFrame: hasLastFrame } : {}),
          },
        }
      : {
          attachedReferences: refs.map((r) => ({
            ...(gemini ? { order: r.n } : { tag: refTag(model, r.n) }), kind: r.kind, name: r.name,
            ...(r.outfit ? { outfit: r.outfit, ...(r.outfitByText ? { outfitInWords: r.outfitByText } : {}) } : {}),
            ...(r.kind === 'location' ? { imageKind: locRefKind(r.layer) } : {}),
          })),
          ...(attachedAudios.length ? { attachedAudios } : {}),
        }),
    note: (videoMode === 'image'
      ? 'Image mode (1 locked starting image): the still image already sets subject, place and style — do NOT write @img or @Image tags; describe ONLY motion, one camera move (or static shot), acting, exact dialogue (or "No dialogue.") and sound concisely.'
      : videoMode === 'start-end'
        ? 'Start → End mode (2 locked frames): both frames already set subject, place and style — do NOT write @img or @Image tags; describe ONLY the motion, camera, acting, dialogue (or "No dialogue.") and sound bridging them concisely.'
        : gemini
          ? 'Gemini Omni: name each image in words, never @img or numbers. Lines go with the dialogue the user wrote, word for word.'
          : style === 'wan'
            ? 'Wan 3.0: cite each image as "Image N" exactly as numbered here (never @img). Lines go with the dialogue the user wrote, word for word; write "No dialogue." when nobody speaks.'
            : style === 'happywan'
              ? 'HappyWan Reference-to-Video: cite each image as "<Image N>" and each attached audio as "<Audio N>" exactly as numbered here (never @img; no 【】 headings). Lines go with the dialogue the user wrote, word for word; write "No dialogue." when nobody speaks.'
              : style === 'magi2'
                ? 'MAGI-2: cite each image as "@ImageN" exactly as numbered here (never @img). Lines go with the dialogue the user wrote, word for word.'
                : 'Seedance: use exactly these @img tags, no others. Lines go with the dialogue the user wrote, word for word.') +
      (isMv
        ? ' MV MODE: treat scene dialogue/lyrics as sung lyrics ALREADY in the master song track — play the attached audio verbatim 0-Ns at original speed as sole soundtrack & vocal track, direct singing & lip-sync (never speaks/whisper), and forbid generated music, spoken dialogue or loud SFX.'
        : '') +
      ' Keep the prompt concise, complete, and clear — state each rule once and do not repeat details shown in attached images/frames.' +
      (hasMood ? ' Translate moodAndTone (tags, note, per-character acting) into concrete expressions, posture, lighting, color temperature and ambient sound.' : ''),
    currentPrompt: String(sc.data.videoPrompt ?? ''),
    rules: style === 'seedance'
      ? knowledgeFor('shot_direction.md', modelRulesFile, ...(isMv ? ['mv_music_video.md'] : []), 'video_prompt_examples.md')
      : knowledgeFor('shot_direction.md', modelRulesFile, ...(isMv ? ['mv_music_video.md'] : [])),
    extraGuides: ['camera_and_lighting.md', 'acting_and_staging.md'],
  }
}

/** Real spending, commitments and remaining estimates for one episode or the whole series (read-only). */
export function budgetReport(seriesId: string, episodeId?: string) {
  const s = getSettings()
  const currentModels = { imageModel: s.imageModel, videoModel: s.videoModel, videoResolution: s.videoResolution }
  if (episodeId) {
    const ep = D.getEpisode(episodeId)
    if (!ep || ep.seriesId !== seriesId) return { error: `no episode ${episodeId} in this series — call get_overview for ids` }
    return { currency: 'USD', currentModels, episode: { id: ep.id, number: ep.number, title: ep.title }, ...episodeBudget(ep.id) }
  }
  return { currency: 'USD', currentModels, ...seriesBudget(seriesId) }
}

/** Video takes of a scene with the user's stars/notes and the take check score, for the assistant. */
function takeSummary(sc: Scene) {
  const notes = (sc.data.takeNotes as Record<string, { stars: number; note: string }> | undefined) ?? {}
  const reviews = (sc.data.takeReviews as Record<string, { score: number; promptFixes?: string[] }> | undefined) ?? {}
  return ((sc.data.takes as { path: string; name?: string }[] | undefined) ?? []).map((t, i) => ({
    name: t.name || `take ${i + 1}`,
    inUse: t.path === sc.data.activeTake,
    ...(notes[t.path]?.stars ? { userStars: notes[t.path].stars } : {}),
    ...(notes[t.path]?.note ? { userNote: notes[t.path].note } : {}),
    ...(reviews[t.path] ? { checkScore: reviews[t.path].score, checkFixes: reviews[t.path].promptFixes ?? [] } : {}),
  }))
}

export function overview(seriesId: string) {
  const s = D.getSeries(seriesId)!
  const pick = (d: Data) =>
    Object.fromEntries(Object.entries(d).filter(([k, v]) => !/(Prompt|sheets|activeSheet|storyboards|activeStoryboard|takes|activeTake|landmarkViews|outfits|mainImageKind|useStoryboard|scene3d|viz3dAlbum|canvas|audioFiles|activeAudio)$/.test(k) && v !== '' && v != null))
  const assets = (k: AssetKind) =>
    D.listAssets(seriesId, k).map((a) => {
      if (k === 'audios') {
        const ma = mainAudio(a)
        return {
          id: a.id, name: a.name, fields: pick(a.data),
          hasAudioFile: !!ma,
          audioDuration: ma?.duration ?? null,
        }
      }
      const m = mainImage(a)
      return {
        id: a.id, name: a.name, fields: pick(a.data),
        // the image the app attaches for this item (uploaded or generated, whichever the user starred)
        mainImage: m ? (m.source === 'upload' ? 'uploaded image' : 'generated sheet') : 'none',
        hasSheetPrompt: !!a.data.sheetPrompt,
        ...(k === 'characters'
          ? { outfits: outfitList(a).map((o) => ({ id: o.id, name: o.name, description: o.description ?? '', hasPicture: !!outfitImage(a, o.id) })) }
          : {}),
        ...(k === 'locations'
          ? {
              mainImageKind: locationImageKind(a),
              layerPictures: { look: !!locLayerImage(a, 'look'), isometric: !!locLayerImage(a, 'iso'), plan: !!locLayerImage(a, 'plan') },
              landmarksWithPicture: ((a.data.landmarks as string[] | undefined) ?? []).filter((n) => landmarkImage(a, n)),
              hasScene3d: !!a.data.scene3d,
              viz3dShots: viz3dAlbum(a).length,
            }
          : {}),
      }
    })
  return {
    series: { title: s.title, details: s.data },
    characters: assets('characters'),
    locations: assets('locations'),
    props: assets('props'),
    audios: assets('audios'),
    episodes: D.listEpisodes(seriesId).map((e) => ({
      id: e.id, number: e.number, title: e.title, synopsis: e.data.synopsis ?? '',
      scenes: D.listScenes(e.id).map((sc) => ({
        id: sc.id, order: sc.sort, title: sc.title, description: sc.description, dialogue: sc.dialogue, duration: sc.duration,
        characterIds: sc.characterIds, locationId: sc.locationId, landmarks: sc.landmarks, propIds: sc.propIds, audioIds: sc.audioIds,
        hasStoryboardPrompt: !!sc.data.storyboardPrompt, hasStoryboard: !!((sc.data.storyboards as unknown[] | undefined) ?? []).length,
        hasVideoPrompt: !!sc.data.videoPrompt,
        videoMode: normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path),
        takes: takeSummary(sc),
        // outfit per character in this scene (characters not listed wear their main outfit)
        outfits: (sc.data.outfits as Record<string, string> | undefined) ?? {},
        moodTags: (sc.data.moodTags as string[] | undefined) ?? [],
        moodNote: String(sc.data.moodNote ?? ''),
        acting: (sc.data.acting as Record<string, string> | undefined) ?? {},
      })),
    })),
  }
}

// ---------------------------------------------------------------- proposals
export interface Proposal {
  id: string
  seriesId: string
  tool: string
  args: Record<string, unknown>
  summary: string
  before: Record<string, unknown> | null
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  result: string | null
  createdAt: string
  source: string | null
}
type Row = Record<string, unknown>
const toProposal = (r: Row): Proposal => ({
  id: String(r.id), seriesId: String(r.series_id), tool: String(r.tool), args: JSON.parse(String(r.args)), summary: String(r.summary),
  before: r.before ? JSON.parse(String(r.before)) : null, status: r.status as Proposal['status'], result: (r.result as string) ?? null,
  createdAt: String(r.created_at),
  source: (r.source as string) ?? null,
})
export const listProposals = (seriesId: string) =>
  (D.db.prepare('SELECT * FROM proposals WHERE series_id=? ORDER BY created_at').all(seriesId) as Row[]).map(toProposal)
const getProposal = (id: string) => {
  const r = D.db.prepare('SELECT * FROM proposals WHERE id=?').get(id) as Row | undefined
  return r ? toProposal(r) : null
}

function cleanFields(kind: 'series' | AssetKind, fields: unknown): Data {
  const allowed = new Set(kind === 'series' ? fieldKeys(SERIES_FIELDS) : fieldKeys(ASSET_META[kind].fields))
  const out: Data = {}
  if (fields && typeof fields === 'object') for (const [k, v] of Object.entries(fields)) if (allowed.has(k) && v !== undefined && v !== null) out[k] = v
  return out
}

/** Validate a write tool call and store it as a pending proposal. Returns the text the model sees. */
export function propose(seriesId: string, call: Pick<ToolCall, 'name' | 'arguments'>, source: string | null = null): { text: string; proposal?: Proposal } {
  const a = call.arguments as Record<string, unknown>
  let summary = ''
  let before: Record<string, unknown> | null = null
  let args: Record<string, unknown> = {}
  let checkerNote = ''
  const assetIn = (id: unknown, kind: AssetKind) => {
    const x = D.getAsset(String(id))
    return x && x.seriesId === seriesId && x.kind === kind ? x : null
  }
  const m = call.name.match(/^propose_(create|update)_(character|location|prop|audio)$/)
  if (call.name === 'propose_update_series') {
    const s = D.getSeries(seriesId)!
    const fields = cleanFields('series', a.fields)
    args = { title: a.title ? String(a.title) : undefined, fields }
    before = { title: s.title, ...Object.fromEntries(Object.keys(fields).map((k) => [k, s.data[k] ?? null])) }
    summary = 'แก้รายละเอียดเรื่อง'
  } else if (m) {
    const kind = KIND_OF[m[2]]
    const fields = cleanFields(kind, a.fields)
    let attachFromChat: string | undefined
    if (kind === 'audios' && a.attachFromChat) {
      const p = String(a.attachFromChat)
      ATT.check(seriesId, p)
      if (!ATT.isAudio(p)) return { text: `error: ${p} is not an audio file` }
      attachFromChat = p
    }
    if (m[1] === 'create') {
      if (!a.name) return { text: 'error: name is required' }
      args = { kind, name: String(a.name), fields, sheetPrompt: a.sheetPrompt ? String(a.sheetPrompt) : undefined, ...(attachFromChat ? { attachFromChat } : {}) }
      summary = `เพิ่ม${ASSET_META[kind].single} "${String(a.name)}"`
    } else {
      const x = assetIn(a.id, kind)
      if (!x) return { text: `error: no ${m[2]} with id ${String(a.id)} — call get_overview for ids` }
      args = { kind, id: x.id, name: a.name ? String(a.name) : undefined, fields, sheetPrompt: a.sheetPrompt != null ? String(a.sheetPrompt) : undefined, ...(attachFromChat ? { attachFromChat } : {}) }
      before = { name: x.name, ...Object.fromEntries(Object.keys(fields).map((k) => [k, x.data[k] ?? null])), ...(args.sheetPrompt !== undefined ? { sheetPrompt: x.data.sheetPrompt ?? '' } : {}) }
      summary = `แก้${ASSET_META[kind].single} "${x.name}"`
    }
  } else if (call.name === 'propose_create_episode') {
    args = { title: String(a.title ?? ''), synopsis: String(a.synopsis ?? '') }
    summary = `เพิ่มตอน "${args.title}"`
  } else if (call.name === 'propose_update_episode') {
    const e = D.getEpisode(String(a.id))
    if (!e || e.seriesId !== seriesId) return { text: `error: no episode ${String(a.id)}` }
    args = { id: e.id, title: a.title ? String(a.title) : undefined, synopsis: a.synopsis != null ? String(a.synopsis) : undefined }
    before = { title: e.title, synopsis: e.data.synopsis ?? '' }
    summary = `แก้ตอน EP${String(e.number).padStart(2, '0')} "${e.title}"`
  } else if (call.name === 'propose_create_scene' || call.name === 'propose_update_scene') {
    const isCreate = call.name === 'propose_create_scene'
    const sc = isCreate ? null : D.getScene(String(a.id))
    const epId = isCreate ? String(a.episodeId) : sc?.episodeId
    const ep = epId ? D.getEpisode(epId) : null
    if (!ep || ep.seriesId !== seriesId) return { text: isCreate ? `error: no episode ${String(a.episodeId)}` : `error: no scene ${String(a.id)}` }
    const bad: string[] = []
    const ids = (v: unknown, kind: AssetKind) => {
      if (v === undefined) return undefined
      const list = (Array.isArray(v) ? v : []).map(String)
      for (const id of list) if (!assetIn(id, kind)) bad.push(id)
      return list.filter((id) => assetIn(id, kind))
    }
    const patch: Partial<Scene> = {}
    if (a.title !== undefined) patch.title = String(a.title)
    if (a.description !== undefined) patch.description = String(a.description)
    if (a.dialogue !== undefined) patch.dialogue = String(a.dialogue)
    if (a.duration !== undefined) patch.duration = Math.max(1, Math.floor(Number(a.duration) || 1))
    if (a.characterIds !== undefined) patch.characterIds = ids(a.characterIds, 'characters')
    if (a.propIds !== undefined) patch.propIds = ids(a.propIds, 'props')
    if (a.audioIds !== undefined) patch.audioIds = ids(a.audioIds, 'audios')
    if (a.locationId !== undefined) {
      const loc = a.locationId ? assetIn(a.locationId, 'locations') : null
      if (a.locationId && !loc) bad.push(String(a.locationId))
      patch.locationId = loc?.id ?? null
    }
    if (a.landmarks !== undefined) patch.landmarks = (Array.isArray(a.landmarks) ? a.landmarks : []).map(String)
    // outfits: { characterId: outfitId | '' } — checked against the characters' own outfit lists
    let outfits: Record<string, string> | undefined
    if (a.outfits !== undefined && a.outfits !== null && typeof a.outfits === 'object') {
      outfits = {}
      for (const [cid, oid] of Object.entries(a.outfits as Record<string, unknown>)) {
        const ch = assetIn(cid, 'characters')
        if (!ch) { bad.push(cid); continue }
        if (oid && !outfitList(ch).some((o) => o.id === String(oid))) { bad.push(`${String(oid)} (no such outfit of ${ch.name})`); continue }
        outfits[cid] = String(oid ?? '')
      }
    }
    const prompts: Record<string, string> = {}
    if (a.storyboardPrompt !== undefined) prompts.storyboardPrompt = String(a.storyboardPrompt).trim()
    if (a.videoPrompt !== undefined) prompts.videoPrompt = String(a.videoPrompt).trim()
    const moodPatch: Record<string, unknown> = {}
    if (a.moodTags !== undefined) moodPatch.moodTags = (Array.isArray(a.moodTags) ? a.moodTags : [a.moodTags]).map((x) => String(x).trim()).filter(Boolean)
    if (a.moodNote !== undefined) moodPatch.moodNote = String(a.moodNote).trim()
    if (a.acting !== undefined && a.acting !== null && typeof a.acting === 'object' && !Array.isArray(a.acting)) {
      const act: Record<string, string> = {}
      for (const [cid, cue] of Object.entries(a.acting as Record<string, unknown>)) {
        const ch = assetIn(cid, 'characters')
        if (!ch) { bad.push(cid); continue }
        act[cid] = String(cue ?? '').trim()
      }
      moodPatch.acting = act
    }
    if (bad.length) return { text: `error: unknown ids ${bad.join(', ')} — only existing items can be used; propose creating them first and wait for approval` }
    args = isCreate ? { episodeId: ep.id, ...patch, ...prompts, ...moodPatch, ...(outfits ? { outfits } : {}) } : { id: sc!.id, ...patch, ...prompts, ...moodPatch, ...(outfits ? { outfits } : {}) }
    before = sc
      ? {
          ...Object.fromEntries(Object.keys(patch).map((k) => [k, (sc as unknown as Record<string, unknown>)[k] ?? null])),
          ...Object.fromEntries(Object.keys(prompts).map((k) => [k, sc.data[k] ?? ''])),
          ...(moodPatch.moodTags !== undefined ? { moodTags: (sc.data.moodTags as string[] | undefined) ?? [] } : {}),
          ...(moodPatch.moodNote !== undefined ? { moodNote: String(sc.data.moodNote ?? '') } : {}),
          ...(moodPatch.acting !== undefined
            ? {
                acting: Object.fromEntries(
                  Object.keys(moodPatch.acting as Record<string, string>).map((cid) => [cid, ((sc.data.acting as Record<string, string> | undefined) ?? {})[cid] ?? '']),
                ),
              }
            : {}),
        }
      : null
    const onlyPrompts = !isCreate && !Object.keys(patch).length && !outfits && !Object.keys(moodPatch).length && Object.keys(prompts).length
    summary = isCreate
      ? `เพิ่มซีน "${patch.title}" ใน EP${String(ep.number).padStart(2, '0')}`
      : onlyPrompts
        ? `ใส่ ${[prompts.storyboardPrompt !== undefined && 'prompt storyboard', prompts.videoPrompt !== undefined && 'prompt วิดีโอ'].filter(Boolean).join(' และ ')} ในซีน "${sc!.title}"`
        : `แก้ซีน "${sc!.title}"`
    // tell the writer what the prompt checker says (the card is still made; the user decides)
    if (prompts.videoPrompt) {
      const model = getSettings().videoModel
      const series = D.getSeries(seriesId)
      const audioById = Object.fromEntries(D.listAssets(seriesId, 'audios').map((x) => [x.id, x]))
      const all = [...D.listAssets(seriesId, 'characters'), ...D.listAssets(seriesId, 'locations'), ...D.listAssets(seriesId, 'props')]
      const target = { ...(sc ?? { characterIds: [], locationId: null, propIds: [], landmarks: [], data: {} }), ...patch } as Scene
      const isMv = isMvProject(series?.data) || sceneHasSongAudio(target.audioIds, audioById)
      const vm = normalizeVideoMode(target.data?.videoMode, !!(target.data?.lastFrame as { path?: string } | null | undefined)?.path)
      const v = vm === 'reference'
        ? validateForModel(model, prompts.videoPrompt, sceneRefs(target, Object.fromEntries(all.map((x) => [x.id, x.name])), Object.fromEntries(all.map((x) => [x.id, x]))), target.duration ?? 8, (target.audioIds ?? []).length, isMv)
        : validateI2VPrompt(prompts.videoPrompt, target.duration ?? 8, vm === 'start-end', isMv)
      if (v.errors.length) checkerNote = ` Prompt checker found ${v.errors.length} error(s) for ${model}: ${v.errors.join(' | ')} — fix them with a new proposal.`
      else if (v.warnings.length) checkerNote = ` Prompt checker warnings: ${v.warnings.join(' | ')}`
    }
  } else if (call.name === 'propose_generate_image') {
    let targetKind: Target
    let targetId: string
    if (a.target === 'storyboard') {
      const sc = D.getScene(String(a.id))
      const ep = sc ? D.getEpisode(sc.episodeId) : null
      if (!sc || !ep || ep.seriesId !== seriesId) return { text: `error: no scene ${String(a.id)}` }
      targetKind = 'scene'
      targetId = sc.id
    } else {
      const x = D.getAsset(String(a.id))
      if (!x || x.seriesId !== seriesId) return { text: `error: no character/location/prop ${String(a.id)}` }
      if (a.target === 'landmark') {
        const name = String(a.landmark ?? '').trim()
        if (x.kind !== 'locations' || !((x.data.landmarks as string[] | undefined) ?? []).includes(name))
          return { text: `error: "${name}" is not a landmark of ${x.name} — use one from its landmark list` }
        targetKind = 'landmark'
        targetId = landmarkTarget(x.id, name)
      } else if (a.target === 'outfit') {
        const oid = String(a.outfit ?? '')
        if (x.kind !== 'characters' || !outfitList(x).some((o) => o.id === oid))
          return { text: `error: "${oid}" is not an outfit of ${x.name} — use an id from get_overview characters[].outfits` }
        targetKind = 'outfit'
        targetId = `${x.id}~${oid}`
      } else {
        targetKind = 'asset'
        targetId = x.id
      }
    }
    const plan = planImage(targetKind, targetId)
    if (plan.problems.length) return { text: `error: cannot generate yet: ${plan.problems.join(' | ')}` }
    args = { targetKind, targetId, model: plan.model, estimate: costText(plan.mock, plan.model.startsWith('chatgpt/'), plan.estimate.usd), refs: plan.refs.length }
    summary = `สร้างภาพ · ${plan.title}`
    checkerNote = ` Estimate: ${String(args.estimate)}.`
  } else if (call.name === 'propose_generate_video') {
    const sc = D.getScene(String(a.sceneId))
    const ep = sc ? D.getEpisode(sc.episodeId) : null
    if (!sc || !ep || ep.seriesId !== seriesId) return { text: `error: no scene ${String(a.sceneId)}` }
    const plan = planVideo(sc.id)
    if (plan.problems.length) return { text: `error: cannot generate yet: ${plan.problems.join(' | ')}` }
    args = {
      targetKind: 'scene', targetId: sc.id, model: plan.model, estimate: costText(plan.mock, false, plan.estimate.usd),
      clip: `${plan.duration} วิ · ${plan.resolution} · ${plan.aspect}`, refs: plan.refs.length,
    }
    summary = `สร้างวิดีโอ · ${plan.title}`
    checkerNote = ` Estimate: ${String(args.estimate)}.${plan.running ? ' Another video is running now; the user can confirm after it finishes.' : ''}`
  } else if (call.name === 'propose_update_location_3d') {
    const loc = assetIn(a.id, 'locations')
    if (!loc) return { text: `error: no location ${String(a.id)}` }
    const scene3d = normalizeScene3D(a.scene3d)
    args = { id: loc.id, scene3d }
    before = loc.data.scene3d ? { scene3d: loc.data.scene3d } : null
    summary = `อัปเดต 3D Viz ของสถานที่ "${loc.name}" (${scene3d.objects.length} วัตถุ, ${scene3d.cameras.length} มุมกล้อง)${a.note ? ` · ${String(a.note)}` : ''}`
  } else {
    return { text: `error: unknown tool ${call.name}` }
  }
  const id = randomUUID()
  D.db.prepare('INSERT INTO proposals (id,series_id,tool,args,summary,before,status,created_at,source) VALUES (?,?,?,?,?,?,?,?,?)').run(
    id, seriesId, call.name, JSON.stringify(args), summary, before ? JSON.stringify(before) : null, 'pending', new Date().toISOString(), source,
  )
  if (source) seriesEvents.emit(seriesId, { type: 'proposal', proposal: getProposal(id)! })
  return {
    text: `Proposal ${id} created and shown to the user as a card ("${summary}"). It is NOT saved yet — the user must approve it. Do not claim it is done.${checkerNote}`,
    proposal: getProposal(id)!,
  }
}

const costText = (mock: boolean, quota: boolean, usd: number | null) =>
  mock ? '$0 (โหมดทดสอบ)' : quota ? 'ใช้โควตา ChatGPT' : usd != null ? `ประมาณ $${usd.toFixed(3)}` : 'ไม่ทราบราคาล่วงหน้า'

const GENERATE = /^propose_generate_(image|video)$/

const promptData = (storyboardPrompt: unknown, videoPrompt: unknown): Data => ({
  ...(storyboardPrompt !== undefined ? { storyboardPrompt } : {}),
  ...(videoPrompt !== undefined ? { videoPrompt } : {}),
})

/** Merge proposed outfits ({ characterId: outfitId | '' }) into the scene's current picks. */
const outfitData = (sc: Scene, outfits: unknown): Data => {
  if (!outfits || typeof outfits !== 'object') return {}
  const map = { ...((sc.data.outfits as Record<string, string> | undefined) ?? {}) }
  for (const [cid, oid] of Object.entries(outfits as Record<string, string>)) {
    if (oid) map[cid] = oid
    else delete map[cid]
  }
  return { outfits: map }
}

/** Merge proposed moodTags, moodNote and per-character acting ({ characterId: cue | '' }) into the scene's data. */
const moodData = (sc: Scene, moodTags: unknown, moodNote: unknown, acting: unknown): Data => {
  const out: Data = {}
  if (moodTags !== undefined) out.moodTags = moodTags
  if (moodNote !== undefined) out.moodNote = moodNote
  if (acting && typeof acting === 'object' && !Array.isArray(acting)) {
    const map = { ...((sc.data.acting as Record<string, string> | undefined) ?? {}) }
    for (const [cid, cue] of Object.entries(acting as Record<string, string>)) {
      const clean = String(cue ?? '').trim()
      if (clean) map[cid] = clean
      else delete map[cid]
    }
    out.acting = map
  }
  return out
}

/**
 * Approve or reject a proposal. A generation proposal is approved only through the app's cost dialog: the dialog
 * starts the generation itself and passes its id here, so nothing is ever generated by approving a card alone.
 */
export const decideProposal = (id: string, approve: boolean, generationId?: string): Proposal =>
  H.withSource('agent', () => decide(id, approve, generationId)) // prompt versions made here are marked 'agent'
function decide(id: string, approve: boolean, generationId?: string): Proposal {
  const p = getProposal(id)
  if (!p) throw new Error('ไม่พบข้อเสนอ')
  if (p.status !== 'pending') throw new Error('ข้อเสนอนี้ตัดสินไปแล้ว')
  if (approve && GENERATE.test(p.tool)) {
    const g = generationId ? getGeneration(generationId) : null
    if (!g || g.targetKind !== p.args.targetKind || g.targetId !== p.args.targetId || g.media !== (p.tool.endsWith('video') ? 'video' : 'image') || g.createdAt < p.createdAt)
      throw new Error('ยืนยันได้จากหน้ารายละเอียดค่าใช้จ่ายเท่านั้น')
    D.db.prepare('UPDATE proposals SET status=?, result=?, decided_at=? WHERE id=?').run('approved', g.id, new Date().toISOString(), id)
    const np = getProposal(id)!
    seriesEvents.emit(np.seriesId, { type: 'decided', proposal: np })
    return np
  }
  const done = (status: Proposal['status'], result: string | null) => {
    D.db.prepare('UPDATE proposals SET status=?, result=?, decided_at=? WHERE id=?').run(status, result, new Date().toISOString(), id)
    const np = getProposal(id)!
    seriesEvents.emit(np.seriesId, { type: 'decided', proposal: np })
    return np
  }
  if (!approve) return done('rejected', null)
  try {
    const a = p.args
    let result = ''
    if (p.tool === 'propose_update_series') {
      D.updateSeries(p.seriesId, { title: a.title as string | undefined, data: a.fields as Data })
      result = p.seriesId
    } else if (/^propose_create_(character|location|prop|audio)$/.test(p.tool)) {
      const x = D.createAsset(p.seriesId, a.kind as AssetKind, String(a.name))
      const extraData: Data = { ...(a.fields as Data), ...(a.sheetPrompt !== undefined ? { sheetPrompt: a.sheetPrompt } : {}) }
      if (a.kind === 'audios' && typeof a.attachFromChat === 'string') {
        const src = ATT.check(p.seriesId, a.attachFromChat)
        const dir = join(D.DATA_DIR, 'series', p.seriesId, 'audios', x.id)
        mkdirSync(dir, { recursive: true })
        const dst = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${extname(src)}`)
        copyFileSync(src, dst)
        const rel = relative(D.DATA_DIR, dst)
        extraData.audioFiles = [{ path: rel, name: basename(src), addedAt: new Date().toISOString(), duration: null, size: statSync(dst).size }]
        extraData.activeAudio = rel
      }
      D.updateAsset(x.id, { data: extraData })
      result = x.id
    } else if (/^propose_update_(character|location|prop|audio)$/.test(p.tool)) {
      const cur = D.getAsset(String(a.id))
      if (!cur) throw new Error('ไม่พบข้อมูล')
      const extraData: Data = { ...(a.fields as Data), ...(a.sheetPrompt !== undefined ? { sheetPrompt: a.sheetPrompt } : {}) }
      if (a.kind === 'audios' && typeof a.attachFromChat === 'string') {
        const src = ATT.check(p.seriesId, a.attachFromChat)
        const dir = join(D.DATA_DIR, 'series', p.seriesId, 'audios', cur.id)
        mkdirSync(dir, { recursive: true })
        const dst = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${extname(src)}`)
        copyFileSync(src, dst)
        const rel = relative(D.DATA_DIR, dst)
        const list = [...audioFiles(cur), { path: rel, name: basename(src), addedAt: new Date().toISOString(), duration: null, size: statSync(dst).size }]
        extraData.audioFiles = list
        if (!cur.data.activeAudio) extraData.activeAudio = rel
      }
      D.updateAsset(String(a.id), { name: a.name as string | undefined, data: extraData })
      result = String(a.id)
    } else if (p.tool === 'propose_create_episode') {
      const e = D.createEpisode(p.seriesId, String(a.title))
      if (a.synopsis) D.updateEpisode(e.id, { data: { synopsis: a.synopsis } })
      result = e.id
    } else if (p.tool === 'propose_update_episode') {
      D.updateEpisode(String(a.id), { title: a.title as string | undefined, data: a.synopsis !== undefined ? { synopsis: a.synopsis } : undefined })
      result = String(a.id)
    } else if (p.tool === 'propose_create_scene') {
      const { episodeId, storyboardPrompt, videoPrompt, outfits, moodTags, moodNote, acting, ...rest } = a
      const sc = D.createScene(String(episodeId), String(rest.title ?? 'ซีนใหม่'))
      D.updateScene(sc.id, {
        ...(rest as Partial<Scene>),
        data: { ...promptData(storyboardPrompt, videoPrompt), ...outfitData(sc, outfits), ...moodData(sc, moodTags, moodNote, acting) },
      })
      result = sc.id
    } else if (p.tool === 'propose_update_scene') {
      const { id: sid, storyboardPrompt, videoPrompt, outfits, moodTags, moodNote, acting, ...rest } = a
      const cur = D.getScene(String(sid))
      if (
        !cur ||
        !D.updateScene(cur.id, {
          ...(rest as Partial<Scene>),
          data: { ...promptData(storyboardPrompt, videoPrompt), ...outfitData(cur, outfits), ...moodData(cur, moodTags, moodNote, acting) },
        })
      )
        throw new Error('ซีนถูกลบไปแล้ว')
      result = String(sid)
    } else if (p.tool === 'propose_update_location_3d') {
      const { id: lid, scene3d } = a
      VIZ.saveScene3D(String(lid), scene3d)
      result = String(lid)
    }
    return done('approved', result)
  } catch (e) {
    return done('failed', (e as Error).message)
  }
}

// ---------------------------------------------------------------- chat transcript
async function loadMessages(seriesId: string, limit = 60): Promise<Message[]> {
  const rows = D.db.prepare('SELECT message FROM chat_messages WHERE series_id=? ORDER BY seq DESC LIMIT ?').all(seriesId, limit) as Row[]
  const msgs = rows.reverse().map((r) => JSON.parse(String(r.message)) as Message)
  // never start the window with a dangling tool result
  while (msgs.length && msgs[0].role === 'toolResult') msgs.shift()
  // images are stored as "file:<path under data>" (keeps the database small); load them for the model here
  for (const m of msgs) {
    if ((m.role !== 'user' && m.role !== 'toolResult') || typeof m.content === 'string') continue
    const parts: typeof m.content = []
    for (const c of m.content) {
      if (c.type === 'image' && c.data.startsWith('file:')) {
        const img = await ATT.imageData(c.data.slice(5))
        parts.push(img ? { type: 'image', ...img } : { type: 'text', text: '(ภาพนี้ถูกลบไปแล้ว)' })
      } else parts.push(c)
    }
    ;(m as { content: unknown }).content = parts
  }
  return msgs
}

/** Path of the image an item stands for: main image, landmark picture, or a scene's current storyboard. */
export function itemImagePath(seriesId: string, id: string, landmark?: string): { path: string; label: string } | { error: string } {
  const a = D.getAsset(id)
  if (a && a.seriesId === seriesId) {
    if (landmark) {
      const p = landmarkImage(a, landmark)
      return p ? { path: p.path, label: `landmark "${landmark}" of ${a.name}` } : { error: `landmark "${landmark}" of ${a.name} has no picture` }
    }
    const m = mainImage(a)
    return m ? { path: m.path, label: `main image of ${a.name} (${m.source === 'upload' ? 'uploaded' : 'generated sheet'})` } : { error: `${a.name} has no main image` }
  }
  const sc = D.getScene(id)
  const ep = sc ? D.getEpisode(sc.episodeId) : null
  if (sc && ep && ep.seriesId === seriesId) {
    const list = (sc.data.storyboards as { path: string }[] | undefined) ?? []
    const pick = sc.data.activeStoryboard as string | undefined
    const path = pick && list.some((v) => v.path === pick) ? pick : list[list.length - 1]?.path
    return path ? { path, label: `current storyboard of scene "${sc.title}" (EP${String(ep.number).padStart(2, '0')})` } : { error: `scene "${sc.title}" has no storyboard yet` }
  }
  return { error: `no item ${id} in this series — call get_overview for ids` }
}
function saveMessage(seriesId: string, m: Message) {
  const seq = Number((D.db.prepare('SELECT COALESCE(MAX(seq),0)+1 n FROM chat_messages WHERE series_id=?').get(seriesId) as Row).n)
  D.db.prepare('INSERT INTO chat_messages (id,series_id,seq,message,created_at) VALUES (?,?,?,?,?)').run(randomUUID(), seriesId, seq, JSON.stringify(m), new Date().toISOString())
}
/** Plain text turn in the transcript (used for outside ACP agents, whose own context lives in their session). */
export function saveTurn(seriesId: string, role: 'user' | 'assistant', text: string) {
  if (role === 'user') return saveMessage(seriesId, { role: 'user', content: text, timestamp: Date.now() })
  saveMessage(seriesId, {
    role: 'assistant', content: [{ type: 'text', text }], api: 'acp', provider: 'acp', model: 'acp',
    usage: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, totalTokens: 0, cost: { input: 0, output: 0, cacheRead: 0, cacheWrite: 0, total: 0 } },
    stopReason: 'stop', timestamp: Date.now(),
  } as unknown as Message)
}
/** Clear the conversation: messages and every card in it (cards from outside agents too, pending ones included). */
export function clearChat(seriesId: string) {
  D.db.prepare('DELETE FROM chat_messages WHERE series_id=?').run(seriesId)
  D.db.prepare('DELETE FROM proposals WHERE series_id=?').run(seriesId)
  rmSync(join(D.DATA_DIR, 'series', seriesId, 'chat'), { recursive: true, force: true }) // files attached in the chat
  seriesEvents.emit(seriesId, { type: 'cleared' }) // other open views drop their cards and pending count
}

/** Transcript for the UI: user text, assistant text, and proposal cards (in order). */
export function chatHistory(seriesId: string) {
  const rows = D.db.prepare('SELECT message, created_at FROM chat_messages WHERE series_id=? ORDER BY seq').all(seriesId) as Row[]
  const all = listProposals(seriesId)
  const proposals = Object.fromEntries(all.map((p) => [p.id, p]))
  // cards proposed by outside agents (MCP) are not in the transcript: slot them in by time
  const external = all.filter((p) => p.source)
  const out: ({ type: 'user' | 'assistant'; text: string } | { type: 'proposal'; proposal: Proposal })[] = []
  const flushExternal = (until: string) => {
    while (external.length && external[0].createdAt <= until) out.push({ type: 'proposal', proposal: external.shift()! })
  }
  for (const r of rows) {
    flushExternal(String(r.created_at))
    const m = JSON.parse(String(r.message)) as Message
    if (m.role === 'user') out.push({ type: 'user', text: typeof m.content === 'string' ? m.content : (m.content.find((c) => c.type === 'text') as { text: string } | undefined)?.text ?? '' })
    else if (m.role === 'assistant') {
      const text = m.content.filter((c) => c.type === 'text').map((c) => (c as { text: string }).text).join('')
      if (text.trim()) out.push({ type: 'assistant', text })
    } else if (m.role === 'toolResult') {
      const pid = (m.details as { proposalId?: string } | undefined)?.proposalId
      if (pid && proposals[pid]) out.push({ type: 'proposal', proposal: proposals[pid] })
    }
  }
  flushExternal('\uffff')
  return out
}

function systemPrompt(seriesId: string, page: string) {
  const s = D.getSeries(seriesId)!
  return [
    `You are the AI assistant inside "Series Studio", helping a Thai creator build the AI-generated series "${s.title}". Always answer in Thai, short and practical.`,
    'You help think up episode titles, characters, locations, props, plot and scenes, using the series details and lore as the source of truth. Never contradict the lore.',
    'Call get_overview whenever you need current data or ids. To change anything, call a propose_* tool: each call shows the user a card to approve. Nothing is saved until they approve, so never say it is saved. One proposal per item; keep proposals small and concrete.',
    'Items you propose to create do not exist yet: wait for approval before referencing them in scenes.',
    'Generating images and videos costs money or quota: you never start one yourself. Use propose_generate_image / propose_generate_video; the user sees the cost dialog (model, price, references, prompt) and confirms there. Make sure the prompt is in the app first. Never say an image or video is made until the user confirms; one video at a time.',
    'You CAN write prompts into the app: a scene\'s storyboard and video prompts (propose_update_scene with storyboardPrompt / videoPrompt — call get_prompt_guide first and follow its rules exactly) and an item\'s sheet prompt (sheetPrompt). When the user asks for a prompt, put it in with a proposal instead of only pasting it in chat.',
    'The user can attach images and documents to a message. Images: look carefully and compare with the series (view_item_image shows a main image, landmark picture or a scene storyboard). Documents (story details, dialogue): use them as the user asks — e.g. propose the details into the app, or suggest edits to the dialogue — always through propose_* cards.',
    'Whether an item has a picture is in get_overview (mainImage: uploaded image / generated sheet / none). Never tell the user something has no picture without checking that.',
    'For spending, budget limits and estimated cost to finish an episode, call get_episode_budget (do not guess prices).',
    'Field values are Thai. Dialogue: write it only if the user asks; keep Thai lines in Thai script, and add an English-letter pronunciation in brackets only in the spelling style the user already uses. Scene durations are whole seconds.',
    `The user is currently looking at: ${page || 'the series'}.`,
    `Series details: ${JSON.stringify({ title: s.title, ...s.data })}`,
    knowledgeFor('story_craft.md', 'shot_direction.md', 'pipeline_rules.md'),
    'When designing nuanced camera moves, lighting setups, color palettes, pacing, cut continuity, performance plans, acting repairs or spatial blocking, call read_knowledge on "camera_and_lighting.md" or "acting_and_staging.md" (or character_sheet.md / location_sheet.md / prop_sheet.md for asset sheet rules).',
    `Episode fields: ${fieldDoc(EPISODE_FIELDS)}`,
  ].join('\n\n')
}

// ---------------------------------------------------------------- the loop
export type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'error'; message: string }
  | { type: 'done' }

const running = new Map<string, AbortController>()
export const stopChat = (seriesId: string) => running.get(seriesId)?.abort()

/** The full text of the skills (knowledge files) the user attached to this message, for this turn only. */
export function skillBlock(skills: string[]): string {
  if (!skills.length) return ''
  return [
    '## Skills the user attached to this message',
    'Follow these instructions for this request; they take priority over your general habits (not over the approval rules).',
    knowledgeFor(...skills),
  ].join('\n\n')
}

/** The user's message with its attachments: images as pictures, documents as their text. */
async function userMessage(seriesId: string, userText: string, skills: string[], files: FileRef[]): Promise<Message> {
  if (!files.length) return { role: 'user', content: withSkills(skills, userText), timestamp: Date.now() }
  const content: ({ type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string })[] = [{ type: 'text', text: withSkills(skills, userText, files) }]
  for (const f of files) {
    const abs = ATT.check(seriesId, f.path)
    if (ATT.isImage(f.path)) {
      content.push({ type: 'text', text: `Attached image "${f.name}":` })
      content.push({ type: 'image', data: `file:${f.path}`, mimeType: 'image/webp' })
    } else if (ATT.isAudio(f.path)) {
      const meta = await ATT.audioMeta(abs)
      content.push({
        type: 'text',
        text: `=== Attached audio "${f.name}" ===\npath: ${f.path}\nduration: ${meta.duration != null ? `${meta.duration}s` : 'unknown'}\ncodec: ${meta.codec ?? 'unknown'}\nsampleRate: ${meta.sampleRate ?? 'unknown'}\nsize: ${meta.size} bytes\n(You can save this audio into the series using propose_create_audio or propose_update_audio with attachFromChat="${f.path}")\n=== end of audio ===`,
      })
    } else content.push({ type: 'text', text: `=== Attached file "${f.name}" ===\n${await ATT.documentText(abs)}\n=== end of "${f.name}" ===` })
  }
  return { role: 'user', content, timestamp: Date.now() }
}

export async function runChat(seriesId: string, userText: string, page: string, emit: (e: ChatEvent) => void, skills: string[] = [], files: FileRef[] = []) {
  if (running.has(seriesId)) throw new Error('กำลังตอบอยู่ — รอสักครู่หรือกดหยุด')
  const abort = new AbortController()
  running.set(seriesId, abort)
  try {
    const user = await userMessage(seriesId, userText, skills, files)
    const attached = skillBlock(skills)
    saveMessage(seriesId, user)
    for (let round = 0; round < 8; round++) {
      const context: Context = { systemPrompt: systemPrompt(seriesId, page) + (attached ? `\n\n${attached}` : ''), messages: await loadMessages(seriesId), tools: CHAT_TOOLS }
      const stream = await streamChat(context, abort.signal)
      for await (const ev of stream) {
        if (ev.type === 'text_delta') emit({ type: 'text', delta: ev.delta })
        if (ev.type === 'toolcall_end') emit({ type: 'tool', name: ev.toolCall.name })
      }
      const msg: AssistantMessage = await stream.result()
      if (msg.stopReason === 'error' || msg.stopReason === 'aborted') {
        if (msg.content.length) saveMessage(seriesId, msg)
        throw new Error(msg.stopReason === 'aborted' ? 'หยุดแล้ว' : msg.errorMessage ?? 'โมเดลตอบไม่สำเร็จ')
      }
      saveMessage(seriesId, msg)
      const calls = msg.content.filter((c): c is ToolCall => c.type === 'toolCall')
      if (!calls.length) break
      for (const call of calls) {
        let text: string
        let proposalId: string | undefined
        let image: string | undefined
        if (call.name === 'get_overview') text = JSON.stringify(overview(seriesId))
        else if (call.name === 'view_item_image') {
          const a = call.arguments as { id?: string; landmark?: string }
          const r = itemImagePath(seriesId, String(a.id ?? ''), a.landmark ? String(a.landmark) : undefined)
          if ('error' in r) text = `error: ${r.error}`
          else {
            text = `Image: ${r.label}`
            image = r.path
          }
        }
        else if (call.name === 'get_prompt_guide') {
          const a = call.arguments as { sceneId?: string; kind?: string }
          text = JSON.stringify(promptGuide(seriesId, String(a.sceneId ?? ''), a.kind === 'video' ? 'video' : 'storyboard'))
        } else if (call.name === 'get_episode_budget') {
          const a = call.arguments as { episodeId?: string }
          const r = budgetReport(seriesId, a.episodeId ? String(a.episodeId) : undefined)
          text = 'error' in r ? `error: ${r.error}` : JSON.stringify(r)
        } else if (call.name === 'read_knowledge') {
          const name = String((call.arguments as { name?: string }).name ?? '')
          try {
            text = readKnowledge(name)
          } catch {
            text = `error: unknown knowledge file "${name}" — available: ${listKnowledge().map((k) => k.name).join(', ')}`
          }
        } else {
          const r = propose(seriesId, call)
          text = r.text
          if (r.proposal) {
            proposalId = r.proposal.id
            emit({ type: 'proposal', proposal: r.proposal })
          }
        }
        saveMessage(seriesId, {
          role: 'toolResult', toolCallId: call.id, toolName: call.name,
          content: image ? [{ type: 'text', text }, { type: 'image', data: `file:${image}`, mimeType: 'image/webp' }] : [{ type: 'text', text }],
          isError: text.startsWith('error'), timestamp: Date.now(), details: proposalId ? { proposalId } : undefined,
        } as Message)
      }
    }
    emit({ type: 'done' })
  } catch (e) {
    emit({ type: 'error', message: (e as Error).message })
  } finally {
    running.delete(seriesId)
  }
}
