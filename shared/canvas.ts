// Shared Scene Canvas Mode data model, wiring validation, deterministic @img ordering,
// and initial seeding from existing scene data (1 Canvas = 1 Scene).
import type { Asset, ImageRef, Scene } from './types.ts'
import { normalizeVideoMode, type RefItem, type VideoMode } from './validate.ts'
import { landmarkImage, locationImageKind, mainImage, outfitImage, outfitList, sceneOutfit, locLayerImage, locRefKind, sceneLocSend } from './mainImage.ts'
import { viz3dAlbum } from './viz3d.ts'

export type CanvasImageSource =
  | {
      kind: 'asset'
      assetKind: 'characters' | 'locations' | 'props'
      assetId: string
      outfitId?: string
      landmark?: string
      viz3dPath?: string
      /** location only: one layer picture (look / isometric / plan); absent = the location's main picture (older boards) */
      layer?: 'look' | 'iso' | 'plan'
    }
  | { kind: 'prevframe' }
  | { kind: 'storyboard'; path?: string }
  | { kind: 'upload'; path: string; name: string }

export interface ImageNodeData extends Record<string, unknown> {
  label?: string
  source: CanvasImageSource
}

export interface StoryboardNodeData extends Record<string, unknown> {
  label?: string
  kind?: 'storyboard' | 'frame'
  frameRole?: 'first' | 'last'
  prompt: string
  layout?: string
  outputPath?: string | null
  lastGenId?: string | null
}

export interface VideoNodeData extends Record<string, unknown> {
  label?: string
  videoMode?: VideoMode
  prompt: string
  outputPath?: string | null
  lastGenId?: string | null
}

export interface CanvasEdge {
  id: string
  source: string
  target: string
  targetHandle?: string | null
  order?: number
}

export type CanvasImageNode = { id: string; type: 'image'; position: { x: number; y: number }; data: ImageNodeData }
export type CanvasStoryboardNode = { id: string; type: 'storyboard'; position: { x: number; y: number }; data: StoryboardNodeData }
export type CanvasVideoNode = { id: string; type: 'video'; position: { x: number; y: number }; data: VideoNodeData }
export type CanvasNode = CanvasImageNode | CanvasStoryboardNode | CanvasVideoNode

export interface SceneCanvas {
  version: 1
  nodes: CanvasNode[]
  edges: CanvasEdge[]
  viewport?: { x: number; y: number; zoom: number }
}

export interface CanvasPools {
  characters: Asset[]
  locations: Asset[]
  props: Asset[]
}

export interface CanvasRefInput {
  kind: RefItem['kind']
  id: string | null
  name: string
  path: string | null
  outfit?: string
  outfitByText?: string
  locationKind?: 'photo' | 'layout' | 'plan' | null
  /** location only: which layer picture (absent = look) */
  layer?: 'iso' | 'plan'
  note?: string
}

export interface CanvasImageOverride {
  nodeId: string
  kind?: 'storyboard' | 'frame'
  prompt: string
  layout?: string
  refs: CanvasRefInput[]
}

export interface CanvasVideoOverride {
  nodeId: string
  mode?: VideoMode
  prompt: string
  refs: CanvasRefInput[]
  frames?: { first: { path: string; name: string } | null; last: { path: string; name: string } | null }
  storyboardContext?: { prompt?: string; layout?: string }
}

export interface CanvasReviewSnapshot {
  prompt: string
  storyboardPath: string | null
  storyboardPrompt?: string
  storyboardPanels?: number
  refs: Array<{
    kind: CanvasRefInput['kind']
    name: string
    path: string
    outfit?: string
    outfitByText?: string
  }>
}

type CanvasGeneratedRef = ImageRef & { genId?: string; canvasNodeId?: string; clean?: string }

export function parseSceneCanvas(raw: unknown): SceneCanvas | null {
  if (!raw || typeof raw !== 'object') return null
  const c = raw as Partial<SceneCanvas>
  if (c.version !== 1 || !Array.isArray(c.nodes) || !Array.isArray(c.edges)) return null
  return c as SceneCanvas
}

