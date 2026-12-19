import { createContext, memo, useContext, useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Handle, Position, useUpdateNodeInternals, type Node, type NodeProps } from '@xyflow/react'
import { Button, IconButton, Label, Spinner, Text } from '@primer/react'
import {
  AlertIcon,
  ArrowDownIcon,
  ArrowUpIcon,
  ImageIcon,
  LinkExternalIcon,
  SparklesFillIcon,
  StarFillIcon,
  StarIcon,
  TrashIcon,
  UploadIcon,
  VideoIcon,
} from '@primer/octicons-react'
import { fileUrl, thumbProps, type Generation, type VersionRef } from '../../api.ts'
import {
  resolveImageNodeRef,
  resolveNodeOutput,
  resolveNodeRefs,
  resolveVideoFrames,
  toRefItems,
  type CanvasImageNode,
  type CanvasImageSource,
  type CanvasNode,
  type CanvasPools,
  type ImageNodeData,
  type SceneCanvas,
  type StoryboardNodeData,
  type VideoNodeData,
} from '../../../../shared/canvas.ts'
import { layoutsFor, sceneLayout } from '../../../../shared/storyboardLayout.ts'
import { outfitList } from '../../../../shared/mainImage.ts'
import { viz3dAlbum } from '../../../../shared/viz3d.ts'
import { normalizeVideoMode, refTag, validateForModel, validateI2VPrompt, type VideoMode } from '../../../../shared/validate.ts'
import type { Scene } from '../../../../shared/types.ts'

export type FlowImageNode = Node<ImageNodeData, 'image'>
export type FlowStoryboardNode = Node<StoryboardNodeData, 'storyboard'>
export type FlowVideoNode = Node<VideoNodeData, 'video'>

export interface CanvasActions {
  seriesId: string
  scene: Scene
  pools: CanvasPools
  isMv: boolean
  videoModel: string
  canvas: SceneCanvas
  runningGens: Generation[]
  onUpdateNode: (nodeId: string, updater: (node: CanvasNode) => CanvasNode) => void
  onDeleteNode: (nodeId: string) => void
  onReorderEdge: (targetNodeId: string, edgeId: string, dir: -1 | 1) => void
  onUploadImage: (nodeId: string, file: File) => Promise<void>
  onOpenSuggest: (nodeId: string) => void
  onOpenGenImage: (nodeId: string) => void
  onOpenGenVideo: (nodeId: string) => void
  onSetActiveStoryboard: (path: string) => Promise<void>
  onSetActiveTake: (path: string) => Promise<void>
}

export const CanvasActionsContext = createContext<CanvasActions | null>(null)

function useCanvasActions() {
  const ctx = useContext(CanvasActionsContext)
  if (!ctx) throw new Error('CanvasActionsContext missing')
  return ctx
}

type SourceCategory = 'characters' | 'locations' | 'props' | 'prevframe' | 'storyboard' | 'upload'

const kindShort: Record<string, string> = {
  storyboard: 'SB',
  prevframe: 'เฟรมก่อน',
  character: 'ตัวละคร',
  location: 'สถานที่',
  landmark: 'มุม',
  prop: 'พร็อพ',
  custom: 'อัปโหลด',
}

function sourceCategory(src: CanvasImageSource): SourceCategory {
  if (src.kind === 'asset') return src.assetKind
  return src.kind
}

