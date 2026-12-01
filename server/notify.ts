// "Your image/video is ready": one event per finished generation, sent to every open tab of the app (GET /api/events),
// which shows a browser notification and/or an in-app toast. Read-only description of the job; nothing is changed.
import { EventEmitter } from 'node:events'
import * as D from './db.ts'
import { generationEvents, getGeneration } from './images.ts'

export interface FinishedEvent {
  type: 'generation'
  id: string
  status: 'done' | 'error'
  media: 'image' | 'video'
  /** Thai name of what was made: "วิดีโอ", "storyboard", "sheet ตัวละคร", … */
  what: string
  /** the scene / item it was made for */
  title: string
  series: string
  /** app path to open it */
  url: string
  mock: boolean
  error: string | null
  at: string
}

export const appEvents = new EventEmitter()
appEvents.setMaxListeners(50)

const KIND_TH: Record<string, string> = { characters: 'sheet ตัวละคร', locations: 'ภาพสถานที่', props: 'ภาพพร็อพ' }

export function describe(id: string): FinishedEvent | null {
  const g = getGeneration(id)
  if (!g || g.status === 'running') return null
  const series = D.getSeries(g.seriesId)
  let what = g.media === 'video' ? 'วิดีโอ' : 'ภาพ'
  let title = ''
  let url = `/series/${g.seriesId}`
  if (g.targetKind === 'scene') {
    const sc = D.getScene(g.targetId)
    const ep = sc ? D.getEpisode(sc.episodeId) : null
    what = g.purpose === 'video' ? 'วิดีโอ' : 'storyboard'
    if (sc && ep) {
      const n = D.listScenes(ep.id).findIndex((x) => x.id === sc.id) + 1
      title = `EP${String(ep.number).padStart(2, '0')} ซีน ${n} · ${sc.title || 'ไม่มีชื่อ'}`
      url = `/series/${g.seriesId}/episodes/${ep.id}/scenes/${sc.id}#${g.purpose === 'video' ? 'sc-video' : 'sc-storyboard'}`
    }
  } else {
    const cut = g.targetKind === 'landmark' || g.targetKind === 'outfit' ? g.targetId.indexOf('~') : -1 // "<assetId>~<landmark name | outfit id>"
    const [assetId, spot] = cut > 0 ? [g.targetId.slice(0, cut), g.targetId.slice(cut + 1)] : [g.targetId, '']
    const a = D.getAsset(assetId)
    if (a) {
      const outfit = g.targetKind === 'outfit' ? ((a.data.outfits as { id: string; name: string }[] | undefined) ?? []).find((o) => o.id === spot) : null
      what = g.targetKind === 'landmark' ? 'ภาพ landmark' : g.targetKind === 'outfit' ? 'ภาพชุดตัวละคร' : (KIND_TH[a.kind] ?? 'sheet')
      title = spot ? `${a.name} · ${outfit ? outfit.name : spot}` : a.name
      url = `/series/${g.seriesId}/${a.kind}/${a.id}`
    }
  }
  return {
    type: 'generation', id, status: g.status, media: g.media, what, title: title || '(ถูกลบแล้ว)', series: series?.title ?? '',
    url, mock: g.mock, error: g.error, at: g.finishedAt ?? new Date().toISOString(),
  }
}

generationEvents.on('finished', (id: string) => {
  const e = describe(id)
  if (e) appEvents.emit('event', e)
})
