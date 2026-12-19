import { useMemo, useState, type ReactElement } from 'react'
import { Link } from 'react-router-dom'
import { Checkbox, Label, Text } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, CircleIcon, DashIcon } from '@primer/octicons-react'
import { mainImage, castImage, landmarkImage, sceneLocSend, locLayerImage, LOC_LAYERS } from '../../../shared/mainImage.ts'
import { sceneHasSongAudio } from '../../../shared/fields.ts'
import { normalizeVideoMode, sceneRefs, validateForModel, validateI2VPrompt } from '../../../shared/validate.ts'
import { thumbProps, type TakeRef, type VersionRef } from '../api.ts'
import { BatchQueue } from './BatchQueue.tsx'
import { BudgetCard } from './Budget.tsx'
import type { Asset, Scene } from '../../../shared/types.ts'

type State = 'done' | 'warn' | 'todo' | 'skip'
interface Cell { state: State; text: string; detail?: string; thumb?: string; anchor: string }
interface Pools { characters: Asset[]; locations: Asset[]; props: Asset[]; audios?: Asset[] }

const COLS = [
  { key: 'assets', label: 'ภาพหลัก', hint: 'ตัวละคร สถานที่ และพร็อพในซีนมีภาพหลักครบ' },
  { key: 'sbPrompt', label: 'Prompt ภาพ / SB', hint: 'Prompt storyboard (Reference) หรือ Prompt ภาพตั้งต้น (Image / Start→End)' },
  { key: 'sb', label: 'ภาพตั้งต้น / SB', hint: 'Storyboard (Reference) หรือ ภาพตั้งต้น (Image / Start→End)' },
  { key: 'vPrompt', label: 'Prompt วิดีโอ', hint: 'ผ่านตัวตรวจของโมเดลวิดีโอที่ตั้งไว้' },
  { key: 'video', label: 'วิดีโอ', hint: '' },
  { key: 'take', label: 'Take ที่ใช้', hint: '' },
] as const
type ColKey = (typeof COLS)[number]['key']

