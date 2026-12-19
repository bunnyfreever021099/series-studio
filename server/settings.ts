import { db } from './db.ts'

export const IMAGE_PROVIDERS = [
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'chatgpt', label: 'ChatGPT (โควตาแพ็กเกจ)' },
] as const
export type ImageProviderId = (typeof IMAGE_PROVIDERS)[number]['id']

export const VIDEO_PROVIDERS = [
  { id: 'openrouter', label: 'OpenRouter' },
  { id: 'wavespeed', label: 'WaveSpeed AI' },
] as const
export type VideoProviderId = (typeof VIDEO_PROVIDERS)[number]['id']

export const IMAGE_MODELS = [
  { id: 'bytedance-seed/seedream-5-5', label: 'Seedream 5.5', provider: 'openrouter' as ImageProviderId },
  { id: 'openai/gpt-image-2.6-sunburst', label: 'GPT Image 2.6 Sunburst', provider: 'openrouter' as ImageProviderId },
  { id: 'chatgpt/gpt-image-2', label: 'ChatGPT Image (gpt-image-2 · โควตา ChatGPT)', provider: 'chatgpt' as ImageProviderId },
] as const
export const VIDEO_MODELS = [
  { id: 'bytedance/seedance-2.5', label: 'Seedance 2.5', provider: 'openrouter' as VideoProviderId },
  { id: 'google/gemini-omni-1.2-flash', label: 'Gemini Omni 1.2 Flash', provider: 'openrouter' as VideoProviderId },
  { id: 'alibaba/wan-3.0', label: 'Wan 3.0', provider: 'openrouter' as VideoProviderId },
  { id: 'sand-ai/magi-2/reference-to-video', label: 'MAGI-2 Reference-to-Video', provider: 'wavespeed' as VideoProviderId },
  { id: 'alibaba/happywan/reference-to-video', label: 'HappyWan Reference-to-Video', provider: 'wavespeed' as VideoProviderId },
] as const

export const imageProviderOf = (modelId: string): ImageProviderId =>
  IMAGE_MODELS.find((m) => m.id === modelId)?.provider ?? 'openrouter'
export const videoProviderOf = (modelId: string): VideoProviderId =>
  VIDEO_MODELS.find((m) => m.id === modelId)?.provider ?? 'openrouter'

export interface Settings {
  imageProvider: ImageProviderId
  videoProvider: VideoProviderId
  imageModel: string
  videoModel: string
  videoResolution: string
  videoAudio: boolean
  chatProvider: 'openai' | 'openai-codex'
  chatModel: string
  imageQuality: string // GPT Image: auto|low|medium|high|xhigh|max
  imageResolution: string // Seedream: 1K|1.5K|2K
  mockGeneration: boolean // true = never call the paid API, write a placeholder instead
  chatAgent: string // 'builtin' (ChatGPT via OAuth) or an ACP agent id from server/acp.ts, or 'custom'
  chatAgentCommand: string // command line for chatAgent = 'custom'
  autoReview: boolean // check every new video take against its storyboard with the chat model (uses ChatGPT quota)
  chatAgentModels: Record<string, string> // model chosen in the chat box per ACP agent id (applied when its session opens)
  chatAgentThought: Record<string, string> // thought level chosen in the chat box per ACP agent id
  chatThinking: string // built-in assistant chat: pi thinking level (off|minimal|low|medium|high|xhigh|max)
}

const DEFAULTS: Settings = {
  imageProvider: 'openrouter',
  videoProvider: 'openrouter',
  imageModel: 'openai/gpt-image-2.6-sunburst',
  videoModel: 'bytedance/seedance-2.5',
  videoResolution: '480p',
  videoAudio: true,
  chatProvider: 'openai',
  chatModel: '',
  imageQuality: 'high',
  imageResolution: '2K',
  mockGeneration: false,
  chatAgent: 'builtin',
  chatAgentCommand: '',
  autoReview: false,
  chatAgentModels: {},
  chatAgentThought: {},
  chatThinking: 'low',
}

db.exec(`CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL)`)

