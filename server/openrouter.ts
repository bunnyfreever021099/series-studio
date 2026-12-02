// OpenRouter read-only calls used in phase 2: key check and model catalogues. Nothing here spends money.
import { secrets } from './secrets.ts'
import { IMAGE_MODELS, VIDEO_MODELS } from './settings.ts'

const BASE = 'https://openrouter.ai/api/v1'

async function get(path: string, auth = true) {
  const headers: Record<string, string> = { 'X-Title': 'Series Studio' }
  if (auth) {
    const key = secrets.getOpenRouterKey()
    if (!key) throw new Error('ยังไม่ได้ใส่ OpenRouter API key')
    headers.Authorization = `Bearer ${key}`
  }
  const r = await fetch(BASE + path, { headers, signal: AbortSignal.timeout(20000) })
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) {
    const msg = (body.error as { message?: string } | undefined)?.message ?? `HTTP ${r.status}`
    throw new Error(r.status === 401 ? 'API key ไม่ถูกต้อง (401)' : msg)
  }
  return body
}

/** GET /key — returns limit/usage of the key. Free, no generation. */
export async function checkKey() {
  const body = await get('/key')
  const d = (body.data ?? {}) as Record<string, unknown>
  return {
    label: d.label ?? null,
    usage: d.usage ?? null, // USD used so far
    limit: d.limit ?? null, // USD limit, null = unlimited
    limitRemaining: d.limit_remaining ?? null,
    isFreeTier: d.is_free_tier ?? null,
  }
}

let cache: { at: number; data: unknown } | null = null
/** Capabilities + prices of the supported models, straight from OpenRouter (cached 1 h). */
export async function modelCatalog() {
  if (cache && Date.now() - cache.at < 3600_000) return cache.data
  const [videos, images] = await Promise.all([get('/videos/models', false), get('/models?output_modalities=image', false)])
  const vlist = ((videos.data ?? videos) as Record<string, unknown>[]) ?? []
  const ilist = (images.data as Record<string, unknown>[]) ?? []
  const data = {
    video: VIDEO_MODELS.filter((m) => m.provider === 'openrouter').map((m) => {
      const v = vlist.find((x) => x.id === m.id)
      return {
        ...m,
        found: !!v,
        resolutions: (v?.supported_resolutions as string[]) ?? [],
        aspectRatios: (v?.supported_aspect_ratios as string[]) ?? [],
        durations: ((v?.supported_durations as number[]) ?? []).filter((d) => d > 0),
        audio: !!v?.generate_audio,
        pricing: (v?.pricing_skus as Record<string, string>) ?? {},
      }
    }),
    image: IMAGE_MODELS.filter((m) => m.provider === 'openrouter').map((m) => {
      const i = ilist.find((x) => x.id === m.id)
      return { ...m, found: !!i, pricing: (i?.pricing as Record<string, string>) ?? {} }
    }),
    fetchedAt: new Date().toISOString(),
  }
  cache = { at: Date.now(), data }
  return data
}
