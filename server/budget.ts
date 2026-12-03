// Episode budget: what this episode has spent on storyboards and videos, what is committed (running or queued),
// what it would still cost to finish (one storyboard and one video for every scene that has none yet), and how close
// that is to the budget the user set (episode.data.budgetUsd). Read-only: nothing here starts or blocks a generation.
// Sheets and landmark pictures belong to the whole series, so they are reported apart and never counted in an episode.
import * as D from './db.ts'
import { planImage } from './images.ts'
import { planVideo } from './videos.ts'
import { normalizeVideoMode } from '../shared/validate.ts'
import type { ImageRef } from '../shared/types.ts'

type Row = Record<string, unknown>
export type BudgetLevel = 'none' | 'ok' | 'near' | 'over'
/** share of the budget at which the app starts warning */
export const NEAR = 0.8

export interface EpisodeBudget {
  episodeId: string
  budget: number | null
  /** real (non-test) generations that finished, by kind; `estimated` = done jobs with no reported cost (estimate used) */
  spent: { storyboard: number; video: number; total: number; count: number; estimated: number }
  /** started and not finished yet (their estimate) + waiting in this episode's queue */
  committed: { running: number; queued: number; total: number }
  /** one storyboard and one video for each scene still missing one, at today's model and settings */
  toFinish: {
    storyboard: number
    video: number
    total: number
    scenesNeedingStoryboard: number
    scenesNeedingVideo: number
    /** storyboards on a token-priced model with no known price yet */
    unknown: number
    /** storyboards go through the ChatGPT plan quota (no money) */
    storyboardQuota: boolean
  }
  /** average real video runs per scene so far in this series (retakes); null until a scene has a real video */
  retakes: { avg: number; extra: number } | null
  /** spent + committed + toFinish */
  projected: number
  level: BudgetLevel
  /** series-wide sheets and landmark pictures, not part of any episode */
  series: { total: number; count: number }
}

const cost = (r: Row) => Number(r.cost ?? r.estimate ?? 0)

function levelOf(budget: number | null, used: number): BudgetLevel {
  if (budget == null || budget <= 0) return 'none'
  if (used > budget + 1e-9) return 'over'
  return used >= budget * NEAR ? 'near' : 'ok'
}