const ImageNodeInner = ({ id, data, selected }: NodeProps<FlowImageNode>) => {
  const { scene, pools, onUpdateNode, onDeleteNode, onUploadImage } = useCanvasActions()
  const fileRef = useRef<HTMLInputElement>(null)
  const [drag, setDrag] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)

  const nodeObj: CanvasImageNode = { id, type: 'image', position: { x: 0, y: 0 }, data }
  const resolved = resolveImageNodeRef(nodeObj, scene, pools)
  const cat = sourceCategory(data.source)
  const storyboards = (scene.data.storyboards as VersionRef[] | undefined) ?? []

  const setSource = (next: CanvasImageSource, label?: string) => {
    onUpdateNode(id, (cur) => (cur.type === 'image' ? { ...cur, data: { ...cur.data, ...(label !== undefined ? { label } : {}), source: next } } : cur))
  }

  const handleCategoryChange = (nextCat: SourceCategory) => {
    if (nextCat === 'characters') {
      const firstId = scene.characterIds.find((cid) => pools.characters.some((c) => c.id === cid)) ?? pools.characters[0]?.id ?? ''
      setSource({ kind: 'asset', assetKind: 'characters', assetId: firstId })
    } else if (nextCat === 'locations') {
      const firstId = (scene.locationId && pools.locations.some((l) => l.id === scene.locationId) ? scene.locationId : pools.locations[0]?.id) ?? ''
      setSource({ kind: 'asset', assetKind: 'locations', assetId: firstId })
    } else if (nextCat === 'props') {
      const firstId = scene.propIds.find((pid) => pools.props.some((p) => p.id === pid)) ?? pools.props[0]?.id ?? ''
      setSource({ kind: 'asset', assetKind: 'props', assetId: firstId })
    } else if (nextCat === 'prevframe') {
      setSource({ kind: 'prevframe' })
    } else if (nextCat === 'storyboard') {
      setSource({ kind: 'storyboard' })
    } else {
      setSource({ kind: 'upload', path: '', name: 'ภาพอ้างอิง' })
    }
  }

  const upload = async (files: FileList | File[]) => {
    const f = [...files].find((x) => x.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(x.name))
    if (!f) return
    setErr(null)
    setBusy(true)
    try {
      await onUploadImage(id, f)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
      if (fileRef.current) fileRef.current.value = ''
    }
  }

  const asset = data.source.kind === 'asset' ? pools[data.source.assetKind].find((a) => a.id === (data.source as { assetId: string }).assetId) : undefined
  const charOutfits = data.source.kind === 'asset' && data.source.assetKind === 'characters' && asset ? outfitList(asset) : []
  const locLandmarks = data.source.kind === 'asset' && data.source.assetKind === 'locations' && asset ? ((asset.data.landmarks as string[] | undefined) ?? []) : []
  const loc3dShots = data.source.kind === 'asset' && data.source.assetKind === 'locations' && asset ? viz3dAlbum(asset) : []

  const locViewVal =
    data.source.kind === 'asset' && data.source.assetKind === 'locations'
      ? data.source.viz3dPath
        ? `3d:${data.source.viz3dPath}`
        : data.source.landmark
          ? `lm:${data.source.landmark}`
          : 'main'
      : 'main'

  return (
    <div
      className={`cn-node cn-image${selected ? ' selected' : ''}${drag ? ' dropping' : ''}`}
      onDragOver={(e) => {
        if ([...e.dataTransfer.types].includes('Files')) {
          e.preventDefault()
          e.stopPropagation()
          setDrag(true)
        }
      }}
      onDragLeave={() => setDrag(false)}
      onDrop={(e) => {
        if (e.dataTransfer.files.length) {
          e.preventDefault()
          e.stopPropagation()
          setDrag(false)
          void upload(e.dataTransfer.files)
        }
      }}
      onPaste={(e) => {
        const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
        if (imgs.length) {
          e.preventDefault()
          void upload(imgs)
        }
      }}
    >
      <div className="cn-head">
        <span className="cn-head-title">
          <ImageIcon size={14} />
          <Text weight="semibold" size="small">รูปภาพอ้างอิง</Text>
        </span>
        <IconButton
          type="button"
          className="nodrag"
          size="small"
          variant="invisible"
          icon={TrashIcon}
          aria-label="ลบ Node รูปภาพ"
          onClick={() => onDeleteNode(id)}
        />
      </div>

      <div className="cn-body">
        <select
          className="cn-select nodrag nowheel"
          aria-label="แหล่งที่มาของรูป"
          value={cat}
          onChange={(e) => handleCategoryChange(e.target.value as SourceCategory)}
        >
          <option value="characters">ตัวละคร</option>
          <option value="locations">สถานที่ / มุม 3D</option>
          <option value="props">พร็อพ</option>
          <option value="prevframe">เฟรมสุดท้ายซีนก่อนหน้า</option>
          <option value="storyboard">Storyboard ของซีน</option>
          <option value="upload">อัปโหลดภาพเอง</option>
        </select>

        {data.source.kind === 'asset' && (
          <select
            className="cn-select nodrag nowheel"
            aria-label="เลือกรายการ"
            value={data.source.assetId}
            onChange={(e) => {
              const s = data.source as Extract<CanvasImageSource, { kind: 'asset' }>
              setSource({ kind: 'asset', assetKind: s.assetKind, assetId: e.target.value })
            }}
          >
            {!pools[data.source.assetKind].length && <option value="">(ยังไม่มีรายการในเรื่อง)</option>}
            {data.source.assetId && !asset && <option value={data.source.assetId}>(รายการถูกลบแล้ว)</option>}
            {pools[data.source.assetKind].map((a) => (
              <option key={a.id} value={a.id}>{a.name}</option>
            ))}
          </select>
        )}

        {data.source.kind === 'asset' && data.source.assetKind === 'characters' && charOutfits.length > 0 && (
          <select
            className="cn-select nodrag nowheel"
            aria-label="เลือกชุดตัวละคร"
            value={data.source.outfitId ?? ''}
            onChange={(e) => {
              const s = data.source as Extract<CanvasImageSource, { kind: 'asset' }>
              setSource({ kind: 'asset', assetKind: 'characters', assetId: s.assetId, ...(e.target.value ? { outfitId: e.target.value } : {}) })
            }}
          >
            <option value="">ชุดหลักของตัวละคร</option>
            {charOutfits.map((o) => (
              <option key={o.id} value={o.id}>ชุด: {o.name}</option>
            ))}
          </select>
        )}

        {data.source.kind === 'asset' && data.source.assetKind === 'locations' && (locLandmarks.length > 0 || loc3dShots.length > 0) && (
          <select
            className="cn-select nodrag nowheel"
            aria-label="เลือกมุมสถานที่"
            value={locViewVal}
            onChange={(e) => {
              const s = data.source as Extract<CanvasImageSource, { kind: 'asset' }>
              const val = e.target.value
              if (val === 'main') {
                setSource({ kind: 'asset', assetKind: 'locations', assetId: s.assetId })
              } else if (val.startsWith('lm:')) {
                setSource({ kind: 'asset', assetKind: 'locations', assetId: s.assetId, landmark: val.slice(3) })
              } else if (val.startsWith('3d:')) {
                const shotPath = val.slice(3)
                const shot = loc3dShots.find((x) => x.path === shotPath)
                setSource({
                  kind: 'asset',
                  assetKind: 'locations',
                  assetId: s.assetId,
                  viz3dPath: shotPath,
                  ...(shot?.landmark ? { landmark: shot.landmark } : {}),
                })
              }
            }}
          >
            <option value="main">ภาพหลักสถานที่</option>
            {locLandmarks.map((lm) => (
              <option key={`lm:${lm}`} value={`lm:${lm}`}>มุม: {lm}</option>
            ))}
            {loc3dShots.map((sh) => (
              <option key={`3d:${sh.path}`} value={`3d:${sh.path}`}>3D: {sh.name}</option>
            ))}
          </select>
        )}

        {data.source.kind === 'storyboard' && (
          <select
            className="cn-select nodrag nowheel"
            aria-label="เลือกเวอร์ชัน storyboard"
            value={data.source.path ?? ''}
            onChange={(e) => setSource({ kind: 'storyboard', ...(e.target.value ? { path: e.target.value } : {}) })}
          >
            <option value="">ใช้ตัวหลักของซีน (Active)</option>
            {storyboards.map((sb) => (
              <option key={sb.path} value={sb.path}>{sb.name}{sb.path === scene.data.activeStoryboard ? ' ★' : ''}</option>
            ))}
          </select>
        )}

        {data.source.kind === 'upload' && (
          <div className="cn-upload-controls">
            <input
              type="text"
              className="cn-input nodrag nowheel"
              aria-label="ชื่ออ้างอิงภาพ"
              placeholder="ชื่อเรียกภาพนี้…"
              value={data.label ?? data.source.name ?? ''}
              onChange={(e) => setSource(data.source, e.target.value)}
            />
            <input
              ref={fileRef}
              type="file"
              accept="image/png,image/jpeg,image/webp,image/gif"
              hidden
              onChange={(e) => e.target.files?.length && void upload(e.target.files)}
            />
            <Button type="button" size="small" className="nodrag" leadingVisual={UploadIcon} disabled={busy} onClick={() => fileRef.current?.click()}>
              {busy ? 'กำลังอัปโหลด…' : resolved.path ? 'เปลี่ยนภาพ' : 'เลือกภาพ / วาง (Ctrl+V)'}
            </Button>
          </div>
        )}

        {err && <Text size="small" className="danger">{err}</Text>}

        <div className="cn-preview">
          {resolved.path ? (
            <a href={fileUrl(resolved.path)} target="_blank" rel="noreferrer" className="nodrag" title={`เปิดภาพเต็ม: ${resolved.name}`}>
              <img {...thumbProps(resolved.path, 320)} alt={resolved.name} />
            </a>
          ) : (
            <div className="cn-missing">
              <AlertIcon size={16} />
              <span>{data.source.kind === 'upload' ? 'ยังไม่อัปโหลดภาพ (ลากวางได้เลย)' : 'ยังไม่มีภาพ'}</span>
            </div>
          )}
        </div>
      </div>

      <Handle type="source" position={Position.Right} className="cn-handle cn-handle-out" title="ลากไปเชื่อมกับ Storyboard หรือ วิดีโอ" />
    </div>
  )
}

