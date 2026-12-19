// WaveSpeed AI REST v3 client: balance check, 2-step media upload, MAGI-2 & HappyWan video submission, and polling.
import { existsSync, readFileSync } from 'node:fs'
import { basename, extname } from 'node:path'
import { secrets } from './secrets.ts'

const BASE = 'https://api.wavespeed.ai/api/v3'

const MIME_BY_EXT: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
  '.ogg': 'audio/ogg',
  '.flac': 'audio/flac',
  '.aac': 'audio/aac',
}

function requireKey(): string {
  const key = secrets.getWavespeedKey()
  if (!key) throw new Error('ยังไม่ได้ใส่ WaveSpeed API key')
  return key
}

function extractError(body: Record<string, unknown>, status: number): string {
  const err = body.error
  if (typeof err === 'string' && err) return err
  if (err && typeof err === 'object' && typeof (err as { message?: unknown }).message === 'string') {
    return (err as { message: string }).message
  }
  if (typeof body.message === 'string' && body.message && body.message !== 'success') return body.message
  return `HTTP ${status}`
}

/** GET /balance — returns remaining USD balance of the WaveSpeed API key. Free, no generation. */
export async function checkKey(): Promise<{ balance: number | null }> {
  const key = requireKey()
  const r = await fetch(`${BASE}/balance`, {
    headers: { Authorization: `Bearer ${key}` },
    signal: AbortSignal.timeout(20_000),
  })
  const body = (await r.json().catch(() => ({}))) as Record<string, unknown>
  if (!r.ok) {
    if (r.status === 401 || r.status === 403) throw new Error('API key ไม่ถูกต้อง (401)')
    throw new Error(extractError(body, r.status))
  }
  const d = ((body.data ?? body) as Record<string, unknown>) ?? {}
  return { balance: typeof d.balance === 'number' ? d.balance : null }
}

/** Upload a local image file via WaveSpeed's 2-step signed upload ticket and return its download_url. */
export async function uploadMedia(absPath: string): Promise<string> {
  if (!existsSync(absPath)) throw new Error(`ไม่พบไฟล์อ้างอิง ${absPath}`)
  const key = requireKey()
  const bytes = readFileSync(absPath)
  const filename = basename(absPath)
  const contentType = MIME_BY_EXT[extname(absPath).toLowerCase()] ?? 'application/octet-stream'

  const ticketRes = await fetch(`${BASE}/media/uploads`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ filename, size: bytes.length, content_type: contentType }),
    signal: AbortSignal.timeout(30_000),
  })
  const ticketJson = (await ticketRes.json().catch(() => ({}))) as {
    data?: { upload?: { url?: string; headers?: Record<string, string> }; download_url?: string }
  } & Record<string, unknown>
  if (!ticketRes.ok) throw new Error(`WaveSpeed upload ticket ${ticketRes.status}: ${extractError(ticketJson, ticketRes.status)}`)

  const uploadUrl = ticketJson.data?.upload?.url
  const uploadHeaders = ticketJson.data?.upload?.headers ?? {}
  const downloadUrl = ticketJson.data?.download_url
  if (!uploadUrl || !downloadUrl) throw new Error('WaveSpeed ไม่ได้ส่งลิงก์อัปโหลดกลับมา')

  const putRes = await fetch(uploadUrl, {
    method: 'PUT',
    headers: uploadHeaders,
    body: new Uint8Array(bytes),
    signal: AbortSignal.timeout(120_000),
  })
  if (!putRes.ok) throw new Error(`อัปโหลดภาพไปยัง WaveSpeed ไม่สำเร็จ (${putRes.status})`)
  return downloadUrl
}