export function episodeBudget(episodeId: string): EpisodeBudget {
  const ep = D.getEpisode(episodeId)
  if (!ep) throw new Error('ไม่พบตอน')
  const scenes = D.listScenes(episodeId)
  const ids = scenes.map((s) => s.id)
  const marks = ids.map(() => '?').join(',')
  const frameLikes = ids.map(() => 'target_id LIKE ?').join(' OR ')
  const gens = ids.length
    ? (D.db
        .prepare(
          `SELECT target_kind, target_id, purpose, status, cost, estimate FROM generations WHERE mock=0 AND ((target_kind='scene' AND target_id IN (${marks})) OR (target_kind='frame' AND (${frameLikes})))`,
        )
        .all(...ids, ...ids.map((id) => `${id}~%`)) as Row[])
    : []

  const spent = { storyboard: 0, video: 0, total: 0, count: 0, estimated: 0 }
  let running = 0
  for (const g of gens) {
    if (g.status === 'done') {
      const usd = cost(g)
      if (g.purpose === 'video') spent.video += usd
      else spent.storyboard += usd
      spent.count++
      if (g.cost == null && g.estimate != null) spent.estimated++
    } else if (g.status === 'running') running += Number(g.estimate ?? 0)
  }
  spent.total = spent.storyboard + spent.video

  // queued items whose own generation has not started yet (a running item already counts as a running generation)
  const hasQueue = !!D.db.prepare("SELECT 1 FROM sqlite_master WHERE type='table' AND name='queue_items'").get()
  const queued = hasQueue
    ? (D.db.prepare("SELECT kind, usd FROM queue_items WHERE episode_id=? AND status='queued'").all(episodeId) as Row[]).reduce(
        (s, r) => s + Number(r.usd ?? 0),
        0,
      )
    : 0
  const waiting = new Set(
    hasQueue
      ? (D.db.prepare("SELECT scene_id, kind FROM queue_items WHERE episode_id=? AND status IN ('queued','running')").all(episodeId) as Row[]).map(
          (r) => `${r.kind}:${r.scene_id}`,
        )
      : [],
  )

  // a scene whose storyboard / frame / video is being made right now is already counted as running
  for (const g of gens) {
    if (g.status !== 'running') continue
    if (g.target_kind === 'frame') waiting.add(`frame:${g.target_id}`)
    else waiting.add(`${g.purpose === 'video' ? 'video' : 'storyboard'}:${g.target_id}`)
  }

  const toFinish = { storyboard: 0, video: 0, total: 0, scenesNeedingStoryboard: 0, scenesNeedingVideo: 0, unknown: 0, storyboardQuota: false }
  const addImagePlanCost = (kind: 'scene' | 'frame', targetId: string) => {
    toFinish.scenesNeedingStoryboard++
    try {
      const p = planImage(kind, targetId)
      if (p.model.startsWith('chatgpt/')) toFinish.storyboardQuota = true
      else if (p.estimate.usd == null) toFinish.unknown++
      else toFinish.storyboard += p.estimate.usd
    } catch {
      toFinish.unknown++
    }
  }
  for (const sc of scenes) {
    const firstFrame = (sc.data.firstFrame as { path?: string } | null | undefined) ?? null
    const lastFrame = (sc.data.lastFrame as { path?: string } | null | undefined) ?? null
    const videoMode = normalizeVideoMode(sc.data.videoMode, !!lastFrame?.path)
    if (videoMode === 'reference') {
      const sbs = (sc.data.storyboards as ImageRef[] | undefined) ?? []
      if (!sbs.length && !waiting.has(`storyboard:${sc.id}`)) addImagePlanCost('scene', sc.id)
    } else if (videoMode === 'image') {
      if (!firstFrame?.path && !waiting.has(`frame:${sc.id}~first`) && String(sc.data.firstFramePrompt ?? '').trim()) {
        addImagePlanCost('frame', `${sc.id}~first`)
      }
    } else {
      if (!firstFrame?.path && !waiting.has(`frame:${sc.id}~first`) && String(sc.data.firstFramePrompt ?? '').trim()) {
        addImagePlanCost('frame', `${sc.id}~first`)
      }
      if (!lastFrame?.path && !waiting.has(`frame:${sc.id}~last`) && String(sc.data.lastFramePrompt ?? '').trim()) {
        addImagePlanCost('frame', `${sc.id}~last`)
      }
    }
    const takes = (sc.data.takes as ImageRef[] | undefined) ?? []
    if (!takes.length && !waiting.has(`video:${sc.id}`)) {
      toFinish.scenesNeedingVideo++
      try {
        toFinish.video += planVideo(sc.id).estimate.usd
      } catch {
        /* video model not supported: counted as a scene without a price */
      }
    }
  }
  toFinish.total = toFinish.storyboard + toFinish.video

  // retakes: real video runs per scene that has at least one, across the series (more history than one episode)
  const rt = D.db.prepare(
    `SELECT COUNT(*) runs, COUNT(DISTINCT target_id) scenes FROM generations WHERE series_id=? AND media='video' AND mock=0 AND status='done'`,
  ).get(ep.seriesId) as Row
  const runs = Number(rt.runs)
  const withVideo = Number(rt.scenes)
  const avg = withVideo ? runs / withVideo : 0
  const retakes = withVideo ? { avg, extra: Math.max(0, avg - 1) * toFinish.video } : null

  const sr = D.db.prepare(
    `SELECT COUNT(*) n, COALESCE(SUM(COALESCE(cost, estimate)),0) usd FROM generations WHERE series_id=? AND target_kind!='scene' AND mock=0 AND status='done'`,
  ).get(ep.seriesId) as Row

  const budget = typeof ep.data.budgetUsd === 'number' && ep.data.budgetUsd > 0 ? ep.data.budgetUsd : null
  const committed = { running, queued, total: running + queued }
  const projected = spent.total + committed.total + toFinish.total
  return {
    episodeId,
    budget,
    spent,
    committed,
    toFinish,
    retakes,
    projected,
    level: levelOf(budget, projected),
    series: { total: Number(sr.usd), count: Number(sr.n) },
  }
}

