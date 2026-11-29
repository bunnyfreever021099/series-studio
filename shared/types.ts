export type Data = Record<string, unknown>

export interface ImageRef {
  path: string // relative to data dir, served at /files/<path>
  name: string
  addedAt: string
}

export interface Series {
  id: string
  title: string
  cover: string | null
  data: Data
  createdAt: string
  updatedAt: string
}

export interface Asset {
  id: string
  seriesId: string
  kind: 'characters' | 'locations' | 'props'
  name: string
  sort: number
  data: Data
  images: ImageRef[]
  createdAt: string
  updatedAt: string
}

export interface Episode {
  id: string
  seriesId: string
  number: number
  title: string
  data: Data
  createdAt: string
  updatedAt: string
}

export interface Scene {
  id: string
  episodeId: string
  sort: number
  title: string
  description: string
  dialogue: string
  duration: number // whole seconds
  characterIds: string[]
  locationId: string | null
  landmarks: string[]
  propIds: string[]
  notes: string
  data: Data // storyboardPrompt, videoPrompt, …
  createdAt: string
  updatedAt: string
}

export interface SeriesSummary extends Series {
  counts: { characters: number; locations: number; props: number; episodes: number }
}