/** Allowed acyclic wiring: image -> storyboard/frame, image -> video, storyboard/frame -> video, frame -> frame. */
export function isValidCanvasConnection(
  nodes: Pick<CanvasNode, 'id' | 'type' | 'data'>[],
  edges: Pick<CanvasEdge, 'source' | 'target' | 'targetHandle'>[],
  sourceId: string,
  targetId: string,
  targetHandle?: string | null,
): boolean {
  if (!sourceId || !targetId || sourceId === targetId) return false
  if (edges.some((e) => e.source === sourceId && e.target === targetId && (e.targetHandle ?? null) === (targetHandle ?? null))) {
    return false
  }
  if (edges.some((e) => e.source === targetId && e.target === sourceId)) return false
  const byId = new Map(nodes.map((n) => [n.id, n]))
  const src = byId.get(sourceId)
  const dst = byId.get(targetId)
  if (!src || !dst) return false
  if (src.type === 'image' && (dst.type === 'storyboard' || dst.type === 'video')) return true
  if (src.type === 'storyboard' && dst.type === 'video') return true
  if (
    src.type === 'storyboard' &&
    dst.type === 'storyboard' &&
    (src.data as StoryboardNodeData | undefined)?.kind === 'frame' &&
    (dst.data as StoryboardNodeData | undefined)?.kind === 'frame'
  ) {
    return true
  }
  return false
}

/** Resolve the latest generated image/video path belonging to a Storyboard, Frame, or Video node on the canvas. */
export function resolveNodeOutput(node: CanvasNode, scene: Pick<Scene, 'data'>): string | null {
  if (node.type === 'storyboard') {
    const listKey = node.data.kind === 'frame' ? 'canvasFrames' : 'storyboards'
    const list = (scene.data[listKey] as CanvasGeneratedRef[] | undefined) ?? []
    const byGen = node.data.lastGenId ? [...list].reverse().find((v) => v.genId === node.data.lastGenId) : undefined
    if (byGen) return byGen.path
    const byNode = [...list].reverse().find((v) => v.canvasNodeId === node.id)
    if (byNode) return byNode.path
    return node.data.outputPath ?? null
  }
  if (node.type === 'video') {
    const list = (scene.data.takes as CanvasGeneratedRef[] | undefined) ?? []
    const byGen = node.data.lastGenId ? [...list].reverse().find((v) => v.genId === node.data.lastGenId) : undefined
    if (byGen) return byGen.path
    const byNode = [...list].reverse().find((v) => v.canvasNodeId === node.id)
    if (byNode) return byNode.path
    return node.data.outputPath ?? null
  }
  return null
}

function findAsset(pools: CanvasPools, kind: 'characters' | 'locations' | 'props', id: string): Asset | undefined {
  return pools[kind].find((a) => a.id === id)
}