const StoryboardNodeInner = ({ id, data, selected }: NodeProps<FlowStoryboardNode>) => {
  const {
    scene,
    pools,
    videoModel,
    canvas,
    runningGens,
    onUpdateNode,
    onDeleteNode,
    onReorderEdge,
    onOpenSuggest,
    onOpenGenImage,
    onSetActiveStoryboard,
  } = useCanvasActions()
  const [busyStar, setBusyStar] = useState(false)

  const nodeKind = data.kind === 'frame' ? 'frame' : 'storyboard'
  const isFrame = nodeKind === 'frame'
  const nodeObj = canvas.nodes.find((n) => n.id === id) ?? { id, type: 'storyboard' as const, position: { x: 0, y: 0 }, data }
  const { refs, edges } = resolveNodeRefs(canvas, id, scene, pools)
  const outPath = resolveNodeOutput(nodeObj, scene)
  const activeSb = scene.data.activeStoryboard as string | undefined
  const isActive = !isFrame && !!outPath && activeSb === outPath
  const sbEntry = !isFrame && outPath ? ((scene.data.storyboards as VersionRef[] | undefined) ?? []).find((v) => v.path === outPath) : undefined
  const isRunning = runningGens.some((g) => g.media === 'image' && g.params?.canvasNodeId === id)
  const auto = sceneLayout({ duration: scene.duration, data: { shotCount: scene.data.shotCount } }, videoModel).layout
  const layouts = layoutsFor(videoModel)

  return (
    <div className={`cn-node cn-storyboard${selected ? ' selected' : ''}`}>
      <Handle type="target" position={Position.Left} className="cn-handle cn-handle-in" title="รับสายจากรูปภาพอ้างอิง" />

      <div className="cn-head">
        <span className="cn-head-title">
          <ImageIcon size={14} />
          <Text weight="semibold" size="small">{data.label?.trim() || (isFrame ? 'ภาพเฟรม (1 ภาพ)' : 'Storyboard')}</Text>
          {isActive && <Label variant="accent" size="small">ใช้อยู่ ★</Label>}
        </span>
        <IconButton
          type="button"
          className="nodrag"
          size="small"
          variant="invisible"
          icon={TrashIcon}
          aria-label={isFrame ? 'ลบ Node ภาพเฟรม' : 'ลบ Node Storyboard'}
          onClick={() => onDeleteNode(id)}
        />
      </div>

      <div className="cn-body">
        <div className="cn-refs">
          {refs.length === 0 ? (
            <span className="muted small">ยังไม่ต่อสายรูปอ้างอิง</span>
          ) : (
            refs.map((r, idx) => (
              <div key={edges[idx]?.id ?? idx} className={`cn-ref-chip${!r.path ? ' missing' : ''}`}>
                <span className="cn-ref-tag">Image {idx + 1}</span>
                <span className="cn-ref-name" title={r.name}>{kindShort[r.kind]} · {r.name}</span>
                {!r.path && <AlertIcon size={12} />}
                {refs.length > 1 && (
                  <span className="cn-ref-arrows nodrag">
                    <button type="button" disabled={idx === 0} aria-label="เลื่อนขึ้น" onClick={() => onReorderEdge(id, edges[idx].id, -1)}>
                      <ArrowUpIcon size={10} />
                    </button>
                    <button type="button" disabled={idx === refs.length - 1} aria-label="เลื่อนลง" onClick={() => onReorderEdge(id, edges[idx].id, 1)}>
                      <ArrowDownIcon size={10} />
                    </button>
                  </span>
                )}
              </div>
            ))
          )}
        </div>

        {isFrame ? (
          <select
            className="cn-select nodrag nowheel"
            aria-label="บทบาทของภาพเฟรม"
            value={data.frameRole ?? 'first'}
            onChange={(e) =>
              onUpdateNode(id, (cur) => (cur.type === 'storyboard' ? { ...cur, data: { ...cur.data, frameRole: e.target.value as 'first' | 'last' } } : cur))
            }
          >
            <option value="first">เฟรมเริ่มต้น / ภาพตั้งต้น (Start / Image)</option>
            <option value="last">เฟรมสิ้นสุด (End Frame)</option>
          </select>
        ) : (
          <select
            className="cn-select nodrag nowheel"
            aria-label="ตาราง storyboard"
            value={data.layout ?? ''}
            onChange={(e) =>
              onUpdateNode(id, (cur) => (cur.type === 'storyboard' ? { ...cur, data: { ...cur.data, layout: e.target.value } } : cur))
            }
          >
            <option value="">ตารางอัตโนมัติ ({auto.cols}×{auto.rows} · {auto.panels} ช่อง)</option>
            {layouts.map((l) => (
              <option key={l.id} value={l.id}>{l.cols}×{l.rows} ({l.panels} ช่อง)</option>
            ))}
          </select>
        )}

        <textarea
          className="cn-prompt nodrag nowheel"
          rows={5}
          placeholder={isFrame ? 'Prompt สำหรับสร้างภาพนิ่ง 1 เฟรม…' : 'Prompt สำหรับสร้าง Storyboard…'}
          value={data.prompt}
          onChange={(e) =>
            onUpdateNode(id, (cur) => (cur.type === 'storyboard' ? { ...cur, data: { ...cur.data, prompt: e.target.value } } : cur))
          }
        />

        <div className="cn-actions nodrag">
          <Button type="button" size="small" leadingVisual={SparklesFillIcon} onClick={() => onOpenSuggest(id)}>
            AI คิด prompt
          </Button>
          <Button type="button" size="small" variant="primary" disabled={isRunning} onClick={() => onOpenGenImage(id)}>
            {isRunning ? 'กำลังสร้าง…' : 'เจนภาพ'}
          </Button>
          {outPath && !isFrame && (
            <IconButton
              type="button"
              size="small"
              variant="invisible"
              disabled={busyStar}
              icon={isActive ? StarFillIcon : StarIcon}
              aria-label={isActive ? 'Storyboard หลักที่ใช้อยู่' : 'ตั้งเป็น Storyboard หลัก'}
              title={isActive ? 'Storyboard หลักที่ใช้อยู่' : 'ตั้งเป็น Storyboard หลัก'}
              onClick={async () => {
                setBusyStar(true)
                try {
                  await onSetActiveStoryboard(outPath)
                } finally {
                  setBusyStar(false)
                }
              }}
            />
          )}
        </div>

        {isRunning && (
          <div className="cn-status">
            <Spinner size="small" />
            <Text size="small">{isFrame ? 'กำลังสร้างภาพเฟรม…' : 'กำลังสร้าง Storyboard…'}</Text>
          </div>
        )}

        {outPath && (
          <div className="cn-preview sb">
            <a href={fileUrl(outPath)} target="_blank" rel="noreferrer" className="nodrag" title="เปิดภาพ Storyboard เต็ม">
              <img {...thumbProps(outPath, 640)} alt="Storyboard output" />
            </a>
            {sbEntry?.clean && <span className="cn-badge-ok">มีสำเนาตัดแถบข้อความ</span>}
          </div>
        )}
      </div>

      <Handle type="source" position={Position.Right} className="cn-handle cn-handle-out" title="ลากต่อไปเข้า Node วิดีโอ" />
    </div>
  )
}