/** What each scene still needs, step by step. A scene is "ready" when every step is done (or skipped). */
function rowFor(sc: Scene, _pools: Pools, byId: Record<string, Asset>, names: Record<string, string>, model: string, audioById: Record<string, Asset>, isMvProject = false): Record<ColKey, Cell> {
  const assets = [...sc.characterIds, ...(sc.locationId ? [sc.locationId] : []), ...sc.propIds].map((id) => byId[id]).filter(Boolean)
  // a character in a scene outfit uses the outfit picture, or the main image when the outfit has none
  const missing = assets
    .filter((a) => {
      if (a.kind === 'characters') return !castImage(sc, a)
      if (a.kind === 'locations') {
        const send = sceneLocSend(sc, a)
        return !LOC_LAYERS.some((l) => send[l] && locLayerImage(a, l)) && !sc.landmarks.some((m) => !!landmarkImage(a, m))
      }
      return !mainImage(a)
    })
    .map((a) => a.name)
  const firstFrame = (sc.data.firstFrame as { path?: string } | null | undefined) ?? null
  const lastFrame = (sc.data.lastFrame as { path?: string } | null | undefined) ?? null
  const videoMode = normalizeVideoMode(sc.data.videoMode, !!lastFrame?.path)
  const useSb = sc.data.useStoryboard !== false
  const sbs = (sc.data.storyboards as VersionRef[] | undefined) ?? []
  const sbPick = (sc.data.activeStoryboard as string | undefined) ?? sbs.at(-1)?.path
  const firstFramePrompt = String(sc.data.firstFramePrompt ?? '').trim()
  const lastFramePrompt = String(sc.data.lastFramePrompt ?? '').trim()
  const vp = String(sc.data.videoPrompt ?? '').trim()
  const mv = isMvProject || sceneHasSongAudio(sc.audioIds, audioById)
  const check =
    vp && model
      ? videoMode === 'reference'
        ? validateForModel(model, vp, sceneRefs(sc, names, byId), sc.duration, (sc.audioIds ?? []).length, mv)
        : validateI2VPrompt(vp, sc.duration, videoMode === 'start-end', mv)
      : null
  const takes = (sc.data.takes as TakeRef[] | undefined) ?? []
  const active = sc.data.activeTake as string | undefined
  const activeIdx = takes.findIndex((t) => t.path === active)

  const sbPromptCell: Cell =
    videoMode === 'reference'
      ? !useSb
        ? { state: 'skip', text: 'ไม่ใช้ SB', anchor: 'sc-video' }
        : String(sc.data.storyboardPrompt ?? '').trim()
          ? { state: 'done', text: 'มีแล้ว', anchor: 'sc-storyboard' }
          : { state: 'todo', text: 'ยังไม่มี', anchor: 'sc-storyboard' }
      : videoMode === 'image'
        ? firstFrame?.path && !firstFramePrompt
          ? { state: 'skip', text: 'ใช้ภาพอัปโหลด', anchor: 'sc-storyboard' }
          : firstFramePrompt
            ? { state: 'done', text: 'มีแล้ว', anchor: 'sc-storyboard' }
            : { state: 'todo', text: 'ยังไม่มี', anchor: 'sc-storyboard' }
        : firstFrame?.path && lastFrame?.path && !firstFramePrompt && !lastFramePrompt
          ? { state: 'skip', text: 'ใช้ภาพอัปโหลด', anchor: 'sc-storyboard' }
          : firstFramePrompt && lastFramePrompt
            ? { state: 'done', text: 'ครบ 2/2', anchor: 'sc-storyboard' }
            : firstFramePrompt || lastFramePrompt
              ? { state: 'warn', text: 'มี 1/2', anchor: 'sc-storyboard' }
              : { state: 'todo', text: 'ยังไม่มี', anchor: 'sc-storyboard' }

  const sbCell: Cell =
    videoMode === 'reference'
      ? !useSb
        ? { state: 'skip', text: 'ไม่ใช้ SB', anchor: 'sc-video' }
        : sbPick
          ? { state: 'done', text: `${sbs.length} เวอร์ชัน`, thumb: sbPick, anchor: 'sc-storyboard' }
          : { state: 'todo', text: 'ยังไม่สร้าง', anchor: 'sc-storyboard' }
      : videoMode === 'image'
        ? firstFrame?.path
          ? { state: 'done', text: 'พร้อม 1/1', thumb: firstFrame.path, anchor: 'sc-storyboard' }
          : { state: 'todo', text: 'ยังไม่มีภาพ', anchor: 'sc-storyboard' }
        : firstFrame?.path && lastFrame?.path
          ? { state: 'done', text: 'พร้อม 2/2', thumb: firstFrame.path, anchor: 'sc-storyboard' }
          : firstFrame?.path || lastFrame?.path
            ? { state: 'warn', text: 'ขาดอีก 1', thumb: firstFrame?.path ?? lastFrame?.path, anchor: 'sc-storyboard' }
            : { state: 'todo', text: 'ยังไม่มีภาพ', anchor: 'sc-storyboard' }

  return {
    assets: !assets.length
      ? { state: 'warn', text: 'ยังไม่เลือก', detail: 'ยังไม่ได้เลือกตัวละครหรือสถานที่', anchor: 'sc-cast' }
      : missing.length
        ? { state: 'warn', text: `ขาด ${missing.length}`, detail: `ยังไม่มีภาพหลัก: ${missing.join(', ')}`, anchor: 'sc-cast' }
        : { state: 'done', text: `ครบ ${assets.length}`, anchor: 'sc-cast' },
    sbPrompt: sbPromptCell,
    sb: sbCell,
    vPrompt: !vp
      ? { state: 'todo', text: 'ยังไม่มี', anchor: 'sc-video' }
      : check && check.errors.length
        ? { state: 'warn', text: `ผิด ${check.errors.length} ข้อ`, detail: check.errors.join(' · '), anchor: 'sc-video' }
        : { state: 'done', text: check?.warnings.length ? `ผ่าน · เตือน ${check.warnings.length}` : 'ผ่าน', detail: check?.warnings.join(' · '), anchor: 'sc-video' },
    video: takes.length
      ? { state: 'done', text: `${takes.length} take`, anchor: 'sc-video' }
      : { state: 'todo', text: 'ยังไม่สร้าง', anchor: 'sc-video' },
    take: !takes.length
      ? { state: 'todo', text: '—', anchor: 'sc-video' }
      : activeIdx >= 0
        ? { state: 'done', text: takes[activeIdx].name || `take ${activeIdx + 1}`, anchor: 'sc-video' }
        : { state: 'warn', text: 'ยังไม่เลือก', detail: 'มีวิดีโอแล้วแต่ยังไม่ได้เลือก take ที่จะใช้', anchor: 'sc-video' },
  }
}

const ICON: Record<State, ReactElement> = {
  done: <CheckCircleFillIcon size={14} />,
  warn: <AlertIcon size={14} />,
  todo: <CircleIcon size={14} />,
  skip: <DashIcon size={14} />,
}
const STATE_LABEL: Record<State, string> = { done: 'เสร็จ', warn: 'ต้องแก้', todo: 'ยังไม่ทำ', skip: 'ไม่ใช้' }