/** Resolve one ImageNode into a CanvasRefInput using live asset/scene pools. Missing assets yield path: null. */
export function resolveImageNodeRef(node: CanvasImageNode, scene: Scene, pools: CanvasPools): CanvasRefInput {
  const src = node.data.source
  if (src.kind === 'prevframe') {
    const pf = scene.data.prevFrame as { path?: string; fromTitle?: string } | null | undefined
    return {
      kind: 'prevframe',
      id: null,
      name: pf?.fromTitle ?? 'ซีนก่อนหน้า',
      path: pf?.path ?? null,
    }
  }
  if (src.kind === 'storyboard') {
    const sbs = (scene.data.storyboards as ImageRef[] | undefined) ?? []
    const picked = src.path
      ? sbs.find((s) => s.path === src.path)?.path ?? src.path
      : ((scene.data.activeStoryboard as string | undefined) ?? sbs.at(-1)?.path ?? null)
    return { kind: 'storyboard', id: null, name: 'storyboard', path: picked || null }
  }
  if (src.kind === 'upload') {
    return {
      kind: 'custom',
      id: node.id,
      name: (node.data.label?.trim() || src.name || 'ภาพที่อัปโหลด').trim(),
      path: src.path || null,
    }
  }

  const asset = findAsset(pools, src.assetKind, src.assetId)
  if (!asset) {
    return {
      kind: src.assetKind === 'characters' ? 'character' : src.assetKind === 'locations' ? 'landmark' in src && src.landmark ? 'landmark' : 'location' : 'prop',
      id: src.assetId,
      name: node.data.label?.trim() || 'ข้อมูลถูกลบแล้ว',
      path: null,
    }
  }

  if (src.assetKind === 'characters') {
    const outfit = src.outfitId ? outfitList(asset).find((o) => o.id === src.outfitId) ?? null : null
    const own = outfit ? outfitImage(asset, outfit.id) : null
    const main = own ?? mainImage(asset)
    const byText = !!outfit && !own
    return {
      kind: 'character',
      id: asset.id,
      name: asset.name,
      path: main?.path ?? null,
      ...(outfit ? { outfit: outfit.name } : {}),
      ...(byText ? { outfitByText: outfit.description?.trim() || outfit.name } : {}),
    }
  }

  if (src.assetKind === 'locations') {
    if (src.viz3dPath) {
      const shot = viz3dAlbum(asset).find((s) => s.path === src.viz3dPath)
      if (src.landmark) {
        return {
          kind: 'landmark',
          id: asset.id,
          name: `${src.landmark} (3D: ${shot?.name ?? 'มุมกล้อง'})`,
          path: shot?.path ?? null,
        }
      }
      return {
        kind: 'location',
        id: asset.id,
        name: shot ? `${asset.name} · 3D: ${shot.name}` : asset.name,
        path: shot?.path ?? null,
        locationKind: 'photo',
      }
    }
    if (src.landmark) {
      const lmImg = landmarkImage(asset, src.landmark)
      return { kind: 'landmark', id: asset.id, name: src.landmark, path: lmImg?.path ?? null }
    }
    if (src.layer) {
      const img = locLayerImage(asset, src.layer)
      const lr = src.layer === 'look' ? undefined : src.layer
      return {
        kind: 'location',
        id: asset.id,
        name: asset.name,
        path: img?.path ?? null,
        locationKind: locRefKind(lr),
        ...(lr ? { layer: lr } : {}),
      }
    }
    // older boards: the location's main picture (look, else isometric), described by its kind
    const locMain = mainImage(asset)
    return {
      kind: 'location',
      id: asset.id,
      name: asset.name,
      path: locMain?.path ?? null,
      locationKind: locationImageKind(asset),
    }
  }

  const propMain = mainImage(asset)
  return { kind: 'prop', id: asset.id, name: asset.name, path: propMain?.path ?? null }
}

/** Deterministic incoming edge sorting and ref resolution for a Storyboard or Video node. */
export function resolveNodeRefs(
  canvas: SceneCanvas,
  targetNodeId: string,
  scene: Scene,
  pools: CanvasPools,
): { refs: CanvasRefInput[]; edges: CanvasEdge[]; storyboardContext?: { prompt?: string; layout?: string } } {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]))
  const target = byId.get(targetNodeId)
  if (!target || target.type === 'image') return { refs: [], edges: [] }

  const incoming = canvas.edges.filter((e) => {
    if (e.target !== targetNodeId) return false
    const src = byId.get(e.source)
    if (!src) return false
    return isValidCanvasConnection(canvas.nodes, [], src.id, target.id)
  })

  const orderValue = (e: CanvasEdge) => {
    if (typeof e.order === 'number' && Number.isFinite(e.order)) return e.order
    if (target.type === 'video') {
      const src = byId.get(e.source)
      if (src?.type === 'storyboard') return -1
      if (src?.type === 'image' && src.data.source.kind === 'storyboard') return -0.5
    }
    return Number.POSITIVE_INFINITY
  }

  const sorted = [...incoming].sort((a, b) => {
    const oa = orderValue(a)
    const ob = orderValue(b)
    if (oa !== ob) return oa - ob
    const sa = byId.get(a.source)!
    const sb = byId.get(b.source)!
    if (sa.position.y !== sb.position.y) return sa.position.y - sb.position.y
    if (sa.position.x !== sb.position.x) return sa.position.x - sb.position.x
    return a.id.localeCompare(b.id)
  })

  let storyboardContext: { prompt?: string; layout?: string } | undefined
  const refs: CanvasRefInput[] = sorted.map((e) => {
    const src = byId.get(e.source)!
    if (src.type === 'storyboard') {
      const path = resolveNodeOutput(src, scene)
      if (src.data.kind === 'frame') {
        return {
          kind: 'custom',
          id: src.id,
          name: src.data.label?.trim() || (src.data.frameRole === 'last' ? 'End Frame' : 'Start Frame'),
          path,
        }
      }
      if (!storyboardContext) {
        storyboardContext = {
          ...(src.data.prompt?.trim() ? { prompt: src.data.prompt } : {}),
          ...(src.data.layout ? { layout: src.data.layout } : {}),
        }
      }
      return {
        kind: 'storyboard',
        id: null,
        name: src.data.label?.trim() || 'storyboard',
        path,
      }
    }
    const imgSrc = src as CanvasImageNode
    const ref = resolveImageNodeRef(imgSrc, scene, pools)
    if (imgSrc.data.source.kind === 'storyboard' && !storyboardContext) {
      const sbp = typeof scene.data.storyboardPrompt === 'string' ? scene.data.storyboardPrompt : ''
      const sbl = typeof scene.data.storyboardLayout === 'string' ? scene.data.storyboardLayout : undefined
      if (sbp.trim() || sbl) {
        storyboardContext = { ...(sbp.trim() ? { prompt: sbp } : {}), ...(sbl ? { layout: sbl } : {}) }
      }
    }
    return ref
  })

  return { refs, edges: sorted, ...(storyboardContext ? { storyboardContext } : {}) }
}

