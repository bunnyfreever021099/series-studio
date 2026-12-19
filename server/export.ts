// Join an episode's chosen takes (one per scene, in scene order) into one MP4 with ffmpeg.
// Clips can differ (720p / 1080p, with or without sound): each is scaled into the largest clip's frame (letterboxed,
// never stretched), set to 24 fps, tagged BT.709, and silent clips get silence. Straight cuts only: no fades, no effects.
// Files go to data/series/<sid>/exports/. One export per episode at a time.
import { spawn, execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { mkdirSync, readdirSync, statSync, existsSync, rmSync, renameSync } from 'node:fs'
import { join, relative, resolve } from 'node:path'
import * as D from './db.ts'
import { mainAudio } from '../shared/mainImage.ts'
import type { ImageRef } from '../shared/types.ts'

const run = promisify(execFile)

export interface ExportJob {
  episodeId: string
  status: 'running' | 'done' | 'error'
  /** 0..1 */
  progress: number
  file: string | null
  masterAudioName?: string | null
  skipped: string[]
  error: string | null
  startedAt: string
}
const jobs = new Map<string, ExportJob>()

/** The clip each scene contributes: its chosen take (or the newest one), else nothing. */
export function episodeClips(episodeId: string) {
  return D.listScenes(episodeId).map((sc, i) => {
    const takes = (sc.data.takes as ImageRef[] | undefined) ?? []
    const pick = sc.data.activeTake as string | undefined
    const path = pick && takes.some((t) => t.path === pick) ? pick : takes.at(-1)?.path ?? null
    return { sceneId: sc.id, n: i + 1, title: sc.title, path, chosen: !!pick && path === pick }
  })
}

interface Probe { w: number; h: number; audio: boolean; dur: number }
async function probe(abs: string): Promise<Probe> {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'stream=codec_type,width,height', '-show_entries', 'format=duration', '-of', 'json', abs])
  const j = JSON.parse(stdout) as { streams: { codec_type: string; width?: number; height?: number }[]; format: { duration?: string } }
  const v = j.streams.find((s) => s.codec_type === 'video')
  if (!v?.width || !v.height) throw new Error('ไม่ใช่ไฟล์วิดีโอ')
  return { w: v.width, h: v.height, audio: j.streams.some((s) => s.codec_type === 'audio'), dur: Number(j.format.duration) || 0 }
}

export const getJob = (episodeId: string) => jobs.get(episodeId) ?? null

export function listExports(episodeId: string) {
  const ep = D.getEpisode(episodeId)
  if (!ep) return []
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'exports')
  if (!existsSync(dir)) return []
  const prefix = `EP${String(ep.number).padStart(2, '0')}_`
  return readdirSync(dir)
    .filter((f) => f.startsWith(prefix) && f.endsWith('.mp4') && !f.includes('.part'))
    .map((f) => {
      const st = statSync(join(dir, f))
      return { path: relative(D.DATA_DIR, join(dir, f)), name: f, size: st.size, createdAt: st.mtime.toISOString() }
    })
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
}

export function deleteExport(episodeId: string, path: string) {
  if (!listExports(episodeId).some((e) => e.path === path)) throw new Error('ไม่พบไฟล์นี้')
  rmSync(resolve(D.DATA_DIR, path))
  return listExports(episodeId)
}

export function startExport(episodeId: string, opts?: { masterAudioId?: string | null }): ExportJob {
  const ep = D.getEpisode(episodeId)
  if (!ep) throw new Error('ไม่พบตอน')
  if (jobs.get(episodeId)?.status === 'running') throw new Error('กำลัง export ตอนนี้อยู่')
  const clips = episodeClips(episodeId)
  const use = clips.filter((c) => c.path && existsSync(resolve(D.DATA_DIR, c.path)))
  if (!use.length) throw new Error('ยังไม่มีซีนไหนมีวิดีโอ')

  let masterAudioAbs: string | null = null
  let masterAudioName: string | null = null
  const maId = typeof opts?.masterAudioId === 'string' && opts.masterAudioId.trim() ? opts.masterAudioId.trim() : null
  if (maId) {
    const au = D.getAsset(maId)
    if (!au || au.seriesId !== ep.seriesId || au.kind !== 'audios') throw new Error('ไม่พบไฟล์เสียงที่เลือกสำหรับ export')
    const file = mainAudio(au)
    if (!file?.path) throw new Error(`"${au.name}" ยังไม่มีไฟล์เสียง`)
    const abs = resolve(D.DATA_DIR, file.path)
    const root = resolve(D.DATA_DIR, 'series', ep.seriesId)
    if (!abs.startsWith(root) || !existsSync(abs)) throw new Error(`ไม่พบไฟล์เสียง "${au.name}" บนดิสก์`)
    masterAudioAbs = abs
    masterAudioName = au.name
  }

  const job: ExportJob = {
    episodeId, status: 'running', progress: 0, file: null, masterAudioName, error: null, startedAt: new Date().toISOString(),
    skipped: clips.filter((c) => !use.includes(c)).map((c) => `ซีน ${c.n} ${c.title}`),
  }
  jobs.set(episodeId, job)
  void build(ep.seriesId, ep.number, use.map((c) => resolve(D.DATA_DIR, c.path!)), job, masterAudioAbs).catch((e: Error) => {
    job.status = 'error'
    job.error = e.message
  })
  return job
}

