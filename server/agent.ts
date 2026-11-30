// AI assistant in the right-hand chat. It can read the whole series and PROPOSE changes;
// every write becomes a proposal card that the user approves or rejects. It cannot generate images or videos.
import { randomUUID } from 'node:crypto'
import { EventEmitter } from 'node:events'
import type { AssistantMessage, Context, Message, Tool, ToolCall } from '@earendil-works/pi-ai'
import * as D from './db.ts'
import { streamChat } from './ai.ts'
import { knowledgeFor } from './knowledge.ts'
import { ASSET_META, EPISODE_FIELDS, SERIES_FIELDS, type AssetKind } from '../shared/fields.ts'
import type { Data, Scene } from '../shared/types.ts'
import { mainImage, landmarkImage, locationImageKind } from '../shared/mainImage.ts'
import { sceneRefs, validateForModel, GEMINI_OMNI } from '../shared/validate.ts'
import { getSettings } from './settings.ts'
import { planImage } from './images.ts'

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

// ---------------------------------------------------------------- tools
const KIND_OF: Record<string, AssetKind> = { character: 'characters', location: 'locations', prop: 'props' }
const fieldKeys = (groups: { fields: { key: string }[] }[]) => groups.flatMap((g) => g.fields.map((f) => f.key))
const fieldDoc = (groups: { fields: { key: string; label: string; type: string }[] }[]) =>
  groups.flatMap((g) => g.fields.map((f) => `${f.key} (${f.label}${f.type === 'chips' || f.type === 'list' ? ', array of strings' : ''})`)).join('; ')

const obj = (properties: Record<string, unknown>, required: string[] = []) => ({ type: 'object', properties, required, additionalProperties: false })
const str = (description: string) => ({ type: 'string', description })
const fieldsParam = (doc: string) => ({ type: 'object', description: `Field values in Thai. Allowed keys: ${doc}`, additionalProperties: true })

export const TOOLS: Tool[] = [
  { name: 'get_overview', description: 'Read the whole series: details, every character/location/prop with all fields, episodes and scenes with ids.', parameters: obj({}) },
  { name: 'propose_update_series', description: 'Propose changes to the series title or details (logline, synopsis, genres, lore, visual style…).', parameters: obj({ title: str('New title (optional)'), fields: fieldsParam(fieldDoc(SERIES_FIELDS)) }) },
  ...(['character', 'location', 'prop'] as const).flatMap((k) => [
    {
      name: `propose_create_${k}`,
      description: `Propose a new ${k} for the series.`,
      parameters: obj({ name: str(`${k} name`), fields: fieldsParam(fieldDoc(ASSET_META[KIND_OF[k]].fields)), sheetPrompt: str('English image prompt for its sheet (optional; read_knowledge-style rules: get_prompt_guide is for scenes only)') }, ['name']),
    },
    {
      name: `propose_update_${k}`,
      description: `Propose changes to an existing ${k} (use its id from get_overview). Only include fields that change.`,
      parameters: obj({ id: str(`${k} id`), name: str('new name (optional)'), fields: fieldsParam(fieldDoc(ASSET_META[KIND_OF[k]].fields)), sheetPrompt: str('new English image prompt for its sheet (optional)') }, ['id']),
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
        locationId: str('location id'),
        landmarks: { type: 'array', items: { type: 'string' }, description: 'landmark names of that location' },
        propIds: { type: 'array', items: { type: 'string' } },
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
      storyboardPrompt: str('English line-art storyboard image prompt — call get_prompt_guide(kind "storyboard") first and follow its rules'),
      videoPrompt: str('video prompt for the video model in Settings — call get_prompt_guide(kind "video") first and follow its rules and reference numbering'),
    }, ['id']),
  },
  {
    name: 'get_prompt_guide',
    description:
      'Before writing a scene\'s storyboard or video prompt: the rules to follow, the images the app will attach (in order, with numbering), clip length, aspect, current video model and the current prompt.',
    parameters: obj({ sceneId: str('scene id'), kind: { type: 'string', enum: ['storyboard', 'video'] } }, ['sceneId', 'kind']),
  },
]

