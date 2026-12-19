import type { Asset, Episode, Scene, Series, SeriesSummary } from '../../shared/types.ts'
import type { AssetKind } from '../../shared/fields.ts'
import type { CanvasImageOverride, CanvasRefInput, CanvasVideoOverride, SceneCanvas } from '../../shared/canvas.ts'
import { subscribeLive } from './live.ts'

async function req<T>(method: string, url: string, body?: unknown): Promise<T> {
  const init: RequestInit = { method }
  if (body instanceof FormData) init.body = body
  else if (body !== undefined) {
    init.body = JSON.stringify(body)
    init.headers = { 'Content-Type': 'application/json' }
  }
  let r: Response
  try {
    r = await fetch(url, init)
  } catch {
    throw new Error('ติดต่อ server ของแอปไม่ได้ — ตรวจว่า npm run dev ยังเปิดอยู่')
  }
  const data = await r.json().catch(() => ({}))
  if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`)
  return data as T
}

export const api = {
  listSeries: () => req<SeriesSummary[]>('GET', '/api/series'),
  createSeries: (title: string) => req<Series>('POST', '/api/series', { title }),
  getSeries: (id: string) => req<Series>('GET', `/api/series/${id}`),
  updateSeries: (id: string, patch: Partial<Pick<Series, 'title' | 'cover' | 'data'>>) => req<Series>('PATCH', `/api/series/${id}`, patch),
  deleteSeries: (id: string) => req<{ ok: boolean }>('DELETE', `/api/series/${id}`),
  uploadSeriesCover: (id: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<Series>('POST', `/api/series/${id}/cover`, fd)
  },
  deleteSeriesCover: (id: string) => req<Series>('DELETE', `/api/series/${id}/cover`),

  listAssets: (sid: string, kind: AssetKind) => req<Asset[]>('GET', `/api/series/${sid}/assets/${kind}`),
  createAsset: (sid: string, kind: AssetKind, name: string) => req<Asset>('POST', `/api/series/${sid}/assets/${kind}`, { name }),
  duplicateAsset: (id: string, name: string) => req<Asset>('POST', `/api/assets/${id}/duplicate`, { name }),
  getAsset: (id: string) => req<Asset>('GET', `/api/assets/${id}`),
  updateAsset: (id: string, patch: Partial<Pick<Asset, 'name' | 'data'>>) => req<Asset>('PATCH', `/api/assets/${id}`, patch),
  deleteAsset: (id: string) => req<{ ok: boolean }>('DELETE', `/api/assets/${id}`),
  uploadImages: (id: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<Asset>('POST', `/api/assets/${id}/images`, fd)
  },
  deleteImage: (id: string, path: string) => req<Asset>('DELETE', `/api/assets/${id}/images`, { path }),
  uploadAudioFiles: (id: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<Asset>('POST', `/api/assets/${id}/audio-files`, fd)
  },
  setActiveAudio: (id: string, path: string) => req<Asset>('PUT', `/api/assets/${id}/audio-files/active`, { path }),
  deleteAudioFile: (id: string, path: string) => req<Asset>('DELETE', `/api/assets/${id}/audio-files`, { path }),

  listEpisodes: (sid: string) => req<Episode[]>('GET', `/api/series/${sid}/episodes`),
  createEpisode: (sid: string, title: string) => req<Episode>('POST', `/api/series/${sid}/episodes`, { title }),
  getEpisode: (id: string) => req<Episode>('GET', `/api/episodes/${id}`),
  updateEpisode: (id: string, patch: Partial<Pick<Episode, 'title' | 'number' | 'data'>>) => req<Episode>('PATCH', `/api/episodes/${id}`, patch),
  deleteEpisode: (id: string) => req<{ ok: boolean }>('DELETE', `/api/episodes/${id}`),

  listScenes: (eid: string) => req<Scene[]>('GET', `/api/episodes/${eid}/scenes`),
  createScene: (eid: string, title?: string) => req<Scene>('POST', `/api/episodes/${eid}/scenes`, { title }),
  updateScene: (id: string, patch: Partial<Scene>) => req<Scene>('PATCH', `/api/scenes/${id}`, patch),
  deleteScene: (id: string) => req<{ ok: boolean }>('DELETE', `/api/scenes/${id}`),
  reorderScenes: (eid: string, ids: string[]) => req<Scene[]>('PUT', `/api/episodes/${eid}/scenes/order`, { ids }),
  saveCanvas: (sceneId: string, canvas: SceneCanvas) => req<Scene>('PUT', `/api/scenes/${sceneId}/canvas`, { canvas }),
  uploadCanvasImage: (sceneId: string, file: File) => {
    const fd = new FormData()
    fd.append('file', file)
    return req<{ path: string; name: string }>('POST', `/api/scenes/${sceneId}/canvas/images`, fd)
  },
}

export const fileUrl = (path: string) => `/files/${path.split('/').map(encodeURIComponent).join('/')}`
/** Small cached WebP for cards/grids; width is one of 160 | 320 | 640 | 1280. */
export const thumbUrl = (path: string, width: 160 | 320 | 640 | 1280) => `/thumbs/${width}/${path.split('/').map(encodeURIComponent).join('/')}`
/** src + 2x srcset for a thumbnail shown about `width` CSS px wide. */
export const thumbProps = (path: string, width: 160 | 320 | 640) => ({
  src: thumbUrl(path, width),
  srcSet: `${thumbUrl(path, width)} 1x, ${thumbUrl(path, (width * 2) as 320 | 640 | 1280)} 2x`,
  loading: 'lazy' as const,
  decoding: 'async' as const,
})

// ---------- phase 2 ----------
import type { RefItem, ValidationResult, VideoMode } from '../../shared/validate.ts'

export interface SettingsResponse {
  mcp?: { url: string; appDir: string }
  settings: {
    imageProvider: 'openrouter' | 'chatgpt'
    videoProvider: 'openrouter' | 'wavespeed'
    imageModel: string
    videoModel: string
    videoResolution: string
    videoAudio: boolean
    chatProvider: 'openai' | 'openai-codex'
    chatModel: string
    imageQuality: string
    imageResolution: string
    mockGeneration: boolean
    autoReview: boolean
    chatAgent: string
    chatAgentCommand: string
  }
  imageProviders: { id: 'openrouter' | 'chatgpt'; label: string }[]
  videoProviders: { id: 'openrouter' | 'wavespeed'; label: string }[]
  imageModels: { id: string; label: string; provider: 'openrouter' | 'chatgpt' }[]
  videoModels: { id: string; label: string; provider: 'openrouter' | 'wavespeed' }[]
  chatProviders: { id: 'openai' | 'openai-codex'; label: string; hint: string }[]
  openrouterKey: string | null
  wavespeedKey: string | null
  chat: Record<string, { signedIn: boolean; expires?: number }>
}
export interface Catalog {
  video: { id: string; label: string; found: boolean; resolutions: string[]; aspectRatios: string[]; durations: number[]; audio: boolean; pricing: Record<string, string> }[]
  image: { id: string; label: string; found: boolean; pricing: Record<string, string> }[]
  fetchedAt: string
}
export interface LoginStatus { provider: string; state: 'waiting' | 'exchanging' | 'done' | 'error'; authUrl?: string; message?: string; error?: string }
export interface KnowledgeFile { name: string; title: string; usedBy: string[]; sources: string[]; size: number; updatedAt: string | null }
export interface SourceCheck { source: string; livePath: string; usedBy: string[]; status: 'same' | 'changed' | 'missing'; diff: string }
export interface AssetSuggestion { fields: Record<string, unknown>; prompt: string; landmarks?: string[]; notes?: string }
export interface SceneSuggestion {
  videoMode?: VideoMode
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

export const api2 = {
  settings: () => req<SettingsResponse>('GET', '/api/settings'),
  updateSettings: (p: Partial<SettingsResponse['settings']>) => req<SettingsResponse['settings']>('PATCH', '/api/settings', p),
  setOpenRouterKey: (key: string | null) => req<{ openrouterKey: string | null }>('PUT', '/api/settings/openrouter-key', { key }),
  testOpenRouterKey: () =>
    req<{ ok: boolean; error?: string; label?: string; usage?: number; limit?: number | null; limitRemaining?: number | null }>('POST', '/api/settings/openrouter-key/test'),
  setWavespeedKey: (key: string | null) => req<{ wavespeedKey: string | null }>('PUT', '/api/settings/wavespeed-key', { key }),
  testWavespeedKey: () =>
    req<{ ok: boolean; error?: string; balance?: number | null }>('POST', '/api/settings/wavespeed-key/test'),
  catalog: () => req<Catalog>('GET', '/api/catalog'),

  startLogin: (provider: string) => req<LoginStatus>('POST', `/api/chat-auth/${provider}/login`),
  loginStatus: () => req<LoginStatus | null>('GET', '/api/chat-auth/login'),
  submitManual: (input: string) => req<{ ok: boolean }>('POST', '/api/chat-auth/login/manual', { input }),
  cancelLogin: () => req<{ ok: boolean }>('DELETE', '/api/chat-auth/login'),
  logout: (provider: string) => req<SettingsResponse['chat']>('POST', `/api/chat-auth/${provider}/logout`),
  chatModels: (provider: string) => req<{ id: string; name: string; available: boolean }[]>('GET', `/api/chat-auth/${provider}/models`),
  testChat: () => req<{ ok: boolean; text?: string; error?: string }>('POST', '/api/chat-auth/test'),

  knowledge: () => req<KnowledgeFile[]>('GET', '/api/knowledge'),
  readKnowledge: (name: string) => req<{ name: string; content: string; history: number }>('GET', `/api/knowledge/${encodeURIComponent(name)}`),
  writeKnowledge: (name: string, content: string) => req<KnowledgeFile>('PUT', `/api/knowledge/${encodeURIComponent(name)}`, { content }),
  knowledgeHistory: (name: string) => req<{ version: string; content: string }[]>('GET', `/api/knowledge/${encodeURIComponent(name)}/history`),
  checkSources: () => req<SourceCheck[]>('GET', '/api/knowledge/sources/check'),
  acceptSource: (source: string) => req<SourceCheck>('POST', `/api/knowledge/sources/${encodeURIComponent(source)}/accept`),

  suggestAsset: (id: string, note?: string, mode: 'follow' | 'fresh' = 'follow') => req<AssetSuggestion>('POST', `/api/assets/${id}/suggest`, { note, mode }),
  suggestScene: (id: string, note?: string, mode: 'follow' | 'fresh' = 'follow') => req<SceneSuggestion>('POST', `/api/scenes/${id}/suggest`, { note, mode }),
  scenePartRefs: (sceneId: string) => req<PartRef[]>('GET', `/api/scenes/${sceneId}/part-refs`),
  suggestPart: (sceneId: string, body: { target: 'video' | 'storyboard'; note?: string }) => req<CanvasSuggestResponse>('POST', `/api/scenes/${sceneId}/suggest-part`, body),
  suggestCanvas: (sceneId: string, body: CanvasSuggestRequest) => req<CanvasSuggestResponse>('POST', `/api/scenes/${sceneId}/canvas/suggest`, body),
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

/** One image a scene could attach, with its on/off state (see data.refOff) */
export interface PartRef extends CanvasRefInput { key: string; on: boolean }

export interface CanvasSuggestResponse {
  storyboardPrompt?: string
  videoPrompt?: string
  panels?: number
  refs: RefItem[]
  validation?: ValidationResult
  notes?: string
}

// ---------- phase 3: image generation ----------
export interface ImagePlan {
  targetKind: 'asset' | 'scene' | 'landmark' | 'outfit' | 'frame'
  targetId: string
  seriesId: string
  purpose: 'sheet' | 'storyboard' | 'landmark' | 'outfit' | 'frame'
  title: string
  provider: 'openrouter' | 'chatgpt'
  model: string
  modelLabel: string
  prompt: string
  aspect: string
  quality?: string
  resolution?: string
  refs: { path: string; name: string }[]
  droppedRefs: number
  warnings?: string[]
  estimate: { usd: number | null; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
}
export interface Generation {
  id: string
  status: 'running' | 'done' | 'error'
  model: string
  mock: boolean
  estimate: number | null
  cost: number | null
  error: string | null
  output: string | null
  purpose: string
  media: 'image' | 'video'
  targetKind: string
  targetId: string
  params?: Record<string, unknown>
  createdAt: string
  finishedAt: string | null
}
export interface VersionRef {
  path: string
  name: string
  addedAt: string
  genId?: string
  canvasNodeId?: string
  model?: string
  cost?: number | null
  mock?: boolean
  captions?: 'camera' | 'story' | null
  clean?: string
  cleanFailed?: boolean
  source?: 'upload'
  originalName?: string
}

/** 'landmark' = one spot of a location; its id is landmarkTarget(assetId, name). 'outfit' = one costume of a
 *  character; its id is outfitTarget(assetId, outfitId) */
export type ImageTarget = 'asset' | 'scene' | 'landmark' | 'outfit' | 'frame'
export const landmarkTarget = (assetId: string, name: string) => `${assetId}~${name}`
export const outfitTarget = (assetId: string, outfitId: string) => `${assetId}~${outfitId}`
export const frameTarget = (sceneId: string, slot: 'first' | 'last') => `${sceneId}~${slot}`
const tid = (id: string) => encodeURIComponent(id)

export const api3 = {
  planImage: (kind: ImageTarget, id: string, canvas?: CanvasImageOverride) =>
    canvas
      ? req<ImagePlan>('POST', `/api/generate/image/${kind}/${tid(id)}/plan`, { canvas })
      : req<ImagePlan>('GET', `/api/generate/image/${kind}/${tid(id)}/plan`),
  startImage: (kind: ImageTarget, id: string, prompt: string, canvas?: CanvasImageOverride) =>
    req<Generation>('POST', `/api/generate/image/${kind}/${tid(id)}`, { prompt, confirm: true, ...(canvas ? { canvas } : {}) }),
  generation: (id: string) => req<Generation>('GET', `/api/generations/${id}`),
  setActive: (kind: ImageTarget, id: string, path: string) => req<unknown>('PUT', `/api/generate/image/${kind}/${tid(id)}/active`, { path }),
  deleteVersion: (kind: ImageTarget, id: string, path: string) => req<{ data: Record<string, unknown> }>('DELETE', `/api/generate/image/${kind}/${tid(id)}/version`, { path }),
  uploadStoryboards: (sceneId: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<Scene>('POST', `/api/scenes/${sceneId}/storyboards`, fd)
  },
  stripStoryboard: (sceneId: string, path: string) => req<Scene>('POST', `/api/scenes/${sceneId}/storyboards/strip`, { path }),
  clearStoryboardClean: (sceneId: string, path: string) => req<Scene>('DELETE', `/api/scenes/${sceneId}/storyboards/clean`, { path }),
  uploadLandmarkImages: (assetId: string, name: string, files: File[]) => {
    const fd = new FormData()
    fd.append('name', name)
    files.forEach((f) => fd.append('files', f))
    return req<Asset>('POST', `/api/assets/${assetId}/landmarks/images`, fd)
  },
  landmark: (assetId: string, body: { name: string; prompt?: string; moveTo?: string; drop?: boolean; viz3dRef?: string | null; renameTo?: string; remove?: boolean}) =>
    req<Asset>('PATCH', `/api/assets/${assetId}/landmarks`, body),
  saveScene3D: (assetId: string, scene3d: unknown) => req<Asset>('PUT', `/api/assets/${assetId}/viz3d`, { scene3d }),
  deleteScene3D: (assetId: string) => req<Asset>('DELETE', `/api/assets/${assetId}/viz3d`),
  generateScene3D: (assetId: string, note?: string) => req<Asset>('POST', `/api/assets/${assetId}/viz3d/generate`, { note }),
  captureViz3dShot: async (assetId: string, o: { file: Blob; name: string; camera: { position: [number, number, number]; target: [number, number, number]; fov: number }; landmark?: string }) => {
    const fd = new FormData()
    fd.append('file', o.file, 'shot.png')
    fd.append('name', o.name)
    fd.append('camera', JSON.stringify(o.camera))
    if (o.landmark) fd.append('landmark', o.landmark)
    const r = await fetch(`/api/assets/${assetId}/viz3d/shots`, { method: 'POST', body: fd })
    const body = (await r.json().catch(() => ({}))) as { error?: string } & Asset
    if (!r.ok) throw new Error(body.error ?? `HTTP ${r.status}`)
    return body as Asset
  },
  deleteViz3dShot: (assetId: string, path: string) => req<Asset>('DELETE', `/api/assets/${assetId}/viz3d/shots`, { path }),
  audioModels: () => req<AudioModelInfo[]>('GET', '/api/audio-models'),
  planAudio: (assetId: string, input: AudioGenInput) => req<AudioPlan>('POST', `/api/generate/audio/${assetId}/plan`, input),
  startAudio: (assetId: string, input: AudioGenInput) => req<Generation>('POST', `/api/generate/audio/${assetId}`, { ...input, confirm: true }),
  seriesGenerations: (sid: string) => req<{ items: Generation[]; spend: { count: number; usd: number } }>('GET', `/api/series/${sid}/generations`),
}

export interface AudioModelInfo {
  id: string
  label: string
  mode: 'tts' | 'sfx' | 'bgm'
  priceNote: string
  needsRefAudio?: boolean
  voices?: string[]
  emotions?: string[]
}
export interface AudioGenInput {
  model: string
  text?: string
  prompt?: string
  tags?: string
  lyrics?: string
  voiceId?: string
  voiceDescription?: string
  referenceText?: string
  emotion?: string
  speed?: number
  pitch?: number
  stability?: number
  duration?: number
  loop?: boolean
  promptInfluence?: number
}
export interface AudioPlan {
  assetId: string
  seriesId: string
  title: string
  model: string
  modelLabel: string
  mode: 'tts' | 'sfx' | 'bgm'
  summaryText: string
  estimate: { usd: number; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
  refAudioPath?: string | null
}

// ---------- phase 4: video ----------
export interface VideoPlan {
  sceneId: string
  seriesId: string
  title: string
  provider: 'openrouter' | 'wavespeed'
  model: string
  mode?: VideoMode
  resolution: string
  aspect: string
  duration: number
  audio: boolean
  prompt: string
  refs: (RefItem & { path: string | null; note?: string })[]
  frames?: { first: { path: string; name: string } | null; last: { path: string; name: string } | null }
  audioRefs?: { n: number; id: string; name: string; path: string | null; duration?: number | null; category?: string }[]
  validation: ValidationResult
  estimate: { usd: number; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
  warnings?: string[]
  running: string | null
}
export interface TakeReviewResult {
  at: string; model: string; score: number; verdict: 'keep' | 'usable' | 'redo'; summary: string
  checks: { area: string; ok: boolean; note: string }[]
  panels: { panel: number; frame: number; match: 'yes' | 'partly' | 'no'; note: string }[]
  promptFixes: string[]
  frames: { path: string; time: number }[]
}
export interface TakeRef extends VersionRef { params?: Record<string, unknown> }
/** the user's own rating (0–5, 0 = none) and note on a take: scene.data.takeNotes[<take path>] */
export interface TakeNote { stars: number; note: string; at: string }

export const api4 = {
  planVideo: (sceneId: string, canvas?: CanvasVideoOverride) =>
    canvas
      ? req<VideoPlan>('POST', `/api/generate/video/${sceneId}/plan`, { canvas })
      : req<VideoPlan>('GET', `/api/generate/video/${sceneId}/plan`),
  startVideo: (sceneId: string, prompt: string, usd: number, canvas?: CanvasVideoOverride) =>
    req<Generation>('POST', `/api/generate/video/${sceneId}`, { prompt, usd, confirm: true, ...(canvas ? { canvas } : {}) }),
  sceneGenerations: (sceneId: string) => req<(Generation & { params: Record<string, unknown> })[]>('GET', `/api/scenes/${sceneId}/generations`),
  setActiveTake: (sceneId: string, path: string) => req<unknown>('PUT', `/api/scenes/${sceneId}/active-take`, { path }),
  setTakeNote: (sceneId: string, path: string, p: { stars?: number; note?: string }) => req<Scene>('PUT', `/api/scenes/${sceneId}/take-note`, { path, ...p }),
  /** compare a take with the storyboard + main images (chat model, ChatGPT quota) */
  reviewTake: (sceneId: string, path: string) => req<TakeReviewResult>('POST', `/api/scenes/${sceneId}/review`, { path }),
  /** Google Flow hand-off: queue the scene for the Chrome extension */
  flowJob: (sceneId: string) => req<{ id: string }>('POST', `/api/scenes/${sceneId}/flow-job`),
  uploadSceneFrame: (sceneId: string, slot: 'first' | 'last', file: File) => {
    const fd = new FormData()
    fd.append('slot', slot)
    fd.append('file', file)
    return req<Scene>('POST', `/api/scenes/${sceneId}/frames`, fd)
  },
  clearSceneFrame: (sceneId: string, slot: 'first' | 'last') =>
    req<Scene>('DELETE', `/api/scenes/${sceneId}/frames`, { slot }),
  /** import a downloaded video file as a take */
  async importTake(sceneId: string, file: File) {
    const fd = new FormData()
    fd.append('file', file)
    const r = await fetch(`/api/scenes/${sceneId}/takes`, { method: 'POST', body: fd })
    const data = await r.json().catch(() => ({}))
    if (!r.ok) throw new Error((data as { error?: string }).error ?? `HTTP ${r.status}`)
    return data as TakeRef
  },
}

// ---------- phase 5: AI assistant ----------
export interface Proposal {
  id: string
  tool: string
  args: Record<string, unknown>
  summary: string
  before: Record<string, unknown> | null
  status: 'pending' | 'approved' | 'rejected' | 'failed'
  result: string | null
  createdAt: string
  /** null = the built-in assistant; "mcp:<client>" = an outside agent through MCP */
  source?: string | null
}
/** "mcp:claude-code" → "claude-code" (shown on cards from outside agents) */
export const proposalSourceLabel = (s?: string | null) => (s?.startsWith('mcp:') ? s.slice(4) : s ?? null)
export interface AgentInfo { id: string; label: string; command: string[]; needs: string | null; hint: string; installed: boolean }
export interface PermissionAsk { id: string; seriesId: string; agent: string; title: string; options: { optionId: string; name: string; kind: string }[] }
export type SeriesEvent =
  | { type: 'proposal' | 'decided'; proposal: Proposal }
  | { type: 'permission'; ask: PermissionAsk }
  | { type: 'permission_done'; id: string }
  | { type: 'cleared' }
export interface ChatFile { path: string; name: string; kind: 'image' | 'text' | 'audio'; size: number }
export type ChatItem = { type: 'user' | 'assistant'; text: string } | { type: 'proposal'; proposal: Proposal }
export type ChatEvent =
  | { type: 'text'; delta: string }
  | { type: 'tool'; name: string }
  | { type: 'proposal'; proposal: Proposal }
  | { type: 'error'; message: string }
  | { type: 'done' }

export const api5 = {
  history: (sid: string) => req<ChatItem[]>('GET', `/api/series/${sid}/chat`),
  clear: (sid: string) => req<{ ok: boolean }>('DELETE', `/api/series/${sid}/chat`),
  stop: (sid: string) => req<{ ok: boolean }>('POST', `/api/series/${sid}/chat/stop`),
  /** a generation proposal is approved with the id of the generation its cost dialog started */
  decide: (id: string, approve: boolean, generationId?: string) =>
    req<Proposal>('POST', `/api/proposals/${id}/${approve ? 'approve' : 'reject'}`, generationId ? { generationId } : undefined),
  proposals: (sid: string) => req<Proposal[]>('GET', `/api/series/${sid}/proposals`),
  agents: () => req<AgentInfo[]>('GET', '/api/acp/agents'),
  permissions: (sid: string) => req<PermissionAsk[]>('GET', `/api/series/${sid}/permissions`),
  answerPermission: (id: string, optionId: string | null) => req<{ ok: boolean }>('POST', `/api/permissions/${id}`, { optionId }),
  /** Live proposal cards from outside agents (MCP). Returns a function that stops listening. */
  // (one connection shared by every tab: see live.ts)
  listen(sid: string, onEvent: (e: SeriesEvent) => void) {
    return subscribeLive((m) => {
      if (m.kind === 'series' && m.sid === sid) onEvent(m.event as SeriesEvent)
    })
  },
  /** POST and read the SSE stream. */
  /** upload files for the next chat message; send their {path, name} with it */
  chatFiles: (sid: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<ChatFile[]>('POST', `/api/series/${sid}/chat/files`, fd)
  },
  async send(sid: string, text: string, page: string, onEvent: (e: ChatEvent) => void, skills: string[] = [], files: ChatFile[] = []) {
    const r = await fetch(`/api/series/${sid}/chat`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, page, skills, files: files.map((f) => ({ path: f.path, name: f.name })) }),
    })
    if (!r.ok || !r.body) {
      const j = await r.json().catch(() => ({}))
      onEvent({ type: 'error', message: (j as { error?: string }).error ?? `HTTP ${r.status}` })
      return
    }
    const reader = r.body.getReader()
    const dec = new TextDecoder()
    let buf = ''
    for (;;) {
      const { value, done } = await reader.read()
      if (done) break
      buf += dec.decode(value, { stream: true })
      let i
      while ((i = buf.indexOf('\n\n')) >= 0) {
        const block = buf.slice(0, i)
        buf = buf.slice(i + 2)
        const data = block.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trimStart()).join('\n')
        if (data) onEvent(JSON.parse(data) as ChatEvent)
      }
    }
  },
}

/** Pages listen to this to reload after the assistant's proposals are approved. */
export const DATA_CHANGED = 'series-data-changed'
export const notifyDataChanged = () => window.dispatchEvent(new Event(DATA_CHANGED))

// ---------- batch generation for an episode & assets ----------
export type QueueKind = 'prompt' | 'storyboard' | 'video'
export interface BatchRow {
  sceneId: string; n: number; title: string; has: boolean; queued: boolean; prompt: string
  usd: number | null; model: string; refs: number; mock: boolean; problems: string[]
}
export interface QueueItem {
  id: string; episodeId: string; sceneId: string; sceneTitle: string; kind: QueueKind; usd: number | null
  status: 'queued' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled'
  generationId: string | null; error: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null
}
export type AssetQueueKind = 'prompt' | 'sheet'
export interface AssetBatchRow {
  assetId: string; n: number; name: string; has: boolean; queued: boolean; prompt: string
  usd: number | null; model: string; refs: number; mock: boolean; problems: string[]
}
export interface AssetQueueItem {
  id: string; seriesId: string; assetKind: AssetKind; assetId: string; assetName: string; kind: AssetQueueKind; usd: number | null
  status: 'queued' | 'running' | 'done' | 'failed' | 'skipped' | 'cancelled'
  generationId: string | null; error: string | null; createdAt: string; startedAt: string | null; finishedAt: string | null
}
export const api6 = {
  planBatch: (eid: string, kind: QueueKind) => req<{ kind: QueueKind; rows: BatchRow[]; quota: boolean }>('GET', `/api/episodes/${eid}/batch/${kind}`),
  startBatch: (eid: string, kind: 'storyboard' | 'video', items: { sceneId: string; prompt: string; usd: number | null }[]) =>
    req<QueueItem[]>('POST', `/api/episodes/${eid}/batch/${kind}`, { items, confirm: true }),
  startPromptBatch: (eid: string, body: { sceneIds: string[]; mode: 'follow' | 'fresh'; note?: string; applyMood: boolean }) =>
    req<QueueItem[]>('POST', `/api/episodes/${eid}/batch/prompt`, { ...body, confirm: true }),
  queue: (eid: string) => req<QueueItem[]>('GET', `/api/episodes/${eid}/queue`),
  cancel: (eid: string, body: { id?: string; kind?: QueueKind }) => req<QueueItem[]>('POST', `/api/episodes/${eid}/queue/cancel`, body),
  clear: (eid: string) => req<QueueItem[]>('POST', `/api/episodes/${eid}/queue/clear`),

  planAssetBatch: (sid: string, assetKind: AssetKind, kind: AssetQueueKind) =>
    req<{ kind: AssetQueueKind; rows: AssetBatchRow[]; quota: boolean }>('GET', `/api/series/${sid}/assets/${assetKind}/batch/${kind}`),
  startAssetSheetBatch: (sid: string, assetKind: AssetKind, items: { assetId: string; prompt: string; usd: number | null }[]) =>
    req<AssetQueueItem[]>('POST', `/api/series/${sid}/assets/${assetKind}/batch/sheet`, { items, confirm: true }),
  startAssetPromptBatch: (sid: string, assetKind: AssetKind, body: { assetIds: string[]; mode: 'follow' | 'fresh'; note?: string; applyFields: boolean }) =>
    req<AssetQueueItem[]>('POST', `/api/series/${sid}/assets/${assetKind}/batch/prompt`, { ...body, confirm: true }),
  assetQueue: (sid: string, assetKind: AssetKind) => req<AssetQueueItem[]>('GET', `/api/series/${sid}/assets/${assetKind}/queue`),
  cancelAssetQueue: (sid: string, assetKind: AssetKind, body: { id?: string; kind?: AssetQueueKind }) =>
    req<AssetQueueItem[]>('POST', `/api/series/${sid}/assets/${assetKind}/queue/cancel`, body),
  clearAssetQueue: (sid: string, assetKind: AssetKind) => req<AssetQueueItem[]>('POST', `/api/series/${sid}/assets/${assetKind}/queue/clear`),
}

// ---------- whole-episode player + export ----------
export interface ExportJob { episodeId: string; status: 'running' | 'done' | 'error'; progress: number; file: string | null; masterAudioName?: string | null; skipped: string[]; error: string | null; startedAt: string }
export interface ExportFile { path: string; name: string; size: number; createdAt: string }
export const api7 = {
  exports: (eid: string) => req<{ job: ExportJob | null; files: ExportFile[] }>('GET', `/api/episodes/${eid}/export`),
  startExport: (eid: string, masterAudioId?: string | null) =>
    req<ExportJob>('POST', `/api/episodes/${eid}/export`, masterAudioId ? { masterAudioId } : undefined),
  deleteExport: (eid: string, path: string) => req<ExportFile[]>('DELETE', `/api/episodes/${eid}/export`, { path }),
}

// ---------- continue from the previous scene ----------
export interface PrevFrame { path: string; fromSceneId: string; fromTitle: string; fromTake: string; at: string }
export interface PrevFrameInfo { prev: { id: string; title: string } | null; clip: string | null; current: PrevFrame | null; stale: boolean }
export const api8 = {
  prevFrame: (sceneId: string) => req<PrevFrameInfo>('GET', `/api/scenes/${sceneId}/prev-frame`),
  grabPrevFrame: (sceneId: string) => req<Scene>('POST', `/api/scenes/${sceneId}/prev-frame`),
  dropPrevFrame: (sceneId: string) => req<Scene>('DELETE', `/api/scenes/${sceneId}/prev-frame`),
}

// ---------- episode budget
export type BudgetLevel = 'none' | 'ok' | 'near' | 'over'
export interface EpisodeBudget {
  episodeId: string
  budget: number | null
  spent: { storyboard: number; video: number; total: number; count: number; estimated: number }
  committed: { running: number; queued: number; total: number }
  toFinish: { storyboard: number; video: number; total: number; scenesNeedingStoryboard: number; scenesNeedingVideo: number; unknown: number; storyboardQuota: boolean }
  retakes: { avg: number; extra: number } | null
  projected: number
  level: BudgetLevel
  series: { total: number; count: number }
}
export interface BudgetAfter { episodeId: string; budget: number | null; used: number; after: number; level: BudgetLevel }
export const api9 = {
  budget: (episodeId: string) => req<EpisodeBudget>('GET', `/api/episodes/${episodeId}/budget`),
  setBudget: (episodeId: string, usd: number | null) => req<EpisodeBudget>('PUT', `/api/episodes/${episodeId}/budget`, { usd }),
  afterJob: (sceneId: string, usd: number) => req<BudgetAfter>('GET', `/api/scenes/${sceneId}/budget?usd=${usd}`),
}

// ---------- prompt history (scene storyboard / video prompt versions)
export type PromptField = 'storyboardPrompt' | 'videoPrompt'
export interface PromptVersion {
  n: number; text: string; source: 'edit' | 'ai' | 'agent' | 'auto' | 'restore'; createdAt: string; updatedAt: string
  made: { kind: 'storyboard' | 'take'; name: string; path: string; inUse: boolean }[]
}
export interface PromptHistory { field: PromptField; current: number | null; versions: PromptVersion[] }
export const api10 = {
  promptHistory: (sceneId: string, field: PromptField) => req<PromptHistory>('GET', `/api/scenes/${sceneId}/prompt-history?field=${field}`),
  restorePrompt: (sceneId: string, field: PromptField, n: number) => req<Scene>('POST', `/api/scenes/${sceneId}/prompt-history/restore`, { field, n }),
}

// ---------- model picker in the chat box (built-in ChatGPT model, or the ACP agent's own models)
export interface ChatModels {
  agentId: string
  label: string
  /** ACP: the agent is open for this series (built-in: always true) */
  running: boolean
  /** false = list not known yet; start the agent to read it */
  known: boolean
  /** the agent offers a model choice at all */
  offers: boolean
  current: string | null
  options: { id: string; name: string; description?: string }[]
  /** thought / reasoning level, when the model or agent offers one */
  thought: { current: string; options: { id: string; name: string; description?: string }[] } | null
}
export const api11 = {
  chatModels: (sid: string) => req<ChatModels>('GET', `/api/series/${sid}/chat/models`),
  setChatModel: (sid: string, model: string) => req<ChatModels>('POST', `/api/series/${sid}/chat/model`, { model }),
  setChatThought: (sid: string, thought: string) => req<ChatModels>('POST', `/api/series/${sid}/chat/model`, { thought }),
  startAgent: (sid: string) => req<ChatModels>('POST', `/api/series/${sid}/chat/agent/start`),
}

// ---------- outfits of a character, and which one a scene uses
export const api12 = {
  createOutfit: (assetId: string, body: { name: string; description?: string }) => req<Asset>('POST', `/api/assets/${assetId}/outfits`, body),
  editOutfit: (assetId: string, outfitId: string, body: { name?: string; description?: string; prompt?: string }) =>
    req<Asset>('PATCH', `/api/assets/${assetId}/outfits/${outfitId}`, body),
  deleteOutfit: (assetId: string, outfitId: string) => req<Asset>('DELETE', `/api/assets/${assetId}/outfits/${outfitId}`),
  outfitScenes: (assetId: string, outfitId: string) => req<{ id: string; title: string; episodeId: string }[]>('GET', `/api/assets/${assetId}/outfits/${outfitId}/scenes`),
  uploadOutfitImages: (assetId: string, outfitId: string, files: File[]) => {
    const fd = new FormData()
    files.forEach((f) => fd.append('files', f))
    return req<Asset>('POST', `/api/assets/${assetId}/outfits/${outfitId}/images`, fd)
  },
  setSceneOutfit: (sceneId: string, characterId: string, outfitId: string | null) => req<Scene>('PUT', `/api/scenes/${sceneId}/outfit`, { characterId, outfitId }),
}

// ---------- backup / move a series as one .zip
export const api13 = {
  backupInfo: (sid: string) => req<{ files: number; bytes: number; exportsBytes: number }>('GET', `/api/series/${sid}/backup/info`),
  backupUrl: (sid: string, withExports: boolean) => `/api/series/${sid}/backup${withExports ? '?exports=1' : ''}`,
  /** upload a backup zip; onProgress gets 0..1 while sending */
  importSeries(file: File, onProgress: (f: number) => void) {
    return new Promise<{ id: string; title: string; files: number }>((resolve, reject) => {
      const x = new XMLHttpRequest()
      x.open('POST', '/api/series/import')
      x.setRequestHeader('Content-Type', 'application/zip')
      x.upload.onprogress = (e) => e.lengthComputable && onProgress(e.loaded / e.total)
      x.onload = () => {
        let d: { error?: string; id?: string; title?: string; files?: number } = {}
        try { d = JSON.parse(x.responseText) } catch { /* not JSON */ }
        if (x.status >= 200 && x.status < 300 && d.id) resolve(d as { id: string; title: string; files: number })
        else reject(new Error(d.error ?? `HTTP ${x.status}`))
      }
      x.onerror = () => reject(new Error('อัปโหลดไม่สำเร็จ — server ไม่ตอบ'))
      x.send(file)
    })
  },
}
