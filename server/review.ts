// Check a video take against its scene: frames from the clip are compared with the storyboard and the main images of
// the cast and location by the chat model (the user's ChatGPT sign-in: plan quota, no per-call price).
// The result is stored on the scene as data.takeReviews[<take path>] and shown under the take.
import { mkdirSync, existsSync, rmSync } from 'node:fs'
import { join, relative, resolve, basename } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import * as D from './db.ts'
import { completeJsonWithImages, currentAiModelLabel, type Part } from './ai.ts'
import { mainImage, castImage, sceneOutfit } from '../shared/mainImage.ts'
import { sceneMood } from '../shared/fields.ts'
import { getSettings } from './settings.ts'
import { thumb } from './thumbs.ts'
import type { ImageRef } from '../shared/types.ts'
import type { CanvasReviewSnapshot } from '../shared/canvas.ts'

const run = promisify(execFile)

export interface TakeReview {
  at: string
  model: string
  score: number
  verdict: 'keep' | 'usable' | 'redo'
  summary: string
  checks: { area: string; ok: boolean; note: string }[]
  panels: { panel: number; frame: number; match: 'yes' | 'partly' | 'no'; note: string }[]
  promptFixes: string[]
  frames: { path: string; time: number }[]
}

const busy = new Set<string>()