/** Resolve wired Start / End frames for a Video node in `image` or `start-end` mode. */
export function resolveVideoFrames(
  canvas: SceneCanvas,
  videoNodeId: string,
  scene: Scene,
  pools: CanvasPools,
): {
  first: { path: string; name: string } | null
  last: { path: string; name: string } | null
  firstEdge?: CanvasEdge
  lastEdge?: CanvasEdge
} {
  const byId = new Map(canvas.nodes.map((n) => [n.id, n]))
  const target = byId.get(videoNodeId)
  if (!target || target.type !== 'video') return { first: null, last: null }
  const mode = normalizeVideoMode(target.data.videoMode)
  const { refs, edges } = resolveNodeRefs(canvas, videoNodeId, scene, pools)
  const items = edges.map((e, i) => ({ edge: e, ref: refs[i] }))

  const firstExplicit = items.find((x) => x.edge.targetHandle === 'first')
  const lastExplicit = items.find((x) => x.edge.targetHandle === 'last')
  const untagged = items.filter((x) => !x.edge.targetHandle)

  const firstItem = firstExplicit ?? untagged[0]
  const lastItem = mode === 'start-end' ? (lastExplicit ?? (firstExplicit ? untagged[0] : untagged[1])) : undefined

  return {
    first: firstItem?.ref?.path ? { path: firstItem.ref.path, name: firstItem.ref.name } : null,
    last: lastItem?.ref?.path ? { path: lastItem.ref.path, name: lastItem.ref.name } : null,
    ...(firstItem ? { firstEdge: firstItem.edge } : {}),
    ...(lastItem ? { lastEdge: lastItem.edge } : {}),
  }
}

/** Persist explicit sequential `order` values (0..n-1) on incoming edges of `targetNodeId`. */
export function reorderIncomingEdges(edges: CanvasEdge[], targetNodeId: string, orderedEdgeIds: string[]): CanvasEdge[] {
  const rank = new Map(orderedEdgeIds.map((id, i) => [id, i]))
  return edges.map((e) => {
    if (e.target !== targetNodeId) return e
    const idx = rank.get(e.id)
    return idx !== undefined ? { ...e, order: idx } : e
  })
}

/** Convert CanvasRefInput[] into RefItem[] for shared prompt validation (`validateForModel`). */
export function toRefItems(refs: CanvasRefInput[]): RefItem[] {
  return refs.map((r, i) => ({
    n: i + 1,
    kind: r.kind,
    id: r.id,
    name: r.name,
    ...(r.outfit ? { outfit: r.outfit } : {}),
    ...(r.outfitByText ? { outfitByText: r.outfitByText } : {}),
    ...(r.kind === 'location' && r.layer ? { layer: r.layer } : {}),
  }))
}