/** Submit any WaveSpeed v3 prediction model and return its prediction id. */
export async function submitPrediction(modelSlug: string, body: Record<string, unknown>): Promise<{ jobId: string }> {
  const key = requireKey()
  const r = await fetch(`${BASE}/${modelSlug}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(120_000),
  })
  const json = (await r.json().catch(() => ({}))) as Record<string, unknown>
  const d = ((json.data ?? json) as Record<string, unknown>) ?? {}
  const jobId = d.id
  if (!r.ok || typeof jobId !== 'string' || !jobId) {
    throw new Error(`WaveSpeed ${r.status}: ${extractError(json, r.status)}`)
  }
  return { jobId }
}

/** Submit a MAGI-2 Reference-to-Video task and return its prediction id. */
export async function submitMagi2(o: {
  prompt: string
  imageAbsPaths: string[]
  audioAbsPaths?: string[]
  duration: number
  aspect: string
  audio: boolean
}): Promise<{ jobId: string }> {
  const [images, audios] = await Promise.all([
    Promise.all(o.imageAbsPaths.map((p) => uploadMedia(p))),
    Promise.all((o.audioAbsPaths ?? []).map((p) => uploadMedia(p))),
  ])
  const body: Record<string, unknown> = {
    prompt: o.prompt,
    duration: o.duration,
    aspect_ratio: o.aspect,
    generate_audio: o.audio,
  }
  if (images.length) body.images = images
  if (audios.length) body.audios = audios
  return submitPrediction('sand-ai/magi-2/reference-to-video', body)
}

/** Submit a MAGI-2 Image-to-Video (first frame + optional last frame) task and return its prediction id. */
export async function submitMagi2I2V(o: {
  prompt: string
  firstImageAbsPath: string
  lastImageAbsPath?: string
  duration: number
  aspect: string
  audio: boolean
}): Promise<{ jobId: string }> {
  const [image, lastImage] = await Promise.all([
    uploadMedia(o.firstImageAbsPath),
    o.lastImageAbsPath ? uploadMedia(o.lastImageAbsPath) : Promise.resolve(undefined),
  ])
  const body: Record<string, unknown> = {
    image,
    ...(lastImage ? { last_image: lastImage } : {}),
    prompt: o.prompt,
    duration: o.duration,
    aspect_ratio: o.aspect,
    generate_audio: o.audio,
  }
  return submitPrediction('sand-ai/magi-2/image-to-video', body)
}

/** Submit a HappyWan Reference-to-Video task (`alibaba/happywan/reference-to-video`) and return its prediction id. */
export async function submitHappyWan(o: {
  prompt: string
  imageAbsPaths: string[]
  audioAbsPaths?: string[]
  resolution: string
  duration: number
  aspect: string
  audio: boolean
}): Promise<{ jobId: string }> {
  const [reference_images, reference_audios] = await Promise.all([
    Promise.all(o.imageAbsPaths.map((p) => uploadMedia(p))),
    Promise.all((o.audioAbsPaths ?? []).map((p) => uploadMedia(p))),
  ])
  const body: Record<string, unknown> = {
    prompt: o.prompt,
    resolution: o.resolution,
    duration: o.duration,
    aspect_ratio: o.aspect,
    generate_audio: o.audio,
  }
  if (reference_images.length) body.reference_images = reference_images
  if (reference_audios.length) body.reference_audios = reference_audios
  return submitPrediction('alibaba/happywan/reference-to-video', body)
}

/** Submit a HappyWan Image-to-Video task (`alibaba/happywan/image-to-video`) and return its prediction id. */
export async function submitHappyWanI2V(o: {
  prompt: string
  firstImageAbsPath: string
  lastImageAbsPath?: string
  resolution: string
  duration: number
  aspect: string
  audio: boolean
}): Promise<{ jobId: string }> {
  const [image, lastImage] = await Promise.all([
    uploadMedia(o.firstImageAbsPath),
    o.lastImageAbsPath ? uploadMedia(o.lastImageAbsPath) : Promise.resolve(undefined),
  ])
  const body: Record<string, unknown> = {
    image,
    ...(lastImage ? { last_image: lastImage } : {}),
    prompt: o.prompt,
    resolution: o.resolution,
    duration: o.duration,
    aspect_ratio: o.aspect,
    generate_audio: o.audio,
  }
  return submitPrediction('alibaba/happywan/image-to-video', body)
}

const TRANSIENT_STATUSES = new Set([429, 500, 502, 503, 504])
const TERMINAL_ERRORS = new Set(['failed', 'cancelled', 'timeout', 'deleted'])

/** Poll a WaveSpeed prediction until completed, then download the resulting media bytes. */
export async function pollPrediction(
  jobId: string,
  onStatus?: (status: string) => void,
  pollMs = 6000,
): Promise<{ bytes: Buffer; cost: number | null; ext: string }> {
  const key = requireKey()
  const started = Date.now()
  for (;;) {
    await new Promise((res) => setTimeout(res, pollMs))
    const r = await fetch(`${BASE}/predictions/${jobId}/result`, {
      headers: { Authorization: `Bearer ${key}` },
      signal: AbortSignal.timeout(30_000),
    }).catch(() => null)
    if (!r || TRANSIENT_STATUSES.has(r.status)) {
      if (Date.now() - started > 45 * 60_000) throw new Error('รอเกิน 45 นาที — ตรวจที่ WaveSpeed')
      continue
    }
    if (r.status === 404) throw new Error('WaveSpeed ไม่พบงานนี้แล้ว')
    const json = (await r.json().catch(() => ({}))) as Record<string, unknown>
    const d = ((json.data ?? json) as Record<string, unknown>) ?? {}
    const status = typeof d.status === 'string' ? d.status : ''
    if (status) onStatus?.(status)

    if (status === 'completed') {
      const outputs = Array.isArray(d.outputs) ? (d.outputs as string[]) : []
      const url = outputs[0]
      if (!url) throw new Error('WaveSpeed ไม่ได้ส่งลิงก์ไฟล์กลับมา')
      let v = await fetch(url, { signal: AbortSignal.timeout(300_000) })
      if (v.status === 401 || v.status === 403) {
        v = await fetch(url, { headers: { Authorization: `Bearer ${key}` }, signal: AbortSignal.timeout(300_000) })
      }
      if (!v.ok) throw new Error(`โหลดไฟล์จาก WaveSpeed ไม่สำเร็จ (${v.status})`)
      const cost = typeof d.cost === 'number' ? d.cost : null
      let ext = ''
      try {
        ext = extname(new URL(url).pathname).toLowerCase()
      } catch { /* ignore */ }
      if (!ext) ext = '.mp3'
      return { bytes: Buffer.from(await v.arrayBuffer()), cost, ext }
    }
    if (TERMINAL_ERRORS.has(status)) {
      const msg = extractError(d, r.status)
      throw new Error(`งาน ${status}${msg && msg !== `HTTP ${r.status}` ? `: ${msg}` : ''}`)
    }
    if (Date.now() - started > 45 * 60_000) throw new Error('รอเกิน 45 นาที — ตรวจที่ WaveSpeed')
  }
}
