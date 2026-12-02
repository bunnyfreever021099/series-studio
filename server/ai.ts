// Chat model access through pi-ai, signed in with ChatGPT (OAuth). Server-side only.
import { createModels, type AuthPrompt, type Context, type Model, type Api } from '@earendil-works/pi-ai'
import { openaiProvider } from '@earendil-works/pi-ai/providers/openai'
import { openaiCodexProvider } from '@earendil-works/pi-ai/providers/openai-codex'
import { credentialStore, secrets } from './secrets.ts'
import { getSettings } from './settings.ts'

export const CHAT_PROVIDERS = [
  { id: 'openai', label: 'Sign in with ChatGPT (แนะนำ)', hint: 'ใช้แพ็กเกจ ChatGPT Plus/Pro ผ่าน OpenAI API' },
  { id: 'openai-codex', label: 'ChatGPT Codex', hint: 'แบบเดียวกับ Codex CLI / pi agent รุ่นเก่า' },
] as const
export type ChatProviderId = (typeof CHAT_PROVIDERS)[number]['id']

const models = createModels({ credentials: credentialStore })
models.setProvider(openaiProvider())
models.setProvider(openaiCodexProvider())

// ---------- login job (one at a time) ----------
interface LoginJob {
  provider: ChatProviderId
  state: 'waiting' | 'exchanging' | 'done' | 'error'
  authUrl?: string
  message?: string
  error?: string
  submitManual?: (v: string) => void
  abort: AbortController
}
let job: LoginJob | null = null

export function startLogin(provider: ChatProviderId) {
  if (job && (job.state === 'waiting' || job.state === 'exchanging')) job.abort.abort()
  const abort = new AbortController()
  const j: LoginJob = { provider, state: 'waiting', abort }
  job = j
  void models
    .login(
      provider,
      'oauth',
      {
        signal: abort.signal,
        prompt: (p: AuthPrompt) =>
          new Promise<string>((resolve, reject) => {
            // "ChatGPT Codex" first asks for a login method: take the browser login (its default, listed first)
            if (p.type === 'select') {
              const opts = p.options
              const browser = opts.find((o) => /browser/i.test(`${o.id} ${o.label}`)) ?? opts[0]
              return browser ? resolve(browser.id) : reject(new Error('ไม่มีวิธีเข้าสู่ระบบให้เลือก'))
            }
            if (p.type !== 'manual_code') return reject(new Error(`ไม่รองรับขั้นตอน ${p.type}`))
            j.submitManual = resolve
            p.signal?.addEventListener('abort', () => reject(new Error('aborted')))
          }),
        notify: (e) => {
          if (e.type === 'auth_url') j.authUrl = e.url
          if (e.type === 'progress') {
            j.state = 'exchanging'
            j.message = e.message
          }
          if (e.type === 'info') j.message = e.message
        },
      },
      { getDeviceId: () => secrets.deviceId(), agentName: 'Series Studio' },
    )
    .then(() => {
      j.state = 'done'
      j.submitManual = undefined
    })
    .catch((e: Error) => {
      j.state = 'error'
      j.error = e.message
      j.submitManual = undefined
    })
  return waitForUrl(j)
}

async function waitForUrl(j: LoginJob) {
  for (let i = 0; i < 50 && !j.authUrl && j.state !== 'error'; i++) await new Promise((r) => setTimeout(r, 100))
  return loginStatus()
}

export function submitManualCode(input: string) {
  if (!job?.submitManual) throw new Error('ไม่มีการเข้าสู่ระบบที่รออยู่')
  job.submitManual(input.trim())
  job.submitManual = undefined
}
export function cancelLogin() {
  job?.abort.abort()
  job = null
}
export function loginStatus() {
  if (!job) return null
  const { provider, state, authUrl, message, error } = job
  return { provider, state, authUrl, message, error }
}

