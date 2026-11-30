import type { Asset, ImageRef } from './types.ts'

/**
 * The image that stands for a character / location / prop in storyboards and videos.
 * The user picks it (data.activeSheet) from either the uploaded reference images or the generated sheets.
 * Without a pick: the newest generated sheet, else the first uploaded image, else none.
 */
export function mainImage(a: Pick<Asset, 'images' | 'data'>): { path: string; source: 'upload' | 'sheet' } | null {
  const sheets = (a.data.sheets as ImageRef[] | undefined) ?? []
  const picked = a.data.activeSheet as string | undefined
  if (picked && sheets.some((v) => v.path === picked)) return { path: picked, source: 'sheet' }
  if (picked && a.images.some((v) => v.path === picked)) return { path: picked, source: 'upload' }
  if (sheets.length) return { path: sheets[sheets.length - 1].path, source: 'sheet' }
  if (a.images.length) return { path: a.images[0].path, source: 'upload' }
  return null
}

/**
 * What a location's main image is: 'layout' = an isometric location sheet (a map of the place, never a background),
 * 'photo' = a normal picture of the place (its real look; may be used as it is, landmarks optional).
 * The user can set it (data.mainImageKind); otherwise uploads count as photos and generated sheets as layouts.
 */
export function locationImageKind(a: Pick<Asset, 'images' | 'data'>): 'layout' | 'photo' | null {
  const m = mainImage(a)
  if (!m) return null
  const set = a.data.mainImageKind
  if (set === 'layout' || set === 'photo') return set
  return m.source === 'upload' ? 'photo' : 'layout'
}

/** Pictures of one landmark (a spot inside a location), stored on the location under data.landmarkViews[name]. */
export interface LandmarkView {
  /** photos the user uploaded of this spot */
  images?: ImageRef[]
  /** generated pictures of this spot */
  versions?: ImageRef[]
  /** the picked main image (from either list) */
  active?: string
  /** image prompt for generating this spot */
  prompt?: string
}

export const landmarkViews = (a: Pick<Asset, 'data'>): Record<string, LandmarkView> =>
  (a.data.landmarkViews as Record<string, LandmarkView> | undefined) ?? {}

/** Main image of a landmark: the pick, else the newest generated one, else the first upload, else none. */
export function landmarkImage(a: Pick<Asset, 'data'>, name: string): { path: string; source: 'upload' | 'sheet' } | null {
  const v = landmarkViews(a)[name]
  if (!v) return null
  const gen = v.versions ?? []
  const up = v.images ?? []
  if (v.active && gen.some((x) => x.path === v.active)) return { path: v.active, source: 'sheet' }
  if (v.active && up.some((x) => x.path === v.active)) return { path: v.active, source: 'upload' }
  if (gen.length) return { path: gen[gen.length - 1].path, source: 'sheet' }
  if (up.length) return { path: up[0].path, source: 'upload' }
  return null
}

/** Default English prompt for a landmark picture: a closer view of one spot of the same place. */
export function defaultLandmarkPrompt(a: Pick<Asset, 'name' | 'data' | 'images'>, name: string): string {
  const f = (k: string) => (typeof a.data[k] === 'string' ? String(a.data[k]).trim() : '')
  const kind = locationImageKind(a)
  return [
    `A clear eye-level camera view of one spot inside the location "${a.name}": ${name}.`,
    kind === 'layout'
      ? 'The location reference image is an isometric layout map of the whole place: use it only for where things are, the materials and the colours. Do NOT copy its isometric cutaway view — show this spot as a normal camera shot from inside the place.'
      : kind === 'photo'
        ? 'This is a closer view of a part of the same place shown in the location reference photo: keep the same architecture, materials, colours, props, lighting and photographic look, so it reads as the same place from a different camera position.'
        : '',
    f('description') && `Location: ${f('description')}`,
    f('style') && `Style / era: ${f('style')}`,
    f('materials') && `Materials: ${f('materials')}`,
    f('palette') && `Colours / light: ${f('palette')}`,
    'Frame the spot so a person could stand or sit there in a later shot. Natural perspective. No people, no text, no labels, no arrows.',
  ]
    .filter(Boolean)
    .join('\n')
}
