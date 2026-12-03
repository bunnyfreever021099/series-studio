// Audio generation through WaveSpeed AI (TTS, Voice Clone, SFX, and BGM).
// Every run creates a "generation" row, estimates cost first, and saves the resulting file into asset.data.audioFiles.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as D from './db.ts'
import * as WS from './wavespeed.ts'
import * as ATT from './attachments.ts'
import { secrets } from './secrets.ts'
import { getSettings } from './settings.ts'
import { finish, getGeneration, type Generation } from './images.ts'
import { audioFiles, mainAudio } from '../shared/mainImage.ts'
import type { AudioRef } from '../shared/types.ts'

const runExec = promisify(execFile)

export type AudioGenMode = 'tts' | 'sfx' | 'bgm'

export interface AudioModelInfo {
  id: string
  label: string
  mode: AudioGenMode
  priceNote: string
  needsRefAudio?: boolean
  voices?: string[]
  emotions?: string[]
}

export const AUDIO_MODELS: AudioModelInfo[] = [
  {
    id: 'wavespeed-ai/omnivoice/text-to-speech',
    label: 'OmniVoice TTS (ประหยัด · หลายภาษา)',
    mode: 'tts',
    priceNote: 'ขั้นต่ำ $0.005 (≤100 ตัวอักษร) · ~$0.05 / 1,000 ตัวอักษร',
  },
  {
    id: 'wavespeed-ai/omnivoice/voice-clone',
    label: 'OmniVoice Voice Clone (โคลนจากไฟล์เสียงหลัก)',
    mode: 'tts',
    needsRefAudio: true,
    priceNote: 'ขั้นต่ำ $0.005 (≤100 ตัวอักษร) · ~$0.05 / 1,000 ตัวอักษร · ใช้ไฟล์เสียงหลักของรายการนี้เป็นต้นแบบ',
  },
  {
    id: 'minimax/speech-2.6-hd',
    label: 'MiniMax Speech 2.6 HD (ปรับอารมณ์ได้)',
    mode: 'tts',
    priceNote: '~$0.10 / 1,000 ตัวอักษร',
    voices: [
      'Friendly_Person', 'Wise_Woman', 'Inspirational_girl', 'Deep_Voice_Man',
      'Calm_Woman', 'Casual_Guy', 'Lively_Girl', 'Patient_Man',
      'Young_Knight', 'Determined_Man', 'Lovely_Girl', 'Decent_Boy',
      'Imposing_Manner', 'Elegant_Man', 'Abbess', 'Sweet_Girl_2', 'Exuberant_Girl',
    ],
    emotions: ['neutral', 'happy', 'sad', 'angry', 'fearful', 'disgusted', 'surprised'],
  },
  {
    id: 'elevenlabs/eleven-v3',
    label: 'ElevenLabs Eleven V3 (เสียงสมจริง)',
    mode: 'tts',
    priceNote: '~$0.20 / 1,000 ตัวอักษร',
    voices: ['Alicia', 'Darian', 'Eldrin'],
  },
  {
    id: 'elevenlabs/sound-effects-v3',
    label: 'ElevenLabs Sound Effects V3 (SFX / Ambient)',
    mode: 'sfx',
    priceNote: '~$0.002 / วินาที (0.5–30 วินาที)',
  },
  {
    id: 'wavespeed-ai/ace-step',
    label: 'ACE-Step (เพลงประกอบ BGM)',
    mode: 'bgm',
    priceNote: '$0.0002 / วินาที (5–240 วินาที)',
  },
]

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
  mode: AudioGenMode
  summaryText: string
  estimate: { usd: number; basis: string }
  mock: boolean
  hasKey: boolean
  problems: string[]
  refAudioPath?: string | null
}