/** A fresh access token of the "ChatGPT Codex" sign-in (refreshed by pi-ai when near expiry). */
export async function codexAccessToken(): Promise<string> {
  const a = await models.getAuth('openai-codex')
  const token = a?.auth.apiKey
  if (!token) throw new Error('ยังไม่ได้เข้าสู่ระบบ "ChatGPT Codex" — ตั้งค่า → AI ผู้ช่วย → เลือก ChatGPT Codex แล้วเข้าสู่ระบบ')
  return token
}

export async function chatStatus() {
  const out: Record<string, { signedIn: boolean; expires?: number }> = {}
  for (const p of CHAT_PROVIDERS) {
    const c = await credentialStore.read(p.id)
    out[p.id] = { signedIn: c?.type === 'oauth', expires: c?.type === 'oauth' ? c.expires : undefined }
  }
  return out
}

export async function logout(provider: ChatProviderId) {
  await models.logout(provider)
}

// Sign-in-with-ChatGPT accounts can only call the Codex catalogue (checked 2026-11-29: chat-latest,
// gpt-5.5, gpt-5.4, gpt-5 → "model_not_in_accessible_catalog"; gpt-5.6-* and gpt-6.x → ok).
const subscriptionIds = () => new Set(models.getModels('openai-codex').map((m) => m.id))

export async function listChatModels(provider: ChatProviderId) {
  const allowed = subscriptionIds()
  const list = models.getModels(provider).filter((m) => allowed.has(m.id))
  // newest first
  return [...list].reverse().map((m) => ({ id: m.id, name: m.name ?? m.id, available: true }))
}

function currentModel(): Model<Api> {
  const s = getSettings()
  const m = models.getModel(s.chatProvider, s.chatModel)
  if (!m) throw new Error(`ไม่พบโมเดลแชต ${s.chatProvider}/${s.chatModel} — เลือกใหม่ที่หน้าตั้งค่า`)
  return m
}

// ---------- thinking level of the chat (picked in the chat box; prompt suggestions and checks stay on 'low')
const LEVELS = ['off', 'minimal', 'low', 'medium', 'high', 'xhigh', 'max'] as const
type Level = (typeof LEVELS)[number]
/** Levels the current chat model really supports: a level mapped to null is unsupported, and levels that map to the
 *  same provider value are shown once (the one named like the value). */
export function chatThinkingLevels(): { id: Level; name: string }[] {
  let m: Model<Api>
  try { m = currentModel() } catch { return [] }
  if (!m.reasoning) return []
  const map = (m.thinkingLevelMap ?? {}) as Partial<Record<Level, string | null>>
  const value = (l: Level) => (l in map ? map[l] : l === 'off' || l === 'minimal' ? null : l)
  const byValue = new Map<string, Level>()
  for (const l of LEVELS) {
    const v = value(l)
    if (v == null) continue
    if (!byValue.has(v) || l === v) byValue.set(v, l)
  }
  const keep = new Set(byValue.values())
  return LEVELS.filter((l) => keep.has(l)).map((l) => ({ id: l, name: l }))
}
function chatReasoning() {
  const want = getSettings().chatThinking as Level
  const ok = chatThinkingLevels().map((l) => l.id)
  const lvl: Level | undefined = ok.includes(want) ? want : ok.includes('low') ? 'low' : ok.find((l) => l !== 'off')
  return lvl === 'off' ? undefined : lvl
}

export function currentAiModelLabel(): string {
  const s = getSettings()
  if (s.chatAgent === 'builtin') return `${s.chatProvider}/${s.chatModel}`
  const model = s.chatAgentModels[s.chatAgent]
  return `acp:${s.chatAgent}${model ? `/${model}` : ''}`
}

