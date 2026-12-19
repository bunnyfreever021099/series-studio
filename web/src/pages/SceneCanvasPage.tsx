import '@xyflow/react/dist/style.css'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { useNavigate, useParams } from 'react-router-dom'
import {
  Background,
  Controls,
  MiniMap,
  ReactFlow,
  ReactFlowProvider,
  useReactFlow,
  type Connection,
  type Edge,
  type EdgeChangeset,
  type Node,
  type NodeChangeset,
} from '@xyflow/react'
import { Button, Dialog, Flash, Heading, IconButton, Label, Spinner, Text } from '@primer/react'
import {
  ArrowLeftIcon,
  ChevronLeftIcon,
  ChevronRightIcon,
  ImageIcon,
  RowsIcon,
  ScreenFullIcon,
  SyncIcon,
  VideoIcon,
} from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { api, api2, api3, api4, DATA_CHANGED, type Generation } from '../api.ts'
import { LoadError } from '../components/dialogs.tsx'
import { SaveIndicator } from '../components/inputs.tsx'
import { GenerateImageDialog } from '../components/generate.tsx'
import { GenerateVideoDialog } from '../components/video.tsx'
import { CanvasSuggestDialog } from '../components/canvas/CanvasSuggestDialog.tsx'
import { CANVAS_NODE_TYPES, CanvasActionsContext, type CanvasActions } from '../components/canvas/CanvasNodes.tsx'
import { useAutosave, useLoad } from '../hooks.ts'
import {
  arrangeCanvas,
  isValidCanvasConnection,
  parseSceneCanvas,
  reorderIncomingEdges,
  resolveNodeRefs,
  resolveVideoFrames,
  seedCanvasFromScene,
  type CanvasEdge,
  type CanvasNode,
  type CanvasPools,
  type CanvasStoryboardNode,
  type CanvasVideoNode,
  type SceneCanvas,
} from '../../../shared/canvas.ts'
import { isMvProject, sceneHasSongAudio } from '../../../shared/fields.ts'
import { normalizeVideoMode } from '../../../shared/validate.ts'
import type { Scene } from '../../../shared/types.ts'

type CanvasRfEdge = Edge<{ order?: number }>

const FIT_VIEW_OPTIONS = { padding: 0.12 }
const DELETE_KEY_CODE = ['Backspace', 'Delete']
const DEFAULT_EDGE_OPTIONS = { animated: false }

function canvasNodesToRf(nodes: CanvasNode[], prev?: Node[]): Node[] {
  const prevById = prev ? new Map(prev.map((n) => [n.id, n])) : null
  return nodes.map((n) => {
    const old = prevById?.get(n.id)
    if (old && old.type === n.type && old.position === n.position && old.data === n.data) return old
    return { ...(old ?? {}), id: n.id, type: n.type, position: n.position, data: n.data }
  })
}

function canvasEdgesToRf(edges: CanvasEdge[], prev?: CanvasRfEdge[]): CanvasRfEdge[] {
  const prevById = prev ? new Map(prev.map((e) => [e.id, e])) : null
  return edges.map((e) => {
    const old = prevById?.get(e.id)
    if (old && old.source === e.source && old.target === e.target && (old.targetHandle ?? null) === (e.targetHandle ?? null) && old.data?.order === e.order) return old
    return {
      ...(old ?? {}),
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
      data: typeof e.order === 'number' ? { order: e.order } : undefined,
    }
  })
}

function rfToSceneCanvas(nodes: Node[], edges: CanvasRfEdge[]): SceneCanvas {
  const liveIds = new Set(nodes.map((n) => n.id))
  const outNodes: CanvasNode[] = []
  for (const n of nodes) {
    if (n.type === 'image' || n.type === 'storyboard' || n.type === 'video') {
      outNodes.push({ id: n.id, type: n.type, position: n.position, data: n.data } as CanvasNode)
    }
  }
  const outEdges: CanvasEdge[] = edges
    .filter((e) => liveIds.has(e.source) && liveIds.has(e.target))
    .map((e) => ({
      id: e.id,
      source: e.source,
      target: e.target,
      ...(e.targetHandle ? { targetHandle: e.targetHandle } : {}),
      ...(typeof e.data?.order === 'number' ? { order: e.data.order } : {}),
    }))
  return { version: 1, nodes: outNodes, edges: outEdges }
}