async function build(seriesId: string, epNumber: number, files: string[], job: ExportJob, masterAudioAbs?: string | null) {
  const info = await Promise.all(files.map(probe))
  // the frame of the largest clip; every clip fits inside it (even sizes for H.264)
  const big = info.reduce((a, b) => (b.w * b.h > a.w * a.h ? b : a))
  const W = big.w - (big.w % 2)
  const H = big.h - (big.h % 2)
  const total = info.reduce((s, p) => s + p.dur, 0)

  const args: string[] = ['-hide_banner', '-y', '-nostats', '-progress', 'pipe:1']
  files.forEach((f) => args.push('-i', f))
  const parts: string[] = []
  const tags = 'setparams=color_primaries=bt709:color_trc=bt709:colorspace=bt709'

  if (masterAudioAbs) {
    args.push('-i', masterAudioAbs)
    const maIdx = files.length
    info.forEach((_, i) => {
      parts.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=24,format=yuv420p,${tags}[v${i}]`)
    })
    parts.push(`${info.map((_, i) => `[v${i}]`).join('')}concat=n=${info.length}:v=1:a=0[v]`)
    parts.push(`[${maIdx}:a]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${total.toFixed(3)},asetpts=N/SR/TB[a]`)
  } else {
    // silence for clips without sound, as extra inputs
    const silentIdx: Record<number, number> = {}
    info.forEach((p, i) => {
      if (!p.audio) {
        silentIdx[i] = files.length + Object.keys(silentIdx).length
        args.push('-f', 'lavfi', '-t', String(p.dur), '-i', 'anullsrc=r=48000:cl=stereo')
      }
    })
    info.forEach((p, i) => {
      parts.push(`[${i}:v]scale=${W}:${H}:force_original_aspect_ratio=decrease,pad=${W}:${H}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,fps=24,format=yuv420p,${tags}[v${i}]`)
      const a = p.audio ? `${i}:a` : `${silentIdx[i]}:a`
      // same length as the picture so sound never drifts across cuts
      parts.push(`[${a}]aresample=48000,aformat=channel_layouts=stereo,apad,atrim=0:${p.dur.toFixed(3)},asetpts=N/SR/TB[a${i}]`)
    })
    parts.push(`${info.map((_, i) => `[v${i}][a${i}]`).join('')}concat=n=${info.length}:v=1:a=1[v][a]`)
  }

  const dir = join(D.DATA_DIR, 'series', seriesId, 'exports')
  mkdirSync(dir, { recursive: true })
  const stamp = new Date().toISOString().replace(/[:T]/g, '-').slice(0, 19)
  const out = join(dir, `EP${String(epNumber).padStart(2, '0')}_${stamp}.mp4`)
  const part = `${out}.part.mp4`
  args.push(
    '-filter_complex', parts.join(';'), '-map', '[v]', '-map', '[a]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', '18', '-pix_fmt', 'yuv420p',
    '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709',
    '-c:a', 'aac', '-b:a', masterAudioAbs ? '256k' : '192k', '-movflags', '+faststart', part,
  )

  await new Promise<void>((ok, fail) => {
    const p = spawn('ffmpeg', args, { stdio: ['ignore', 'pipe', 'pipe'] })
    let err = ''
    p.stdout.on('data', (b: Buffer) => {
      const m = /out_time_us=(\d+)/.exec(b.toString().split('\n').reverse().join('\n'))
      if (m && total) job.progress = Math.min(0.99, Number(m[1]) / 1e6 / total)
    })
    p.stderr.on('data', (b: Buffer) => { err = (err + b.toString()).slice(-2000) })
    p.on('error', fail)
    p.on('close', (code) => (code === 0 ? ok() : fail(new Error(`ffmpeg ล้มเหลว: ${err.split('\n').filter(Boolean).slice(-2).join(' ')}`))))
  }).catch((e) => {
    rmSync(part, { force: true })
    throw e
  })
  renameSync(part, out)
  job.status = 'done'
  job.progress = 1
  job.file = relative(D.DATA_DIR, out)
}
