import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams, useSearchParams } from 'react-router-dom'
import {
  Button, Checkbox, Flash, FormControl, Heading, Label, SegmentedControl, Select, Spinner, Text, TextInput, Textarea, UnderlineNav,
} from '@primer/react'
import {
  ChevronDownIcon, ChevronRightIcon, PlusIcon, TrashIcon, GrabberIcon, ListUnorderedIcon, AppsIcon,
  ImageIcon, SparklesFillIcon, PlayIcon, ClockIcon, FileIcon, VideoIcon, UploadIcon, ChecklistIcon, AlertIcon,
  CheckCircleFillIcon, ScreenFullIcon, StarFillIcon, StarIcon, WorkflowIcon, XIcon,
} from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { ChipsInput, SaveIndicator } from '../components/inputs.tsx'
import { ProgressBoard } from '../components/ProgressBoard.tsx'
import { EpisodePlayer } from '../components/EpisodePlayer.tsx'
import { PromptHistoryButton } from '../components/PromptHistory.tsx'
import { ContinueFromPrev } from '../components/ContinueFromPrev.tsx'
import { GenerateVideoDialog, TakesGallery } from '../components/video.tsx'
import { TakeReview } from '../components/TakeReview.tsx'
import { StoryboardViewer } from '../components/StoryboardViewer.tsx'
import { api4, fileUrl, frameTarget, thumbProps, type TakeNote, type TakeRef, type TakeReviewResult, DATA_CHANGED } from '../api.ts'
import { ConfirmDelete, LoadError } from '../components/dialogs.tsx'
import { GenerateImageDialog, VersionGallery } from '../components/generate.tsx'
import { api2, api3, type VersionRef } from '../api.ts'

// the video model in Settings decides the prompt format and checker (read when a scene editor opens)
function useVideoModel() {
  const [m, setM] = useState('')
  useEffect(() => {
    let alive = true
    api2.settings().then((r) => alive && setM(r.settings.videoModel)).catch(() => undefined)
    return () => { alive = false }
  }, [])
  return m
}
import { SuggestSceneDialog, SuggestPartDialog, PromptBox, ValidationView, RefList } from '../components/suggest.tsx'
import { sceneRefs, validateForModel, validateI2VPrompt, normalizeVideoMode, audioRefTag, GEMINI_OMNI, WAN_30, MAGI_2, HAPPY_WAN, type VideoMode } from '../../../shared/validate.ts'
import { api } from '../api.ts'
import { useAutosave, useLoad } from '../hooks.ts'
import { useSortable } from '../components/sortable.ts'
import { mainImage, landmarkImage, outfitList, outfitImage, sceneOutfit, castImage, sceneLocSend, locLayerImage, LOC_LAYERS, type LocLayer } from '../../../shared/mainImage.ts'
import { LAYER_INFO } from '../components/LocationLayers.tsx'
import { sceneLayout, autoLayout, layoutsFor, layoutAdvice, maxPanels, sheetStyle, scenePick, STYLE_OPTIONS, SHOT_COUNTS, sceneShotCount, SPLIT_BY_SHOTS, SPLIT_BY_LENGTH, sceneSplit, type Layout } from '../../../shared/storyboardLayout.ts'
import { MOOD_OPTIONS, isMvProject, isSongAudio, sceneHasSongAudio, sceneMood } from '../../../shared/fields.ts'
import type { Asset, Data, Episode, Scene } from '../../../shared/types.ts'

export interface Pools {
  characters: Asset[]
  locations: Asset[]
  props: Asset[]
  audios: Asset[]
}

type View = 'list' | 'grid'
const readView = (): View => {
  try { return localStorage.getItem('ss.sceneView') === 'grid' ? 'grid' : 'list' } catch { return 'list' }
}
const sceneThumb = (sc: Scene) =>
  (sc.data.activeStoryboard as string | undefined) ?? ((sc.data.storyboards as VersionRef[] | undefined) ?? []).at(-1)?.path

/**
 * Storyboard set-up, in task order: split (three visible choices — by length, by the shot count from the script tab,
 * or a grid the user sets) and the drawing style. Each choice states its result in its own label.
 */
function StoryboardSetup({ scene, model, onPick, onPickStyle, onGoSetup, written, onRewrite }: { scene: Scene; model: string; onPick: (id: string | null) => void; onPickStyle: (id: string | null) => void; onGoSetup: () => void; written: number; onRewrite: () => void }) {
  const uid = useId()
  if (!model) return null
  const { layout, note } = sceneLayout(scene, model)
  const shots = sceneShotCount(scene)
  const picked = sceneSplit(scene)
  const grids = layoutsFor(model)
  const split: 'length' | 'shots' | 'custom' = picked === SPLIT_BY_SHOTS && shots ? 'shots' : grids.some((l) => l.id === picked) ? 'custom' : 'length'
  const st = sheetStyle(model, scenePick(scene))
  const grid = (l: Layout) => `${l.panels} ช่อง · ${l.cols} คอลัมน์ × ${l.rows} แถว`
  const byLength = autoLayout(scene.duration, model)
  const per = (n: number) => Math.floor(scene.duration / n) // whole seconds, rounded down
  const choice = (id: typeof split, title: string, desc: string, onSelect: () => void, disabled = false) => (
    <label className={`mode-card${split === id ? ' on' : ''}${disabled ? ' disabled' : ''}`}>
      <input type="radio" name={`sb-split-${uid}`} checked={split === id} disabled={disabled} onChange={onSelect} />
      <span>
        <b>{title}</b>
        <span className="muted small">{desc}</span>
      </span>
    </label>
  )
  return (
    <div className="sb-setup">
      <fieldset className="mode-pick sb-split">
        <legend>แบ่ง storyboard</legend>
        {choice('length', 'ตามความยาวคลิป', `${scene.duration} วินาที → ${byLength.panels} ช่อง · ช่องละประมาณ ${per(byLength.panels)} วินาที`, () => onPick(SPLIT_BY_LENGTH))}
        {choice(
          'shots',
          'ตามจำนวนช็อต',
          shots ? `${shots} ช็อต → ${shots} ช่อง · 1 ช่อง = ภาพแรกของ 1 ช็อต` : 'ยังไม่ได้ใส่จำนวนช็อตในแท็บบทและองค์ประกอบ',
          () => onPick(SPLIT_BY_SHOTS),
          !shots,
        )}
        {choice('custom', 'กำหนดเอง', split === 'custom' ? grid(layout) : 'เลือกจำนวนช่องและการจัดเรียงเอง', () => onPick(split === 'custom' ? picked : byLength.id))}
      </fieldset>
      {!shots && (
        <Button size="small" variant="invisible" className="sb-inline-link" onClick={onGoSetup}>ไปใส่จำนวนช็อต</Button>
      )}
      {split === 'custom' && (
        <FormControl>
          <FormControl.Label>จำนวนช่อง</FormControl.Label>
          <Select block value={layout.id} onChange={(e) => onPick(e.target.value)}>
            {grids.map((l) => <Select.Option key={l.id} value={l.id}>{grid(l)}</Select.Option>)}
          </Select>
        </FormControl>
      )}
      {note && <Text as="p" size="small" className="attention"><AlertIcon size={12} /> {note}</Text>}
      {written > 0 && written !== layout.panels && (
        <div className="sb-mismatch">
          <Text size="small" className="attention"><AlertIcon size={12} /> prompt ตอนนี้มี {written} ช่อง ไม่ตรงกับ {layout.panels} ช่องที่เลือก</Text>
          <Button size="small" onClick={onRewrite}>ให้ AI ร่าง prompt ใหม่ {layout.panels} ช่อง</Button>
        </div>
      )}
      <FormControl>
        <FormControl.Label>สไตล์ภาพ</FormControl.Label>
        <Select block value={scenePick(scene) ?? ''} onChange={(e) => onPickStyle(e.target.value || null)}>
          <Select.Option value="">ตามโมเดลวิดีโอ — {sheetStyle(model).label}</Select.Option>
          {STYLE_OPTIONS.map((o) => <Select.Option key={o.id} value={o.id}>{o.label}</Select.Option>)}
        </Select>
        {st.caption && <FormControl.Caption>แถบข้อความใต้ช่องจะถูกตัดออกก่อนส่งเข้าโมเดลวิดีโอ</FormControl.Caption>}
      </FormControl>
    </div>
  )
}

/** Unified per-character row in a scene: avatar + name + optional outfit picker + acting/emotion input. */
function SceneCastDetails({
  scene, cast, onOutfit, onActing,
}: {
  scene: Scene
  cast: Asset[]
  onOutfit: (map: Record<string, string>) => void
  onActing: (map: Record<string, string>) => void
}) {
  const { sid } = useParams()
  const uid = useId()
  if (!cast.length) return null
  const outfits = (scene.data.outfits as Record<string, string> | undefined) ?? {}
  const acting = (scene.data.acting as Record<string, string> | undefined) ?? {}
  return (
    <div className="scene-cast-list">
      <Text as="div" size="small" className="muted">
        ปรับชุดและอารมณ์ / การแสดงของแต่ละตัวละคร (ไม่บังคับ — ส่งเข้า prompt storyboard, วิดีโอ และตรวจ take)
      </Text>
      {cast.map((c) => {
        const o = sceneOutfit(scene, c)
        const img = castImage(scene, c)
        const hasOutfits = outfitList(c).length > 0
        return (
          <div key={c.id} className="scene-cast-item">
            <div className="scene-cast-row">
              <span className="chip-thumb">{img ? <img {...thumbProps(img.path, 160)} alt="" /> : <ImageIcon size={14} />}</span>
              <label className="scene-cast-name" htmlFor={`${uid}-${c.id}-act`}>{c.name}</label>
              {hasOutfits && (
                <Select
                  size="small"
                  aria-label={`ชุดของ ${c.name}`}
                  value={o?.id ?? ''}
                  onChange={(e) => {
                    const next = { ...outfits }
                    if (e.target.value) next[c.id] = e.target.value
                    else delete next[c.id]
                    onOutfit(next)
                  }}
                >
                  <Select.Option value="">ชุดหลัก</Select.Option>
                  {outfitList(c).map((x) => (
                    <Select.Option key={x.id} value={x.id}>
                      {x.name}{outfitImage(c, x.id) ? '' : ' (ใช้ภาพหลัก)'}
                    </Select.Option>
                  ))}
                </Select>
              )}
              <Textarea
                id={`${uid}-${c.id}-act`}
                rows={2}
                resize="vertical"
                className="scene-acting-input"
                aria-label={`การแสดงของ ${c.name}`}
                value={acting[c.id] ?? ''}
                placeholder="อารมณ์ / การแสดงในซีน (ไม่บังคับ) เช่น พูดเสียงสั่น หลบตา"
                onChange={(e) => {
                  const next = { ...acting }
                  if (e.target.value) next[c.id] = e.target.value
                  else delete next[c.id]
                  onActing(next)
                }}
              />
            </div>
            {(!img || (o && img.byText)) && (
              <div className="scene-cast-note">
                {!img && <Text size="small" className="attention"><AlertIcon size={12} /> {c.name} ยังไม่มีภาพหลัก</Text>}
                {o && img?.byText && (
                  <Text size="small" className="muted">
                    ใช้ภาพหลักของ {c.name} และบอกชุดเป็นคำ · <Link to={`/series/${sid}/characters/${c.id}#outfits`}>เพิ่มภาพชุด</Link>
                  </Text>
                )}
              </div>
            )}
          </div>
        )
      })}
    </div>
  )
}