function SceneCanvasInner() {
  const { eid = '', scid = '' } = useParams()
  const { series } = useSeries()
  const nav = useNavigate()
  const rf = useReactFlow()
  const wrapRef = useRef<HTMLDivElement>(null)

  const { data: scenes, setData: setScenes, error: scErr, reload: reloadScenes } = useLoad(() => api.listScenes(eid), [eid])
  const { data: pools, error: poolErr, reload: reloadPools } = useLoad<CanvasPools>(
    async () => {
      const [characters, locations, props] = await Promise.all([
        api.listAssets(series.id, 'characters'),
        api.listAssets(series.id, 'locations'),
        api.listAssets(series.id, 'props'),
      ])
      return { characters, locations, props }
    },
    [series.id],
  )
  const { data: videoModel } = useLoad(() => api2.settings().then((r) => r.settings.videoModel), [])
  const { data: audioAssets } = useLoad(() => api.listAssets(series.id, 'audios'), [series.id])
  const [gens, setGens] = useState<(Generation & { params: Record<string, unknown> })[]>([])
  const reloadGens = useCallback(
    () => api4.sceneGenerations(scid).then(setGens).catch(() => undefined),
    [scid],
  )
  useEffect(() => {
    void reloadGens()
  }, [reloadGens])

  const scene = scenes?.find((x) => x.id === scid) ?? null
  const [rfNodes, setRfNodes] = useState<Node[]>([])
  const rfNodesRef = useRef<Node[]>([])
  const [rfEdges, setRfEdges] = useState<CanvasRfEdge[]>([])
  const rfEdgesRef = useRef<CanvasRfEdge[]>([])
  const canvas = useMemo(() => rfToSceneCanvas(rfNodes, rfEdges), [rfNodes, rfEdges])
  const seededKey = useRef<string | null>(null)
  const [showMinimap, setShowMinimap] = useState(false)
  const [fileDrag, setFileDrag] = useState(false)
  const [dropErr, setDropErr] = useState<string | null>(null)
  const [resetAsk, setResetAsk] = useState(false)
  const [suggestNodeId, setSuggestNodeId] = useState<string | null>(null)
  const [genImgNodeId, setGenImgNodeId] = useState<string | null>(null)
  const [genVidNodeId, setGenVidNodeId] = useState<string | null>(null)

  const save = useAutosave<SceneCanvas>(async (nextCanvas) => {
    const updated = await api.saveCanvas(scid, nextCanvas)
    setScenes((prev) => (prev ? prev.map((x) => (x.id === updated.id ? updated : x)) : prev))
  }, 700)

  const sceneIdx = scenes ? scenes.findIndex((x) => x.id === scid) : -1
  const prevScene = sceneIdx > 0 && scenes ? scenes[sceneIdx - 1] : null
  const nextScene = scenes && sceneIdx >= 0 && sceneIdx < scenes.length - 1 ? scenes[sceneIdx + 1] : null

  const switchScene = useCallback(
    async (targetId: string) => {
      if (!targetId || targetId === scid) return
      await save.flush()
      setSuggestNodeId(null)
      setGenImgNodeId(null)
      setGenVidNodeId(null)
      setResetAsk(false)
      setDropErr(null)
      nav(`/series/${series.id}/episodes/${eid}/scenes/${targetId}/canvas`)
    },
    [scid, save, nav, series.id, eid],
  )

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (suggestNodeId || genImgNodeId || genVidNodeId || resetAsk) return
      if (e.altKey && e.key === 'ArrowLeft' && prevScene) {
        e.preventDefault()
        void switchScene(prevScene.id)
        return
      }
      if (e.altKey && e.key === 'ArrowRight' && nextScene) {
        e.preventDefault()
        void switchScene(nextScene.id)
        return
      }
      const el = document.activeElement as HTMLElement | null
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable)
      if (typing || e.metaKey || e.ctrlKey || e.altKey) return
      if (e.key === '[' && prevScene) {
        e.preventDefault()
        void switchScene(prevScene.id)
      } else if (e.key === ']' && nextScene) {
        e.preventDefault()
        void switchScene(nextScene.id)
      }
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [suggestNodeId, genImgNodeId, genVidNodeId, resetAsk, prevScene, nextScene, switchScene])

  // Seed or load saved canvas once per scene visit
  useEffect(() => {
    if (!scene || !pools) return
    if (seededKey.current === scene.id) return
    seededKey.current = scene.id
    const saved = parseSceneCanvas(scene.data.canvas)
    const init = saved ?? seedCanvasFromScene(scene, pools)
    const nextNodes = canvasNodesToRf(init.nodes)
    const nextEdges = canvasEdgesToRf(init.edges)
    rfNodesRef.current = nextNodes
    rfEdgesRef.current = nextEdges
    setRfNodes(nextNodes)
    setRfEdges(nextEdges)
    requestAnimationFrame(() => void rf.fitView({ padding: 0.12, duration: 150 }))
  }, [scene, pools, rf])

  const updateCanvas = useCallback(
    (updater: (cur: SceneCanvas) => SceneCanvas, queueSave = true) => {
      const cur = rfToSceneCanvas(rfNodesRef.current, rfEdgesRef.current)
      const next = updater(cur)
      if (next === cur) return
      const nextNodes = canvasNodesToRf(next.nodes, rfNodesRef.current)
      const nextEdges = canvasEdgesToRf(next.edges, rfEdgesRef.current)
      rfNodesRef.current = nextNodes
      rfEdgesRef.current = nextEdges
      setRfNodes(nextNodes)
      setRfEdges(nextEdges)
      if (queueSave) save.queue(rfToSceneCanvas(nextNodes, nextEdges))
    },
    [save],
  )

  // Poll while any scene generation is running so canvas nodes update automatically on finish
  const runningGens = useMemo(() => gens.filter((g) => g.status === 'running'), [gens])
  const prevRunningIds = useRef<string>('')
  useEffect(() => {
    const curIds = runningGens.map((g) => g.id).sort().join(',')
    if (prevRunningIds.current && prevRunningIds.current !== curIds) {
      void reloadScenes()
      window.dispatchEvent(new Event(DATA_CHANGED))
    }
    prevRunningIds.current = curIds
  }, [runningGens, reloadScenes])

  useEffect(() => {
    if (!runningGens.length) return
    const t = setInterval(() => void reloadGens(), 2500)
    return () => clearInterval(t)
  }, [runningGens.length, reloadGens])

  useEffect(() => {
    const onChanged = () => {
      void reloadScenes()
      void reloadGens()
    }
    window.addEventListener(DATA_CHANGED, onChanged)
    return () => window.removeEventListener(DATA_CHANGED, onChanged)
  }, [reloadScenes, reloadGens])

  const onNodesChange = useCallback(
    (changes: NodeChangeset<Node>) => {
      const nextNodes = changes.applyTo(rfNodesRef.current)
      rfNodesRef.current = nextNodes
      setRfNodes(nextNodes)

      let nextEdges = rfEdgesRef.current
      let hasRemove = false
      let hasDragEnd = false
      for (const ch of changes) {
        if (ch.type === 'remove') hasRemove = true
        else if (ch.type === 'position' && ch.dragging === false) hasDragEnd = true
      }
      if (hasRemove) {
        const live = new Set(nextNodes.map((n) => n.id))
        nextEdges = rfEdgesRef.current.filter((e) => live.has(e.source) && live.has(e.target))
        if (nextEdges.length !== rfEdgesRef.current.length) {
          rfEdgesRef.current = nextEdges
          setRfEdges(nextEdges)
        }
      }
      if (hasRemove || hasDragEnd) {
        save.queue(rfToSceneCanvas(nextNodes, nextEdges))
      }
    },
    [save],
  )

  const onEdgesChange = useCallback(
    (changes: EdgeChangeset<CanvasRfEdge>) => {
      const nextEdges = changes.applyTo(rfEdgesRef.current)
      rfEdgesRef.current = nextEdges
      setRfEdges(nextEdges)
      for (const ch of changes) {
        if (ch.type === 'remove') {
          save.queue(rfToSceneCanvas(rfNodesRef.current, nextEdges))
          break
        }
      }
    },
    [save],
  )

  const onConnect = useCallback(
    (conn: Connection) => {
      if (!conn.source || !conn.target) return
      updateCanvas((cur) => {
        if (!isValidCanvasConnection(cur.nodes, cur.edges, conn.source, conn.target, conn.targetHandle)) return cur
        const targetNode = cur.nodes.find((n) => n.id === conn.target)
        const isSlotWire = targetNode?.type === 'video' && (conn.targetHandle === 'first' || conn.targetHandle === 'last')
        const baseEdges = isSlotWire
          ? cur.edges.filter((e) => !(e.target === conn.target && (e.targetHandle ?? null) === (conn.targetHandle ?? null)))
          : cur.edges
        const id = `e-${conn.source}-${conn.target}-${conn.targetHandle ?? ''}-${Date.now().toString(36).slice(-4)}`
        return {
          ...cur,
          edges: [
            ...baseEdges,
            {
              id,
              source: conn.source,
              target: conn.target,
              ...(conn.targetHandle ? { targetHandle: conn.targetHandle } : {}),
            },
          ],
        }
      })
    },
    [updateCanvas],
  )

  const isValidConnection = useCallback((conn: Edge | Connection) => {
    const cur = rfToSceneCanvas(rfNodesRef.current, rfEdgesRef.current)
    return isValidCanvasConnection(cur.nodes, cur.edges, conn.source, conn.target, conn.targetHandle)
  }, [])

  const centerFlowPos = useCallback(() => {
    const rect = wrapRef.current?.getBoundingClientRect()
    const offset = (rfNodesRef.current.length % 5) * 28
    if (!rect) return { x: 160 + offset, y: 120 + offset }
    const p = rf.screenToFlowPosition({ x: rect.left + rect.width * 0.48, y: rect.top + rect.height * 0.4 })
    return { x: Math.round(p.x + offset), y: Math.round(p.y + offset) }
  }, [rf])

  const addNode = (kind: 'image' | 'frame' | 'storyboard' | 'video') => {
    if (!scene || !pools) return
    const pos = centerFlowPos()
    const uid = `${kind}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`
    let node: CanvasNode
    if (kind === 'image') {
      const defChar = scene.characterIds.find((cid) => pools.characters.some((c) => c.id === cid)) ?? pools.characters[0]?.id
      const defLoc = scene.locationId && pools.locations.some((l) => l.id === scene.locationId) ? scene.locationId : pools.locations[0]?.id
      const defProp = scene.propIds.find((pid) => pools.props.some((p) => p.id === pid)) ?? pools.props[0]?.id
      node = {
        id: uid,
        type: 'image',
        position: pos,
        data: defChar
          ? { source: { kind: 'asset', assetKind: 'characters', assetId: defChar } }
          : defLoc
            ? { source: { kind: 'asset', assetKind: 'locations', assetId: defLoc } }
            : defProp
              ? { source: { kind: 'asset', assetKind: 'props', assetId: defProp } }
              : { source: { kind: 'upload', path: '', name: 'ภาพอ้างอิง' } },
      }
    } else if (kind === 'frame') {
      node = { id: uid, type: 'storyboard', position: pos, data: { kind: 'frame', frameRole: 'first', label: 'ภาพเฟรม (1 ภาพ)', prompt: '' } }
    } else if (kind === 'storyboard') {
      node = { id: uid, type: 'storyboard', position: pos, data: { kind: 'storyboard', prompt: '', layout: '' } }
    } else {
      node = { id: uid, type: 'video', position: pos, data: { videoMode: 'reference', prompt: '' } }
    }
    updateCanvas((cur) => ({ ...cur, nodes: [...cur.nodes, node] }))
  }

  const onDropOnCanvas = async (e: React.DragEvent) => {
    if (e.defaultPrevented || !scene) return
    const imgs = [...e.dataTransfer.files].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
    if (!imgs.length) return
    e.preventDefault()
    setFileDrag(false)
    setDropErr(null)
    const basePos = rf.screenToFlowPosition({ x: e.clientX, y: e.clientY })
    try {
      const created: CanvasNode[] = []
      for (const [i, file] of imgs.entries()) {
        const up = await api.uploadCanvasImage(scene.id, file)
        created.push({
          id: `img-up-${Date.now().toString(36)}-${i}`,
          type: 'image',
          position: { x: Math.round(basePos.x + i * 32), y: Math.round(basePos.y + i * 32) },
          data: { label: up.name.replace(/\.[^.]+$/, ''), source: { kind: 'upload', path: up.path, name: up.name } },
        })
      }
      updateCanvas((cur) => ({ ...cur, nodes: [...cur.nodes, ...created] }))
    } catch (err) {
      setDropErr((err as Error).message)
    }
  }

  const isMv = useMemo(() => {
    const audioById = Object.fromEntries((audioAssets ?? []).map((a) => [a.id, a]))
    return isMvProject(series.data) || (scene ? sceneHasSongAudio(scene.audioIds, audioById) : false)
  }, [series.data, audioAssets, scene])

  const actions = useMemo<CanvasActions | null>(() => {
    if (!scene || !pools) return null
    return {
      seriesId: series.id,
      scene,
      pools,
      isMv,
      videoModel: videoModel ?? '',
      canvas,
      runningGens,
      onUpdateNode: (nodeId, updater) => {
        updateCanvas((cur) => ({ ...cur, nodes: cur.nodes.map((n) => (n.id === nodeId ? updater(n) : n)) }))
      },
      onDeleteNode: (nodeId) => {
        updateCanvas((cur) => ({
          ...cur,
          nodes: cur.nodes.filter((n) => n.id !== nodeId),
          edges: cur.edges.filter((e) => e.source !== nodeId && e.target !== nodeId),
        }))
      },
      onReorderEdge: (targetNodeId, edgeId, dir) => {
        updateCanvas((cur) => {
          const { edges } = resolveNodeRefs(cur, targetNodeId, scene, pools)
          const idx = edges.findIndex((e) => e.id === edgeId)
          const nextIdx = idx + dir
          if (idx < 0 || nextIdx < 0 || nextIdx >= edges.length) return cur
          const ordered = edges.map((e) => e.id)
          ;[ordered[idx], ordered[nextIdx]] = [ordered[nextIdx], ordered[idx]]
          return { ...cur, edges: reorderIncomingEdges(cur.edges, targetNodeId, ordered) }
        })
      },
      onUploadImage: async (nodeId, file) => {
        const up = await api.uploadCanvasImage(scene.id, file)
        updateCanvas((cur) => ({
          ...cur,
          nodes: cur.nodes.map((n) =>
            n.id === nodeId && n.type === 'image'
              ? { ...n, data: { ...n.data, label: n.data.label || up.name.replace(/\.[^.]+$/, ''), source: { kind: 'upload', path: up.path, name: up.name } } }
              : n,
          ),
        }))
      },
      onOpenSuggest: async (nodeId) => {
        await save.flush()
        setSuggestNodeId(nodeId)
      },
      onOpenGenImage: async (nodeId) => {
        await save.flush()
        setGenImgNodeId(nodeId)
      },
      onOpenGenVideo: async (nodeId) => {
        await save.flush()
        setGenVidNodeId(nodeId)
      },
      onSetActiveStoryboard: async (path) => {
        const updated = (await api3.setActive('scene', scene.id, path)) as Scene
        setScenes((prev) => (prev ? prev.map((x) => (x.id === updated.id ? updated : x)) : prev))
        window.dispatchEvent(new Event(DATA_CHANGED))
      },
      onSetActiveTake: async (path) => {
        const updated = (await api4.setActiveTake(scene.id, path)) as Scene
        setScenes((prev) => (prev ? prev.map((x) => (x.id === updated.id ? updated : x)) : prev))
        window.dispatchEvent(new Event(DATA_CHANGED))
      },
    }
  }, [series.id, scene, pools, isMv, videoModel, canvas, runningGens, updateCanvas, save, setScenes])

  const err = scErr ?? poolErr
  if (err) {
    return (
      <div className="page">
        <LoadError message={err} onRetry={() => { void reloadScenes(); void reloadPools() }} />
      </div>
    )
  }
  if (!scenes || !pools) return <div className="page"><Spinner /></div>
  if (!scene) return <div className="page"><LoadError message="ไม่พบซีนนี้ (อาจถูกลบไปแล้ว)" /></div>

  const sceneIndex = scenes.findIndex((x) => x.id === scid) + 1
  const backUrl = `/series/${series.id}/episodes/${eid}/scenes/${scid}`
  const suggestNode = suggestNodeId
    ? canvas.nodes.find(
        (n): n is CanvasStoryboardNode | CanvasVideoNode =>
          n.id === suggestNodeId && (n.type === 'storyboard' || n.type === 'video'),
      )
    : undefined
  const suggestResolved = suggestNode ? resolveNodeRefs(canvas, suggestNode.id, scene, pools) : null
  const genImgNode = genImgNodeId
    ? canvas.nodes.find((n): n is CanvasStoryboardNode => n.id === genImgNodeId && n.type === 'storyboard')
    : undefined
  const genImgResolved = genImgNode ? resolveNodeRefs(canvas, genImgNode.id, scene, pools) : null
  const genVidNode = genVidNodeId
    ? canvas.nodes.find((n): n is CanvasVideoNode => n.id === genVidNodeId && n.type === 'video')
    : undefined
  const genVidResolved = genVidNode ? resolveNodeRefs(canvas, genVidNode.id, scene, pools) : null
  const genVidMode = genVidNode ? normalizeVideoMode(genVidNode.data.videoMode) : 'reference'
  const genVidFrames = genVidNode && genVidMode !== 'reference' ? resolveVideoFrames(canvas, genVidNode.id, scene, pools) : null
  const suggestVidMode = suggestNode?.type === 'video' ? normalizeVideoMode(suggestNode.data.videoMode) : undefined
  const suggestVidFrames = suggestNode?.type === 'video' && suggestVidMode !== 'reference'
    ? resolveVideoFrames(canvas, suggestNode.id, scene, pools)
    : null

  return (
    <div className="canvas-page">
      <header className="canvas-toolbar">
        <div className="row-gap">
          <IconButton
            icon={ArrowLeftIcon}
            variant="invisible"
            aria-label="กลับหน้าซีน"
            title="กลับหน้าซีน"
            onClick={async () => {
              await save.flush()
              nav(backUrl)
            }}
          />
          <div className="canvas-scene-nav">
            <IconButton
              icon={ChevronLeftIcon}
              size="small"
              variant="invisible"
              disabled={!prevScene}
              aria-label="ซีนก่อนหน้า"
              title="ซีนก่อนหน้า (Alt+← หรือ [)"
              onClick={() => prevScene && void switchScene(prevScene.id)}
            />
            <select
              className="canvas-scene-select"
              aria-label="สลับซีนใน Canvas"
              value={scid}
              onChange={(e) => void switchScene(e.target.value)}
            >
              {scenes.map((x, i) => {
                const vm = normalizeVideoMode(x.data.videoMode, !!(x.data.lastFrame as { path?: string } | null | undefined)?.path)
                const modeLabel = vm === 'image' ? 'Image' : vm === 'start-end' ? 'Start→End' : 'Ref'
                return (
                  <option key={x.id} value={x.id}>
                    {i + 1}. {x.title || 'ไม่มีชื่อ'} ({x.duration} วิ · {modeLabel})
                  </option>
                )
              })}
            </select>
            <IconButton
              icon={ChevronRightIcon}
              size="small"
              variant="invisible"
              disabled={!nextScene}
              aria-label="ซีนถัดไป"
              title="ซีนถัดไป (Alt+→ หรือ ])"
              onClick={() => nextScene && void switchScene(nextScene.id)}
            />
          </div>
          <Text size="small" className="muted">· {scene.duration} วิ · Canvas Mode</Text>
          <SaveIndicator state={save.state} />
        </div>

        <div className="row-gap wrap">
          <Button size="small" leadingVisual={ImageIcon} onClick={() => addNode('image')}>
            + รูปภาพ
          </Button>
          <Button size="small" leadingVisual={ImageIcon} onClick={() => addNode('frame')}>
            + ภาพเฟรม
          </Button>
          <Button size="small" leadingVisual={RowsIcon} onClick={() => addNode('storyboard')}>
            + Storyboard
          </Button>
          <Button size="small" leadingVisual={VideoIcon} onClick={() => addNode('video')}>
            + วิดีโอ
          </Button>
          <Button
            size="small"
            onClick={() => {
              updateCanvas((cur) => arrangeCanvas(cur))
              requestAnimationFrame(() => void rf.fitView({ padding: 0.12, duration: 200 }))
            }}
          >
            จัดเรียง
          </Button>
          <Button size="small" leadingVisual={ScreenFullIcon} onClick={() => void rf.fitView({ padding: 0.12, duration: 200 })}>
            พอดีจอ
          </Button>
          <Button size="small" variant={showMinimap ? 'primary' : 'invisible'} onClick={() => setShowMinimap((v) => !v)}>
            แผนที่ย่อ
          </Button>
          <Button size="small" variant="invisible" leadingVisual={SyncIcon} onClick={() => setResetAsk(true)}>
            รีเซ็ตจากหน้าฟอร์ม
          </Button>
        </div>
      </header>

      {dropErr && (
        <div className="canvas-banner">
          <Flash variant="danger">{dropErr}</Flash>
        </div>
      )}

      <div
        ref={wrapRef}
        className={`canvas-stage${fileDrag ? ' dropping' : ''}`}
        onDragOver={(e) => {
          if ([...e.dataTransfer.types].includes('Files')) {
            e.preventDefault()
            setFileDrag(true)
          }
        }}
        onDragLeave={(e) => {
          if (e.currentTarget === e.target) setFileDrag(false)
        }}
        onDrop={(e) => void onDropOnCanvas(e)}
      >
        {actions && (
          <CanvasActionsContext.Provider value={actions}>
            <ReactFlow
              forceColorMode="dark"
              nodes={rfNodes}
              edges={rfEdges}
              nodeTypes={CANVAS_NODE_TYPES}
              onNodesChange={onNodesChange}
              onEdgesChange={onEdgesChange}
              onConnect={onConnect}
              isValidConnection={isValidConnection}
              fitView
              fitViewOptions={FIT_VIEW_OPTIONS}
              minZoom={0.2}
              maxZoom={2}
              deleteKeyCode={DELETE_KEY_CODE}
              defaultEdgeOptions={DEFAULT_EDGE_OPTIONS}
            >
              <Background gap={20} size={1} />
              <Controls showInteractive={false} />
              {showMinimap && <MiniMap pannable zoomable />}
            </ReactFlow>
          </CanvasActionsContext.Provider>
        )}
      </div>

      {suggestNode && suggestResolved && (
        <CanvasSuggestDialog
          sceneId={scene.id}
          target={suggestNode.type === 'storyboard' ? (suggestNode.data.kind === 'frame' ? 'frame' : 'storyboard') : 'video'}
          videoMode={suggestVidMode}
          frameRole={suggestNode.type === 'storyboard' && suggestNode.data.kind === 'frame' ? (suggestNode.data.frameRole ?? 'first') : undefined}
          hasFirstFrame={suggestVidFrames ? !!suggestVidFrames.first?.path : undefined}
          hasLastFrame={suggestVidFrames ? !!suggestVidFrames.last?.path : undefined}
          refs={suggestResolved.refs}
          layout={suggestNode.type === 'storyboard' && suggestNode.data.kind !== 'frame' ? suggestNode.data.layout : undefined}
          currentPrompt={suggestNode.data.prompt}
          storyboardContext={suggestNode.type === 'video' && suggestVidMode === 'reference' ? suggestResolved.storyboardContext : undefined}
          videoModel={videoModel ?? ''}
          onApply={(nextPrompt) => {
            updateCanvas((cur) => ({
              ...cur,
              nodes: cur.nodes.map((n) => (n.id === suggestNode.id && (n.type === 'storyboard' || n.type === 'video') ? { ...n, data: { ...n.data, prompt: nextPrompt } } : n)),
            }))
          }}
          onClose={() => setSuggestNodeId(null)}
        />
      )}

      {genImgNode && genImgResolved && (
        <GenerateImageDialog
          kind="scene"
          id={scene.id}
          canvasOverride={{
            nodeId: genImgNode.id,
            kind: genImgNode.data.kind === 'frame' ? 'frame' : 'storyboard',
            prompt: genImgNode.data.prompt,
            layout: genImgNode.data.layout,
            refs: genImgResolved.refs,
          }}
          onStarted={(g) => {
            updateCanvas((cur) => ({
              ...cur,
              nodes: cur.nodes.map((n) =>
                n.id === genImgNode.id && n.type === 'storyboard' ? { ...n, data: { ...n.data, lastGenId: g.id } } : n,
              ),
            }))
            setGens((prev) => [{ ...g, params: g.params ?? { canvasNodeId: genImgNode.id } }, ...prev])
          }}
          onDone={() => {
            void reloadScenes()
            void reloadGens()
            window.dispatchEvent(new Event(DATA_CHANGED))
          }}
          onClose={() => setGenImgNodeId(null)}
        />
      )}

      {genVidNode && genVidResolved && (
        <GenerateVideoDialog
          sceneId={scene.id}
          canvasOverride={{
            nodeId: genVidNode.id,
            mode: genVidMode,
            prompt: genVidNode.data.prompt,
            refs: genVidResolved.refs,
            ...(genVidFrames ? { frames: { first: genVidFrames.first, last: genVidFrames.last } } : {}),
            ...(genVidMode === 'reference' && genVidResolved.storyboardContext ? { storyboardContext: genVidResolved.storyboardContext } : {}),
          }}
          onStarted={(g) => {
            updateCanvas((cur) => ({
              ...cur,
              nodes: cur.nodes.map((n) =>
                n.id === genVidNode.id && n.type === 'video' ? { ...n, data: { ...n.data, lastGenId: g.id } } : n,
              ),
            }))
            setGens((prev) => [{ ...g, params: g.params ?? { canvasNodeId: genVidNode.id } }, ...prev])
            window.dispatchEvent(new Event(DATA_CHANGED))
          }}
          onClose={() => setGenVidNodeId(null)}
        />
      )}

      {resetAsk && (
        <Dialog
          title="รีเซ็ตผัง Canvas จากหน้าฟอร์มซีน?"
          width="medium"
          onClose={() => setResetAsk(false)}
          footerButtons={[
            { content: 'ยกเลิก', onClick: () => setResetAsk(false) },
            {
              content: 'รีเซ็ตผัง Canvas',
              buttonType: 'danger',
              onClick: () => {
                const fresh = seedCanvasFromScene(scene, pools)
                updateCanvas(() => fresh)
                setResetAsk(false)
                requestAnimationFrame(() => void rf.fitView({ padding: 0.12, duration: 200 }))
              },
            },
          ]}
        >
          <Text as="p">
            จะแทนที่ตำแหน่ง Node, สายที่ต่อ และ prompt ที่แก้บน Canvas ตอนนี้ด้วยข้อมูลปัจจุบันจากหน้าฟอร์มซีน (ภาพ Storyboard และคลิป Take ที่เจนไว้แล้วไม่หาย)
          </Text>
        </Dialog>
      )}
    </div>
  )
}

export default function SceneCanvasPage() {
  return (
    <ReactFlowProvider>
      <SceneCanvasInner />
    </ReactFlowProvider>
  )
}
