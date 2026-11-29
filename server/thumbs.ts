// Small cached WebP thumbnails for grids and cards (full images stay at /files for viewers).
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { existsSync, mkdirSync, statSync, readFileSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'
import { DATA_DIR } from './db.ts'

const run = promisify(execFile)
export const THUMB_WIDTHS = [160, 320, 640, 1280] as const
const CACHE = join(DATA_DIR, '.thumbs')
const pending = new Map<string, Promise<void>>()

/** Returns the cached thumbnail (building it when missing or older than the source), or null for a bad path. */
export async function thumb(width: number, rel: string): Promise<{ body: Buffer; mtime: Date } | null> {
  if (!(THUMB_WIDTHS as readonly number[]).includes(width)) return null
  const root = resolve(DATA_DIR)
  const src = resolve(root, rel)
  if (!src.startsWith(root + sep) || src.startsWith(resolve(CACHE) + sep) || !existsSync(src)) return null
  const out = join(CACHE, String(width), `${src.slice(root.length + 1)}.webp`)
  const fresh = existsSync(out) && statSync(out).mtimeMs >= statSync(src).mtimeMs
  if (!fresh) {
    let job = pending.get(out)
    if (!job) {
      mkdirSync(dirname(out), { recursive: true })
      job = run('ffmpeg', ['-v', 'error', '-y', '-i', src, '-vf', `scale='min(${width},iw)':-2`, '-frames:v', '1', '-c:v', 'libwebp', '-quality', '80', out])
        .then(() => undefined)
        .finally(() => pending.delete(out))
      pending.set(out, job)
    }
    await job
  }
  return { body: readFileSync(out), mtime: statSync(out).mtime }
}