/** Small main-image thumbnail for picker chips (placeholder icon when the asset has none). */
function ChipThumb({ a }: { a: Asset }) {
  const m = mainImage(a)
  return <span className="chip-thumb">{m ? <img {...thumbProps(m.path, 160)} alt="" /> : <ImageIcon size={14} />}</span>
}

const fmtTime = (s: number) => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`

export default function EpisodePage() {
  const { eid = '' } = useParams()
  const { series, reloadEpisodes } = useSeries()
  const nav = useNavigate()
  const { data: ep, setData: setEp, error, reload: reloadEp } = useLoad(() => api.getEpisode(eid), [eid])
  const { data: scenes, setData: setScenes, reload: reloadScenes, error: scenesError } = useLoad(() => api.listScenes(eid), [eid])
  const [poolsKey, setPoolsKey] = useState(0)
  const { data: pools, error: poolsError } = useLoad<Pools>(
    async () => {
      const [characters, locations, props, audios] = await Promise.all([
        api.listAssets(series.id, 'characters'),
        api.listAssets(series.id, 'locations'),
        api.listAssets(series.id, 'props'),
        api.listAssets(series.id, 'audios'),
      ])
      return { characters, locations, props, audios }
    },
    [series.id, eid, poolsKey],
  )
  const [open, setOpen] = useState<string | null>(null)
  const [sbViewerSceneId, setSbViewerSceneId] = useState<string | null>(null)
  const [params, setParams] = useSearchParams()
  type Tab = 'details' | 'scenes' | 'progress' | 'watch'
  const tab: Tab = (['details', 'progress', 'watch'] as const).find((t) => t === params.get('tab')) ?? 'scenes'
  const setTab = (t: Tab) => setParams(t === 'scenes' ? {} : { tab: t }, { replace: true })
  const videoModel = useVideoModel()
  const [view, setViewState] = useState<View>(readView)
  const setView = (v: View) => {
    setViewState(v)
    try { localStorage.setItem('ss.sceneView', v) } catch { /* per-browser preference only */ }
  }
  const sortable = useSortable(scenes?.map((x) => x.id) ?? [], (ids) => {
    if (!scenes) return
    setScenes(ids.map((id) => scenes.find((x) => x.id === id)!)) // show the new order at once
    api.reorderScenes(eid, ids).then(setScenes).catch(() => void reloadScenes())
  })
  useEffect(() => {
    const h = () => {
      void reloadEp()
      void reloadScenes()
      setPoolsKey((n) => n + 1)
    }
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reloadEp, reloadScenes])
  const [delEp, setDelEp] = useState(false)
  const epSave = useAutosave<{ title?: string; data?: Data }>(async (p) => {
    await api.updateEpisode(eid, p)
    if (p.title !== undefined) await reloadEpisodes()
  })

  const loadError = error ?? scenesError ?? poolsError
  if (loadError)
    return (
      <LoadError
        message={loadError}
        onRetry={() => {
          void reloadEp()
          void reloadScenes()
          setPoolsKey((n) => n + 1)
        }}
      />
    )
  if (!ep || !scenes || !pools) return <Spinner />

  const total = scenes.reduce((n, s) => n + s.duration, 0)
  const patchEp = (p: { title?: string; data?: Data }) => {
    setEp({ ...ep, title: p.title ?? ep.title, data: { ...ep.data, ...p.data } } as Episode)
    epSave.queue(p)
  }
  const addScene = async () => {
    const s = await api.createScene(eid, `ซีน ${scenes.length + 1}`)
    setScenes([...scenes, s])
    setOpen(s.id)
  }

  const ordered = sortable.order.map((id) => scenes.find((x) => x.id === id)).filter(Boolean) as Scene[]

  return (
    <div className="page scene-page-wrap">
      <div className="page-head ep-head">
        <div className="row-gap">
          <Label size="large" variant="accent">EP{String(ep.number).padStart(2, '0')}</Label>
          <Heading as="h1" variant="medium">
            {ep.title}
          </Heading>
        </div>
        <SaveIndicator state={epSave.state} />
      </div>

      <UnderlineNav aria-label="ส่วนของตอน" className="ep-tabs" hideIconsBreakpoint={null}>
        <UnderlineNav.Item href="?" aria-current={tab === 'scenes' ? 'page' : undefined} icon={VideoIcon} counter={scenes.length}
          onSelect={(e) => { e.preventDefault(); setTab('scenes') }}>
          ซีน
        </UnderlineNav.Item>
        <UnderlineNav.Item href="?tab=progress" aria-current={tab === 'progress' ? 'page' : undefined} icon={ChecklistIcon}
          onSelect={(e) => { e.preventDefault(); setTab('progress') }}>
          ความคืบหน้า
        </UnderlineNav.Item>
        <UnderlineNav.Item href="?tab=watch" aria-current={tab === 'watch' ? 'page' : undefined} icon={PlayIcon}
          onSelect={(e) => { e.preventDefault(); setTab('watch') }}>
          ดูทั้งตอน
        </UnderlineNav.Item>
        <UnderlineNav.Item href="?tab=details" aria-current={tab === 'details' ? 'page' : undefined} icon={FileIcon}
          onSelect={(e) => { e.preventDefault(); setTab('details') }}>
          รายละเอียดตอน
        </UnderlineNav.Item>
      </UnderlineNav>

      {tab === 'watch' && <EpisodePlayer episodeId={ep.id} scenes={scenes} audios={pools.audios} isMv={isMvProject(series.data)} />}
      {tab === 'progress' && <ProgressBoard scenes={scenes} pools={pools} videoModel={videoModel} isMv={isMvProject(series.data)} episodeId={ep.id} onChanged={() => void reloadScenes()} />}

      {tab === 'details' && (
        <>
          <section className="box">
            <div className="box-body">
              <FormControl>
                <FormControl.Label>ชื่อตอน</FormControl.Label>
                <TextInput block value={ep.title} onChange={(e) => patchEp({ title: e.target.value })} />
              </FormControl>
              <FormControl>
                <FormControl.Label>เรื่องย่อตอน</FormControl.Label>
                <Textarea block rows={8} resize="vertical" value={String(ep.data.synopsis ?? '')} onChange={(e) => patchEp({ data: { synopsis: e.target.value } })} />
              </FormControl>
            </div>
          </section>
          <section className="box danger-zone">
            <div className="box-body row-between">
              <span>ลบตอนนี้พร้อมทุกซีน</span>
              <Button variant="danger" leadingVisual={TrashIcon} onClick={() => setDelEp(true)}>
                ลบตอน
              </Button>
            </div>
          </section>
        </>
      )}

      {tab === 'scenes' && (
        <>
          <div className="scene-toolbar">
            <Text className="muted">
              {scenes.length} ซีน · รวม {fmtTime(total)}
              {scenes.length > 1 && <span className="hint"> · ลากเพื่อสลับลำดับ</span>}
            </Text>
            <span className="spacer" />
            {scenes.length > 0 && (
              <Button
                size="small"
                leadingVisual={ScreenFullIcon}
                onClick={() => setSbViewerSceneId(ordered.find((s) => !!sceneThumb(s))?.id ?? ordered[0]?.id ?? null)}
              >
                ดู Storyboard ทุกซีน
              </Button>
            )}
            <SegmentedControl aria-label="มุมมองซีน" size="small" onChange={(i) => setView(i === 0 ? 'list' : 'grid')}>
              <SegmentedControl.IconButton icon={ListUnorderedIcon} aria-label="แบบรายการ" selected={view === 'list'} />
              <SegmentedControl.IconButton icon={AppsIcon} aria-label="แบบตาราง" selected={view === 'grid'} />
            </SegmentedControl>
            <Button leadingVisual={PlusIcon} onClick={addScene}>
              เพิ่มซีน
            </Button>
          </div>

          {scenes.length === 0 && (
            <div className="blank">
              <Text className="muted">ยังไม่มีซีนในตอนนี้</Text>
              <Button variant="primary" leadingVisual={PlusIcon} onClick={addScene}>
                เพิ่มซีนแรก
              </Button>
            </div>
          )}

          {view === 'list' ? (
            <div className="scene-list">
              {ordered.map((s, i) => (
                <SceneCard
                  key={s.id}
                  scene={s}
                  index={i}
                  pools={pools}
                  isMv={isMvProject(series.data)}
                  open={open === s.id}
                  dragging={sortable.dragId === s.id}
                  sortHandlers={sortable.handlers(s.id)}
                  onKeyMove={(e) => sortable.keyMove(s.id, e)}
                  onOpenStoryboardViewer={() => setSbViewerSceneId(s.id)}
                  onToggle={() => setOpen(open === s.id ? null : s.id)}
                  onChange={(ns) => setScenes(scenes.map((x) => (x.id === ns.id ? ns : x)))}
                  onDelete={async () => {
                    await api.deleteScene(s.id)
                    setScenes(scenes.filter((x) => x.id !== s.id))
                  }}
                />
              ))}
            </div>
          ) : (
            <div className="scene-tiles">
              {ordered.map((s, i) => {
                const thumb = sceneThumb(s)
                const loc = pools.locations.find((l) => l.id === s.locationId)
                const cast = s.characterIds.map((id) => pools.characters.find((c) => c.id === id)?.name).filter(Boolean) as string[]
                return (
                  <div
                    key={s.id}
                    className={`scene-tile${sortable.dragId === s.id ? ' dragging' : ''}`}
                    {...sortable.handlers(s.id)}
                  >
                    <Link to={`scenes/${s.id}`} className="scene-tile-open" draggable={false} aria-label={`เปิดซีน ${i + 1} ${s.title}`}>
                      <div className="scene-tile-thumb">
                        {thumb ? <img {...thumbProps(thumb, 320)} alt="" draggable={false} /> : <ImageIcon size={24} />}
                        <span className="scene-tile-num">{i + 1}</span>
                        <span className="scene-tile-dur"><ClockIcon size={12} /> {s.duration} วิ</span>
                      </div>
                      <div className="scene-tile-body">
                        <div className="scene-tile-title">{s.title || 'ไม่มีชื่อ'}</div>
                        <div className="scene-tile-meta">{[loc?.name, cast.join(', ')].filter(Boolean).join(' · ') || <span className="muted">ยังไม่ได้เลือกสถานที่และตัวละคร</span>}</div>
                      </div>
                    </Link>
                    {thumb && (
                      <button
                        type="button"
                        className="tile-sb-btn"
                        aria-label={`ดู Storyboard เต็มจอของซีน ${i + 1}`}
                        title="ดู Storyboard เต็มจอ / เลื่อนดูทุกซีน"
                        onClick={() => setSbViewerSceneId(s.id)}
                      >
                        <ScreenFullIcon size={13} />
                      </button>
                    )}
                    <span
                      className="grip tile-grip"
                      data-grip
                      tabIndex={0}
                      role="button"
                      aria-label={`ย้ายซีน ${i + 1} — กดลูกศรเพื่อเลื่อน`}
                      onKeyDown={(e) => sortable.keyMove(s.id, e)}
                    >
                      <GrabberIcon />
                    </span>
                  </div>
                )
              })}
            </div>
          )}
        </>
      )}

      {delEp && (
        <ConfirmDelete
          what={`ตอน "${ep.title}"`}
          detail={`ตอนนี้และซีนทั้งหมด ${scenes.length} ซีน จะถูกลบถาวร`}
          onClose={() => setDelEp(false)}
          onConfirm={async () => {
            await api.deleteEpisode(ep.id)
            await reloadEpisodes()
            nav('../../details', { relative: 'path' })
          }}
        />
      )}

      {sbViewerSceneId !== null && (
        <StoryboardViewer
          scenes={ordered}
          initialSceneId={sbViewerSceneId}
          episodeBaseUrl={`/series/${series.id}/episodes/${eid}`}
          onSetActiveStoryboard={async (sceneId, path) => {
            await api3.setActive('scene', sceneId, path)
            setScenes(scenes.map((x) => (x.id === sceneId ? { ...x, data: { ...x.data, activeStoryboard: path } } : x)))
          }}
          onClose={() => setSbViewerSceneId(null)}
        />
      )}
    </div>
  )
}

/** Google Flow (through the Chrome extension) and importing a downloaded clip as a take. */
function FlowBar({ scene, videoPrompt, onTake }: { scene: Scene; videoPrompt: string; onTake: () => Promise<void> }) {
  const [sent, setSent] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const file = useRef<HTMLInputElement>(null)
  const takes = ((scene.data.takes as TakeRef[] | undefined) ?? []).length
  // while a Flow job waits, look for the take the extension sends back
  useEffect(() => {
    if (!sent) return
    const t = setInterval(() => void onTake(), 5000)
    const stop = setTimeout(() => clearInterval(t), 30 * 60_000)
    return () => { clearInterval(t); clearTimeout(stop) }
  }, [sent, onTake])
  useEffect(() => { if (sent) setSent(null) }, [takes]) // eslint-disable-line react-hooks/exhaustive-deps
  return (
    <div className="flow-bar">
      <div className="row-gap wrap">
        <Button
          leadingVisual={SparklesFillIcon}
          disabled={!videoPrompt || busy}
          title="ส่ง prompt และภาพอ้างอิงไปที่แผง Series Studio ข้าง Google Flow — คุณกด Generate ใน Flow เอง"
          onClick={async () => {
            setErr(null)
            try { setSent((await api4.flowJob(scene.id)).id) } catch (e) { setErr((e as Error).message) }
          }}
        >
          ส่งไป Google Flow
        </Button>
        <Button leadingVisual={UploadIcon} disabled={busy} onClick={() => file.current?.click()}>
          นำเข้าวิดีโอ
        </Button>
        <input
          ref={file}
          type="file"
          accept="video/*"
          hidden
          onChange={async (e) => {
            const f = e.target.files?.[0]
            e.target.value = ''
            if (!f) return
            setBusy(true)
            setErr(null)
            try { await api4.importTake(scene.id, f); await onTake() } catch (er) { setErr((er as Error).message) } finally { setBusy(false) }
          }}
        />
      </div>
      {sent && (
        <Text as="p" size="small" className="muted">
          ส่งงานแล้ว — เปิด Google Flow แล้วกดไอคอน Series Studio เพื่อเปิดแผงข้าง กด "ใส่ลงใน Flow" แล้ว<b>กด Generate ใน Flow เอง</b> เสร็จแล้วกด "ส่งวิดีโอกลับ" ในแผง แล้วกด "ดาวน์โหลดสื่อ" ของคลิปใน Flow — take ใหม่จะขึ้นที่นี่เอง
        </Text>
      )}
      {err && <Flash variant="danger">{err}</Flash>}
    </div>
  )
}

type SceneTab = 'setup' | 'storyboard' | 'video' | 'review'
const SCENE_TABS: SceneTab[] = ['setup', 'storyboard', 'video', 'review']
const tabFromHash = (h: string): SceneTab =>
  h === '#sc-storyboard' ? 'storyboard' : h === '#sc-video' ? 'video' : h === '#sc-review' ? 'review' : 'setup'

export function SceneCard({
  scene, index, pools, isMv = false, open, dragging, sortHandlers, onKeyMove, onToggle, onChange, onDelete, onOpenStoryboardViewer, bare = false,
}: {
  /** render only the editor body (the scene page) */
  bare?: boolean
  /** whether the parent series is in MV mode */
  isMv?: boolean
  /** open full-screen storyboard viewer starting on this scene */
  onOpenStoryboardViewer?: () => void
  scene: Scene
  index: number
  pools: Pools
  open: boolean
  dragging: boolean
  sortHandlers?: React.HTMLAttributes<HTMLElement> & { 'data-sort-id': string }
  onKeyMove?: (e: React.KeyboardEvent) => void
  onToggle: () => void
  onChange: (s: Scene) => void
  onDelete: () => Promise<void>
}) {
  const { series } = useSeries()
  const nav = useNavigate()
  const { hash } = useLocation()
  const tabUid = useId()
  const [tab, setTab] = useState<SceneTab>(() => (open ? tabFromHash(hash) : 'setup'))
  useEffect(() => {
    if (open && hash) setTab(tabFromHash(hash))
  }, [open, hash])
  const tabRefs = useRef<Record<SceneTab, HTMLButtonElement | null>>({ setup: null, storyboard: null, video: null, review: null })
  const [reviewTakePath, setReviewTakePath] = useState<string | null>(null)
  const [reviewingPath, setReviewingPath] = useState<string | null>(null)
  const [reviewErr, setReviewErr] = useState<{ path: string; message: string } | null>(null)
  const [del, setDel] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  const [partDlg, setPartDlg] = useState<'video' | 'storyboard' | null>(null) // write one prompt on its own
  const [srcOpen, setSrcOpen] = useState(false) // "วิดีโอสร้างจาก" cards open
  const [generating, setGenerating] = useState<{ kind: 'scene' | 'frame'; id: string } | null>(null)
  const [videoOpen, setVideoOpen] = useState(false)
  const [running, setRunning] = useState<{ id: string; remote?: string; since: string } | null>(null)
  const [lastError, setLastError] = useState<string | null>(null)
  const sbFileInput = useRef<HTMLInputElement>(null)
  const [sbBusy, setSbBusy] = useState(false)
  const [sbDrag, setSbDrag] = useState(false)
  const [sbErr, setSbErr] = useState<string | null>(null)
  const useSb = scene.data.useStoryboard !== false
  // panels written in the prompt itself ("Panel 1: …"); the count saved by the last suggestion can be stale
  const panelCount = (() => {
    const nums = [...String(scene.data.storyboardPrompt ?? '').matchAll(/^\s*panel\s+(\d+)\s*[:.]/gim)].map((m) => Number(m[1]))
    return nums.length ? Math.max(...nums) : (scene.data.panels as number | undefined) ?? 0
  })()
  // track a running video generation for this scene (also after a page reload)
  const checkRunning = async () => {
    const gens = await api4.sceneGenerations(scene.id).catch(() => [])
    const vids = gens.filter((g) => g.media === 'video')
    const r = vids.find((g) => g.status === 'running')
    setRunning(r ? { id: r.id, remote: r.params.remoteStatus as string | undefined, since: r.createdAt } : null)
    const latest = vids[0]
    setLastError(latest?.status === 'error' ? latest.error : null)
    return !!r
  }
  useEffect(() => {
    if (!open) return
    let alive = true
    let timer: ReturnType<typeof setTimeout>
    const tick = async () => {
      const was = running
      const isRunning = await checkRunning()
      if (!alive) return
      if (was && !isRunning) {
        const fresh = (await api.listScenes(scene.episodeId)).find((x) => x.id === scene.id)
        if (fresh) onChange(fresh)
      }
      if (isRunning) timer = setTimeout(tick, 5000)
    }
    void tick()
    return () => { alive = false; clearTimeout(timer) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [open, running?.id])
  // the server renumbers @img in the video prompt when the attached images change (cast, location, props…):
  // take its rewritten prompt unless this save was the prompt itself
  const latest = useRef({ scene, onChange })
  latest.current = { scene, onChange }
  const runReview = async (path: string) => {
    if (reviewingPath) return
    const sid = scene.id
    setReviewingPath(path)
    setReviewErr(null)
    try {
      const r = await api4.reviewTake(sid, path)
      const cur = latest.current.scene
      if (cur.id === sid) {
        const prevReviews = (cur.data.takeReviews as Record<string, TakeReviewResult> | undefined) ?? {}
        latest.current.onChange({ ...cur, data: { ...cur.data, takeReviews: { ...prevReviews, [path]: r } } })
      }
    } catch (e) {
      setReviewErr({ path, message: (e as Error).message })
    } finally {
      setReviewingPath(null)
    }
  }
  const save = useAutosave<Partial<Scene>>(async (p) => {
    const r = await api.updateScene(scene.id, p)
    const cur = latest.current.scene
    if (!(p.data && 'videoPrompt' in p.data) && r.data.videoPrompt !== cur.data.videoPrompt)
      latest.current.onChange({ ...cur, data: { ...cur.data, videoPrompt: r.data.videoPrompt, videoRefs: r.data.videoRefs } })
    return r
  })
  const patch = (p: Partial<Scene>) => {
    onChange({ ...scene, ...p, data: p.data ? { ...scene.data, ...p.data } : scene.data })
    save.queue(p)
  }
  // an older prompt version was brought back on the server: take that prompt (and the @img snapshot) into the editor
  const restored = (field: 'storyboardPrompt' | 'videoPrompt') => (s: Scene) => {
    const cur = latest.current.scene
    latest.current.onChange({ ...cur, data: { ...cur.data, [field]: s.data[field], videoRefs: s.data.videoRefs } })
  }
  const runSb = async (fn: () => Promise<Scene>) => {
    setSbBusy(true)
    setSbErr(null)
    try {
      await save.flush()
      const fresh = await fn()
      latest.current.onChange({ ...latest.current.scene, data: fresh.data })
    } catch (e) {
      setSbErr((e as Error).message)
    } finally {
      setSbBusy(false)
    }
  }
  const uploadSb = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
    if (imgs.length) void runSb(() => api3.uploadStoryboards(scene.id, imgs))
  }
  const allNames = useMemo(
    () => Object.fromEntries([...pools.characters, ...pools.locations, ...pools.props].map((a) => [a.id, a.name])),
    [pools],
  )
  const locById = useMemo(() => Object.fromEntries(pools.locations.map((a) => [a.id, a])), [pools])
  const refs = useMemo(() => sceneRefs(scene, allNames, locById), [scene, allNames, locById])
  const audioById = useMemo(() => Object.fromEntries(pools.audios.map((a) => [a.id, a])), [pools.audios])
  const mvMode = useMemo(() => isMv || sceneHasSongAudio(scene.audioIds, audioById), [isMv, scene.audioIds, audioById])
  const videoPrompt = String(scene.data.videoPrompt ?? '')
  const videoModel = useVideoModel()
  const gemini = videoModel === GEMINI_OMNI
  const wan = videoModel === WAN_30
  const magi2 = videoModel === MAGI_2
  const happywan = videoModel === HAPPY_WAN
  const firstFrame = (scene.data.firstFrame as { path?: string; name?: string } | null | undefined) ?? null
  const lastFrame = (scene.data.lastFrame as { path?: string; name?: string } | null | undefined) ?? null
  const videoMode: VideoMode = normalizeVideoMode(scene.data.videoMode, !!lastFrame?.path)
  const frameReadyCount = videoMode === 'image' ? (firstFrame?.path ? 1 : 0) : (firstFrame?.path ? 1 : 0) + (lastFrame?.path ? 1 : 0)
  const prevFrame = (scene.data.prevFrame as { path?: string; fromTitle?: string } | null | undefined) ?? null
  const [frameBusy, setFrameBusy] = useState<'first' | 'last' | null>(null)
  const [frameErr, setFrameErr] = useState<string | null>(null)
  const firstFrameInput = useRef<HTMLInputElement>(null)
  const lastFrameInput = useRef<HTMLInputElement>(null)
  const uploadFrame = async (slot: 'first' | 'last', files: File[]) => {
    const f = files.find((x) => x.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(x.name))
    if (!f) return
    setFrameBusy(slot)
    setFrameErr(null)
    try {
      await save.flush()
      const fresh = await api4.uploadSceneFrame(scene.id, slot, f)
      latest.current.onChange({ ...latest.current.scene, data: fresh.data })
    } catch (e) {
      setFrameErr((e as Error).message)
    } finally {
      setFrameBusy(null)
    }
  }
  const clearFrame = async (slot: 'first' | 'last') => {
    setFrameBusy(slot)
    setFrameErr(null)
    try {
      await save.flush()
      const fresh = await api4.clearSceneFrame(scene.id, slot)
      latest.current.onChange({ ...latest.current.scene, data: fresh.data })
    } catch (e) {
      setFrameErr((e as Error).message)
    } finally {
      setFrameBusy(null)
    }
  }
  const validation = useMemo(
    () =>
      videoPrompt && videoModel
        ? videoMode === 'image'
          ? validateI2VPrompt(videoPrompt, scene.duration, false, mvMode)
          : videoMode === 'start-end'
            ? validateI2VPrompt(videoPrompt, scene.duration, true, mvMode)
            : validateForModel(videoModel, videoPrompt, refs, scene.duration, (scene.audioIds ?? []).length, mvMode)
        : null,
    [videoMode, videoModel, videoPrompt, refs, scene.duration, scene.audioIds, mvMode],
  )
  const location = pools.locations.find((l) => l.id === scene.locationId)
  const landmarks = (location?.data.landmarks as string[] | undefined) ?? []
  const names = (ids: string[], pool: Asset[]) => ids.map((id) => pool.find((a) => a.id === id)?.name).filter(Boolean) as string[]

  // keep the duration text box free to edit; commit whole seconds on blur
  const [durText, setDurText] = useState(String(scene.duration))
  useEffect(() => {
    setDurText(String(scene.duration))
  }, [scene.duration])

  const castNames = useMemo(() => names(scene.characterIds, pools.characters), [scene.characterIds, pools.characters])
  const castAssets = useMemo(
    () => scene.characterIds.map((id) => pools.characters.find((c) => c.id === id)).filter((c): c is Asset => !!c),
    [scene.characterIds, pools.characters],
  )
  const ownMoodTags = useMemo(
    () => (Array.isArray(scene.data.moodTags) ? (scene.data.moodTags as unknown[]).map((x) => String(x).trim()).filter(Boolean) : []),
    [scene.data.moodTags],
  )
  const ownMoodNote = String(scene.data.moodNote ?? '')
  const resolvedMood = useMemo(() => sceneMood(scene.data, series.data), [scene.data, series.data])
  // which location layer pictures this scene sends (look / isometric / plan), ticked in the location section
  const locSend = useMemo(() => (location ? sceneLocSend(scene, location) : { look: false, iso: false, plan: false }), [scene, location])
  const missingAssets = useMemo(() => {
    let n = castAssets.filter((c) => !castImage(scene, c)).length
    if (location) {
      const anyLayer = LOC_LAYERS.some((l) => locSend[l] && locLayerImage(location, l))
      if (!anyLayer && !scene.landmarks.some((m) => !!landmarkImage(location, m))) n += 1
    }
    n += scene.propIds.filter((id) => {
      const p = pools.props.find((x) => x.id === id)
      return p && !mainImage(p)
    }).length
    return n
  }, [castAssets, scene, location, locSend, pools.props])
  const sbVersions = (scene.data.storyboards as VersionRef[] | undefined) ?? []
  const activeSbPath = sceneThumb(scene)
  const activeSb = (activeSbPath && sbVersions.find((v) => v.path === activeSbPath)) || sbVersions.at(-1)
  const takes = (scene.data.takes as TakeRef[] | undefined) ?? []
  const activeTakePath = scene.data.activeTake as string | undefined
  const hasActiveTake = takes.some((t) => t.path === activeTakePath)
  const currentTake = takes.find((t) => t.path === activeTakePath) ?? takes[takes.length - 1]
  const takeReviews = (scene.data.takeReviews as Record<string, TakeReviewResult> | undefined) ?? {}
  const activeTakeReview = currentTake ? takeReviews[currentTake.path] : undefined
  const reviewedTakesCount = takes.filter((t) => !!takeReviews[t.path]).length
  const selectedReviewTake = takes.find((t) => t.path === reviewTakePath) ?? currentTake
  const switchTab = (next: SceneTab) => {
    setTab(next)
    tabRefs.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const openReviewFor = (path: string) => {
    setReviewTakePath(path)
    switchTab('review')
  }
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = SCENE_TABS.indexOf(tab)
    let next: SceneTab | null = null
    if (e.key === 'ArrowRight') next = SCENE_TABS[(idx + 1) % SCENE_TABS.length]
    else if (e.key === 'ArrowLeft') next = SCENE_TABS[(idx - 1 + SCENE_TABS.length) % SCENE_TABS.length]
    else if (e.key === 'Home') next = SCENE_TABS[0]
    else if (e.key === 'End') next = SCENE_TABS[SCENE_TABS.length - 1]
    if (!next) return
    e.preventDefault()
    switchTab(next)
    requestAnimationFrame(() => tabRefs.current[next!]?.focus())
  }

  return (
    <section className={bare ? 'scene-bare' : `box scene${open ? ' open' : ''}${dragging ? ' dragging' : ''}`} data-sort-id={bare ? undefined : scene.id}>
      {!bare && (
      <div className="scene-head" {...sortHandlers} data-sort-id={undefined}>
        <span className="grip" data-grip tabIndex={0} role="button" aria-label={`ย้ายซีน ${index + 1} — กดลูกศรขึ้นลงเพื่อเลื่อน`} onKeyDown={onKeyMove}>
          <GrabberIcon />
        </span>
        <button type="button" className="scene-toggle" onClick={onToggle} aria-expanded={open}>
          {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
          <span className="scene-num">{index + 1}</span>
          <span className="scene-title">{scene.title || 'ไม่มีชื่อ'}</span>
        </button>
        <div className="scene-meta">
          <span className="muted"><ClockIcon size={12} /> {scene.duration} วิ</span>
          {resolvedMood.tags.slice(0, 2).map((t) => (
            <Label key={t} variant={resolvedMood.inherited ? 'secondary' : 'attention'} title={resolvedMood.inherited ? 'Mood พื้นฐานของซีรีส์' : 'Mood ของซีน'}>
              {t}
            </Label>
          ))}
          {resolvedMood.tags.length > 2 && <Label variant="secondary">+{resolvedMood.tags.length - 2}</Label>}
          {location && <Label>{location.name}</Label>}
          {castNames.slice(0, 3).map((n) => (
            <Label key={n} variant="accent">{n}</Label>
          ))}
          {castNames.length > 3 && <Label>+{castNames.length - 3}</Label>}
          <SaveIndicator state={save.state} />
        </div>
      </div>
      )}

      {open && (
        <div className={bare ? 'scene-body' : 'box-body scene-body'}>
          <div className="scene-tabrow">
          <div className="scene-tablist" role="tablist" aria-label="ส่วนของซีน" onKeyDown={onTabKeyDown}>
            <button
              ref={(el) => { tabRefs.current.setup = el }}
              type="button"
              role="tab"
              id={`${tabUid}-setup`}
              className="scene-tab"
              aria-selected={tab === 'setup'}
              tabIndex={tab === 'setup' ? 0 : -1}
              onClick={() => switchTab('setup')}
            >
              1 บท
              {missingAssets > 0 ? (
                <span className="scene-tab-badge warn">ขาดภาพ {missingAssets}</span>
              ) : (castAssets.length > 0 || !!location) ? (
                <span className="scene-tab-badge ok" aria-label="พร้อม"><CheckCircleFillIcon size={12} /></span>
              ) : null}
            </button>
            <button
              ref={(el) => { tabRefs.current.storyboard = el }}
              type="button"
              role="tab"
              id={`${tabUid}-storyboard`}
              className="scene-tab"
              aria-selected={tab === 'storyboard'}
              tabIndex={tab === 'storyboard' ? 0 : -1}
              onClick={() => switchTab('storyboard')}
            >
              {videoMode === 'reference' && !useSb ? (
                <>2 ภาพ</>
              ) : videoMode === 'reference' ? (
                <>
                  2 Storyboard
                  {sbVersions.length > 0 ? (
                    <span className="scene-tab-badge ok" aria-label={`มี ${sbVersions.length} เวอร์ชัน`}><CheckCircleFillIcon size={12} /></span>
                  ) : (
                    <span className="scene-tab-badge warn">ขาดภาพ</span>
                  )}
                </>
              ) : videoMode === 'image' ? (
                <>
                  2 ภาพแรก
                  {firstFrame?.path ? (
                    <span className="scene-tab-badge ok">พร้อม</span>
                  ) : (
                    <span className="scene-tab-badge warn">ขาดภาพ</span>
                  )}
                </>
              ) : (
                <>
                  2 ภาพเริ่ม–จบ
                  {frameReadyCount === 2 ? (
                    <span className="scene-tab-badge ok">2/2</span>
                  ) : (
                    <span className="scene-tab-badge warn">{frameReadyCount}/2</span>
                  )}
                </>
              )}
            </button>
            <button
              ref={(el) => { tabRefs.current.video = el }}
              type="button"
              role="tab"
              id={`${tabUid}-video`}
              className="scene-tab"
              aria-selected={tab === 'video'}
              tabIndex={tab === 'video' ? 0 : -1}
              onClick={() => switchTab('video')}
            >
              3 วิดีโอ
              {validation?.errors.length ? (
                <span className="scene-tab-badge warn">ผิด {validation.errors.length}</span>
              ) : takes.length > 0 ? (
                <span className={`scene-tab-badge${hasActiveTake ? ' ok' : ''}`}>{takes.length} take{hasActiveTake ? ' ✓' : ''}</span>
              ) : null}
            </button>
            <button
              ref={(el) => { tabRefs.current.review = el }}
              type="button"
              role="tab"
              id={`${tabUid}-review`}
              className="scene-tab"
              aria-selected={tab === 'review'}
              tabIndex={tab === 'review' ? 0 : -1}
              onClick={() => switchTab('review')}
            >
              4 ตรวจ
              {reviewingPath ? (
                <span className="scene-tab-badge">กำลังตรวจ…</span>
              ) : activeTakeReview ? (
                <span className={`scene-tab-badge ${activeTakeReview.score >= 8 ? 'ok' : activeTakeReview.score >= 5 ? 'warn' : 'danger'}`}>
                  {activeTakeReview.score}/10
                </span>
              ) : reviewedTakesCount > 0 ? (
                <span className="scene-tab-badge">{reviewedTakesCount}/{takes.length}</span>
              ) : null}
            </button>
          </div>
            <div className="scene-tabrow-actions">
              {bare && <SaveIndicator state={save.state} />}
              {!bare && (
                <Button
                  size="small"
                  variant="invisible"
                  leadingVisual={WorkflowIcon}
                  onClick={async () => {
                    await save.flush()
                    nav(`/series/${series.id}/episodes/${scene.episodeId}/scenes/${scene.id}/canvas`)
                  }}
                >
                  มุมมองกระดาน
                </Button>
              )}
            </div>
          </div>

          {tab === 'setup' && (
            <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-setup`}>
              <div className="scene-group-head">
                <h3 className="scene-group-title">เรื่องในซีน</h3>
                <Button
                  size="small"
                  leadingVisual={SparklesFillIcon}
                  title="AI แนะนำ Mood และการแสดง แล้วร่าง prompt storyboard และวิดีโอให้พร้อมกัน — คุณเลือกเองว่าจะใช้ส่วนไหน"
                  onClick={async () => { await save.flush(); setSuggesting(true) }}
                >
                  ให้ AI ร่างทั้งซีน
                </Button>
              </div>
              <div className="scene-grid">
                <FormControl>
                  <FormControl.Label>ชื่อซีน</FormControl.Label>
                  <TextInput block value={scene.title} onChange={(e) => patch({ title: e.target.value })} />
                </FormControl>
                <FormControl>
                  <FormControl.Label>ความยาว (วินาที)</FormControl.Label>
                  <TextInput
                    type="number"
                    min={1}
                    step={1}
                    value={durText}
                    onChange={(e) => setDurText(e.target.value)}
                    onBlur={() => {
                      const n = Math.max(1, Math.floor(Number(durText) || 1)) // whole seconds, rounded down
                      setDurText(String(n))
                      if (n !== scene.duration) patch({ duration: n })
                    }}
                  />
                  <FormControl.Caption>ใส่เป็นวินาทีเต็ม</FormControl.Caption>
                </FormControl>
                <FormControl>
                  <FormControl.Label>จำนวนช็อต</FormControl.Label>
                  <Select value={sceneShotCount(scene) ? String(sceneShotCount(scene)) : ''} onChange={(e) => patch({ data: { shotCount: e.target.value ? Number(e.target.value) : null } })}>
                    <Select.Option value="">ไม่ระบุ</Select.Option>
                    {SHOT_COUNTS.map((n) => <Select.Option key={n} value={String(n)}>{n} ช็อต</Select.Option>)}
                  </Select>
                  <FormControl.Caption>ใช้แบ่ง storyboard ตามจำนวนช็อต (แท็บ Storyboard)</FormControl.Caption>
                </FormControl>
              </div>

              <FormControl>
                <FormControl.Label>รายละเอียดซีน</FormControl.Label>
                <Textarea block rows={4} resize="vertical" value={scene.description} placeholder="เกิดอะไรขึ้น ใครทำอะไร อารมณ์ มุมกล้องที่อยากได้" onChange={(e) => patch({ description: e.target.value })} />
              </FormControl>
              <FormControl>
                <FormControl.Label>{mvMode ? 'เนื้อร้อง / ท่อนลิปซิงก์ (Lyrics)' : 'บทพูด'}</FormControl.Label>
                <Textarea
                  block
                  rows={3}
                  resize="vertical"
                  value={scene.dialogue}
                  placeholder={mvMode
                    ? '[0:05] ชื่อนักร้อง: เนื้อร้องท่อนนี้ (เว้นว่างถ้าเป็นท่อนดนตรีล้วน)\nเช่น [0:05] ส้มกลิ่น: เราแค่อยากรู้ว่าเธอมาทำอะไรตรงนี้'
                    : 'ชื่อ: บทพูดภาษาไทย (คำอ่าน)\nเช่น ดาว: ไม่เป็นไร (mai pen rai)'}
                  onChange={(e) => patch({ dialogue: e.target.value })}
                />
              </FormControl>

              <div className="scene-mood">
                <div className="row-between wrap">
                  <Text as="div" weight="semibold" size="small" className="field-label">
                    อารมณ์และโทนของซีน (Mood &amp; Tone) <span className="muted">(ไม่บังคับ)</span>
                  </Text>
                  {resolvedMood.inherited && (
                    <Text size="small" className="muted">
                      ใช้ค่าพื้นฐานของซีรีส์: {[resolvedMood.tags.join(', '), resolvedMood.note].filter(Boolean).join(' · ')}
                    </Text>
                  )}
                </div>
                <ChipsInput
                  collapsibleOptions
                  value={ownMoodTags}
                  options={MOOD_OPTIONS}
                  label="อารมณ์และโทนของซีน (Mood & Tone)"
                  onChange={(moodTags) => patch({ data: { moodTags } })}
                />
                <FormControl>
                  <FormControl.Label>บรรยากาศ แสง สี จังหวะ และเสียงในซีน</FormControl.Label>
                  <Textarea
                    block
                    rows={2}
                    resize="vertical"
                    value={ownMoodNote}
                    placeholder="เช่น แสงโทนอุ่นตัดเงาเข้ม ฝนตกปรอยๆ เสียงนาฬิกาเดินช้าๆ จังหวะอึดอัดก่อนความจริงเปิดเผย (เว้นว่างทั้งสองช่องเพื่อใช้ค่าพื้นฐานของซีรีส์)"
                    onChange={(e) => patch({ data: { moodNote: e.target.value } })}
                  />
                </FormControl>
              </div>

              <h3 className="scene-group-title">สิ่งที่อยู่ในซีน</h3>
              <div className="picker" id="sc-cast">
                <Text as="div" weight="semibold" size="small" className="field-label">ตัวละครในซีน</Text>
                {pools.characters.length === 0 ? (
                  <Text size="small" className="muted">ยังไม่มีตัวละคร — เพิ่มที่เมนู "ตัวละคร"</Text>
                ) : (
                  <div className="check-row">
                    {pools.characters.map((c) => (
                      <label key={c.id} className="check-chip">
                        <Checkbox
                          checked={scene.characterIds.includes(c.id)}
                          onChange={(e) =>
                            patch({ characterIds: e.target.checked ? [...scene.characterIds, c.id] : scene.characterIds.filter((x) => x !== c.id) })
                          }
                        />
                        <ChipThumb a={c} />
                        {c.name}
                      </label>
                    ))}
                  </div>
                )}
                <SceneCastDetails
                  scene={scene}
                  cast={castAssets}
                  onOutfit={(map) => patch({ data: { outfits: map } })}
                  onActing={(map) => patch({ data: { acting: map } })}
                />
              </div>

              <fieldset className="picker loc-picker">
                <legend className="field-label">สถานที่</legend>
                {pools.locations.length === 0 ? (
                  <Text size="small" className="muted">ยังไม่มีสถานที่ — เพิ่มที่เมนู "สถานที่"</Text>
                ) : (
                  <div className="check-row">
                    {[null, ...pools.locations].map((l) => (
                      <label key={l?.id ?? 'none'} className="check-chip">
                        <input
                          type="radio"
                          name={`loc-${scene.id}`}
                          checked={(scene.locationId ?? null) === (l?.id ?? null)}
                          // a new location starts by sending its main picture (look, else isometric)
                          onChange={() => patch({ locationId: l?.id ?? null, landmarks: [], data: { locSend: null, locationImageMode: null } })}
                        />
                        {l && <ChipThumb a={l} />}
                        {l ? l.name : <span className="muted">ไม่ระบุ</span>}
                      </label>
                    ))}
                  </div>
                )}
                {location && (() => {
                  const layers = LOC_LAYERS.filter((l) => locLayerImage(location, l))
                  const sentLayers = layers.filter((l) => locSend[l])
                  const setSend = (l: LocLayer, on: boolean) => patch({ data: { locSend: { ...locSend, [l]: on } } })
                  const picked = scene.landmarks.filter((m) => landmarks.includes(m))
                  // a spot's picture is switched off with the same key the sent-images picker uses (data.refOff)
                  const refOff = Array.isArray(scene.data.refOff) ? (scene.data.refOff as string[]) : []
                  const spotKey = (m: string) => `landmark:${location.id}:${m}`
                  const picOn = (m: string) => !refOff.includes(spotKey(m))
                  const withImg = picked.filter((m) => landmarkImage(location, m))
                  const sentSpots = withImg.filter(picOn)
                  const picOff = withImg.filter((m) => !picOn(m))
                  const textOnly = picked.length - withImg.length
                  const sent = [...sentLayers.map((l) => `ภาพ${LAYER_INFO[l].tab}`), sentSpots.length ? `ภาพจุด ${sentSpots.length}` : ''].filter(Boolean)
                  const setSpot = (m: string, on: boolean) =>
                    patch({
                      landmarks: on ? [...scene.landmarks, m] : scene.landmarks.filter((x) => x !== m),
                      // ticking or unticking a spot starts its picture as "send"
                      ...(refOff.includes(spotKey(m)) ? { data: { refOff: refOff.filter((k) => k !== spotKey(m)) } } : {}),
                    })
                  const setPic = (m: string, on: boolean) =>
                    patch({ data: { refOff: on ? refOff.filter((k) => k !== spotKey(m)) : [...refOff, spotKey(m)] } })
                  return (
                    <div className="landmark-panel">
                      {layers.length === 0 ? (
                        <Text as="p" size="small" className="muted">สถานที่นี้ยังไม่มีภาพ (หน้าตา ทรง หรือผัง) — เพิ่มได้ที่หน้าสถานที่</Text>
                      ) : (
                        <div className="loc-send-layers" role="group" aria-label={`ภาพของ${location.name}ที่ส่ง`}>
                          {layers.map((l) => {
                            const img = locLayerImage(location, l)!
                            return (
                              <label key={l} className={`loc-send-main${locSend[l] ? ' on' : ''}`} title={`${LAYER_INFO[l].name} — ${LAYER_INFO[l].uses}`}>
                                <Checkbox checked={locSend[l]} onChange={(e) => setSend(l, e.target.checked)} />
                                <img className="lm-chip-thumb" {...thumbProps(img.path, 160)} alt="" />
                                <span>ส่งภาพ{LAYER_INFO[l].tab} <span className="muted">({LAYER_INFO[l].name})</span></span>
                              </label>
                            )
                          })}
                        </div>
                      )}
                      {landmarks.length === 0 ? (
                        <Text as="p" size="small" className="muted">สถานที่นี้ยังไม่มีจุดย่อย (เพิ่มจุดได้ที่หน้าสถานที่ แท็บ 5. กล้อง)</Text>
                      ) : (
                        <>
                          <Text as="div" size="small" weight="semibold">จุดที่อยู่ในซีนนี้ <span className="muted">— AI จะเขียนถึงจุดที่ติ๊ก</span></Text>
                          <ul className="spot-list">
                            {landmarks.map((m) => {
                              const img = landmarkImage(location, m)
                              const inScene = scene.landmarks.includes(m)
                              return (
                                <li key={m} className={`spot-row${inScene ? ' on' : ''}`}>
                                  <label className="spot-name">
                                    <Checkbox checked={inScene} onChange={(e) => setSpot(m, e.target.checked)} />
                                    {img ? <img className="lm-chip-thumb" {...thumbProps(img.path, 160)} alt="" /> : <span className="lm-chip-thumb empty" aria-hidden="true" />}
                                    <span>{m}</span>
                                  </label>
                                  {inScene && (img ? (
                                    <label className="spot-pic">
                                      <span>ส่งรูป</span>
                                      <Checkbox checked={picOn(m)} onChange={(e) => setPic(m, e.target.checked)} aria-label={`ส่งรูปของ ${m}`} />
                                    </label>
                                  ) : (
                                    <span className="spot-pic muted">(ไม่มีรูป)</span>
                                  ))}
                                </li>
                              )
                            })}
                          </ul>
                        </>
                      )}
                      <Text as="p" size="small" className={sent.length ? 'muted' : 'attention'}>
                        {sent.length ? `จะส่ง: ${sent.join(' + ')}` : `ไม่ได้ส่งภาพของ${location.name}เลย — โมเดลจะไม่เห็นหน้าตาสถานที่ (ถ้า storyboard แสดงสถานที่อยู่แล้วก็ไม่เป็นไร)`}
                        {picOff.length > 0 && ` · ไม่ส่งรูป: ${picOff.join(', ')}`}
                        {textOnly > 0 && ` · จุดที่ไม่มีรูป ${textOnly} จุด ใช้แค่ชื่อใน prompt`}
                      </Text>
                    </div>
                  )
                })()}
              </fieldset>

              <div className="picker">
                <Text as="div" weight="semibold" size="small" className="field-label">พร็อพในซีน</Text>
                {pools.props.length === 0 ? (
                  <Text size="small" className="muted">ยังไม่มีพร็อพ — เพิ่มที่เมนู "พร็อพ"</Text>
                ) : (
                  <div className="check-row">
                    {pools.props.map((p) => (
                      <label key={p.id} className="check-chip">
                        <Checkbox
                          checked={scene.propIds.includes(p.id)}
                          onChange={(e) => patch({ propIds: e.target.checked ? [...scene.propIds, p.id] : scene.propIds.filter((x) => x !== p.id) })}
                        />
                        <ChipThumb a={p} />
                        {p.name}
                      </label>
                    ))}
                  </div>
                )}
              </div>

              <div className="picker">
                <Text as="div" weight="semibold" size="small" className="field-label">
                  เสียงในซีน (Audio) {mvMode && <Label size="small" variant="accent">MV</Label>}
                </Text>
                {pools.audios.length === 0 ? (
                  <Text size="small" className="muted">ยังไม่มีเสียง — เพิ่มได้ที่เมนู “เสียง”</Text>
                ) : (
                  <div className="check-row">
                    {pools.audios.map((au) => {
                      const sel = scene.audioIds ?? []
                      const idx = sel.indexOf(au.id)
                      const checked = idx >= 0
                      const hasFile = Array.isArray(au.data.audioFiles) && au.data.audioFiles.length > 0
                      const aTag = checked ? audioRefTag(videoModel, idx + 1) : null
                      return (
                        <label key={au.id} className="check-chip">
                          <Checkbox
                            checked={checked}
                            onChange={(e) => patch({ audioIds: e.target.checked ? [...sel, au.id] : sel.filter((x) => x !== au.id) })}
                          />
                          {aTag && <Label size="small" variant="accent">{aTag}</Label>}
                          <span>{au.name}</span>
                          {isSongAudio(au.data) && <Label size="small">Song</Label>}
                          {!hasFile && <span className="muted small">(ยังไม่มีไฟล์)</span>}
                        </label>
                      )
                    })}
                  </div>
                )}
              </div>

              <details className="scene-notes-fold" open={Boolean(scene.notes.trim())}>
                <summary>หมายเหตุเพิ่มเติม</summary>
                <Textarea
                  block
                  rows={2}
                  resize="vertical"
                  aria-label="หมายเหตุเพิ่มเติม"
                  value={scene.notes}
                  placeholder="โน้ตช่วยจำสำหรับซีนนี้ (ไม่ส่งเข้า prompt โดยตรง)"
                  onChange={(e) => patch({ notes: e.target.value })}
                />
              </details>

              <div className="action-bar">
                <span className="spacer" />
                <Button variant="danger" size="small" leadingVisual={TrashIcon} onClick={() => setDel(true)}>
                  ลบซีน
                </Button>
              </div>
            </div>
          )}

          {tab === 'storyboard' && (
            <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-storyboard`} id="sc-storyboard">
              {(() => {
                const sources = [
                  ['ref-sb', 'ภาพอ้างอิง + storyboard', 'ส่งภาพตัวละคร สถานที่ พร็อพ และ storyboard', videoMode === 'reference' && useSb, { videoMode: 'reference', useStoryboard: true }],
                  ['ref', 'ภาพอ้างอิงอย่างเดียว', 'ส่งภาพตัวละคร สถานที่ และพร็อพ ไม่ใช้ storyboard', videoMode === 'reference' && !useSb, { videoMode: 'reference', useStoryboard: false }],
                  ['image', 'ภาพแรก 1 ภาพ', 'วิดีโอเริ่มจากภาพนี้', videoMode === 'image', { videoMode: 'image' }],
                  ['start-end', 'ภาพเริ่ม–ภาพจบ 2 ภาพ', 'วิดีโอเคลื่อนจากภาพแรกไปภาพสุดท้าย', videoMode === 'start-end', { videoMode: 'start-end' }],
                ] as const
                const current = sources.find((x) => x[3]) ?? sources[0]
                return srcOpen ? (
                  <fieldset className="mode-pick source-pick">
                    <legend>วิดีโอสร้างจาก</legend>
                    {sources.map(([id, title, desc, on, data]) => (
                      <label key={id} className={`mode-card${on ? ' on' : ''}`}>
                        <input type="radio" name={`src-${scene.id}`} checked={on} onChange={() => { patch({ data: { ...data } }); setSrcOpen(false) }} />
                        <span>
                          <b>{title}</b>
                          <span className="muted small">{desc}</span>
                        </span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <div className="source-summary">
                    <span className="source-summary-text">
                      <span>วิดีโอสร้างจาก <b>{current[1]}</b></span>
                      <Text size="small" className="muted">{current[2]}</Text>
                    </span>
                    <Button size="small" onClick={() => setSrcOpen(true)}>เปลี่ยน</Button>
                  </div>
                )
              })()}
              {videoMode === 'reference' && !useSb && (
                <Text as="p" size="small" className="muted">ซีนนี้ไม่ใช้ storyboard — ภาพที่ส่งไปดูได้ในแท็บ 3</Text>
              )}
              {videoMode === 'reference' && !useSb ? null : videoMode === 'reference' ? (
                <div className="scene-split">
                  <div className="scene-col sb-work">
                    {(
                      <>
                        <StoryboardSetup
                          scene={scene}
                          model={videoModel}
                          onPick={(id) => patch({ data: { storyboardLayout: id } })}
                          onPickStyle={(id) => patch({ data: { storyboardStyle: id } })}
                          onGoSetup={() => switchTab('setup')}
                          written={panelCount}
                          onRewrite={async () => { await save.flush(); setPartDlg('storyboard') }}
                        />
                        <PromptBox
                          label={`Prompt storyboard${panelCount ? ` · ${panelCount} ช่อง` : ''}`}
                          value={String(scene.data.storyboardPrompt ?? '')}
                          rows={6}
                          placeholder="บรรยายแต่ละช่องเป็นภาษาอังกฤษ หรือกด “ให้ AI เขียน” — ตอนสร้างภาพ ระบบแนบภาพตัวละคร สถานที่ และพร็อพในซีนให้เอง"
                          onChange={(v) => patch({ data: { storyboardPrompt: v } })}
                          actions={<>
                            <Button size="small" variant="invisible" leadingVisual={SparklesFillIcon} onClick={async () => { await save.flush(); setPartDlg('storyboard') }}>ให้ AI ร่าง prompt</Button>
                            <PromptHistoryButton sceneId={scene.id} field="storyboardPrompt" label="prompt storyboard" beforeOpen={() => save.flush()} onRestored={restored('storyboardPrompt')} />
                          </>}
                        />
                        <div className="video-actions">
                          <Button variant="primary" leadingVisual={SparklesFillIcon} disabled={sbBusy} onClick={async () => { await save.flush(); setGenerating({ kind: 'scene', id: scene.id }) }}>
                            สร้างภาพ Storyboard
                          </Button>
                          <Button leadingVisual={UploadIcon} disabled={sbBusy} onClick={() => sbFileInput.current?.click()}>
                            {sbBusy ? 'กำลังอัปโหลด…' : 'อัปโหลดภาพเอง'}
                          </Button>
                          <input ref={sbFileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { uploadSb([...(e.target.files ?? [])]); e.target.value = '' }} />
                        </div>
                      </>
                    )}
                  </div>
                  <section
                    className={`scene-col box dropzone sb-gallery${sbDrag ? ' over' : ''}`}
                    aria-label="ภาพ Storyboard"
                    onDragOver={(e) => { e.preventDefault(); setSbDrag(true) }}
                    onDragLeave={() => setSbDrag(false)}
                    onDrop={(e) => { e.preventDefault(); setSbDrag(false); uploadSb([...e.dataTransfer.files]) }}
                    onPaste={(e) => {
                      const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
                      if (!imgs.length) return
                      e.preventDefault()
                      uploadSb(imgs)
                    }}
                  >
                    <div className="box-header row-between">
                      <span>ภาพ Storyboard</span>
                    </div>
                    <div className="box-body">
                      {sbErr && <Flash variant="danger">{sbErr}</Flash>}
                      <VersionGallery
                        versions={sbVersions}
                        active={activeSbPath}
                        onOpenFull={onOpenStoryboardViewer}
                        emptyText="ยังไม่มีภาพ — กด “สร้างภาพ storyboard”, อัปโหลด หรือลากภาพมาวางตรงนี้"
                        onSetActive={async (path) => {
                          await api3.setActive('scene', scene.id, path)
                          onChange({ ...scene, data: { ...scene.data, activeStoryboard: path } })
                        }}
                        activeNote="ภาพนี้คือ storyboard ที่ใช้อยู่ — หลังลบจะใช้เวอร์ชันล่าสุดที่เหลือแทน"
                        onDelete={async (path) => {
                          const fresh = await api3.deleteVersion('scene', scene.id, path)
                          onChange({ ...scene, data: fresh.data })
                        }}
                      />
                      {activeSb && (
                        activeSb.clean ? (
                          <div className="row-gap wrap">
                            <Text size="small" className="muted">
                              ตัดแถบข้อความแล้ว · <a href={fileUrl(activeSb.clean)} target="_blank" rel="noreferrer">ดูภาพที่ตัด</a>
                            </Text>
                            <Button size="small" variant="invisible" disabled={sbBusy} onClick={() => void runSb(() => api3.clearStoryboardClean(scene.id, activeSb.path))}>
                              ใช้ภาพต้นฉบับแทน
                            </Button>
                          </div>
                        ) : activeSb.cleanFailed ? (
                          <div className="row-gap wrap">
                            <Text size="small" className="attention">
                              <AlertIcon size={12} /> ตัดแถบข้อความไม่สำเร็จ — วิดีโอจะได้ภาพที่มีข้อความ
                            </Text>
                            <Button size="small" disabled={sbBusy} onClick={() => void runSb(() => api3.stripStoryboard(scene.id, activeSb.path))}>
                              ลองตัดอีกครั้ง
                            </Button>
                          </div>
                        ) : sheetStyle(videoModel, scenePick(scene)).caption ? (
                          <div className="row-gap wrap">
                            <Button size="small" disabled={sbBusy} onClick={() => void runSb(() => api3.stripStoryboard(scene.id, activeSb.path))}>
                              ตัดแถบข้อความใต้ช่อง
                            </Button>
                          </div>
                        ) : null
                      )}
                    </div>
                  </section>
                </div>
              ) : (
                <div className="frame-stage">
                  <div className="scene-stage-bar">
                    <Text size="small" className="muted">
                      {videoMode === 'image'
                        ? 'โหมด Image: อัปโหลดภาพ 1 ภาพ หรือให้ระบบสร้างภาพเดียวจากองค์ประกอบซีน (ตัวละคร + สถานที่ + พร็อพ) เพื่อใช้สร้างวิดีโอ'
                        : 'โหมด Start → End: เตรียมภาพ 2 ภาพ (เริ่มต้นและสิ้นสุด) โดยอัปโหลดหรือให้ระบบสร้างจากองค์ประกอบซีน'}
                    </Text>
                    {onOpenStoryboardViewer && (
                      <Button size="small" leadingVisual={ScreenFullIcon} onClick={onOpenStoryboardViewer}>
                        ดูเต็มจอทุกซีน
                      </Button>
                    )}
                  </div>
                  {frameErr && <Flash variant="danger">{frameErr}</Flash>}
                  {([
                    {
                      slot: 'first' as const,
                      label: videoMode === 'image' ? 'ภาพตั้งต้น (Image)' : 'เฟรมเริ่มต้น (Start Frame)',
                      promptKey: 'firstFramePrompt' as const,
                      frame: firstFrame,
                      ref: firstFrameInput,
                    },
                    ...(videoMode === 'start-end'
                      ? [{
                          slot: 'last' as const,
                          label: 'เฟรมสิ้นสุด (End Frame)',
                          promptKey: 'lastFramePrompt' as const,
                          frame: lastFrame,
                          ref: lastFrameInput,
                        }]
                      : []),
                  ]).map(({ slot, label, promptKey, frame, ref }) => (
                    <div key={slot} className="scene-split frame-card">
                      <div className="scene-col">
                        <PromptBox
                          label={`Prompt ${label}`}
                          value={String(scene.data[promptKey] ?? '')}
                          rows={6}
                          placeholder={
                            slot === 'first'
                              ? 'บรรยายภาพนิ่งเฟรมเปิดซีน (ภาษาอังกฤษ) — ตอนกดสร้างภาพ ระบบจะแนบภาพตัวละคร สถานที่ และพร็อพในซีนให้เอง'
                              : 'บรรยายภาพนิ่งเฟรมปิดซีน (ภาษาอังกฤษ) — ระบบจะแนบภาพตัวละคร สถานที่ พร็อพ และ Start Frame เพื่อคุมความต่อเนื่อง'
                          }
                          onChange={(v) => patch({ data: { [promptKey]: v } })}
                          actions={
                            <Button
                              size="small"
                              variant="primary"
                              leadingVisual={SparklesFillIcon}
                              disabled={frameBusy === slot}
                              onClick={async () => {
                                await save.flush()
                                setGenerating({ kind: 'frame', id: frameTarget(scene.id, slot) })
                              }}
                            >
                              สร้างภาพจากองค์ประกอบซีน
                            </Button>
                          }
                        />
                      </div>
                      <div
                        className="scene-col i2v-slot dropzone"
                        onDragOver={(e) => e.preventDefault()}
                        onDrop={(e) => { e.preventDefault(); void uploadFrame(slot, [...e.dataTransfer.files]) }}
                      >
                        <div className="row-between">
                          <Text size="small" weight="semibold">{label}</Text>
                          <div className="row-gap">
                            <Button size="small" leadingVisual={UploadIcon} disabled={frameBusy === slot} onClick={() => ref.current?.click()}>
                              {frameBusy === slot ? 'กำลังอัปโหลด…' : frame?.path ? 'เปลี่ยนภาพ' : 'อัปโหลดภาพ'}
                            </Button>
                            {frame?.path && (
                              <Button size="small" variant="invisible" disabled={frameBusy === slot} onClick={() => void clearFrame(slot)}>
                                <XIcon size={12} />
                              </Button>
                            )}
                          </div>
                        </div>
                        {slot === 'first' && !frame?.path && prevFrame?.path && (
                          <Button
                            size="small"
                            onClick={() => patch({ data: { firstFrame: { path: prevFrame.path, name: `เฟรมสุดท้ายของ ${prevFrame.fromTitle ?? 'ซีนก่อน'}`, source: 'prevframe' } } })}
                          >
                            ใช้เฟรมสุดท้ายซีนก่อน
                          </Button>
                        )}
                        <div className="i2v-slot-thumb large">
                          {frame?.path ? (
                            <a href={fileUrl(frame.path)} target="_blank" rel="noreferrer">
                              <img {...thumbProps(frame.path, 640)} alt={frame.name ?? label} />
                            </a>
                          ) : (
                            <Text size="small" className="muted">ลากภาพมาวาง, กด "อัปโหลดภาพ", หรือกด "สร้างภาพจากองค์ประกอบซีน" ด้านซ้าย</Text>
                          )}
                        </div>
                        <input
                          ref={ref}
                          type="file"
                          accept="image/*"
                          hidden
                          onChange={(e) => {
                            void uploadFrame(slot, [...(e.target.files ?? [])])
                            e.target.value = ''
                          }}
                        />
                      </div>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {tab === 'video' && (
            <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-video`} id="sc-video">
              {videoMode === 'reference' && <ContinueFromPrev scene={scene} onChange={onChange} />}
              {running && (
                <Text size="small">
                  <Spinner size="small" /> กำลังสร้างวิดีโอ… {running.remote ? `(${running.remote})` : ''} · เริ่ม {new Date(running.since).toLocaleTimeString('th-TH')} — ปิดหน้านี้ได้ งานยังเดินต่อ
                </Text>
              )}
              {lastError && !running && <Flash variant="danger">ครั้งล่าสุดไม่สำเร็จ: {lastError}</Flash>}
              <div className="scene-split">
                <div className="scene-col">
                  {videoMode === 'reference' ? (
                    <div className="sent-refs">
                      <RefList refs={refs} model={videoModel} />
                      <div className="row-gap wrap">
                        {(() => {
                          // off = switched off in the picker (spot pictures included) + the location layer pictures not ticked
                          const offRefs = Array.isArray(scene.data.refOff) ? (scene.data.refOff as string[]).length : 0
                          const offLoc = location ? LOC_LAYERS.filter((l) => !locSend[l] && locLayerImage(location, l)).length : 0
                          const n = offRefs + offLoc
                          return n > 0 ? <Text size="small" className="muted">ไม่ได้ส่ง {n} ภาพ</Text> : null
                        })()}
                        <Button size="small" onClick={async () => { await save.flush(); setPartDlg('video') }}>เลือกภาพที่ส่ง</Button>
                      </div>
                    </div>
                  ) : (
                    <div className="i2v-locked-bar">
                      <div className="row-between wrap">
                        <Text size="small" weight="semibold">
                          {videoMode === 'image' ? 'ภาพตั้งต้นที่จะส่งให้โมเดลวิดีโอ' : 'ภาพ Start → End ที่จะส่งให้โมเดลวิดีโอ'}
                        </Text>
                        <Button size="small" onClick={() => switchTab('storyboard')}>
                          จัดการภาพในแท็บ 2
                        </Button>
                      </div>
                      <div className="ref-grid">
                        <figure className={`ref-fig${firstFrame?.path ? '' : ' missing'}`}>
                          {firstFrame?.path ? <img {...thumbProps(firstFrame.path, 160)} alt="" /> : <span>ไม่มีภาพ</span>}
                          <figcaption><b>{videoMode === 'image' ? 'Image' : 'Start Frame'}</b></figcaption>
                        </figure>
                        {videoMode === 'start-end' && (
                          <figure className={`ref-fig${lastFrame?.path ? '' : ' missing'}`}>
                            {lastFrame?.path ? <img {...thumbProps(lastFrame.path, 160)} alt="" /> : <span>ไม่มีภาพ</span>}
                            <figcaption><b>End Frame</b></figcaption>
                          </figure>
                        )}
                      </div>
                    </div>
                  )}
                  <PromptBox
                    label={
                      videoMode === 'image'
                        ? 'Prompt วิดีโอ (Image · 1 ภาพตั้งต้น)'
                        : videoMode === 'start-end'
                          ? 'Prompt วิดีโอ (Start → End · 2 ภาพ)'
                          : `Prompt วิดีโอ (${gemini ? 'Gemini Omni Flash 1.2' : wan ? 'Wan 3.0' : magi2 ? 'MAGI-2 Reference-to-Video' : happywan ? 'HappyWan Reference-to-Video' : 'Seedance 2.5'})`
                    }
                    value={videoPrompt}
                    rows={12}
                    placeholder={
                      videoMode === 'image'
                        ? 'ภาษาอังกฤษบรรยายการเคลื่อนไหว มุมกล้อง แสง สี บทพูด และเสียงต่อจากภาพตั้งต้น (ไม่ต้องใส่ @img หรือ @Image)'
                        : videoMode === 'start-end'
                          ? 'ภาษาอังกฤษบรรยายการเคลื่อนไหวและจังหวะเปลี่ยนผ่านจาก Start Frame ไปยัง End Frame (ไม่ต้องใส่ @img หรือ @Image)'
                          : wan ? 'ภาษาอังกฤษ ตามสูตร Wan: ภาพรวม → ภาพไหนใช้ทำอะไร (Image 1, Image 2 …) → Shot 1 [0-3s] … → บทพูด หรือ No dialogue. → เสียง → สไตล์ → สิ่งที่ไม่ต้องการ (No subtitles …) (พิมพ์เอง หรือกด "ให้ AI ช่วยเขียน" ด้านบน)' : happywan ? 'ภาษาอังกฤษ ตามสูตร HappyWan: ภาพและเสียงอ้างอิง (<Image 1>, <Image 2> …, <Audio 1> …) → เรื่องย่อ 1 ประโยค → 0-4s: … → Look / Sound / Rules (No subtitles. No on-screen text.) (พิมพ์เอง หรือกด "ให้ AI ช่วยเขียน" ด้านบน)' : magi2 ? '【Generation Goal】 … ใช้ @Image1, @Image2 … (โครงสร้างหัวข้อแบบ Seedance สำหรับ MAGI-2)' : gemini ? 'ประโยคภาษาอังกฤษ: บอกว่าภาพแนบแต่ละภาพคืออะไร แล้วเล่าคน การกระทำ ที่ กล้อง แสง เสียง ปิดท้ายด้วย No subtitles. No on-screen text. (พิมพ์เอง หรือกด "ให้ AI ช่วยเขียน" ด้านบน)' : '【Generation Goal】 … (พิมพ์เอง หรือกด "ให้ AI ช่วยเขียน" ด้านบน)'
                    }
                    onChange={(v) => patch({ data: { videoPrompt: v } })}
                    actions={<>
                      {videoMode === 'reference' && <Button size="small" variant="invisible" leadingVisual={SparklesFillIcon} title="ให้ AI เขียนเฉพาะ prompt วิดีโอ และเลือกภาพที่ใช้" onClick={async () => { await save.flush(); setPartDlg('video') }}>ให้ AI ร่าง prompt</Button>}
                      <PromptHistoryButton sceneId={scene.id} field="videoPrompt" label="prompt วิดีโอ" beforeOpen={() => save.flush()} onRestored={restored('videoPrompt')} />
                    </>}
                  />
                  {validation && <ValidationView v={validation} />}
                  <div className="video-actions">
                    <Button
                      variant="primary"
                      leadingVisual={SparklesFillIcon}
                      disabled={!!running}
                      onClick={async () => { await save.flush(); setVideoOpen(true) }}
                    >
                      สร้างวิดีโอ
                    </Button>
                    <FlowBar scene={scene} videoPrompt={videoPrompt} onTake={async () => {
                      const fresh = (await api.listScenes(scene.episodeId)).find((x) => x.id === scene.id)
                      if (fresh) onChange(fresh)
                    }} />
                  </div>
                </div>
                <div className="scene-col">
                  <TakesGallery
                    takes={takes}
                    active={activeTakePath}
                    onSetActive={async (path) => {
                      await api4.setActiveTake(scene.id, path)
                      setReviewTakePath(null)
                      onChange({ ...scene, data: { ...scene.data, activeTake: path } })
                    }}
                    sceneId={scene.id}
                    reviews={takeReviews}
                    reviewingPath={reviewingPath}
                    reviewError={reviewErr}
                    onRunReview={(path) => void runReview(path)}
                    onOpenReview={openReviewFor}
                    notes={(scene.data.takeNotes as Record<string, TakeNote> | undefined) ?? {}}
                    onNoted={(path, n) => {
                      const all = { ...((scene.data.takeNotes as Record<string, TakeNote> | undefined) ?? {}) }
                      if (n) all[path] = n
                      else delete all[path]
                      onChange({ ...scene, data: { ...scene.data, takeNotes: all } })
                    }}
                    storyboard={scene.data.useStoryboard === false ? null : (activeSbPath ?? null)}
                  />
                </div>
              </div>
            </div>
          )}

          {tab === 'review' && (
            <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-review`} id="sc-review">
              {!selectedReviewTake ? (
                <div className="blank">
                  <Text className="muted">ยังไม่มีวิดีโอให้ตรวจ</Text>
                  <Button size="small" onClick={() => switchTab('video')}>ไปสร้างวิดีโอ</Button>
                </div>
              ) : (
                <>
                  <div className="scene-stage-bar">
                    <div className="review-take-strip" role="group" aria-label="เลือก take ที่ต้องการตรวจ">
                      {[...takes].reverse().map((t) => {
                        const isSelected = t.path === selectedReviewTake.path
                        const isActive = t.path === currentTake?.path
                        const r = takeReviews[t.path]
                        return (
                          <button
                            key={t.path}
                            type="button"
                            className={`review-take-pill${isSelected ? ' on' : ''}`}
                            aria-pressed={isSelected}
                            onClick={() => setReviewTakePath(t.path)}
                            title={isActive ? 'take ที่ใช้' : undefined}
                          >
                            {isActive ? <StarFillIcon size={12} /> : <StarIcon size={12} />}
                            <span>{t.name}</span>
                            {r && (
                              <span className={`review-pill-score s${r.score >= 8 ? 'hi' : r.score >= 5 ? 'mid' : 'lo'}`}>
                                {r.score}/10
                              </span>
                            )}
                          </button>
                        )
                      })}
                    </div>
                    <div className="row-gap wrap">
                      {selectedReviewTake.path !== currentTake?.path && (
                        <Button
                          size="small"
                          onClick={async () => {
                            await api4.setActiveTake(scene.id, selectedReviewTake.path)
                            onChange({ ...scene, data: { ...scene.data, activeTake: selectedReviewTake.path } })
                          }}
                        >
                          ตั้งเป็น take ที่ใช้
                        </Button>
                      )}
                      <Button size="small" onClick={() => switchTab('video')}>กลับไป วิดีโอ &amp; Prompt</Button>
                    </div>
                  </div>
                  <TakeReview
                    key={`tab-r-${selectedReviewTake.path}`}
                    sceneId={scene.id}
                    takePath={selectedReviewTake.path}
                    takeName={selectedReviewTake.name}
                    storyboard={useSb ? (activeSbPath ?? null) : null}
                    review={takeReviews[selectedReviewTake.path]}
                    busy={reviewingPath === selectedReviewTake.path}
                    disabled={!!reviewingPath && reviewingPath !== selectedReviewTake.path}
                    error={reviewErr?.path === selectedReviewTake.path ? reviewErr.message : null}
                    onRun={() => void runReview(selectedReviewTake.path)}
                    onGoPrompt={() => switchTab('video')}
                  />
                </>
              )}
            </div>
          )}
        </div>
      )}

      {videoOpen && (
        <GenerateVideoDialog sceneId={scene.id} onClose={() => setVideoOpen(false)} onStarted={() => void checkRunning()} />
      )}
      {generating && (
        <GenerateImageDialog
          kind={generating.kind}
          id={generating.id}
          onClose={() => setGenerating(null)}
          onDone={async () => {
            const fresh = (await api.listScenes(scene.episodeId)).find((x) => x.id === scene.id)
            if (fresh) onChange(fresh)
          }}
        />
      )}
      {suggesting && (
        <SuggestSceneDialog
          sceneId={scene.id}
          current={scene.data}
          cast={castAssets}
          onClose={() => setSuggesting(false)}
          onApply={async (d) => {
            await save.flush() // make sure the latest scene text is on the server first
            patch({ data: d, promptSource: 'ai' } as Partial<Scene>) // prompt history marks this version "AI เขียน"
            void save.flush()
          }}
        />
      )}
      {partDlg && (
        <SuggestPartDialog
          sceneId={scene.id}
          target={partDlg}
          onClose={() => setPartDlg(null)}
          onSetOff={async (off) => {
            // the location layer pictures are the scene's "ส่งภาพ…" boxes (data.locSend), not refOff;
            // a spot's picture stays in refOff (same as its "ส่งรูป" box) and the spot stays in the scene
            const lid = scene.locationId
            const keyOf = (l: LocLayer) => (l === 'look' ? `location:${lid}` : `location:${lid}:${l}`)
            patch({
              data: {
                refOff: off.filter((k) => !k.startsWith('location:')),
                ...(lid && location
                  ? { locSend: Object.fromEntries(LOC_LAYERS.map((l) => [l, locLayerImage(location, l) ? !off.includes(keyOf(l)) : locSend[l]])) }
                  : {}),
              },
            })
            await save.flush()
          }}
          onApply={async (text) => {
            patch({ data: { [partDlg === 'video' ? 'videoPrompt' : 'storyboardPrompt']: text }, promptSource: 'ai' } as Partial<Scene>)
            void save.flush()
          }}
        />
      )}
      {del && <ConfirmDelete what={`ซีน "${scene.title}"`} onClose={() => setDel(false)} onConfirm={onDelete} />}
    </section>
  )
}
