// Remove the caption strips under each row of storyboard panels before the sheet goes to a video model.
// Storyboards for Seedance and Gemini are drawn with a text strip under every panel (like their makers' examples);
// video models copy visible text, so the video gets a copy of the sheet without those strips.
//
// How: read the sheet as grayscale, find the panel border lines (rows that are mostly dark with a long unbroken dark
// run), split the height into bands between them, and drop the short bands that carry ink right under a tall
// picture band — those are the caption strips. The kept bands are stacked again with ffmpeg.
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'

const run = promisify(execFile)

async function size(abs: string) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-select_streams', 'v:0', '-show_entries', 'stream=width,height', '-of', 'csv=p=0', abs])
  const [w, h] = stdout.trim().split(',').map(Number)
  if (!w || !h) throw new Error('อ่านขนาดภาพ storyboard ไม่ได้')
  return { w, h }
}

async function gray(abs: string, w: number, h: number) {
  const { stdout } = await run('ffmpeg', ['-v', 'error', '-i', abs, '-frames:v', '1', '-f', 'rawvideo', '-pix_fmt', 'gray', '-'], {
    encoding: 'buffer',
    maxBuffer: w * h + 1024,
  })
  return stdout as unknown as Buffer
}

export interface Band { y0: number; y1: number; kind: 'line' | 'picture' | 'caption' | 'blank' }

/** Bands of the sheet from top to bottom (exported for tests). */
export function findBands(px: Buffer, w: number, h: number, rows?: number): Band[] {
  const DARK = 120
  const isLine: boolean[] = []
  const ink: number[] = []
  for (let y = 0; y < h; y++) {
    let dark = 0
    let run = 0
    let longest = 0
    for (let x = 0; x < w; x++) {
      if (px[y * w + x] < DARK) {
        dark++
        run++
        if (run > longest) longest = run
      } else run = 0
    }
    ink.push(dark / w)
    isLine.push(dark / w >= 0.45 && longest >= w * 0.12)
  }
  // group line rows (allow 2-px breaks inside a thick border)
  const bands: Band[] = []
  let y = 0
  while (y < h) {
    if (isLine[y]) {
      let e = y
      while (e + 1 < h && (isLine[e + 1] || (e + 3 < h && isLine[e + 3] && (isLine[e + 2] || isLine[e + 1])))) e++
      bands.push({ y0: y, y1: e + 1, kind: 'line' })
      y = e + 1
    } else {
      let e = y
      while (e + 1 < h && !isLine[e + 1]) e++
      bands.push({ y0: y, y1: e + 1, kind: 'blank' })
      y = e + 1
    }
  }
  const spaces = bands.filter((b) => b.kind !== 'line')
  const tallest = Math.max(...spaces.map((b) => b.y1 - b.y0))
  const inkOf = (b: Band) => {
    let s = 0
    for (let r = b.y0; r < b.y1; r++) s += ink[r]
    return s / Math.max(1, b.y1 - b.y0)
  }
  // pictures: the `rows` tallest bands when the grid's row count is known, else every band at least half the tallest
  if (rows) {
    const top = [...spaces].sort((a, b) => b.y1 - b.y0 - (a.y1 - a.y0)).slice(0, rows)
    for (const b of spaces) b.kind = top.includes(b) ? 'picture' : 'blank'
  } else for (const b of spaces) b.kind = b.y1 - b.y0 >= tallest * 0.5 ? 'picture' : 'blank'
  // an inked band right under a picture (only border lines between them), shorter than it, is a caption strip
  // (Seedance-style strips sit inside the panel box; Gemini-style captions sit under it, before the next row)
  let last: Band | null = null
  for (const b of bands) {
    if (b.kind === 'line') continue
    if (b.kind === 'picture') { last = b; continue }
    const limit = rows ? (last ? (last.y1 - last.y0) * 0.75 : 0) : tallest * 0.3
    if (last && b.y1 - b.y0 <= limit && inkOf(b) > 0.004) b.kind = 'caption'
    last = null
  }
  return bands
}

/**
 * Write a copy of the storyboard without its caption strips. Returns how many strips were removed, or null when the
 * sheet has no strips that can be found (the caller then keeps the original and warns).
 */
export async function stripCaptions(absIn: string, absOut: string, expectedRows?: number): Promise<number | null> {
  const { w, h } = await size(absIn)
  const bands = findBands(await gray(absIn, w, h), w, h, expectedRows)
  const captions = bands.filter((b) => b.kind === 'caption').length
  if (!captions || (expectedRows && captions !== expectedRows)) return null
  // kept parts, merged
  const keep: [number, number][] = []
  for (const b of bands) {
    if (b.kind === 'caption') continue
    const last = keep[keep.length - 1]
    if (last && last[1] === b.y0) last[1] = b.y1
    else keep.push([b.y0, b.y1])
  }
  const parts = keep.map(([a, b], i) => `[0:v]crop=${w}:${b - a}:0:${a}[p${i}]`)
  const filter = keep.length === 1 ? `${parts[0]};[p0]null[out]` : `${parts.join(';')};${keep.map((_, i) => `[p${i}]`).join('')}vstack=inputs=${keep.length}[out]`
  await run('ffmpeg', ['-y', '-v', 'error', '-i', absIn, '-filter_complex', filter, '-map', '[out]', '-frames:v', '1', absOut])
  return captions
}
