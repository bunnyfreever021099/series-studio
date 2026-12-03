import type { Asset, AudioRef, ImageRef } from './types.ts'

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
  /** optional path to a captured 3D Viz Album shot used as camera/layout reference */
  viz3dRef?: string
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
  const has3d = !!landmarkViews(a)[name]?.viz3dRef
  return [
    `A clear eye-level camera view of one spot inside the location "${a.name}": ${name}.`,
    has3d
      ? 'Use the attached 3D blockout camera view for the EXACT camera angle, perspective, framing and object positions; replace its simple geometric shapes with photorealistic materials, textures, props and natural lighting matching the location reference.'
      : '',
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

// ---------------------------------------------------------------- outfits (one character, several costumes)
/**
 * A costume of a character, stored on the character as data.outfits[]: its own uploads and generated sheets, the
 * picked main image and the prompt used to generate one. A scene picks one per character in data.outfits
 * ({ <character id>: <outfit id> }); without a pick the character's own main image (the main outfit) is used.
 */
export interface Outfit {
  id: string
  name: string
  /** what it looks like: clothes, shoes, accessories (written by the user) */
  description?: string
  images?: ImageRef[]
  versions?: ImageRef[]
  active?: string
  prompt?: string
}

export const outfitList = (a: Pick<Asset, 'data'>): Outfit[] => (a.data.outfits as Outfit[] | undefined) ?? []

/** Main image of an outfit: the pick, else the newest generated one, else the first upload, else none. */
export function outfitImage(a: Pick<Asset, 'data'>, outfitId: string): { path: string; source: 'upload' | 'sheet' } | null {
  const o = outfitList(a).find((x) => x.id === outfitId)
  if (!o) return null
  const gen = o.versions ?? []
  const up = o.images ?? []
  if (o.active && gen.some((x) => x.path === o.active)) return { path: o.active, source: 'sheet' }
  if (o.active && up.some((x) => x.path === o.active)) return { path: o.active, source: 'upload' }
  if (gen.length) return { path: gen[gen.length - 1].path, source: 'sheet' }
  if (up.length) return { path: up[0].path, source: 'upload' }
  return null
}

/** The outfit a scene puts a character in (null = the main outfit, also when the picked outfit was deleted). */
export function sceneOutfit(scene: { data?: Record<string, unknown> }, a: Pick<Asset, 'id' | 'data'>): Outfit | null {
  const id = (scene.data?.outfits as Record<string, string> | undefined)?.[a.id]
  return id ? (outfitList(a).find((o) => o.id === id) ?? null) : null
}

/**
 * The picture of a character as they look in a scene: the scene's outfit picture, or the main image. An outfit
 * picture is optional: without one the main image is used and `byText` is true — the outfit is then given to the
 * models in words (its name and description) and the image only stands for the face, hair and body.
 */
export function castImage(scene: { data?: Record<string, unknown> }, a: Pick<Asset, 'id' | 'images' | 'data'>): { path: string; source: 'upload' | 'sheet'; byText?: boolean } | null {
  const o = sceneOutfit(scene, a)
  const own = o ? outfitImage(a, o.id) : null
  if (own) return own
  const m = mainImage(a)
  return m && o ? { ...m, byText: true } : m
}

/** Default English prompt for an outfit sheet: the same person, only the clothes change. */
export function defaultOutfitPrompt(a: Pick<Asset, 'name' | 'data' | 'images'>, o: Pick<Outfit, 'name' | 'description'>): string {
  const f = (k: string) => (typeof a.data[k] === 'string' ? String(a.data[k]).trim() : '')
  const look = [f('faceShape'), f('eyes'), f('hair'), f('skin'), f('body')].filter(Boolean).join('; ')
  return [
    `Character reference sheet of ${a.name} wearing the outfit "${o.name}"${o.description?.trim() ? `: ${o.description.trim()}` : ''}.`,
    mainImage(a)
      ? 'The character reference image shows this exact person: keep the same face, hairstyle, skin tone, body shape and proportions. Only the clothes, shoes and accessories change to this outfit.'
      : '',
    look && `Look: ${look}`,
    'Three views side by side: front, three-quarter, back, full body, neutral standing pose, plus a large close-up of the face. Soft even studio light, plain light grey background, no text.',
  ]
    .filter(Boolean)
    .join('\n')
}

export const audioFiles = (a: Pick<Asset, 'data'>): AudioRef[] =>
  Array.isArray(a.data.audioFiles) ? (a.data.audioFiles as AudioRef[]) : []

/** Main audio file of an audio asset: the picked activeAudio, else the newest uploaded file, else null. */
export function mainAudio(a: Pick<Asset, 'data'>): AudioRef | null {
  const list = audioFiles(a)
  if (!list.length) return null
  const picked = a.data.activeAudio as string | undefined
  if (picked) {
    const match = list.find((x) => x.path === picked)
    if (match) return match
  }
  return list[list.length - 1]
}
