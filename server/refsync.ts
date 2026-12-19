// Server side of shared/refsync.ts: after a scene (or a location's landmark pictures) changes, keep the scene's video
// prompt numbered like the images that will really be attached. Registered as hooks in db.ts.
import * as D from './db.ts'
import * as H from './history.ts'
import { sceneRefs, promptStyle, normalizeVideoMode } from '../shared/validate.ts'
import { snapshot, sameRefs, syncPrompt, type RefSnap } from '../shared/refsync.ts'
import { getSettings } from './settings.ts'
import type { Scene } from '../shared/types.ts'

let busy = false

function currentRefs(sc: Scene) {
  const ep = D.getEpisode(sc.episodeId)
  if (!ep) return null
  const all = [...D.listAssets(ep.seriesId, 'characters'), ...D.listAssets(ep.seriesId, 'locations'), ...D.listAssets(ep.seriesId, 'props')]
  return sceneRefs(sc, Object.fromEntries(all.map((a) => [a.id, a.name])), Object.fromEntries(all.map((a) => [a.id, a])))
}

/** Called after every scene update with the patch that was applied. */
export function afterSceneUpdate(id: string, patch: Partial<Scene>) {
  if (busy) return
  const sc = D.getScene(id)
  if (!sc) return
  if (normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path) !== 'reference') return
  const prompt = String(sc.data.videoPrompt ?? '')
  const refs = currentRefs(sc)
  if (!refs) return
  const now = snapshot(refs)
  const old = sc.data.videoRefs as RefSnap[] | undefined
  const wrote = !!patch.data && 'videoPrompt' in patch.data // the prompt was just written against today's images
  busy = true
  try {
    if (!prompt.trim() || wrote || !old) {
      if (!old || !sameRefs(old, now)) D.updateScene(id, { data: { videoRefs: now } })
      return
    }
    if (sameRefs(old, now)) return
    // the prompt's own form decides (it may have been written for another model than the one in Settings now)
    const style = /@Image\d+/i.test(prompt) ? 'magi2' : /@img\d+/i.test(prompt) ? 'seedance' : /<Image \d+>/i.test(prompt) ? 'happywan' : /\bImage \d+\b/i.test(prompt) ? 'wan' : promptStyle(getSettings().videoModel)
    const next = syncPrompt(prompt, old, refs, style)
    H.withSource('auto', () => D.updateScene(id, { data: { videoPrompt: next, videoRefs: now } }))
  } finally {
    busy = false
  }
}

/** A location's landmark pictures changed: scenes there may gain or lose a landmark image. */
export function afterAssetUpdate(assetId: string, patch: { data?: Record<string, unknown> }) {
  if (!patch.data || !('landmarkViews' in patch.data)) return
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'locations') return
  const rows = D.db.prepare('SELECT s.id FROM scenes s JOIN episodes e ON e.id=s.episode_id WHERE e.series_id=? AND s.location_id=?').all(a.seriesId, a.id) as { id: string }[]
  for (const r of rows) afterSceneUpdate(r.id, {})
}

/** Once at start: remember today's images for every prompt written before this existed. */
export function rememberExisting() {
  const rows = D.db.prepare("SELECT id FROM scenes WHERE json_extract(data,'$.videoPrompt') IS NOT NULL AND json_extract(data,'$.videoRefs') IS NULL").all() as { id: string }[]
  for (const r of rows) afterSceneUpdate(r.id, {})
}

D.setHooks({ afterSceneUpdate, afterAssetUpdate })
rememberExisting()