/** What the episode would have used after one more job of `usd`: for the line in a confirm dialog. */
export function afterJob(episodeId: string, usd: number) {
  const b = episodeBudget(episodeId)
  const used = b.spent.total + b.committed.total
  const after = used + usd
  return { budget: b.budget, used, after, level: levelOf(b.budget, after) }
}

export function setBudget(episodeId: string, usd: number | null) {
  if (usd != null && (!Number.isFinite(usd) || usd < 0 || usd > 100000)) throw new Error('งบต้องเป็นตัวเลข 0–100000')
  const ep = D.updateEpisode(episodeId, { data: { budgetUsd: usd && usd > 0 ? Math.round(usd * 100) / 100 : null } })
  if (!ep) throw new Error('ไม่พบตอน')
  return episodeBudget(episodeId)
}

export const sceneEpisode = (sceneId: string) => D.getScene(sceneId)?.episodeId ?? null

export interface SeriesBudget {
  seriesId: string
  seriesAssets: { total: number; count: number }
  retakes: { avg: number; extra: number } | null
  totals: {
    spent: number
    committed: number
    toFinish: number
    projected: number
    allSpentIncludingSeriesAssets: number
  }
  episodes: {
    episodeId: string
    number: number
    title: string
    budget: number | null
    spent: EpisodeBudget['spent']
    committed: EpisodeBudget['committed']
    toFinish: EpisodeBudget['toFinish']
    projected: number
    level: BudgetLevel
  }[]
}

/** Roll up budget, spending, commitments and remaining estimates across every episode in a series. */
export function seriesBudget(seriesId: string): SeriesBudget {
  const budgets = D.listEpisodes(seriesId).map((ep) => ({ ep, b: episodeBudget(ep.id) }))
  const seriesAssets = budgets.length
    ? budgets[0].b.series
    : (() => {
        const sr = D.db
          .prepare(
            `SELECT COUNT(*) n, COALESCE(SUM(COALESCE(cost, estimate)),0) usd FROM generations WHERE series_id=? AND target_kind!='scene' AND mock=0 AND status='done'`,
          )
          .get(seriesId) as Row
        return { total: Number(sr.usd), count: Number(sr.n) }
      })()
  const avgRetakes = budgets[0]?.b.retakes ?? null
  const toFinishVideo = budgets.reduce((s, { b }) => s + b.toFinish.video, 0)
  const retakes = avgRetakes ? { avg: avgRetakes.avg, extra: Math.max(0, avgRetakes.avg - 1) * toFinishVideo } : null
  const spent = budgets.reduce((s, { b }) => s + b.spent.total, 0)
  const committed = budgets.reduce((s, { b }) => s + b.committed.total, 0)
  const toFinish = budgets.reduce((s, { b }) => s + b.toFinish.total, 0)
  const projected = budgets.reduce((s, { b }) => s + b.projected, 0)
  return {
    seriesId,
    seriesAssets,
    retakes,
    totals: {
      spent,
      committed,
      toFinish,
      projected,
      allSpentIncludingSeriesAssets: spent + seriesAssets.total,
    },
    episodes: budgets.map(({ ep, b }) => ({
      episodeId: ep.id,
      number: ep.number,
      title: ep.title,
      budget: b.budget,
      spent: b.spent,
      committed: b.committed,
      toFinish: b.toFinish,
      projected: b.projected,
      level: b.level,
    })),
  }
}