async function duration(abs: string) {
  const { stdout } = await run('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'default=nw=1:nk=1', abs])
  return Number(stdout.trim()) || 0
}

async function image(rel: string, width: 640 | 1280 = 640): Promise<Part | null> {
  const t = await thumb(width, rel)
  return t ? { type: 'image', data: t.body.toString('base64'), mimeType: 'image/webp' } : null
}

/** Panels written in the storyboard prompt ("Panel 3: …"). */
const panelCount = (prompt: string) => {
  const nums = [...prompt.matchAll(/^\s*panel\s+(\d+)\s*[:.]/gim)].map((m) => Number(m[1]))
  return nums.length ? Math.max(...nums) : 0
}

export async function reviewTake(sceneId: string, takePath: string): Promise<TakeReview> {
  const sc = D.getScene(sceneId)
  if (!sc) throw new Error('ไม่พบซีน')
  const takes = (sc.data.takes as ImageRef[] | undefined) ?? []
  const take = takes.find((t) => t.path === takePath)
  if (!take) throw new Error('ไม่พบ take นี้')
  const abs = resolve(D.DATA_DIR, take.path)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) throw new Error('ไม่พบไฟล์วิดีโอ')
  if (busy.has(sceneId)) throw new Error('กำลังตรวจซีนนี้อยู่')
  busy.add(sceneId)
  try {
    const ep = D.getEpisode(sc.episodeId)!
    const series = D.getSeries(ep.seriesId)!

    const cr = (take as { params?: { canvasReview?: CanvasReviewSnapshot } }).params?.canvasReview

    // frames: one per storyboard panel (4–8), evenly through the clip
    const sbPrompt = cr ? (cr.storyboardPrompt ?? '') : String(sc.data.storyboardPrompt ?? '')
    const panels = cr ? (cr.storyboardPanels ?? panelCount(sbPrompt)) : panelCount(sbPrompt)
    const n = Math.min(8, Math.max(4, panels || 6))
    const dur = await duration(abs)
    if (!dur) throw new Error('อ่านความยาววิดีโอไม่ได้')
    const dir = join(D.DATA_DIR, 'series', ep.seriesId, 'scenes', sc.id, 'review', basename(take.path).replace(/\.\w+$/, ''))
    rmSync(dir, { recursive: true, force: true })
    mkdirSync(dir, { recursive: true })
    const frames: { path: string; time: number }[] = []
    for (let i = 0; i < n; i++) {
      const t = Math.min(dur - 0.05, ((i + 0.5) / n) * dur)
      const out = join(dir, `f${i + 1}.jpg`)
      await run('ffmpeg', ['-v', 'error', '-y', '-ss', t.toFixed(2), '-i', abs, '-frames:v', '1', '-vf', 'scale=960:-2', '-q:v', '4', out])
      frames.push({ path: relative(D.DATA_DIR, out), time: Math.round(t * 10) / 10 })
    }

    // references: storyboard + main images (or the exact Canvas snapshot that generated this take)
    const parts: Part[] = []
    const legend: string[] = []
    if (cr) {
      if (cr.storyboardPath) {
        const img = await image(cr.storyboardPath, 1280)
        if (img) {
          parts.push({ type: 'text', text: `STORYBOARD${panels ? ` (${panels} panels, read left to right, top to bottom)` : ''}:` }, img)
          legend.push('storyboard')
        }
      }
      for (const r of cr.refs) {
        const img = await image(r.path)
        if (!img) continue
        if (r.kind === 'character') {
          const wear = r.outfit
            ? (r.outfitByText ? ` (in this scene they wear the outfit "${r.outfit}": ${r.outfitByText} — judge the clothes by that, not by this image)` : ` (outfit "${r.outfit}")`)
            : ''
          parts.push({ type: 'text', text: `CHARACTER main image — ${r.name}${wear}:` }, img)
          legend.push(`character ${r.name}`)
        } else if (r.kind === 'location') {
          parts.push({ type: 'text', text: `LOCATION main image — ${r.name}:` }, img)
          legend.push(`location ${r.name}`)
        } else if (r.kind === 'landmark') {
          parts.push({ type: 'text', text: `LANDMARK reference — ${r.name}:` }, img)
          legend.push(`landmark ${r.name}`)
        } else if (r.kind === 'prop') {
          parts.push({ type: 'text', text: `PROP main image — ${r.name}:` }, img)
          legend.push(`prop ${r.name}`)
        } else if (r.kind === 'prevframe') {
          parts.push({ type: 'text', text: `PREVIOUS SCENE LAST FRAME — ${r.name}:` }, img)
          legend.push(`previous scene ${r.name}`)
        } else if (r.kind === 'custom') {
          parts.push({ type: 'text', text: `CUSTOM REFERENCE — ${r.name}:` }, img)
          legend.push(`custom image ${r.name}`)
        }
      }
    } else {
      const sbs = (sc.data.storyboards as ImageRef[] | undefined) ?? []
      const sbPath = (sc.data.activeStoryboard as string | undefined) ?? sbs.at(-1)?.path
      if (sc.data.useStoryboard !== false && sbPath) {
        const img = await image(sbPath, 1280)
        if (img) {
          parts.push({ type: 'text', text: `STORYBOARD${panels ? ` (${panels} panels, read left to right, top to bottom)` : ''}:` }, img)
          legend.push('storyboard')
        }
      }
      const assets = [...sc.characterIds, ...(sc.locationId ? [sc.locationId] : []), ...sc.propIds].map((id) => D.getAsset(id)).filter((a): a is NonNullable<typeof a> => !!a)
      for (const a of assets) {
        const m: { path: string; byText?: boolean } | null = a.kind === 'characters' ? castImage(sc, a) : mainImage(a) // the outfit worn in this scene
        const img = m ? await image(m.path) : null
        if (!img) continue
        const kind = a.kind === 'characters' ? 'CHARACTER' : a.kind === 'locations' ? 'LOCATION' : 'PROP'
        const o = a.kind === 'characters' ? sceneOutfit(sc, a) : null
        const wear = o ? (m?.byText ? ` (in this scene they wear the outfit "${o.name}"${o.description ? `: ${o.description}` : ''} — judge the clothes by that, not by this image)` : ` (outfit "${o.name}")`) : ''
        parts.push({ type: 'text', text: `${kind} main image — ${a.name}${wear}:` }, img)
        legend.push(`${kind.toLowerCase()} ${a.name}`)
      }
    }
    for (const [i, f] of frames.entries()) {
      const img = await image(f.path)
      if (img) parts.push({ type: 'text', text: `FRAME ${i + 1} of the generated clip, at ${f.time}s:` }, img)
    }

    const mood = sceneMood(sc.data, series.data)
    const actingLines = sc.characterIds
      .map((id) => {
        const cue = mood.acting[id]
        if (!cue) return ''
        const a = D.getAsset(id)
        return a ? `- ${a.name}: ${cue}` : ''
      })
      .filter(Boolean)
    const moodBrief = [
      mood.tags.length ? `Tags${mood.inherited ? ' (series default)' : ''}: ${mood.tags.join(', ')}` : '',
      mood.note ? `Note${mood.inherited ? ' (series default)' : ''}: ${mood.note}` : '',
      actingLines.length ? `Cast acting / emotion:\n${actingLines.join('\n')}` : '',
    ].filter(Boolean).join('\n')

    const system = [
      'You are a film continuity supervisor checking an AI-generated video clip for a Thai creator. Answer in Thai (keep English prompt phrases in English).',
      'Compare the FRAMES of the generated clip with the STORYBOARD (shot order, framing, who is where, facing, action) and with the main images (faces, hairstyles, outfits, props, the place).',
      'When Mood & Tone or cast acting cues are provided, also check whether visible facial expressions, gaze, posture, lighting temperature, and color tone match them (judge only what is visible in the frames; do not invent audio issues).',
      'Also look for AI artifacts: melted hands, extra fingers, warped faces, flicker, morphing objects, text appearing, characters that should not be there.',
      'Be concrete and fair: say what matches as well as what does not. Do not invent problems you cannot see in the frames.',
      'Return JSON: {"score": 0-10 (10 = matches the storyboard and references perfectly), "verdict": "keep" | "usable" | "redo",',
      ' "summary": "1-2 Thai sentences",',
      ' "checks": [{"area": "ใบหน้า" | "ทรงผมและชุด" | "สถานที่" | "พร็อพ" | "ลำดับช็อต" | "การเคลื่อนไหว" | "อารมณ์และการแสดง" | "ความผิดเพี้ยนของภาพ", "ok": true|false, "note": "Thai, specific"}],',
      ' "panels": [{"panel": <storyboard panel number>, "frame": <best matching frame number>, "match": "yes"|"partly"|"no", "note": "Thai"}] (empty if there is no storyboard),',
      ' "promptFixes": ["what to change in the video prompt next time: a Thai reason + the English phrase to add or change", …] (empty if nothing to fix)}',
    ].join('\n')
    const usedVideoPrompt = cr ? cr.prompt : String(sc.data.videoPrompt ?? '')
    const brief = [
      `Series: ${series.title} · EP${String(ep.number).padStart(2, '0')} · Scene: ${sc.title}`,
      `What happens: ${sc.description || '(not written)'}`,
      sc.dialogue ? `Dialogue: ${sc.dialogue}` : '',
      moodBrief ? `Mood & Tone:\n${moodBrief}` : '',
      `Clip length: ${dur.toFixed(1)} s. Frames taken evenly through the clip.`,
      `Video prompt that was used:\n${usedVideoPrompt || '(none)'}`,
      `Attached references: ${legend.join(', ') || 'none'}`,
    ].filter(Boolean).join('\n\n')

    const out = await completeJsonWithImages<Omit<TakeReview, 'at' | 'model' | 'frames'>>(system, [{ type: 'text', text: brief }, ...parts])
    const review: TakeReview = {
      at: new Date().toISOString(),
      model: currentAiModelLabel(),
      score: Math.max(0, Math.min(10, Number(out.score) || 0)),
      verdict: (['keep', 'usable', 'redo'] as const).includes(out.verdict) ? out.verdict : 'usable',
      summary: String(out.summary ?? ''),
      checks: Array.isArray(out.checks) ? out.checks.map((c) => ({ area: String(c.area), ok: !!c.ok, note: String(c.note ?? '') })) : [],
      panels: Array.isArray(out.panels)
        ? out.panels.map((p) => ({ panel: Number(p.panel) || 0, frame: Number(p.frame) || 0, match: (['yes', 'partly', 'no'] as const).includes(p.match) ? p.match : 'partly', note: String(p.note ?? '') }))
        : [],
      promptFixes: Array.isArray(out.promptFixes) ? out.promptFixes.map(String) : [],
      frames,
    }
    const latest = D.getScene(sceneId)
    if (latest) {
      const all = { ...((latest.data.takeReviews as Record<string, TakeReview> | undefined) ?? {}), [take.path]: review }
      D.updateScene(sceneId, { data: { takeReviews: all } })
    }
    return review
  } finally {
    busy.delete(sceneId)
  }
}

/** After a new take: check it automatically when the user turned that on in Settings (uses ChatGPT quota). */
export function maybeAutoReview(sceneId: string, takePath: string) {
  if (!getSettings().autoReview) return
  void reviewTake(sceneId, takePath).catch((e: Error) => console.warn('[review] auto check failed:', e.message))
}
