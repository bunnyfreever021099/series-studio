// Server-side 3D Viz management: AI blockout generation (with optional reference images),
// saving/deleting scene3d JSON, and saving/deleting captured 3D album shots.
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { extname, join, relative, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import * as D from './db.ts'
import { completeJson, completeJsonWithImages, type Part } from './ai.ts'
import { ASSET_META } from '../shared/fields.ts'
import { landmarkViews, locLayerImage, LOC_LAYERS } from '../shared/mainImage.ts'
import { normalizeScene3D, SCENE3D_SCHEMA_GUIDE, viz3dAlbum, type LocationScene3D, type Viz3dShot } from '../shared/viz3d.ts'

function requireLocation(assetId: string) {
  const a = D.getAsset(assetId)
  if (!a || a.kind !== 'locations') throw new Error('ไม่พบสถานที่')
  return a
}

function imagePart(relPath: string): Part | null {
  const abs = resolve(D.DATA_DIR, relPath)
  if (!abs.startsWith(resolve(D.DATA_DIR)) || !existsSync(abs)) return null
  const ext = extname(abs).slice(1).toLowerCase()
  const mimeType = ext === 'jpg' || ext === 'jpeg' ? 'image/jpeg' : ext === 'webp' ? 'image/webp' : 'image/png'
  return { type: 'image', data: readFileSync(abs).toString('base64'), mimeType }
}

/** Generate a 3D blockout scene for a location using the connected chat model (with reference images when supported). */
export async function generateLocation3D(assetId: string, userNote?: string): Promise<LocationScene3D> {
  const a = requireLocation(assetId)
  const s = D.getSeries(a.seriesId)
  const meta = ASSET_META.locations
  const fieldLines: string[] = []
  for (const g of meta.fields) {
    for (const f of g.fields) {
      const v = a.data[f.key]
      if (v === undefined || v === '' || (Array.isArray(v) && !v.length)) continue
      fieldLines.push(`- ${f.key} (${f.label}): ${Array.isArray(v) ? v.join(' | ') : String(v)}`)
    }
  }
  const landmarks = ((a.data.landmarks as string[] | undefined) ?? []).filter((x) => x.trim())
  const existing = a.data.scene3d ? JSON.stringify(a.data.scene3d) : ''

  const system = [
    'You are a 3D set designer and spatial blockout architect for an AI-generated series.',
    'Design a clean, realistic, well-proportioned Three.js 3D blockout scene for this location.',
    'If reference images are attached, study their spatial layout, architecture, furniture placement, colors, and lighting carefully.',
    'Place objects at realistic human scale (meters). Ensure objects do not overlap awkwardly and rest cleanly on the floor (position[1] = 0 for floor-standing items).',
    'Create one eye-level camera (position[1] around 1.5–1.7m) in `cameras` for EACH landmark so the user can jump straight to that spot.',
    SCENE3D_SCHEMA_GUIDE,
  ].join('\n\n')

  const textPrompt = [
    s ? `Series: ${s.title} (${String(s.data.visualStyle ?? '')})` : '',
    `Location: ${a.name}`,
    fieldLines.join('\n'),
    landmarks.length ? `Landmarks to place and create cameras for: ${landmarks.join(', ')}` : 'No landmarks listed yet — include 2–3 useful overview/hero cameras.',
    existing ? `Existing 3D scene to refine:\n${existing}` : '',
    userNote?.trim() ? `User's request: ${userNote.trim()}` : '',
    'Return ONLY the JSON object matching LocationScene3D.',
  ]
    .filter(Boolean)
    .join('\n\n')

  // the layer pictures first (look, isometric, plan: what it looks like, its shapes, where things are), then other uploads
  const refPaths: string[] = []
  for (const layer of LOC_LAYERS) {
    const m = locLayerImage(a, layer)
    if (m && !refPaths.includes(m.path)) refPaths.push(m.path)
  }
  for (const img of a.images) {
    if (!refPaths.includes(img.path)) refPaths.push(img.path)
    if (refPaths.length >= 4) break
  }
  const imgParts = refPaths.map(imagePart).filter((p): p is Part => !!p)

  let raw: unknown
  if (imgParts.length) {
    try {
      raw = await completeJsonWithImages<unknown>(system, [
        { type: 'text', text: textPrompt },
        ...imgParts,
      ])
    } catch {
      // Fall back to text-only if the selected chat model does not accept image inputs
      raw = await completeJson<unknown>(system, textPrompt)
    }
  } else {
    raw = await completeJson<unknown>(system, textPrompt)
  }
  return normalizeScene3D(raw)
}

export function saveScene3D(assetId: string, scene: unknown) {
  requireLocation(assetId)
  const normalized = normalizeScene3D(scene)
  return D.updateAsset(assetId, { data: { scene3d: normalized } })!
}

export function deleteScene3D(assetId: string) {
  requireLocation(assetId)
  return D.updateAsset(assetId, { data: { scene3d: null } })!
}

export function saveViz3dShot(
  assetId: string,
  o: { name: string; pngBytes: Buffer; camera: Viz3dShot['camera']; landmark?: string },
) {
  const a = requireLocation(assetId)
  const dir = join(D.DATA_DIR, 'series', a.seriesId, a.kind, a.id, 'viz3d')
  mkdirSync(dir, { recursive: true })
  const file = join(dir, `${Date.now()}_${randomUUID().slice(0, 8)}.png`)
  writeFileSync(file, o.pngBytes)
  const shot: Viz3dShot = {
    id: randomUUID(),
    name: o.name.trim() || `มุมที่ ${viz3dAlbum(a).length + 1}`,
    path: relative(D.DATA_DIR, file),
    ...(o.landmark?.trim() ? { landmark: o.landmark.trim() } : {}),
    camera: o.camera,
    addedAt: new Date().toISOString(),
  }
  const album = [...viz3dAlbum(a), shot]
  return D.updateAsset(assetId, { data: { viz3dAlbum: album } })!
}

export function deleteViz3dShot(assetId: string, path: string) {
  const a = requireLocation(assetId)
  const album = viz3dAlbum(a)
  if (!album.some((s) => s.path === path)) throw new Error('ไม่พบภาพ 3D นี้')
  const abs = resolve(D.DATA_DIR, path)
  if (abs.startsWith(resolve(D.DATA_DIR)) && existsSync(abs)) rmSync(abs)
  const nextAlbum = album.filter((s) => s.path !== path)

  // Clear dangling viz3dRef on any landmark pointing to this shot
  const views = { ...landmarkViews(a) }
  let viewsChanged = false
  for (const [k, v] of Object.entries(views)) {
    if (v.viz3dRef === path) {
      const { viz3dRef: _drop, ...rest } = v
      views[k] = rest
      viewsChanged = true
    }
  }
  return D.updateAsset(assetId, {
    data: {
      viz3dAlbum: nextAlbum,
      ...(viewsChanged ? { landmarkViews: views } : {}),
    },
  })!
}
