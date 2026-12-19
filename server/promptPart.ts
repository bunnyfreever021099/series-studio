// Write ONE prompt of a scene (video or storyboard) on its own, from the images the user keeps switched on.
// The images the user switches off are stored in scene.data.refOff (see sceneRefs): they are not shown to the AI, not
// named in the prompt, and not attached when the video is made, so the prompt and the clip always match.
import * as D from './db.ts'
import { sceneRefs, sceneRefsAll, normalizeVideoMode } from '../shared/validate.ts'
import { refKey } from '../shared/refsync.ts'
import { mainImage, landmarkImage, castImage, locRefImage, locRefKind, sceneLocSend, locLayerImage } from '../shared/mainImage.ts'
import type { CanvasRefInput } from '../shared/canvas.ts'
import type { Scene, Asset } from '../shared/types.ts'
import { activeStoryboard } from './videos.ts'
import { suggestSceneForCanvas, type CanvasSuggestResponse } from './prompts.ts'

export type PartTarget = 'video' | 'storyboard'

export interface PartRef extends CanvasRefInput {
  key: string
  /** switched on (will be used) */
  on: boolean
}

function context(sceneId: string) {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const ep = D.getEpisode(sc.episodeId)!
  const all = [...D.listAssets(ep.seriesId, 'characters'), ...D.listAssets(ep.seriesId, 'locations'), ...D.listAssets(ep.seriesId, 'props')]
  const byId: Record<string, Asset> = Object.fromEntries(all.map((a) => [a.id, a]))
  const names = Object.fromEntries(all.map((a) => [a.id, a.name]))
  return { sc, byId, names }
}

function toInput(sc: Scene, byId: Record<string, Asset>, r: { kind: string; id: string | null; name: string; outfit?: string; outfitByText?: string; layer?: 'iso' | 'plan' }): CanvasRefInput {
  const a = r.id ? byId[r.id] : undefined
  let path: string | null = null
  let locationKind: CanvasRefInput['locationKind'] = undefined
  if (r.kind === 'storyboard') path = activeStoryboard(sc.data).path
  else if (r.kind === 'prevframe') path = (sc.data.prevFrame as { path?: string } | null | undefined)?.path ?? null
  else if (r.kind === 'landmark') path = a ? landmarkImage(a, r.name)?.path ?? null : null
  else if (r.kind === 'character') path = a ? castImage(sc, a)?.path ?? null : null
  else if (r.kind === 'location') path = a ? locRefImage(a, r.layer)?.path ?? null : null
  else if (a) path = mainImage(a)?.path ?? null
  if (r.kind === 'location' && a) locationKind = locRefKind(r.layer)
  return {
    kind: r.kind as CanvasRefInput['kind'], id: r.id, name: r.name, path,
    ...(r.layer ? { layer: r.layer } : {}),
    ...(r.outfit ? { outfit: r.outfit } : {}),
    ...(r.outfitByText ? { outfitByText: r.outfitByText } : {}),
    ...(locationKind ? { locationKind } : {}),
  }
}

/** Every image the scene could attach, each with its on/off state (for the picker). */
// The location's layer pictures (look / isometric / plan) are listed too, each switched on the way the scene's location
// section ticks it (data.locSend): the picker and those checkboxes change the same field. Spots: only the ones ticked
// as in the scene; switching one off here only stops its picture (refOff), like the "ส่งรูป" box in the location section.
export function scenePartRefs(sceneId: string): PartRef[] {
  const { sc, byId, names } = context(sceneId)
  const off = new Set(Array.isArray(sc.data.refOff) ? (sc.data.refOff as string[]) : [])
  const loc = sc.locationId ? byId[sc.locationId] : undefined
  const send = sceneLocSend(sc, loc)
  const listed = { ...sc, data: { ...sc.data, locSend: { look: true, iso: true, plan: true } } }
  return sceneRefsAll(listed, names, byId)
    .filter((r) => r.kind !== 'location' || (loc && locLayerImage(loc, r.layer ?? 'look')))
    .map((r) => ({ ...toInput(sc, byId, r), key: refKey(r), on: r.kind === 'location' ? send[r.layer ?? 'look'] : !off.has(refKey(r)) }))
}

export async function suggestScenePart(sceneId: string, body: { target: PartTarget; note?: string }): Promise<CanvasSuggestResponse> {
  const { sc, byId, names } = context(sceneId)
  const videoMode = normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path)
  if (videoMode !== 'reference') throw new Error('เขียนแยกส่วนได้เฉพาะโหมด Reference')
  // the images that stay on (the scene's own list already leaves the switched-off ones out)
  let refs = sceneRefs(sc, names, byId).map((r) => toInput(sc, byId, r))
  if (body.target === 'storyboard') refs = refs.filter((r) => r.kind !== 'storyboard') // the sheet is what is being written
  const sbPrompt = typeof sc.data.storyboardPrompt === 'string' ? sc.data.storyboardPrompt.trim() : ''
  const sbLayout = typeof sc.data.storyboardLayout === 'string' ? sc.data.storyboardLayout : undefined
  return suggestSceneForCanvas(sceneId, {
    target: body.target,
    videoMode,
    refs,
    ...(sbLayout ? { layout: sbLayout } : {}),
    ...(body.target === 'video' && (sbPrompt || sbLayout) ? { storyboardContext: { ...(sbPrompt ? { prompt: sbPrompt } : {}), ...(sbLayout ? { layout: sbLayout } : {}) } } : {}),
    ...(body.note?.trim() ? { userNote: body.note.trim() } : {}),
  })
}
