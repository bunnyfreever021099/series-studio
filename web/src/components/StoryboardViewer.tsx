import { useEffect, useId, useMemo, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, IconButton, Label, Text } from '@primer/react'
import {
  ArrowUpRightIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ImageIcon,
  InfoIcon,
  LinkExternalIcon,
  StarIcon,
  XIcon,
  ZoomInIcon,
  ZoomOutIcon,
} from '@primer/octicons-react'
import { fileUrl, thumbProps, type VersionRef } from '../api.ts'
import { normalizeVideoMode } from '../../../shared/validate.ts'
import type { Scene } from '../../../shared/types.ts'

export interface StoryboardViewerProps {
  scenes: Scene[]
  initialSceneId?: string
  episodeBaseUrl: string
  onSetActiveStoryboard?: (sceneId: string, path: string) => Promise<void>
  onClose: () => void
}

interface SceneSlide {
  key: string
  label: string
  kind: 'storyboard' | 'frame'
  path: string
  clean?: string
  isActive?: boolean
}

function sceneSlides(sc: Scene): { slides: SceneSlide[]; defaultIndex: number } {
  const sbs = (sc.data.storyboards as VersionRef[] | undefined) ?? []
  const activeSbPath = (sc.data.activeStoryboard as string | undefined) ?? sbs.at(-1)?.path
  const firstFrame = (sc.data.firstFrame as { path?: string } | null | undefined)?.path
  const lastFrame = (sc.data.lastFrame as { path?: string } | null | undefined)?.path
  const mode = normalizeVideoMode(sc.data.videoMode, !!lastFrame)

  const sbSlides: SceneSlide[] = sbs.map((v, idx) => ({
    key: `sb:${v.path}`,
    label: v.name || `v${idx + 1}`,
    kind: 'storyboard',
    path: v.path,
    clean: v.clean,
    isActive: v.path === activeSbPath,
  }))

  const frameSlides: SceneSlide[] = []
  if (firstFrame) {
    frameSlides.push({
      key: `first:${firstFrame}`,
      label: mode === 'image' ? 'ภาพตั้งต้น' : 'Start Frame',
      kind: 'frame',
      path: firstFrame,
      isActive: mode !== 'reference',
    })
  }
  if (mode === 'start-end' && lastFrame) {
    frameSlides.push({
      key: `last:${lastFrame}`,
      label: 'End Frame',
      kind: 'frame',
      path: lastFrame,
    })
  }

  if (mode === 'reference') {
    const slides = [...sbSlides, ...frameSlides]
    const activeIdx = sbSlides.findIndex((s) => s.isActive)
    return { slides, defaultIndex: activeIdx >= 0 ? activeIdx : 0 }
  }

  const slides = [...frameSlides, ...sbSlides]
  return { slides, defaultIndex: 0 }
}

function primarySlideOf(sc: Scene): SceneSlide | null {
  const { slides, defaultIndex } = sceneSlides(sc)
  return slides[defaultIndex] ?? slides[0] ?? null
}

/**
 * Full-screen native modal lightbox for reviewing storyboard & keyframe images
 * and stepping smoothly across all scenes in an episode.
 */