/** What a prompt writer needs for one scene: rules + the exact attachments the app will send. */
export function promptGuide(seriesId: string, sceneId: string, kind: 'storyboard' | 'video') {
  const sc = D.getScene(sceneId)
  const ep = sc ? D.getEpisode(sc.episodeId) : null
  if (!sc || !ep || ep.seriesId !== seriesId) return { error: `no scene ${sceneId} in this series — call get_overview for ids` }
  const s = D.getSeries(seriesId)!
  const aspect = String(s.data.aspect ?? '16:9')
  if (kind === 'storyboard') {
    const plan = planImage('scene', sceneId)
    return {
      kind, scene: sc.title, duration: sc.duration, clipAspect: aspect,
      attachedImages: plan.refs.map((r, i) => `Image ${i + 1}: ${r.name}`),
      missingMainImages: plan.warnings,
      note: 'The app writes the numbered image legend above your prompt by itself: do not write image numbers. Write ONLY the English storyboard prompt.',
      currentPrompt: String(sc.data.storyboardPrompt ?? ''),
      rules: knowledgeFor('storyboard.md'),
    }
  }
  const model = getSettings().videoModel
  const gemini = model === GEMINI_OMNI
  const all = [...D.listAssets(seriesId, 'characters'), ...D.listAssets(seriesId, 'locations'), ...D.listAssets(seriesId, 'props')]
  const byId = Object.fromEntries(all.map((a) => [a.id, a]))
  const refs = sceneRefs(sc, Object.fromEntries(all.map((a) => [a.id, a.name])), byId)
  return {
    kind, scene: sc.title, duration: sc.duration, aspect, videoModel: model,
    attachedReferences: refs.map((r) => ({
      ...(gemini ? { order: r.n } : { tag: `@img${r.n}` }), kind: r.kind, name: r.name,
      ...(r.kind === 'location' && r.id && byId[r.id] ? { imageKind: locationImageKind(byId[r.id]) } : {}),
    })),
    note: gemini
      ? 'Gemini Omni: name each image in words, never @img or numbers. Lines go with the dialogue the user wrote, word for word.'
      : 'Seedance: use exactly these @img tags, no others. Lines go with the dialogue the user wrote, word for word.',
    currentPrompt: String(sc.data.videoPrompt ?? ''),
    rules: gemini ? knowledgeFor('shot_direction.md', 'video_prompt_gemini_omni.md') : knowledgeFor('shot_direction.md', 'video_prompt_rules.md', 'video_prompt_examples.md'),
  }
}

