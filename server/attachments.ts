// Files the user drops into the chat: images (shown to the model) and documents (their text is given to the model).
// Saved under data/series/<sid>/chat/ so they live and die with the series. Images go to the model as a 1280px WebP.
// Documents: plain text formats as they are, PDF through pdftotext, Word .docx through its document.xml.
import { mkdirSync, writeFileSync, readFileSync, existsSync, statSync } from 'node:fs'
import { join, relative, resolve, extname } from 'node:path'
import { randomUUID } from 'node:crypto'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as D from './db.ts'
import { thumb } from './thumbs.ts'

const run = promisify(execFile)

export interface Attachment {
  /** path under data/, also the id the client sends back */
  path: string
  name: string
  kind: 'image' | 'text' | 'audio'
  size: number
}

const IMAGE = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif'])
const TEXT = new Set(['.txt', '.md', '.markdown', '.csv', '.tsv', '.json', '.srt', '.vtt', '.fountain', '.html', '.htm', '.xml', '.yaml', '.yml'])
const DOC = new Set(['.pdf', '.docx'])
export const AUDIO_EXT = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac'])
export const ACCEPT = [...IMAGE, ...TEXT, ...DOC, ...AUDIO_EXT].join(',')
export const MAX_FILE = 20 * 1024 * 1024
export const MAX_FILES = 8
const MAX_TEXT = 60_000 // characters of one document given to the model

export function save(seriesId: string, name: string, bytes: Buffer): Attachment {
  const ext = extname(name).toLowerCase()
  const kind = IMAGE.has(ext) ? 'image' : TEXT.has(ext) || DOC.has(ext) ? 'text' : AUDIO_EXT.has(ext) ? 'audio' : null
  if (!kind) throw new Error(`ไฟล์ ${name} ไม่รองรับ — ใช้ภาพ (png, jpg, webp), เสียง (mp3, wav, m4a, ogg, flac, aac) หรือเอกสาร (txt, md, csv, json, srt, pdf, docx)`)
  if (bytes.length > MAX_FILE) throw new Error(`ไฟล์ ${name} ใหญ่เกิน 20 MB`)
  const dir = join(D.DATA_DIR, 'series', seriesId, 'chat')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}${ext}`)
  writeFileSync(file, bytes)
  return { path: relative(D.DATA_DIR, file), name, kind, size: bytes.length }
}

/** Only files of this series' chat folder can be referenced. */
export function check(seriesId: string, path: string): string {
  const root = resolve(D.DATA_DIR, 'series', seriesId, 'chat')
  const abs = resolve(D.DATA_DIR, path)
  if (!abs.startsWith(root + '/') || !existsSync(abs)) throw new Error('ไม่พบไฟล์แนบ')
  return abs
}

export const isImage = (path: string) => IMAGE.has(extname(path).toLowerCase())
export const isAudio = (path: string) => AUDIO_EXT.has(extname(path).toLowerCase())

/** Probe duration/codec/sampleRate of an audio file via ffprobe, with safe fallback. */
export async function audioMeta(abs: string): Promise<{ duration: number | null; codec: string | null; sampleRate: number | null; size: number }> {
  const size = existsSync(abs) ? statSync(abs).size : 0
  try {
    const { stdout } = await run('ffprobe', [
      '-v', 'error', '-show_entries', 'format=duration:stream=codec_name,sample_rate', '-of', 'json', abs,
    ], { timeout: 10_000 })
    const j = JSON.parse(stdout) as { format?: { duration?: string }; streams?: { codec_name?: string; sample_rate?: string }[] }
    const dur = Number(j.format?.duration)
    const st = j.streams?.[0]
    const sr = Number(st?.sample_rate)
    return {
      duration: Number.isFinite(dur) ? Math.round(dur * 10) / 10 : null,
      codec: st?.codec_name ?? null,
      sampleRate: Number.isFinite(sr) ? sr : null,
      size,
    }
  } catch {
    return { duration: null, codec: null, sampleRate: null, size }
  }
}

/** The text of a document, cut to a size the model can take. */
export async function documentText(abs: string): Promise<string> {
  const ext = extname(abs).toLowerCase()
  let text: string
  if (ext === '.pdf') text = (await run('pdftotext', ['-layout', '-enc', 'UTF-8', abs, '-'], { maxBuffer: 50 * 1024 * 1024 })).stdout
  else if (ext === '.docx') {
    const xml = (await run('unzip', ['-p', abs, 'word/document.xml'], { maxBuffer: 50 * 1024 * 1024 })).stdout
    text = xml
      .replace(/<\/w:p>/g, '\n')
      .replace(/<w:tab\/>/g, '\t')
      .replace(/<w:br\/>/g, '\n')
      .replace(/<[^>]+>/g, '')
      .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, '&')
  } else text = readFileSync(abs, 'utf8')
  text = text.replace(/\r/g, '').trim()
  return text.length > MAX_TEXT ? `${text.slice(0, MAX_TEXT)}\n…(ตัดเหลือ ${MAX_TEXT} ตัวอักษรแรก จากทั้งหมด ${text.length})` : text
}

/** An app image (under data/) as a model-ready WebP, base64. */
export async function imageData(rel: string): Promise<{ data: string; mimeType: string } | null> {
  const t = await thumb(1280, rel)
  return t ? { data: t.body.toString('base64'), mimeType: 'image/webp' } : null
}