/**
 * Seed a SceneCanvas from classic Scene Form data on first open.
 * Landmarks without images are placed on the left column unwired so @img numbering matches `sceneRefs()`.
 */
export function seedCanvasFromScene(scene: Scene, pools: CanvasPools): SceneCanvas {
  const nodes: CanvasNode[] = []
  const edges: CanvasEdge[] = []
  const eligibleIds: string[] = []

  const xImg = 40
  const yStep = 230
  let y = 40

  const addImage = (id: string, data: ImageNodeData, wired: boolean) => {
    nodes.push({ id, type: 'image', position: { x: xImg, y }, data })
    y += yStep
    if (wired) eligibleIds.push(id)
  }

  const pf = scene.data.prevFrame as { path?: string } | null | undefined
  if (pf?.path) {
    addImage('img-prevframe', { source: { kind: 'prevframe' } }, true)
  }

  for (const cid of scene.characterIds) {
    const ch = findAsset(pools, 'characters', cid)
    if (!ch) continue
    const outfit = sceneOutfit(scene, ch)
    addImage(
      `img-char-${cid}`,
      { source: { kind: 'asset', assetKind: 'characters', assetId: cid, ...(outfit ? { outfitId: outfit.id } : {}) } },
      true,
    )
  }

  if (scene.locationId) {
    const loc = findAsset(pools, 'locations', scene.locationId)
    if (loc) {
      // one node per layer picture, wired the way the scene's location section ticks it (same order as sceneRefs)
      const send = sceneLocSend(scene, loc)
      addImage(`img-loc-${loc.id}`, { source: { kind: 'asset', assetKind: 'locations', assetId: loc.id, layer: 'look' } }, send.look)
      for (const layer of ['iso', 'plan'] as const) {
        if (locLayerImage(loc, layer)) addImage(`img-loc-${loc.id}-${layer}`, { source: { kind: 'asset', assetKind: 'locations', assetId: loc.id, layer } }, send[layer])
      }
      for (const [idx, lm] of scene.landmarks.entries()) {
        const hasImg = !!landmarkImage(loc, lm)
        addImage(
          `img-lm-${idx}-${loc.id}`,
          { source: { kind: 'asset', assetKind: 'locations', assetId: loc.id, landmark: lm } },
          hasImg,
        )
      }
    }
  }

  for (const pid of scene.propIds) {
    const prop = findAsset(pools, 'props', pid)
    if (!prop) continue
    addImage(`img-prop-${pid}`, { source: { kind: 'asset', assetKind: 'props', assetId: pid } }, true)
  }

  const firstFrame = (scene.data.firstFrame as { path?: string; name?: string } | null | undefined) ?? null
  const lastFrame = (scene.data.lastFrame as { path?: string; name?: string } | null | undefined) ?? null
  const videoMode = normalizeVideoMode(scene.data.videoMode, !!lastFrame?.path)

  if (videoMode === 'image') {
    const fId = 'frame-first'
    nodes.push({
      id: fId,
      type: 'storyboard',
      position: { x: 430, y: 80 },
      data: {
        kind: 'frame',
        frameRole: 'first',
        label: 'ภาพตั้งต้น (Image)',
        prompt: String(scene.data.firstFramePrompt ?? ''),
        outputPath: firstFrame?.path ?? null,
      },
    })
    eligibleIds.forEach((srcId, order) => {
      edges.push({ id: `e-${srcId}-${fId}`, source: srcId, target: fId, order })
    })
    const vidId = 'vid-1'
    nodes.push({
      id: vidId,
      type: 'video',
      position: { x: 900, y: 80 },
      data: {
        videoMode: 'image',
        prompt: String(scene.data.videoPrompt ?? ''),
        outputPath: (scene.data.activeTake as string | undefined) ?? null,
      },
    })
    edges.push({ id: `e-${fId}-${vidId}`, source: fId, target: vidId, targetHandle: 'first', order: 0 })
    return { version: 1, nodes, edges }
  }

  if (videoMode === 'start-end') {
    const f1Id = 'frame-first'
    const f2Id = 'frame-last'
    nodes.push({
      id: f1Id,
      type: 'storyboard',
      position: { x: 430, y: 40 },
      data: {
        kind: 'frame',
        frameRole: 'first',
        label: 'เฟรมเริ่มต้น (Start)',
        prompt: String(scene.data.firstFramePrompt ?? ''),
        outputPath: firstFrame?.path ?? null,
      },
    })
    nodes.push({
      id: f2Id,
      type: 'storyboard',
      position: { x: 430, y: 460 },
      data: {
        kind: 'frame',
        frameRole: 'last',
        label: 'เฟรมสิ้นสุด (End)',
        prompt: String(scene.data.lastFramePrompt ?? ''),
        outputPath: lastFrame?.path ?? null,
      },
    })
    eligibleIds.forEach((srcId, order) => {
      edges.push({ id: `e-${srcId}-${f1Id}`, source: srcId, target: f1Id, order })
      edges.push({ id: `e-${srcId}-${f2Id}`, source: srcId, target: f2Id, order })
    })
    edges.push({ id: `e-${f1Id}-${f2Id}`, source: f1Id, target: f2Id, order: eligibleIds.length })
    const vidId = 'vid-1'
    nodes.push({
      id: vidId,
      type: 'video',
      position: { x: 900, y: 140 },
      data: {
        videoMode: 'start-end',
        prompt: String(scene.data.videoPrompt ?? ''),
        outputPath: (scene.data.activeTake as string | undefined) ?? null,
      },
    })
    edges.push({ id: `e-${f1Id}-${vidId}`, source: f1Id, target: vidId, targetHandle: 'first', order: 0 })
    edges.push({ id: `e-${f2Id}-${vidId}`, source: f2Id, target: vidId, targetHandle: 'last', order: 1 })
    return { version: 1, nodes, edges }
  }

  const sbId = 'sb-1'
  nodes.push({
    id: sbId,
    type: 'storyboard',
    position: { x: 430, y: 80 },
    data: {
      kind: 'storyboard',
      prompt: String(scene.data.storyboardPrompt ?? ''),
      layout: typeof scene.data.storyboardLayout === 'string' ? scene.data.storyboardLayout : '',
      outputPath: (scene.data.activeStoryboard as string | undefined) ?? null,
    },
  })
  eligibleIds.forEach((srcId, order) => {
    edges.push({ id: `e-${srcId}-${sbId}`, source: srcId, target: sbId, order })
  })

  const vidId = 'vid-1'
  nodes.push({
    id: vidId,
    type: 'video',
    position: { x: 900, y: 80 },
    data: {
      videoMode: 'reference',
      prompt: String(scene.data.videoPrompt ?? ''),
      outputPath: (scene.data.activeTake as string | undefined) ?? null,
    },
  })

  let order = 0
  if (scene.data.useStoryboard !== false) {
    edges.push({ id: `e-${sbId}-${vidId}`, source: sbId, target: vidId, order: order++ })
  }
  for (const srcId of eligibleIds) {
    edges.push({ id: `e-${srcId}-${vidId}`, source: srcId, target: vidId, order: order++ })
  }

  return { version: 1, nodes, edges }
}

/** Auto-arrange canvas nodes cleanly left-to-right into Image -> Storyboard -> Video columns. */
export function arrangeCanvas(canvas: SceneCanvas): SceneCanvas {
  const imgs = canvas.nodes.filter((n) => n.type === 'image').sort((a, b) => a.position.y - b.position.y)
  const sbs = canvas.nodes.filter((n) => n.type === 'storyboard').sort((a, b) => a.position.y - b.position.y)
  const vids = canvas.nodes.filter((n) => n.type === 'video').sort((a, b) => a.position.y - b.position.y)

  const pos = new Map<string, { x: number; y: number }>()
  imgs.forEach((n, i) => pos.set(n.id, { x: 40, y: 40 + i * 240 }))
  sbs.forEach((n, i) => pos.set(n.id, { x: 440, y: 40 + i * 440 }))
  const vidX = sbs.length ? 900 : 480
  vids.forEach((n, i) => pos.set(n.id, { x: vidX, y: 40 + i * 480 }))

  return {
    ...canvas,
    nodes: canvas.nodes.map((n) => ({ ...n, position: pos.get(n.id) ?? n.position })),
  }
}