export function planAudio(assetId: string, input: AudioGenInput): AudioPlan {
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'audios') throw new Error('ไม่พบข้อมูลเสียง')
  const info = AUDIO_MODELS.find((m) => m.id === input.model)
  if (!info) throw new Error('โมเดลเสียงไม่รองรับ')

  const s = getSettings()
  const problems: string[] = []
  const hasKey = !!secrets.getWavespeedKey()
  if (!hasKey && !s.mockGeneration) problems.push('ยังไม่ได้ใส่ WaveSpeed API key (หน้าตั้งค่า)')

  let summaryText = ''
  let usd = 0
  let refAudioPath: string | null = null

  if (info.mode === 'tts') {
    const text = String(input.text ?? '').trim()
    if (!text) problems.push('ยังไม่ได้ใส่ข้อความบทพูด (Text)')
    if (text.length > 5000) problems.push('ข้อความยาวเกิน 5,000 ตัวอักษร')
    summaryText = text
    const chars = text.length
    if (info.id.startsWith('wavespeed-ai/omnivoice/')) {
      usd = Math.max(0.005, (chars / 1000) * 0.05)
    } else if (info.id === 'minimax/speech-2.6-hd') {
      usd = Math.max(0.001, (chars / 1000) * 0.1)
    } else {
      usd = Math.max(0.001, (chars / 1000) * 0.2)
    }
    if (info.needsRefAudio) {
      const m = mainAudio(a)
      if (!m) {
        problems.push('ยังไม่มีไฟล์เสียงหลักให้โคลน — อัปโหลดไฟล์เสียงต้นแบบก่อน')
      } else {
        const abs = resolve(D.DATA_DIR, m.path)
        if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) {
          problems.push('ไม่พบไฟล์เสียงต้นแบบบนเครื่อง')
        } else {
          refAudioPath = m.path
        }
      }
    }
  } else if (info.mode === 'sfx') {
    const prompt = String(input.prompt ?? '').trim()
    if (!prompt) problems.push('ยังไม่ได้ใส่คำบรรยายเสียง (Prompt)')
    const dur = Number(input.duration ?? 5)
    if (!Number.isFinite(dur) || dur < 0.5 || dur > 30) problems.push('ความยาว SFX ต้องอยู่ระหว่าง 0.5–30 วินาที')
    summaryText = prompt
    usd = Math.max(0.001, (Number.isFinite(dur) ? dur : 5) * 0.002)
  } else {
    const tags = String(input.tags ?? '').trim()
    if (!tags) problems.push('ยังไม่ได้ใส่แท็กแนวเพลง / อารมณ์ (Tags)')
    const dur = Number(input.duration ?? 30)
    if (!Number.isFinite(dur) || dur < 5 || dur > 240) problems.push('ความยาว BGM ต้องอยู่ระหว่าง 5–240 วินาที')
    summaryText = tags
    usd = Math.max(0.001, (Number.isFinite(dur) ? dur : 30) * 0.0002)
  }

  return {
    assetId: a.id,
    seriesId: a.seriesId,
    title: `สร้างเสียง · ${a.name}`,
    model: info.id,
    modelLabel: info.label,
    mode: info.mode,
    summaryText,
    estimate: { usd, basis: info.priceNote },
    mock: s.mockGeneration,
    hasKey,
    problems,
    refAudioPath,
  }
}