export function overview(seriesId: string) {
  const s = D.getSeries(seriesId)!
  const pick = (d: Data) =>
    Object.fromEntries(Object.entries(d).filter(([k, v]) => !/(Prompt|sheets|activeSheet|storyboards|activeStoryboard|takes|activeTake|landmarkViews|mainImageKind|useStoryboard)$/.test(k) && v !== '' && v != null))
  const assets = (k: AssetKind) =>
    D.listAssets(seriesId, k).map((a) => {
      const m = mainImage(a)
      return {
        id: a.id, name: a.name, fields: pick(a.data),
        // the image the app attaches for this item (uploaded or generated, whichever the user starred)
        mainImage: m ? (m.source === 'upload' ? 'uploaded image' : 'generated sheet') : 'none',
        hasSheetPrompt: !!a.data.sheetPrompt,
        ...(k === 'locations'
          ? {
              mainImageKind: locationImageKind(a),
              landmarksWithPicture: ((a.data.landmarks as string[] | undefined) ?? []).filter((n) => landmarkImage(a, n)),
            }
          : {}),
      }
    })
  return {
    series: { title: s.title, details: s.data },
    characters: assets('characters'),
    locations: assets('locations'),
    props: assets('props'),
    episodes: D.listEpisodes(seriesId).map((e) => ({
      id: e.id, number: e.number, title: e.title, synopsis: e.data.synopsis ?? '',
      scenes: D.listScenes(e.id).map((sc) => ({
        id: sc.id, order: sc.sort, title: sc.title, description: sc.description, dialogue: sc.dialogue, duration: sc.duration,
        characterIds: sc.characterIds, locationId: sc.locationId, landmarks: sc.landmarks, propIds: sc.propIds,
        hasStoryboardPrompt: !!sc.data.storyboardPrompt, hasStoryboard: !!((sc.data.storyboards as unknown[] | undefined) ?? []).length,
        hasVideoPrompt: !!sc.data.videoPrompt,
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
  const m = call.name.match(/^propose_(create|update)_(character|location|prop)$/)
  if (call.name === 'propose_update_series') {
    const s = D.getSeries(seriesId)!
    const fields = cleanFields('series', a.fields)
    args = { title: a.title ? String(a.title) : undefined, fields }
    before = { title: s.title, ...Object.fromEntries(Object.keys(fields).map((k) => [k, s.data[k] ?? null])) }
    summary = 'แก้รายละเอียดเรื่อง'
  } else if (m) {
    const kind = KIND_OF[m[2]]
    const fields = cleanFields(kind, a.fields)
    if (m[1] === 'create') {
      if (!a.name) return { text: 'error: name is required' }
      args = { kind, name: String(a.name), fields, sheetPrompt: a.sheetPrompt ? String(a.sheetPrompt) : undefined }
      summary = `เพิ่ม${ASSET_META[kind].single} "${String(a.name)}"`
    } else {
      const x = assetIn(a.id, kind)
      if (!x) return { text: `error: no ${m[2]} with id ${String(a.id)} — call get_overview for ids` }
      args = { kind, id: x.id, name: a.name ? String(a.name) : undefined, fields, sheetPrompt: a.sheetPrompt != null ? String(a.sheetPrompt) : undefined }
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
    if (a.locationId !== undefined) {
      const loc = a.locationId ? assetIn(a.locationId, 'locations') : null
      if (a.locationId && !loc) bad.push(String(a.locationId))
      patch.locationId = loc?.id ?? null
    }
    if (a.landmarks !== undefined) patch.landmarks = (Array.isArray(a.landmarks) ? a.landmarks : []).map(String)
    const prompts: Record<string, string> = {}
    if (a.storyboardPrompt !== undefined) prompts.storyboardPrompt = String(a.storyboardPrompt).trim()
    if (a.videoPrompt !== undefined) prompts.videoPrompt = String(a.videoPrompt).trim()
    if (bad.length) return { text: `error: unknown ids ${bad.join(', ')} — only existing items can be used; propose creating them first and wait for approval` }
    args = isCreate ? { episodeId: ep.id, ...patch, ...prompts } : { id: sc!.id, ...patch, ...prompts }
    before = sc
      ? {
          ...Object.fromEntries(Object.keys(patch).map((k) => [k, (sc as unknown as Record<string, unknown>)[k] ?? null])),
          ...Object.fromEntries(Object.keys(prompts).map((k) => [k, sc.data[k] ?? ''])),
        }
      : null
    const onlyPrompts = !isCreate && !Object.keys(patch).length && Object.keys(prompts).length
    summary = isCreate
      ? `เพิ่มซีน "${patch.title}" ใน EP${String(ep.number).padStart(2, '0')}`
      : onlyPrompts
        ? `ใส่ ${[prompts.storyboardPrompt !== undefined && 'prompt storyboard', prompts.videoPrompt !== undefined && 'prompt วิดีโอ'].filter(Boolean).join(' และ ')} ในซีน "${sc!.title}"`
        : `แก้ซีน "${sc!.title}"`
    // tell the writer what the prompt checker says (the card is still made; the user decides)
    if (prompts.videoPrompt) {
      const model = getSettings().videoModel
      const all = [...D.listAssets(seriesId, 'characters'), ...D.listAssets(seriesId, 'locations'), ...D.listAssets(seriesId, 'props')]
      const target = { ...(sc ?? { characterIds: [], locationId: null, propIds: [], landmarks: [], data: {} }), ...patch } as Scene
      const v = validateForModel(model, prompts.videoPrompt, sceneRefs(target, Object.fromEntries(all.map((x) => [x.id, x.name])), Object.fromEntries(all.map((x) => [x.id, x]))), target.duration ?? 8)
      if (v.errors.length) checkerNote = ` Prompt checker found ${v.errors.length} error(s) for ${model}: ${v.errors.join(' | ')} — fix them with a new proposal.`
      else if (v.warnings.length) checkerNote = ` Prompt checker warnings: ${v.warnings.join(' | ')}`
    }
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

const promptData = (storyboardPrompt: unknown, videoPrompt: unknown): Data => ({
  ...(storyboardPrompt !== undefined ? { storyboardPrompt } : {}),
  ...(videoPrompt !== undefined ? { videoPrompt } : {}),
})

export function decideProposal(id: string, approve: boolean): Proposal {
  const p = getProposal(id)
  if (!p) throw new Error('ไม่พบข้อเสนอ')
  if (p.status !== 'pending') throw new Error('ข้อเสนอนี้ตัดสินไปแล้ว')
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
    } else if (/^propose_create_(character|location|prop)$/.test(p.tool)) {
      const x = D.createAsset(p.seriesId, a.kind as AssetKind, String(a.name))
      D.updateAsset(x.id, { data: { ...(a.fields as Data), ...(a.sheetPrompt !== undefined ? { sheetPrompt: a.sheetPrompt } : {}) } })
      result = x.id
    } else if (/^propose_update_(character|location|prop)$/.test(p.tool)) {
      D.updateAsset(String(a.id), { name: a.name as string | undefined, data: { ...(a.fields as Data), ...(a.sheetPrompt !== undefined ? { sheetPrompt: a.sheetPrompt } : {}) } })
      result = String(a.id)
    } else if (p.tool === 'propose_create_episode') {
      const e = D.createEpisode(p.seriesId, String(a.title))
      if (a.synopsis) D.updateEpisode(e.id, { data: { synopsis: a.synopsis } })
      result = e.id
    } else if (p.tool === 'propose_update_episode') {
      D.updateEpisode(String(a.id), { title: a.title as string | undefined, data: a.synopsis !== undefined ? { synopsis: a.synopsis } : undefined })
      result = String(a.id)
    } else if (p.tool === 'propose_create_scene') {
      const { episodeId, storyboardPrompt, videoPrompt, ...rest } = a
      const sc = D.createScene(String(episodeId), String(rest.title ?? 'ซีนใหม่'))
      D.updateScene(sc.id, { ...(rest as Partial<Scene>), data: promptData(storyboardPrompt, videoPrompt) })
      result = sc.id
    } else if (p.tool === 'propose_update_scene') {
      const { id: sid, storyboardPrompt, videoPrompt, ...rest } = a
      if (!D.updateScene(String(sid), { ...(rest as Partial<Scene>), data: promptData(storyboardPrompt, videoPrompt) })) throw new Error('ซีนถูกลบไปแล้ว')
      result = String(sid)
    }
    return done('approved', result)
  } catch (e) {
    return done('failed', (e as Error).message)
  }
}

// ---------------------------------------------------------------- chat transcript
function loadMessages(seriesId: string, limit = 60): Message[] {
  const rows = D.db.prepare('SELECT message FROM chat_messages WHERE series_id=? ORDER BY seq DESC LIMIT ?').all(seriesId, limit) as Row[]
  const msgs = rows.reverse().map((r) => JSON.parse(String(r.message)) as Message)
  // never start the window with a dangling tool result
  while (msgs.length && msgs[0].role === 'toolResult') msgs.shift()
  return msgs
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
export function clearChat(seriesId: string) {
  D.db.prepare('DELETE FROM chat_messages WHERE series_id=?').run(seriesId)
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
    if (m.role === 'user') out.push({ type: 'user', text: typeof m.content === 'string' ? m.content : m.content.map((c) => ('text' in c ? c.text : '')).join('') })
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
    'You cannot generate images or videos and cannot spend money: the user presses สร้าง sheet / สร้าง storyboard / สร้างวิดีโอ in the app.',
    'You CAN write prompts into the app: a scene\'s storyboard and video prompts (propose_update_scene with storyboardPrompt / videoPrompt — call get_prompt_guide first and follow its rules exactly) and an item\'s sheet prompt (sheetPrompt). When the user asks for a prompt, put it in with a proposal instead of only pasting it in chat.',
    'Whether an item has a picture is in get_overview (mainImage: uploaded image / generated sheet / none). Never tell the user something has no picture without checking that.',
    'Field values are Thai. Dialogue: write it only if the user asks; keep Thai lines in Thai script, and add an English-letter pronunciation in brackets only in the spelling style the user already uses. Scene durations are whole seconds.',
    `The user is currently looking at: ${page || 'the series'}.`,
    `Series details: ${JSON.stringify({ title: s.title, ...s.data })}`,
    knowledgeFor('story_craft.md', 'shot_direction.md', 'pipeline_rules.md'),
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

export async function runChat(seriesId: string, userText: string, page: string, emit: (e: ChatEvent) => void) {
  if (running.has(seriesId)) throw new Error('กำลังตอบอยู่ — รอสักครู่หรือกดหยุด')
  const abort = new AbortController()
  running.set(seriesId, abort)
  try {
    const user: Message = { role: 'user', content: userText, timestamp: Date.now() }
    saveMessage(seriesId, user)
    for (let round = 0; round < 8; round++) {
      const context: Context = { systemPrompt: systemPrompt(seriesId, page), messages: loadMessages(seriesId), tools: TOOLS }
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
        if (call.name === 'get_overview') text = JSON.stringify(overview(seriesId))
        else if (call.name === 'get_prompt_guide') {
          const a = call.arguments as { sceneId?: string; kind?: string }
          text = JSON.stringify(promptGuide(seriesId, String(a.sceneId ?? ''), a.kind === 'video' ? 'video' : 'storyboard'))
        } else {
          const r = propose(seriesId, call)
          text = r.text
          if (r.proposal) {
            proposalId = r.proposal.id
            emit({ type: 'proposal', proposal: r.proposal })
          }
        }
        saveMessage(seriesId, {
          role: 'toolResult', toolCallId: call.id, toolName: call.name, content: [{ type: 'text', text }],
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