export function parseJsonObject<T>(text: string): T {
  const fence = text.match(/```(?:json)?\s*(\{[\s\S]*\})\s*```/i)
  const candidate = fence ? fence[1] : (() => {
    const start = text.indexOf('{'), end = text.lastIndexOf('}')
    return start >= 0 && end >= start ? text.slice(start, end + 1) : ''
  })()
  if (!candidate) throw new Error('AI ไม่ได้ตอบเป็น JSON')
  try {
    return JSON.parse(candidate) as T
  } catch {
    throw new Error('อ่าน JSON จาก AI ไม่ได้ — ลองกดใหม่อีกครั้ง')
  }
}

/** One-shot completion: routes to ChatGPT OAuth (builtin) or the selected ACP agent. */
export async function complete(systemPrompt: string, user: string, signal?: AbortSignal): Promise<string> {
  const s = getSettings()
  if (s.chatAgent !== 'builtin') {
    const { completeAcp } = await import('./acp.ts')
    return completeAcp(systemPrompt, [{ type: 'text', text: user }], signal)
  }
  const signedIn = (await credentialStore.read(s.chatProvider))?.type === 'oauth'
  if (!signedIn) throw new Error('ยังไม่ได้เข้าสู่ระบบ ChatGPT')
  const context: Context = { systemPrompt, messages: [{ role: 'user', content: user, timestamp: Date.now() }] }
  const msg = await models.completeSimple(currentModel(), context, { signal, reasoning: 'low' })
  if (msg.stopReason === 'error' || msg.stopReason === 'aborted') {
    throw new Error(msg.errorMessage ?? `โมเดลตอบกลับไม่สำเร็จ (${msg.stopReason})`)
  }
  return msg.content
    .filter((b) => b.type === 'text')
    .map((b) => (b as { text: string }).text)
    .join('')
    .trim()
}

/** Ask for JSON and parse it (tolerates code fences / leading prose). */
export async function completeJson<T>(systemPrompt: string, user: string): Promise<T> {
  const text = await complete(systemPrompt + '\n\nAnswer with ONE JSON object only. No markdown, no code fences, no text before or after.', user)
  return parseJsonObject<T>(text)
}

export type Part = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

/** Like completeJson, with images in the user message (the selected model or ACP agent must accept images). */
export async function completeJsonWithImages<T>(systemPrompt: string, parts: Part[], signal?: AbortSignal): Promise<T> {
  const s = getSettings()
  const jsonPrompt = systemPrompt + '\n\nAnswer with ONE JSON object only. No markdown, no code fences, no text before or after.'
  if (s.chatAgent !== 'builtin') {
    const { completeAcp } = await import('./acp.ts')
    return parseJsonObject<T>(await completeAcp(jsonPrompt, parts, signal))
  }
  const signedIn = (await credentialStore.read(s.chatProvider))?.type === 'oauth'
  if (!signedIn) throw new Error('ยังไม่ได้เข้าสู่ระบบ ChatGPT')
  const model = currentModel()
  if (!model.input.includes('image')) throw new Error(`โมเดลแชต ${s.chatModel} ดูภาพไม่ได้ — เลือกโมเดลอื่นที่หน้าตั้งค่า`)
  const context: Context = {
    systemPrompt: jsonPrompt,
    messages: [{ role: 'user', content: parts, timestamp: Date.now() }],
  }
  const msg = await models.completeSimple(model, context, { signal, reasoning: 'low' })
  if (msg.stopReason === 'error' || msg.stopReason === 'aborted') throw new Error(msg.errorMessage ?? `โมเดลตอบกลับไม่สำเร็จ (${msg.stopReason})`)
  const text = msg.content.filter((b) => b.type === 'text').map((b) => (b as { text: string }).text).join('')
  return parseJsonObject<T>(text)
}

/** Streaming call with tools, for the chat agent. */
export async function streamChat(context: Context, signal?: AbortSignal) {
  const s = getSettings()
  const signedIn = (await credentialStore.read(s.chatProvider))?.type === 'oauth'
  if (!signedIn) throw new Error('ยังไม่ได้เข้าสู่ระบบ ChatGPT')
  return models.streamSimple(currentModel(), context, { signal, reasoning: chatReasoning() })
}
