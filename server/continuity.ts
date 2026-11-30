// Continue a scene from the previous one: the last frame of the previous scene's chosen take is saved on this scene
// (data.prevFrame) and attached as a reference image to its storyboard and video, so positions, light and outfits
// carry across the cut.
import { existsSync, mkdirSync, rmSync } from 'node:fs'
import { join, relative, resolve, basename } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as D from './db.ts'
import type { ImageRef, Scene } from '../shared/types.ts'

const run = promisify(execFile)

export interface PrevFrame {
  path: string
  fromSceneId: string
  fromTitle: string
  /** the take the frame came from (to tell when it is out of date) */
  fromTake: string
  at: string
}

/** The previous scene in the episode and the clip it contributes (chosen take, else the newest). */
export function previousClip(sc: Scene) {
  const list = D.listScenes(sc.episodeId)
  const i = list.findIndex((x) => x.id === sc.id)
  const prev = i > 0 ? list[i - 1] : null
  if (!prev) return { prev: null, clip: null }
  const takes = (prev.data.takes as ImageRef[] | undefined) ?? []
  const pick = prev.data.activeTake as string | undefined
  const clip = pick && takes.some((t) => t.path === pick) ? pick : takes.at(-1)?.path ?? null
  return { prev, clip }
}

export async function grabPrevFrame(sceneId: string): Promise<Scene> {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const { prev, clip } = previousClip(sc)
  if (!prev) throw new Error('นี่คือซีนแรกของตอน — ไม่มีซีนก่อนหน้า')
  if (!clip) throw new Error(`ซีนก่อนหน้า "${prev.title}" ยังไม่มีวิดีโอ`)
  const abs = resolve(D.DATA_DIR, clip)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) throw new Error('ไม่พบไฟล์วิดีโอของซีนก่อนหน้า')
  const ep = D.getEpisode(sc.episodeId)!
  const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id)
  mkdirSync(dir, { recursive: true })
  const out = join(dir, `prevframe_${basename(clip).replace(/\.\w+$/, '')}_${Date.now()}.jpg`)
  // read the last second and keep overwriting the output: the file ends up as the very last decoded frame
  await run('ffmpeg', ['-v', 'error', '-y', '-sseof', '-1', '-i', abs, '-update', '1', '-q:v', '2', out])
  if (!existsSync(out)) throw new Error('ดึงเฟรมสุดท้ายไม่สำเร็จ')
  const old = sc.data.prevFrame as PrevFrame | undefined
  if (old?.path) rmSync(resolve(D.DATA_DIR, old.path), { force: true })
  const pf: PrevFrame = { path: relative(D.DATA_DIR, out), fromSceneId: prev.id, fromTitle: prev.title, fromTake: clip, at: new Date().toISOString() }
  return D.updateScene(sc.id, { data: { prevFrame: pf } })!
}

export function dropPrevFrame(sceneId: string): Scene {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const old = sc.data.prevFrame as PrevFrame | undefined
  if (old?.path) {
    const abs = resolve(D.DATA_DIR, old.path)
    if (abs.startsWith(resolve(D.DATA_DIR))) rmSync(abs, { force: true })
  }
  return D.updateScene(sc.id, { data: { prevFrame: null } })!
}
