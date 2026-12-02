// Declarative 3D blockout scene schema for locations (Three.js).
// Coordinate convention: meters, right-handed Y-up, y = 0 is the floor.
// Every object's `position: [x, y, z]` is its BOTTOM-CENTER so `y = 0` rests cleanly on the floor.
import type { Asset } from './types.ts'

export type Vec3 = [number, number, number]

export const OBJECT_SHAPES = [
  'box', 'cylinder', 'sphere', 'cone', 'plane', 'arch', 'stairs',
  'table', 'chair', 'sofa', 'bed', 'shelf', 'door', 'window', 'lamp', 'tree', 'column', 'counter',
] as const
export type ObjectShape = (typeof OBJECT_SHAPES)[number]

export const MATERIAL_KINDS = [
  'matte', 'wood', 'concrete', 'metal', 'glass', 'fabric', 'tile', 'foliage', 'water', 'emissive',
] as const
export type MaterialKind = (typeof MATERIAL_KINDS)[number]

export interface Scene3DObject {
  id: string
  name: string
  shape: ObjectShape
  /** Bottom-center position in meters (x, y, z). y = 0 sits on the floor. */
  position: Vec3
  /** Euler rotation in degrees [rx, ry, rz]. */
  rotation?: Vec3
  /** Bounding dimensions in meters [width, height, depth]. */
  size: Vec3
  /** CSS hex color, e.g. "#8b5a2b". */
  color: string
  material?: MaterialKind
  landmark?: string
}

export interface Scene3DCamera {
  id: string
  name: string
  landmark?: string
  position: Vec3
  target: Vec3
  fov?: number
}

export interface Scene3DLight {
  kind: 'ambient' | 'directional' | 'point'
  color: string
  intensity: number
  position?: Vec3
}

export interface LocationScene3D {
  version: 1
  kind: 'indoor' | 'outdoor'
  /** Room/environment bounding size in meters [width, height, depth]. */
  bounds: Vec3
  background: string
  floorColor: string
  floorMaterial?: MaterialKind
  wallColor?: string
  /** Which walls to render for indoor scenes (leave open sides if desired). */
  walls?: ('north' | 'south' | 'east' | 'west')[]
  lights: Scene3DLight[]
  objects: Scene3DObject[]
  cameras: Scene3DCamera[]
}

export interface Viz3dShot {
  id: string
  name: string
  path: string
  landmark?: string
  camera: { position: Vec3; target: Vec3; fov: number }
  addedAt: string
}

const SHAPE_SET = new Set<string>(OBJECT_SHAPES)
const MAT_SET = new Set<string>(MATERIAL_KINDS)
const WALL_SET = new Set(['north', 'south', 'east', 'west'])

const num = (v: unknown, fallback: number, min = -200, max = 200) => {
  const n = Number(v)
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback
}
const vec3 = (v: unknown, fallback: Vec3, min = -200, max = 200): Vec3 => {
  if (!Array.isArray(v)) return fallback
  return [num(v[0], fallback[0], min, max), num(v[1], fallback[1], min, max), num(v[2], fallback[2], min, max)]
}
const hex = (v: unknown, fallback: string) => {
  if (typeof v !== 'string') return fallback
  const s = v.trim()
  return /^#[0-9a-f]{3,8}$/i.test(s) ? s : fallback
}