export function getSettings(): Settings {
  const rows = db.prepare('SELECT key, value FROM settings').all() as { key: string; value: string }[]
  const stored = new Set(rows.map((r) => r.key))
  const s: Record<string, unknown> = { ...DEFAULTS }
  for (const r of rows) if (r.key in DEFAULTS) s[r.key] = JSON.parse(r.value)
  // a model removed from the app falls back to the default
  if (!IMAGE_MODELS.some((m) => m.id === s.imageModel)) s.imageModel = DEFAULTS.imageModel
  if (!VIDEO_MODELS.some((m) => m.id === s.videoModel)) s.videoModel = DEFAULTS.videoModel
  // migrate existing installations that only had imageModel/videoModel stored
  if (!stored.has('imageProvider')) s.imageProvider = imageProviderOf(String(s.imageModel))
  if (!stored.has('videoProvider')) s.videoProvider = videoProviderOf(String(s.videoModel))
  if (!IMAGE_PROVIDERS.some((p) => p.id === s.imageProvider)) s.imageProvider = DEFAULTS.imageProvider
  if (!VIDEO_PROVIDERS.some((p) => p.id === s.videoProvider)) s.videoProvider = DEFAULTS.videoProvider
  if (imageProviderOf(String(s.imageModel)) !== s.imageProvider) {
    s.imageModel = IMAGE_MODELS.find((m) => m.provider === s.imageProvider)?.id ?? DEFAULTS.imageModel
  }
  if (videoProviderOf(String(s.videoModel)) !== s.videoProvider) {
    s.videoModel = VIDEO_MODELS.find((m) => m.provider === s.videoProvider)?.id ?? DEFAULTS.videoModel
  }
  return s as unknown as Settings
}

export function updateSettings(patch: Partial<Settings>): Settings {
  const st = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value')
  const cur = getSettings()
  const next: Record<string, unknown> = {}
  for (const [k, v] of Object.entries(patch)) {
    if (!(k in DEFAULTS)) continue
    if (k === 'imageProvider' && !IMAGE_PROVIDERS.some((p) => p.id === v)) throw new Error('ผู้ให้บริการสร้างภาพไม่รองรับ')
    if (k === 'videoProvider' && !VIDEO_PROVIDERS.some((p) => p.id === v)) throw new Error('ผู้ให้บริการสร้างวิดีโอไม่รองรับ')
    if (k === 'imageModel' && !IMAGE_MODELS.some((m) => m.id === v)) throw new Error('โมเดลภาพไม่รองรับ')
    if (k === 'videoModel' && !VIDEO_MODELS.some((m) => m.id === v)) throw new Error('โมเดลวิดีโอไม่รองรับ')
    if (k === 'imageQuality' && !['auto', 'low', 'medium', 'high', 'xhigh', 'max'].includes(String(v))) throw new Error('คุณภาพภาพไม่ถูกต้อง')
    if (k === 'imageResolution' && !['1K', '1.5K', '2K'].includes(String(v))) throw new Error('ความละเอียดภาพไม่ถูกต้อง')
    if (k === 'chatProvider' && v !== 'openai' && v !== 'openai-codex') throw new Error('ผู้ให้บริการแชตไม่รองรับ')
    if (k === 'chatAgent' && !/^[a-z-]{2,20}$/.test(String(v))) throw new Error('agent ไม่ถูกต้อง')
    if ((k === 'chatAgentModels' || k === 'chatAgentThought') && (typeof v !== 'object' || v === null || Object.values(v).some((x) => typeof x !== 'string' || x.length > 200))) throw new Error('โมเดลของ agent ไม่ถูกต้อง')
    if (k === 'chatThinking' && !['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'].includes(String(v))) throw new Error('ระดับการคิดไม่ถูกต้อง')
    next[k] = v
  }
  // Keep provider and model synchronized
  if ('imageProvider' in next && !('imageModel' in next)) {
    const prov = next.imageProvider as ImageProviderId
    if (imageProviderOf(cur.imageModel) !== prov) {
      next.imageModel = IMAGE_MODELS.find((m) => m.provider === prov)!.id
    }
  } else if ('imageModel' in next && !('imageProvider' in next)) {
    next.imageProvider = imageProviderOf(String(next.imageModel))
  }
  if ('videoProvider' in next && !('videoModel' in next)) {
    const prov = next.videoProvider as VideoProviderId
    if (videoProviderOf(cur.videoModel) !== prov) {
      next.videoModel = VIDEO_MODELS.find((m) => m.provider === prov)!.id
    }
  } else if ('videoModel' in next && !('videoProvider' in next)) {
    next.videoProvider = videoProviderOf(String(next.videoModel))
  }
  for (const [k, v] of Object.entries(next)) st.run(k, JSON.stringify(v))
  return getSettings()
}