const VideoNodeInner = ({ id, data, selected }: NodeProps<FlowVideoNode>) => {
  const {
    seriesId,
    scene,
    pools,
    videoModel,
    canvas,
    runningGens,
    onUpdateNode,
    onDeleteNode,
    onReorderEdge,
    onOpenSuggest,
    onOpenGenVideo,
    onSetActiveTake,
    isMv,
  } = useCanvasActions()
  const [busyStar, setBusyStar] = useState(false)
  const updateNodeInternals = useUpdateNodeInternals()
  const videoMode = normalizeVideoMode(data.videoMode)
  useEffect(() => {
    updateNodeInternals(id)
  }, [id, videoMode, updateNodeInternals])

  const nodeObj = canvas.nodes.find((n) => n.id === id) ?? { id, type: 'video' as const, position: { x: 0, y: 0 }, data }
  const { refs, edges } = resolveNodeRefs(canvas, id, scene, pools)
  const frames = videoMode !== 'reference' ? resolveVideoFrames(canvas, id, scene, pools) : null
  const refItems = toRefItems(refs)
  const validation =
    videoMode === 'reference'
      ? validateForModel(videoModel, data.prompt, refItems, scene.duration, (scene.audioIds ?? []).length, isMv)
      : validateI2VPrompt(data.prompt, scene.duration, videoMode === 'start-end', isMv)
  const outPath = resolveNodeOutput(nodeObj, scene)
  const activeTake = scene.data.activeTake as string | undefined
  const isActive = !!outPath && activeTake === outPath
  const isRunningThis = runningGens.some((g) => g.media === 'video' && g.params?.canvasNodeId === id)
  const isAnyVideoRunning = runningGens.some((g) => g.media === 'video')
  const reviewLink = `/series/${seriesId}/episodes/${scene.episodeId}/scenes/${scene.id}#sc-review`
  const modelParts = videoModel.split('/')
  const shortModel = modelParts.length >= 3 ? modelParts[1] : (modelParts[modelParts.length - 1] ?? videoModel)

  const setMode = (next: VideoMode) => {
    onUpdateNode(id, (cur) => (cur.type === 'video' ? { ...cur, data: { ...cur.data, videoMode: next } } : cur))
  }

  return (
    <div className={`cn-node cn-video-node${selected ? ' selected' : ''}`}>
      {videoMode === 'reference' && (
        <Handle type="target" position={Position.Left} className="cn-handle cn-handle-in" title="รับสายจาก Storyboard หรือ รูปภาพ" />
      )}
      {videoMode === 'image' && (
        <Handle id="first" type="target" position={Position.Left} className="cn-handle cn-handle-in" title="รับภาพตั้งต้น (Image)" />
      )}
      {videoMode === 'start-end' && (
        <>
          <Handle id="first" type="target" position={Position.Left} style={{ top: '36%' }} className="cn-handle cn-handle-in cn-handle-start" title="รับเฟรมเริ่มต้น (Start Frame)" />
          <Handle id="last" type="target" position={Position.Left} style={{ top: '64%' }} className="cn-handle cn-handle-in cn-handle-end" title="รับเฟรมสิ้นสุด (End Frame)" />
        </>
      )}

      <div className="cn-head">
        <span className="cn-head-title">
          <VideoIcon size={14} />
          <Text weight="semibold" size="small">{data.label?.trim() || 'เจนวิดีโอ'}</Text>
          <Label size="small">{shortModel}</Label>
          {isActive && <Label variant="success" size="small">Take หลัก ★</Label>}
        </span>
        <IconButton
          type="button"
          className="nodrag"
          size="small"
          variant="invisible"
          icon={TrashIcon}
          aria-label="ลบ Node วิดีโอ"
          onClick={() => onDeleteNode(id)}
        />
      </div>

      <div className="cn-body">
        <div className="cn-mode-bar nodrag" role="group" aria-label="โหมดวิดีโอ">
          {([
            ['reference', 'Ref'],
            ['image', 'Image'],
            ['start-end', 'Start→End'],
          ] as const).map(([m, label]) => (
            <button key={m} type="button" className={`cn-mode-btn${videoMode === m ? ' on' : ''}`} onClick={() => setMode(m)}>
              {label}
            </button>
          ))}
        </div>

        <div className="cn-refs">
          {videoMode === 'reference' ? (
            refs.length === 0 ? (
              <span className="muted small">ลากสาย Storyboard หรือ รูปภาพมาต่อเข้าด้านซ้าย</span>
            ) : (
              refs.map((r, idx) => (
                <div key={edges[idx]?.id ?? idx} className={`cn-ref-chip${!r.path ? ' missing' : ''}`}>
                  <span className="cn-ref-tag">{refTag(videoModel, idx + 1) ?? `ภาพ ${idx + 1}`}</span>
                  <span className="cn-ref-name" title={r.name}>{kindShort[r.kind]} · {r.name}</span>
                  {!r.path && <AlertIcon size={12} />}
                  {refs.length > 1 && (
                    <span className="cn-ref-arrows nodrag">
                      <button type="button" disabled={idx === 0} aria-label="เลื่อนขึ้น" onClick={() => onReorderEdge(id, edges[idx].id, -1)}>
                        <ArrowUpIcon size={10} />
                      </button>
                      <button type="button" disabled={idx === refs.length - 1} aria-label="เลื่อนลง" onClick={() => onReorderEdge(id, edges[idx].id, 1)}>
                        <ArrowDownIcon size={10} />
                      </button>
                    </span>
                  )}
                </div>
              ))
            )
          ) : (
            <>
              <div className={`cn-ref-chip${!frames?.first?.path ? ' missing' : ''}`}>
                <span className="cn-ref-tag">{videoMode === 'image' ? 'Image' : 'Start'}</span>
                <span className="cn-ref-name">{frames?.first?.name ?? 'ยังไม่ต่อสาย (จุดบน)'}</span>
                {!frames?.first?.path && <AlertIcon size={12} />}
              </div>
              {videoMode === 'start-end' && (
                <div className={`cn-ref-chip${!frames?.last?.path ? ' missing' : ''}`}>
                  <span className="cn-ref-tag">End</span>
                  <span className="cn-ref-name">{frames?.last?.name ?? 'ยังไม่ต่อสาย (จุดล่าง)'}</span>
                  {!frames?.last?.path && <AlertIcon size={12} />}
                </div>
              )}
            </>
          )}
        </div>

        <textarea
          className="cn-prompt nodrag nowheel"
          rows={6}
          placeholder="Prompt วิดีโอของ Node นี้…"
          value={data.prompt}
          onChange={(e) =>
            onUpdateNode(id, (cur) => (cur.type === 'video' ? { ...cur, data: { ...cur.data, prompt: e.target.value } } : cur))
          }
        />

        {data.prompt.trim() && (
          <div className={`cn-val${validation.errors.length ? ' err' : validation.warnings.length ? ' warn' : ' ok'}`}>
            {validation.errors.length
              ? `❌ ผิดพลาด ${validation.errors.length} ข้อ: ${validation.errors[0]}`
              : validation.warnings.length
                ? `⚠️ เตือน ${validation.warnings.length} ข้อ: ${validation.warnings[0]}`
                : '✓ ผ่านตัวตรวจ prompt'}
          </div>
        )}

        <div className="cn-actions nodrag">
          <Button type="button" size="small" leadingVisual={SparklesFillIcon} onClick={() => onOpenSuggest(id)}>
            AI คิด prompt
          </Button>
          <Button type="button" size="small" variant="primary" disabled={isAnyVideoRunning} onClick={() => onOpenGenVideo(id)}>
            {isRunningThis ? 'กำลังสร้าง…' : isAnyVideoRunning ? 'รอคิววิดีโอ…' : 'เจนวิดีโอ'}
          </Button>
          {outPath && (
            <IconButton
              type="button"
              size="small"
              variant="invisible"
              disabled={busyStar}
              icon={isActive ? StarFillIcon : StarIcon}
              aria-label={isActive ? 'Take หลักที่ใช้อยู่' : 'ตั้งเป็น Take หลักของซีน'}
              title={isActive ? 'Take หลักที่ใช้อยู่' : 'ตั้งเป็น Take หลักของซีน'}
              onClick={async () => {
                setBusyStar(true)
                try {
                  await onSetActiveTake(outPath)
                } finally {
                  setBusyStar(false)
                }
              }}
            />
          )}
        </div>

        {isRunningThis && (
          <div className="cn-status">
            <Spinner size="small" />
            <Text size="small">กำลังสร้างวิดีโอ…</Text>
          </div>
        )}

        {outPath && (
          <div className="cn-video-wrap">
            <video className="cn-video nodrag nowheel" controls preload="metadata" src={fileUrl(outPath)} />
            <div className="row-between">
              <a href={fileUrl(outPath)} target="_blank" rel="noreferrer" className="muted small nodrag">
                เปิดไฟล์ <LinkExternalIcon size={11} />
              </a>
              <Link to={reviewLink} className="muted small nodrag">
                ไปหน้า ตรวจ Take →
              </Link>
            </div>
          </div>
        )}
      </div>
    </div>
  )
}

export const ImageNode = memo(ImageNodeInner)
export const StoryboardNode = memo(StoryboardNodeInner)
export const VideoNode = memo(VideoNodeInner)
export const CANVAS_NODE_TYPES = {
  image: ImageNode,
  storyboard: StoryboardNode,
  video: VideoNode,
}