/** Validate and clamp arbitrary AI/user JSON into a safe LocationScene3D so Three.js never crashes. */
export function normalizeScene3D(input: unknown): LocationScene3D {
  const r = (input && typeof input === 'object' ? input : {}) as Record<string, unknown>
  const kind = r.kind === 'outdoor' ? 'outdoor' : 'indoor'
  const bounds: Vec3 = [
    num(Array.isArray(r.bounds) ? r.bounds[0] : undefined, 8, 2, 120),
    num(Array.isArray(r.bounds) ? r.bounds[1] : undefined, 3.2, 2, 60),
    num(Array.isArray(r.bounds) ? r.bounds[2] : undefined, 8, 2, 120),
  ]
  const wallsRaw = Array.isArray(r.walls) ? r.walls.map(String).filter((w): w is 'north' | 'south' | 'east' | 'west' => WALL_SET.has(w)) : undefined
  const walls = kind === 'indoor' ? (wallsRaw && wallsRaw.length ? wallsRaw : (['north', 'west', 'east'] as const).slice()) : undefined

  const rawLights = Array.isArray(r.lights) ? r.lights : []
  const lights: Scene3DLight[] = rawLights
    .filter((l): l is Record<string, unknown> => !!l && typeof l === 'object')
    .slice(0, 8)
    .map((l) => {
      const k = l.kind === 'ambient' || l.kind === 'point' ? l.kind : 'directional'
      return {
        kind: k,
        color: hex(l.color, '#fff5e4'),
        intensity: num(l.intensity, k === 'ambient' ? 0.7 : 1.4, 0, 10),
        ...(k !== 'ambient' ? { position: vec3(l.position, [4, 6, 4]) } : {}),
      }
    })
  if (!lights.length) {
    lights.push(
      { kind: 'ambient', color: '#ffffff', intensity: 0.75 },
      { kind: 'directional', color: '#fff3df', intensity: 1.4, position: [5, 8, 5] },
    )
  }

  const rawObjs = Array.isArray(r.objects) ? r.objects : []
  const objects: Scene3DObject[] = rawObjs
    .filter((o): o is Record<string, unknown> => !!o && typeof o === 'object')
    .slice(0, 120)
    .map((o, i) => {
      const shape = SHAPE_SET.has(String(o.shape)) ? (String(o.shape) as ObjectShape) : 'box'
      const mat = MAT_SET.has(String(o.material)) ? (String(o.material) as MaterialKind) : 'matte'
      const sz = vec3(o.size, [1, 1, 1], 0.05, 80)
      return {
        id: typeof o.id === 'string' && o.id.trim() ? o.id.trim().slice(0, 60) : `obj_${i + 1}`,
        name: typeof o.name === 'string' && o.name.trim() ? o.name.trim().slice(0, 100) : `Object ${i + 1}`,
        shape,
        position: vec3(o.position, [0, 0, 0]),
        ...(Array.isArray(o.rotation) ? { rotation: vec3(o.rotation, [0, 0, 0], -360, 360) } : {}),
        size: sz,
        color: hex(o.color, '#9ca3af'),
        material: mat,
        ...(typeof o.landmark === 'string' && o.landmark.trim() ? { landmark: o.landmark.trim().slice(0, 100) } : {}),
      }
    })

  const rawCams = Array.isArray(r.cameras) ? r.cameras : []
  const cameras: Scene3DCamera[] = rawCams
    .filter((c): c is Record<string, unknown> => !!c && typeof c === 'object')
    .slice(0, 30)
    .map((c, i) => ({
      id: typeof c.id === 'string' && c.id.trim() ? c.id.trim().slice(0, 60) : `cam_${i + 1}`,
      name: typeof c.name === 'string' && c.name.trim() ? c.name.trim().slice(0, 100) : `Camera ${i + 1}`,
      ...(typeof c.landmark === 'string' && c.landmark.trim() ? { landmark: c.landmark.trim().slice(0, 100) } : {}),
      position: vec3(c.position, [0, 1.6, 3.5]),
      target: vec3(c.target, [0, 1.0, 0]),
      fov: num(c.fov, 45, 18, 95),
    }))

  return {
    version: 1,
    kind,
    bounds,
    background: hex(r.background, kind === 'indoor' ? '#1c2128' : '#87b5d6'),
    floorColor: hex(r.floorColor, kind === 'indoor' ? '#6e5a47' : '#5f7354'),
    floorMaterial: MAT_SET.has(String(r.floorMaterial)) ? (String(r.floorMaterial) as MaterialKind) : (kind === 'indoor' ? 'wood' : 'concrete'),
    wallColor: hex(r.wallColor, '#d8d2c7'),
    ...(walls ? { walls } : {}),
    lights,
    objects,
    cameras,
  }
}

export const locationScene3D = (a: Pick<Asset, 'data'>): LocationScene3D | null =>
  a.data.scene3d && typeof a.data.scene3d === 'object' ? normalizeScene3D(a.data.scene3d) : null

export const viz3dAlbum = (a: Pick<Asset, 'data'>): Viz3dShot[] =>
  Array.isArray(a.data.viz3dAlbum) ? (a.data.viz3dAlbum as Viz3dShot[]) : []

export const SCENE3D_SCHEMA_GUIDE = [
  'JSON schema for LocationScene3D (meters, right-handed Y-up, y=0 is floor; center of room is x=0, z=0):',
  '- version: 1',
  '- kind: "indoor" | "outdoor"',
  '- bounds: [width, height, depth] in meters (e.g. [8, 3.2, 7])',
  '- background: hex color (indoor e.g. "#1c2128", outdoor sky e.g. "#8bb8dc")',
  '- floorColor: hex color, floorMaterial: "matte"|"wood"|"concrete"|"metal"|"glass"|"fabric"|"tile"|"foliage"|"water"|"emissive"',
  '- wallColor: hex color, walls: subset of ["north","south","east","west"] (indoor only; leave one side open like ["north","west","east"] or all 4)',
  '- lights: [{ kind: "ambient"|"directional"|"point", color: "#fff...", intensity: 0.7..2, position?: [x,y,z] }]',
  '- objects: [{ id, name, shape, position: [x,y,z], rotation?: [rx,ry,rz] (degrees), size: [w,h,d], color: "#...", material, landmark?: "<exact landmark name>" }]',
  '  CRITICAL: position [x,y,z] is the BOTTOM-CENTER of the object, so y=0 rests on the floor!',
  `  shapes: ${OBJECT_SHAPES.join(', ')}`,
  '- cameras: [{ id, name, landmark?: "<exact landmark name>", position: [x,y,z], target: [x,y,z], fov: 35..60 }]',
  '  Place one eye-level camera (y ≈ 1.5–1.7) per landmark inside the room looking cleanly at that landmark.',
].join('\n')