export function ProgressBoard({ scenes, pools, videoModel, episodeId, isMv = false, onChanged }: { scenes: Scene[]; pools: Pools; videoModel: string; episodeId: string; isMv?: boolean; onChanged: () => void }) {
  const [onlyOpen, setOnlyOpen] = useState(false)
  const byId = useMemo(() => Object.fromEntries([...pools.characters, ...pools.locations, ...pools.props].map((a) => [a.id, a])), [pools])
  const audioById = useMemo(() => Object.fromEntries((pools.audios ?? []).map((a) => [a.id, a])), [pools.audios])
  const names = useMemo(() => Object.fromEntries(Object.values(byId).map((a) => [a.id, a.name])), [byId])
  const rows = useMemo(() => scenes.map((sc) => ({ sc, cells: rowFor(sc, pools, byId, names, videoModel, audioById, isMv) })), [scenes, pools, byId, names, videoModel, audioById, isMv])
  const ready = (cells: Record<ColKey, Cell>) => COLS.every((c) => cells[c.key].state === 'done' || cells[c.key].state === 'skip')
  const readyCount = rows.filter((r) => ready(r.cells)).length
  const shown = onlyOpen ? rows.filter((r) => !ready(r.cells)) : rows
  const count = (k: ColKey) => {
    const used = rows.filter((r) => r.cells[k].state !== 'skip')
    return `${used.filter((r) => r.cells[k].state === 'done').length}/${used.length}`
  }
  const pct = scenes.length ? Math.round((readyCount / scenes.length) * 100) : 0

  if (!scenes.length) return <Text as="p" className="muted">ยังไม่มีซีน — เพิ่มซีนในแท็บ "ซีน" ก่อน</Text>

  return (
    <div className="progress-board">
      <div className="pb-summary">
        <div>
          <Text as="div" weight="semibold">เสร็จครบทุกขั้น {readyCount}/{scenes.length} ซีน</Text>
          <div className="pb-bar" role="progressbar" aria-valuenow={pct} aria-valuemin={0} aria-valuemax={100} aria-label="ความคืบหน้าของตอน">
            <span style={{ width: `${pct}%` }} />
          </div>
        </div>
        <label className="pb-filter">
          <Checkbox checked={onlyOpen} onChange={(e) => setOnlyOpen(e.target.checked)} />
          <Text size="small">แสดงเฉพาะซีนที่ยังไม่ครบ</Text>
        </label>
      </div>

      <BudgetCard episodeId={episodeId} refreshKey={scenes} />

      <BatchQueue episodeId={episodeId} onChanged={onChanged} />

      <div className="pb-scroll">
        <table className="pb-table">
          <thead>
            <tr>
              <th scope="col" className="pb-scene">ซีน</th>
              {COLS.map((c) => (
                <th key={c.key} scope="col" title={c.hint || undefined}>
                  {c.label}
                  <span className="pb-count">{count(c.key)}</span>
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {shown.map(({ sc, cells }) => {
              const n = scenes.indexOf(sc) + 1
              const vm = normalizeVideoMode(sc.data.videoMode, !!(sc.data.lastFrame as { path?: string } | null | undefined)?.path)
              return (
                <tr key={sc.id} className={ready(cells) ? 'ready' : ''}>
                  <th scope="row" className="pb-scene">
                    <Link to={`scenes/${sc.id}`}>
                      <span className="pb-num">{n}</span>
                      <span className="pb-title">{sc.title || 'ไม่มีชื่อ'}</span>
                    </Link>
                    <span className="row-gap">
                      <span className="muted small">{sc.duration} วิ</span>
                      <Label size="small" variant={vm === 'reference' ? 'secondary' : 'accent'}>
                        {vm === 'image' ? 'Image' : vm === 'start-end' ? 'Start→End' : 'Ref'}
                      </Label>
                    </span>
                  </th>
                  {COLS.map((c) => {
                    const cell = cells[c.key]
                    return (
                      <td key={c.key} className={`pb-cell ${cell.state}`}>
                        <Link
                          to={`scenes/${sc.id}#${cell.anchor}`}
                          title={[`${STATE_LABEL[cell.state]}: ${cell.text}`, cell.detail].filter(Boolean).join('\n')}
                          aria-label={`ซีน ${n} ${c.label}: ${STATE_LABEL[cell.state]} ${cell.text}`}
                        >
                          {cell.thumb ? <img {...thumbProps(cell.thumb, 160)} alt="" /> : ICON[cell.state]}
                          <span>{cell.text}</span>
                        </Link>
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>
      {onlyOpen && shown.length === 0 && <Text as="p" className="muted">ทุกซีนพร้อมแล้ว</Text>}
      <Text as="p" size="small" className="muted">กดช่องไหนก็ได้เพื่อไปที่ขั้นนั้นของซีน · ชี้ค้างที่ช่องสีเหลืองเพื่อดูว่าต้องแก้อะไร</Text>
    </div>
  )
}
