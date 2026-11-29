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
