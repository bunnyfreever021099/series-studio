// ChatGPT Image: gpt-image-2 through the user's own ChatGPT (Codex) sign-in instead of OpenRouter.
// Same route as the Codex client and Hermes Agent's `openai-codex` image plugin: POST
// https://chatgpt.com/backend-api/codex/images/generations (text only) or /images/edits (with reference images,
// up to 16, as data URLs). Uses the user's ChatGPT plan quota — no per-image price. Not a public API: it can change.
// Known (Hermes notes): the backend may ignore model/quality/size and answer with its own (often medium quality).
import { randomUUID } from 'node:crypto'
import { codexAccessToken } from './ai.ts'

export const CHATGPT_IMAGE = 'chatgpt/gpt-image-2'
const BASE = 'https://chatgpt.com/backend-api/codex'
export const CHATGPT_MAX_REFS = 16

/** gpt-image-2 accepts three sizes; pick the one whose shape is closest to the requested aspect. */
export function sizeFor(aspect: string): string {
  const [w, h] = aspect.split(':').map(Number)
  const r = w && h ? w / h : 1
  return r > 1.15 ? '1536x1024' : r < 0.87 ? '1024x1536' : '1024x1024'
}

/** "ChatGPT-Account-ID" from the OAuth JWT (the Codex backend requires it). */
function accountHeaders(token: string): Record<string, string> {
  try {
    const claims = JSON.parse(Buffer.from(token.split('.')[1], 'base64url').toString('utf8')) as Record<string, Record<string, unknown>>
    const auth = claims['https://api.openai.com/auth'] ?? {}
    const out: Record<string, string> = {}
    if (typeof auth.chatgpt_account_id === 'string') out['ChatGPT-Account-ID'] = auth.chatgpt_account_id
    const residency = auth.chatgpt_data_residency ?? auth.chatgpt_compute_residency
    if (typeof residency === 'string' && residency) out['x-openai-internal-codex-residency'] = residency
    return out
  } catch {
    return {}
  }
}

export async function generateChatGPTImage(o: {
  prompt: string
  aspect: string
  quality: string
  references: string[] // data: URLs
}): Promise<{ bytes: Buffer; ext: string; reportedQuality?: string; reportedSize?: string; requestId?: string | null }> {
  const token = await codexAccessToken()
  const acct = accountHeaders(token)
  if (!acct['ChatGPT-Account-ID']) throw new Error('บัญชีนี้ไม่ใช่การเข้าสู่ระบบแบบ ChatGPT Codex — เข้าสู่ระบบ "ChatGPT Codex" ในหน้าตั้งค่าก่อน')
  const quality = ['low', 'medium', 'high'].includes(o.quality) ? o.quality : 'high'
  const body: Record<string, unknown> = { prompt: o.prompt, model: 'gpt-image-2', n: 1, quality, size: sizeFor(o.aspect), background: 'opaque' }
  const refs = o.references.slice(0, CHATGPT_MAX_REFS)
  if (refs.length) body.images = refs.map((url) => ({ image_url: url }))
  const r = await fetch(`${BASE}/images/${refs.length ? 'edits' : 'generations'}`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${token}`,
      'Content-Type': 'application/json',
      // third-party clients identify themselves to the Codex backend
      'User-Agent': 'SeriesStudio/1.0',
      originator: 'series-studio',
      'x-codex-image-turn-id': randomUUID(),
      ...acct,
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(6 * 60_000),
  })
  const text = await r.text()
  let json: { data?: { b64_json?: string }[]; quality?: string; size?: string; error?: { message?: string } } = {}
  try {
    json = JSON.parse(text)
  } catch {
    /* non-JSON error page */
  }
  if (!r.ok) throw new Error(`ChatGPT Image ${r.status}: ${json.error?.message ?? (text.slice(0, 300) || 'ผิดพลาด')}`)
  const b64 = json.data?.[0]?.b64_json
  if (!b64) throw new Error('ChatGPT Image ไม่ได้ส่งภาพกลับมา')
  const bytes = Buffer.from(b64, 'base64')
  const ext = bytes.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) ? 'png' : bytes[0] === 0xff ? 'jpg' : 'webp'
  return { bytes, ext, reportedQuality: json.quality, reportedSize: json.size, requestId: r.headers.get('x-codex-imagegen-request-id') }
}