export function startAudio(assetId: string, input: AudioGenInput): Generation {
  const plan = planAudio(assetId, input)
  if (plan.problems.length) throw new Error(plan.problems.join(' · '))

  const id = randomUUID()
  const params = { mode: plan.mode, input }
  D.db.prepare(
    `INSERT INTO generations (id,series_id,target_kind,target_id,purpose,media,model,params,prompt,refs,mock,status,estimate,created_at)
     VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
  ).run(
    id, plan.seriesId, 'asset', assetId, 'audio', 'audio', plan.model, JSON.stringify(params), plan.summaryText,
    JSON.stringify(plan.refAudioPath ? [plan.refAudioPath] : []), plan.mock ? 1 : 0, 'running', plan.estimate.usd, new Date().toISOString(),
  )
  void runAudio(id, plan, input).catch((e: Error) => finish(id, { status: 'error', error: e.message }))
  return getGeneration(id)!
}

async function runAudio(id: string, plan: AudioPlan, input: AudioGenInput) {
  let bytes: Buffer
  let ext = '.mp3'
  let cost: number | null = plan.estimate.usd

  if (plan.mock) {
    await new Promise((r) => setTimeout(r, 1200))
    const tmp = join(D.DATA_DIR, `mock_audio_${id}.mp3`)
    try {
      await runExec('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2', '-c:a', 'libmp3lame', '-q:a', '4', tmp])
      bytes = readFileSync(tmp)
      rmSync(tmp, { force: true })
    } catch {
      const tmpWav = join(D.DATA_DIR, `mock_audio_${id}.wav`)
      await runExec('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=520:duration=2', tmpWav])
      bytes = readFileSync(tmpWav)
      rmSync(tmpWav, { force: true })
      ext = '.wav'
    }
    cost = 0
  } else {
    const body = await buildPayload(plan, input)
    const { jobId } = await WS.submitPrediction(plan.model, body)
    const res = await WS.pollPrediction(jobId, undefined, 2500)
    bytes = res.bytes
    ext = res.ext || '.mp3'
    cost = res.cost ?? plan.estimate.usd
  }

  const a = D.getAsset(plan.assetId)
  if (!a) throw new Error('ข้อมูลเสียงถูกลบระหว่างสร้าง')
  const dir = join(D.DATA_DIR, 'series', plan.seriesId, 'audios', a.id)
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `gen_${Date.now()}_${randomUUID().slice(0, 8)}${plan.mock ? '_mock' : ''}${ext}`)
  writeFileSync(file, bytes)
  const meta = await ATT.audioMeta(file)
  const rel = relative(D.DATA_DIR, file)
  const nextList: AudioRef[] = [
    ...audioFiles(a),
    {
      path: rel,
      name: `${plan.mode.toUpperCase()} · ${plan.modelLabel.split(' ')[0]} (${audioFiles(a).length + 1})`,
      addedAt: new Date().toISOString(),
      duration: meta.duration,
      size: meta.size,
    },
  ]
  D.updateAsset(a.id, { data: { audioFiles: nextList, activeAudio: rel } })
  finish(id, { status: 'done', cost, output: rel })
}

async function buildPayload(plan: AudioPlan, input: AudioGenInput): Promise<Record<string, unknown>> {
  switch (plan.model) {
    case 'wavespeed-ai/omnivoice/text-to-speech':
      return {
        text: String(input.text ?? '').trim(),
        ...(input.voiceDescription?.trim() ? { voice_description: input.voiceDescription.trim() } : {}),
        ...(input.speed != null ? { speed: Number(input.speed) } : {}),
      }
    case 'wavespeed-ai/omnivoice/voice-clone': {
      const abs = resolve(D.DATA_DIR, plan.refAudioPath!)
      const audioUrl = await WS.uploadMedia(abs)
      return {
        text: String(input.text ?? '').trim(),
        audio: audioUrl,
        ...(input.referenceText?.trim() ? { reference_text: input.referenceText.trim() } : {}),
        ...(input.speed != null ? { speed: Number(input.speed) } : {}),
      }
    }
    case 'minimax/speech-2.6-hd':
      return {
        text: String(input.text ?? '').trim(),
        voice_id: input.voiceId?.trim() || 'Friendly_Person',
        ...(input.emotion?.trim() ? { emotion: input.emotion.trim() } : {}),
        ...(input.speed != null ? { speed: Number(input.speed) } : {}),
        ...(input.pitch != null ? { pitch: Number(input.pitch) } : {}),
        format: 'mp3',
      }
    case 'elevenlabs/eleven-v3':
      return {
        text: String(input.text ?? '').trim(),
        voice_id: input.voiceId?.trim() || 'Alicia',
        ...(input.stability != null ? { stability: Number(input.stability) } : {}),
      }
    case 'elevenlabs/sound-effects-v3':
      return {
        prompt: String(input.prompt ?? '').trim(),
        duration: Number(input.duration ?? 5),
        loop: !!input.loop,
        ...(input.promptInfluence != null ? { prompt_influence: Number(input.promptInfluence) } : {}),
      }
    case 'wavespeed-ai/ace-step':
      return {
        tags: String(input.tags ?? '').trim(),
        ...(input.lyrics?.trim() ? { lyrics: input.lyrics.trim() } : {}),
        duration: Math.round(Number(input.duration ?? 30)),
      }
    default:
      throw new Error('โมเดลเสียงไม่รองรับ')
  }
}