export function StoryboardViewer({
  scenes,
  initialSceneId,
  episodeBaseUrl,
  onSetActiveStoryboard,
  onClose,
}: StoryboardViewerProps) {
  const nav = useNavigate()
  const titleId = useId()
  const dlgRef = useRef<HTMLDialogElement>(null)
  const viewportRef = useRef<HTMLDivElement>(null)
  const activeThumbRef = useRef<HTMLButtonElement>(null)
  const onCloseRef = useRef(onClose)
  onCloseRef.current = onClose

  const [idx, setIdx] = useState(() => {
    const i = initialSceneId ? scenes.findIndex((s) => s.id === initialSceneId) : -1
    return i >= 0 ? i : 0
  })
  const safeIdx = Math.min(idx, Math.max(0, scenes.length - 1))
  const scene = scenes[safeIdx]

  const [skipEmpty, setSkipEmpty] = useState(false)
  const [showInfo, setShowInfo] = useState(false)
  const [zoom, setZoom] = useState(false)
  const [cleanSlideKey, setCleanSlideKey] = useState<string | null>(null)
  const [starBusy, setStarBusy] = useState(false)

  const slideMeta = useMemo(() => scenes.map(sceneSlides), [scenes])
  const withImgCount = useMemo(() => slideMeta.filter((m) => m.slides.length > 0).length, [slideMeta])
  const allHaveMedia = withImgCount === scenes.length

  const sceneId = scene?.id ?? ''
  const curMeta = slideMeta[safeIdx] ?? { slides: [], defaultIndex: 0 }
  const [slideOverride, setSlideOverride] = useState<{ sceneId: string; index: number } | null>(null)
  const slideIdx = slideOverride && slideOverride.sceneId === sceneId ? slideOverride.index : curMeta.defaultIndex

  // Reset zoom and scroll offset when active scene changes
  useEffect(() => {
    setZoom(false)
    viewportRef.current?.scrollTo({ top: 0, left: 0 })
  }, [sceneId])

  // Open native top-layer <dialog> + fallback light-dismiss outside pointer check when closedby is unsupported
  useEffect(() => {
    const dlg = dlgRef.current
    if (!dlg) return
    if (!dlg.open) dlg.showModal()

    if ('closedBy' in HTMLDialogElement.prototype) return
    let pressedOutside = false
    const isOutside = (e: PointerEvent) => {
      const r = dlg.getBoundingClientRect()
      return e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom
    }
    const onDown = (e: PointerEvent) => { pressedOutside = isOutside(e) }
    const onUp = (e: PointerEvent) => { if (pressedOutside && isOutside(e)) dlg.close() }
    dlg.addEventListener('pointerdown', onDown)
    dlg.addEventListener('pointerup', onUp)
    return () => {
      dlg.removeEventListener('pointerdown', onDown)
      dlg.removeEventListener('pointerup', onUp)
    }
  }, [])

  const findStep = (from: number, dir: -1 | 1): number => {
    for (let i = from + dir; i >= 0 && i < scenes.length; i += dir) {
      if (!skipEmpty || slideMeta[i].slides.length > 0) return i
    }
    return -1
  }

  const prevIdx = findStep(safeIdx, -1)
  const nextIdx = findStep(safeIdx, 1)
  const firstReachable = skipEmpty ? slideMeta.findIndex((m) => m.slides.length > 0) : 0
  const lastReachable = skipEmpty
    ? slideMeta.reduce((acc, m, i) => (m.slides.length > 0 ? i : acc), -1)
    : scenes.length - 1

  const currentSlide = curMeta.slides[Math.min(slideIdx, Math.max(0, curMeta.slides.length - 1))] ?? null
  const cleanKey = currentSlide ? `${sceneId}:${currentSlide.key}` : ''
  const showClean = !!(currentSlide?.clean && cleanSlideKey === cleanKey)
  const displayPath = currentSlide ? (showClean && currentSlide.clean ? currentSlide.clean : currentSlide.path) : null

  // Scroll current filmstrip thumbnail into view and preload neighboring scenes' images
  useEffect(() => {
    activeThumbRef.current?.scrollIntoView({ behavior: 'smooth', inline: 'center', block: 'nearest' })
    for (const ni of [prevIdx, nextIdx]) {
      if (ni < 0 || !scenes[ni]) continue
      const p = primarySlideOf(scenes[ni])?.path
      if (p) {
        const img = new Image()
        img.src = fileUrl(p)
      }
    }
  }, [safeIdx, prevIdx, nextIdx, scenes])

  if (!scene) return null

  const closeViewer = () => {
    dlgRef.current?.close()
  }

  const handleNativeClose = () => {
    const dlg = dlgRef.current
    if (dlg) dlg.returnValue = ''
    onCloseRef.current()
  }

  const toggleSkipEmpty = () => {
    const nextSkip = !skipEmpty
    setSkipEmpty(nextSkip)
    if (nextSkip && curMeta.slides.length === 0) {
      const target = nextIdx >= 0 ? nextIdx : prevIdx
      if (target >= 0) setIdx(target)
      else {
        const firstWithImg = slideMeta.findIndex((m) => m.slides.length > 0)
        if (firstWithImg >= 0) setIdx(firstWithImg)
      }
    }
  }

  const onKeyDown = (e: React.KeyboardEvent<HTMLDialogElement>) => {
    if (e.metaKey || e.ctrlKey || e.altKey) return
    const tag = (e.target as HTMLElement | null)?.tagName
    if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return

    if (e.key === 'ArrowLeft' || e.code === 'KeyA') {
      if (prevIdx >= 0) {
        e.preventDefault()
        setIdx(prevIdx)
      }
    } else if (e.key === 'ArrowRight' || e.code === 'KeyD') {
      if (nextIdx >= 0) {
        e.preventDefault()
        setIdx(nextIdx)
      }
    } else if (e.key === 'Home') {
      if (firstReachable >= 0 && firstReachable !== safeIdx) {
        e.preventDefault()
        setIdx(firstReachable)
      }
    } else if (e.key === 'End') {
      if (lastReachable >= 0 && lastReachable !== safeIdx) {
        e.preventDefault()
        setIdx(lastReachable)
      }
    } else if (e.code === 'KeyZ') {
      if (displayPath) {
        e.preventDefault()
        setZoom((z) => !z)
      }
    } else if (e.code === 'KeyI') {
      e.preventDefault()
      setShowInfo((s) => !s)
    }
  }

  const sbPrompt = String(scene.data.storyboardPrompt ?? '').trim()
  const showVersionBar = curMeta.slides.length > 1 || !!currentSlide?.clean
  const [initialHasNext] = useState(() => nextIdx >= 0)

  return (
    <dialog
      ref={dlgRef}
      className="sb-viewer"
      aria-labelledby={titleId}
      {...({ closedby: 'any' } as Record<string, unknown>)}
      onClose={handleNativeClose}
      onKeyDown={onKeyDown}
    >
      <header className="sbv-head">
        <div className="sbv-head-left">
          <Label variant="accent">ซีน {safeIdx + 1} / {scenes.length}</Label>
          <h1 id={titleId} className="sbv-title">
            {scene.title || 'ไม่มีชื่อ'}
          </h1>
          <Text size="small" className="muted sbv-dur">· {scene.duration} วิ</Text>
        </div>

        <div className="sbv-head-actions">
          {!allHaveMedia && withImgCount > 0 && (
            <Button
              size="small"
              variant={skipEmpty ? 'primary' : 'default'}
              aria-pressed={skipEmpty}
              onClick={toggleSkipEmpty}
              title={`ข้ามซีนที่ยังไม่มีภาพ Storyboard (มีภาพ ${withImgCount}/${scenes.length} ซีน)`}
            >
              ข้ามที่ไม่มีภาพ ({withImgCount}/{scenes.length})
            </Button>
          )}
          <Button
            size="small"
            leadingVisual={InfoIcon}
            variant={showInfo ? 'primary' : 'default'}
            aria-pressed={showInfo}
            onClick={() => setShowInfo((v) => !v)}
            title="แสดง/ซ่อนบทและ Prompt (I)"
          >
            รายละเอียด
          </Button>
          <Button
            size="small"
            leadingVisual={zoom ? ZoomOutIcon : ZoomInIcon}
            variant={zoom ? 'primary' : 'default'}
            aria-pressed={zoom}
            disabled={!displayPath}
            onClick={() => setZoom((z) => !z)}
            title="ขยายดูรายละเอียดภาพ / พอดีจอ (Z)"
          >
            {zoom ? 'พอดีจอ' : 'ขยาย'}
          </Button>
          <Button
            size="small"
            leadingVisual={ArrowUpRightIcon}
            onClick={() => {
              closeViewer()
              nav(`${episodeBaseUrl}/scenes/${scene.id}#sc-storyboard`)
            }}
            title="เปิดแก้ไขซีนนี้ที่แท็บ Storyboard"
          >
            ไปซีนนี้
          </Button>
          {displayPath && (
            <a
              href={fileUrl(displayPath)}
              target="_blank"
              rel="noreferrer"
              className="sbv-ext-link"
              aria-label="เปิดไฟล์ภาพต้นฉบับในแท็บใหม่"
              title="เปิดไฟล์ภาพต้นฉบับในแท็บใหม่"
            >
              <LinkExternalIcon size={14} />
            </a>
          )}
          <IconButton
            icon={XIcon}
            variant="invisible"
            aria-label="ปิดหน้าต่างดู Storyboard"
            title="ปิด (Esc)"
            autoFocus={!initialHasNext}
            onClick={closeViewer}
          />
        </div>
      </header>

      {showVersionBar && (
        <div className="sbv-versions">
          <div className="row-gap wrap">
            {curMeta.slides.map((sl, si) => {
              const on = si === slideIdx
              return (
                <button
                  key={sl.key}
                  type="button"
                  className={`sbv-pill${on ? ' on' : ''}`}
                  aria-pressed={on}
                  onClick={() => {
                    setSlideOverride({ sceneId, index: si })
                    setCleanSlideKey(null)
                  }}
                >
                  {sl.label}{sl.kind === 'storyboard' && sl.isActive ? ' ★' : ''}
                </button>
              )
            })}
            {currentSlide?.kind === 'storyboard' && !currentSlide.isActive && onSetActiveStoryboard && (
              <Button
                size="small"
                leadingVisual={StarIcon}
                disabled={starBusy}
                onClick={async () => {
                  setStarBusy(true)
                  try {
                    await onSetActiveStoryboard(scene.id, currentSlide.path)
                  } finally {
                    setStarBusy(false)
                  }
                }}
              >
                {starBusy ? 'กำลังตั้ง…' : 'ตั้งเป็นหลัก'}
              </Button>
            )}
          </div>
          {currentSlide?.clean && (
            <button
              type="button"
              className={`sbv-pill${showClean ? ' on' : ''}`}
              aria-pressed={showClean}
              onClick={() => setCleanSlideKey(showClean ? null : cleanKey)}
            >
              {showClean ? 'กำลังดูภาพตัดแถบข้อความ' : 'ดูภาพตัดแถบข้อความ'}
            </button>
          )}
        </div>
      )}

      <div className="sbv-main">
        <div className="sbv-stage-wrap">
          <button
            type="button"
            className="sbv-nav prev"
            aria-label={prevIdx >= 0 ? `ซีนก่อนหน้า: ซีน ${prevIdx + 1}` : 'ไม่มีซีนก่อนหน้า'}
            title="ซีนก่อนหน้า (←)"
            disabled={prevIdx < 0}
            onClick={() => prevIdx >= 0 && setIdx(prevIdx)}
          >
            <ChevronLeftIcon size={24} />
          </button>

          <div ref={viewportRef} className="sbv-viewport">
            {displayPath ? (
              <img
                src={fileUrl(displayPath)}
                alt={`Storyboard ซีน ${safeIdx + 1}: ${scene.title || 'ไม่มีชื่อ'}`}
                className={`sbv-img${zoom ? ' zoomed' : ''}`}
                onClick={() => setZoom((z) => !z)}
                title={zoom ? 'คลิกเพื่อย่อพอดีจอ' : 'คลิกเพื่อขยายดูรายละเอียด'}
              />
            ) : (
              <div className="sbv-empty">
                <ImageIcon size={36} />
                <Text weight="semibold">ซีนที่ {safeIdx + 1} ยังไม่มีภาพ Storyboard</Text>
                <Text size="small" className="muted">กดปุ่มลูกศรซ้าย/ขวาเพื่อดูซีนอื่น หรือไปหน้าซีนนี้เพื่อสร้างภาพ</Text>
                <Button
                  size="small"
                  leadingVisual={ArrowUpRightIcon}
                  onClick={() => {
                    closeViewer()
                    nav(`${episodeBaseUrl}/scenes/${scene.id}#sc-storyboard`)
                  }}
                >
                  ไปหน้าซีนนี้เพื่อสร้าง
                </Button>
              </div>
            )}
          </div>

          <button
            type="button"
            className="sbv-nav next"
            aria-label={nextIdx >= 0 ? `ซีนถัดไป: ซีน ${nextIdx + 1}` : 'ไม่มีซีนถัดไป'}
            title="ซีนถัดไป (→)"
            autoFocus={initialHasNext}
            disabled={nextIdx < 0}
            onClick={() => nextIdx >= 0 && setIdx(nextIdx)}
          >
            <ChevronRightIcon size={24} />
          </button>
        </div>

        {showInfo && (
          <aside className="sbv-info" aria-label="รายละเอียดซีนและ Prompt">
            <div className="sbv-info-sec">
              <div className="sbv-info-lbl">บทบรรยายซีน</div>
              <p>{scene.description.trim() || <span className="muted">—</span>}</p>
            </div>
            {scene.dialogue.trim() && (
              <div className="sbv-info-sec">
                <div className="sbv-info-lbl">บทพูด</div>
                <p>{scene.dialogue.trim()}</p>
              </div>
            )}
            {scene.notes.trim() && (
              <div className="sbv-info-sec">
                <div className="sbv-info-lbl">หมายเหตุ</div>
                <p>{scene.notes.trim()}</p>
              </div>
            )}
            <div className="sbv-info-sec">
              <div className="sbv-info-lbl">Prompt storyboard</div>
              {sbPrompt ? <pre className="prompt-preview">{sbPrompt}</pre> : <p className="muted">—</p>}
            </div>
          </aside>
        )}
      </div>

      <nav className="sbv-strip" aria-label="เลือกดู Storyboard ตามลำดับซีน">
        {scenes.map((sc, i) => {
          const thumb = primarySlideOf(sc)
          const on = i === safeIdx
          return (
            <button
              key={sc.id}
              ref={on ? activeThumbRef : undefined}
              type="button"
              className={`sbv-thumb${on ? ' on' : ''}${thumb ? '' : ' empty'}`}
              aria-current={on ? 'true' : undefined}
              title={`ซีน ${i + 1}: ${sc.title || 'ไม่มีชื่อ'}`}
              onClick={() => setIdx(i)}
            >
              <span className="sbv-thumb-frame">
                {thumb ? <img {...thumbProps(thumb.path, 160)} alt="" draggable={false} /> : <ImageIcon size={16} />}
                <span className="sbv-thumb-num">{i + 1}</span>
              </span>
              <span className="sbv-thumb-title">{sc.title || `ซีน ${i + 1}`}</span>
            </button>
          )
        })}
      </nav>
    </dialog>
  )
}
