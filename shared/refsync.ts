// Keep a video prompt's image numbering in step with the images attached to the scene.
// When the prompt is written, the list of attached images is remembered (data.videoRefs). Later, when that list
// changes (previous-scene frame, landmark pictures, cast/location/props, storyboard on/off), the prompt is rewritten:
// every @imgN is renumbered to the same image's new place, a role line is added for each new image, and the role line
// of a removed image is dropped (other mentions of it become its name in words).
// Gemini Omni prompts name images in words, so only the lines this file adds for new images are added/removed there.
import type { RefItem } from './validate.ts'

export interface RefSnap { key: string; n: number; kind: RefItem['kind']; name: string }

export const refKey = (r: Pick<RefItem, 'kind' | 'id' | 'name'>) =>
  r.kind === 'storyboard' || r.kind === 'prevframe' ? r.kind : r.kind === 'landmark' ? `landmark:${r.id}:${r.name}` : `${r.kind}:${r.id}`

export const snapshot = (refs: RefItem[]): RefSnap[] => refs.map((r) => ({ key: refKey(r), n: r.n, kind: r.kind, name: r.name }))

export const sameRefs = (a: RefSnap[], b: RefSnap[]) => a.length === b.length && a.every((x, i) => x.key === b[i].key && x.n === b[i].n)

/** Role line for an image added after the prompt was written (one line per image: "@img3 is …" / "@Image3 is …" / "Image 3 is …"). */
function roleLine(r: RefItem, mode: 'seedance' | 'wan' | 'magi2' = 'seedance'): string {
  const t = mode === 'wan' ? `Image ${r.n}` : mode === 'magi2' ? `@Image${r.n}` : `@img${r.n}`
  switch (r.kind) {
    case 'prevframe':
      return `${t} is the last frame of the previous scene "${r.name}": this clip starts exactly from that moment — same positions, facing, outfits and light. It is not a separate shot.`
    case 'landmark':
      return `${t} is a picture of one spot of the location, "${r.name}": use it for exactly how that spot looks whenever the action is there.`
    case 'storyboard':
      return mode !== 'seedance'
        ? `${t} is the soft pencil storyboard sheet: use ${t} only as shot guidance; do not generate video from it as a single image, and do not adopt its pencil-sketch style, borders or panel layout.`
        : `${t} is the black-and-white line-art storyboard sheet: use it only for shot order and approximate composition; do not adopt its line-art style, borders or panel layout.`
    case 'character':
      return r.outfitByText
        ? `${t} is ${r.name}'s character sheet: use it only for her/his face, hair and body; in this clip they wear the outfit "${r.outfit}" (${r.outfitByText}), not the clothes in the sheet; the sheet background never appears.`
        : `${t} is ${r.name}'s character sheet${r.outfit ? ` in the outfit "${r.outfit}"` : ''}: use it only for her/his face, hair, outfit and accessories; the sheet background never appears.`
    case 'location':
      return `${t} is the location reference for ${r.name}: use its architecture, materials, colours and lighting.`
    case 'prop':
      return `${t} is the ${r.name} prop: use only its shape, material and colour.`
    case 'custom':
      return `${t} is a custom reference image "${r.name}": use it as visual reference for the scene.`
  }
}
/** Sentence for Gemini prompts (images named in words, never numbered). */
function geminiLine(r: RefItem): string | null {
  if (r.kind === 'prevframe') return `This clip continues directly from the attached last frame of the previous scene "${r.name}": start from exactly that moment, with the same positions, facing, outfits and light.`
  if (r.kind === 'landmark') return `The attached picture of the spot "${r.name}" shows exactly how that part of the location looks; use it whenever the action is there.`
  return null
}
const inWords = (s: RefSnap) =>
  s.kind === 'prevframe' ? `the previous scene's last frame` : s.kind === 'storyboard' ? 'the storyboard' : s.kind === 'landmark' ? `the spot "${s.name}"` : s.name

/** style: 'seedance' = @imgN tags, 'magi2' = @ImageN tags, 'wan' = "Image N" citations, 'gemini' = images named in words. */
export function syncPrompt(prompt: string, old: RefSnap[], now: RefItem[], style: 'seedance' | 'wan' | 'gemini' | 'magi2'): string {
  const gemini = style === 'gemini'
  const wan = style === 'wan'
  const magi2 = style === 'magi2'
  const TAG = wan ? /\bImage (\d+)\b/g : magi2 ? /@Image(\d+)\b/gi : /@img(\d+)\b/gi
  const AT_START = wan ? /^Image (\d+)\b/ : magi2 ? /^@Image(\d+)\b/i : /^@img(\d+)\b/i
  const BRACKET = wan ? /\s*\(Image (\d+)\)/g : magi2 ? /\s*\(@Image(\d+)\)/gi : /\s*\(@img(\d+)\)/gi
  const tagOf = (n: number) => (wan ? `Image ${n}` : magi2 ? `@Image${n}` : `@img${n}`)
  const nowKeys = new Map(now.map((r) => [refKey(r), r]))
  const oldKeys = new Set(old.map((o) => o.key))
  const added = now.filter((r) => !oldKeys.has(refKey(r)))
  const removed = old.filter((o) => !nowKeys.has(o.key))

  if (gemini) {
    let out = prompt
    for (const o of removed) {
      const r = { kind: o.kind, name: o.name, n: o.n, id: null } as RefItem
      const line = geminiLine(r)
      if (line) out = out.split('\n').filter((l) => l.trim() !== line).join('\n')
    }
    const lines = added.map(geminiLine).filter((l): l is string => !!l && !out.includes(l))
    return lines.length ? `${lines.join('\n')}\n${out}` : out
  }

  const byOldN = new Map(old.map((o) => [o.n, o]))
  const removedN = new Set(removed.map((o) => o.n))
  // 1) drop the role lines of removed images (a line that starts with their tag)
  let lines = prompt.split('\n').filter((l) => {
    const m = l.trim().match(AT_START)
    return !(m && removedN.has(Number(m[1])))
  })
  // 2) renumber every tag in one pass (no collisions); a removed image is named in words, and a bracketed tag
  //    after a name ("Lea (@img2)") simply goes
  lines = lines.map((l) =>
    l.replace(BRACKET, (m, d: string) => (removedN.has(Number(d)) ? '' : m)).replace(TAG, (tag, d: string) => {
      const o = byOldN.get(Number(d))
      if (!o) return tag
      const r = nowKeys.get(o.key)
      return r ? tagOf(r.n) : inWords(o)
    }),
  )
  // 3) add role lines for new images, in number order inside 【Reference Asset Roles】 (or after the last role line)
  for (const r of added.sort((a, b) => a.n - b.n)) {
    const roleIdx = lines.map((l, i) => ({ l: l.trim(), i })).filter((x) => AT_START.test(x.l))
    const after = roleIdx.filter((x) => Number(x.l.match(AT_START)![1]) < r.n).at(-1)
    const before = roleIdx.find((x) => Number(x.l.match(AT_START)![1]) > r.n)
    const head = lines.findIndex((l) => l.trim() === '【Reference Asset Roles】')
    // Wan prose has no role block: after the first paragraph (the overall description)
    const firstBreak = wan ? Math.max(1, lines.findIndex((l) => !l.trim())) : -1
    const at = after ? after.i + 1 : before ? before.i : head >= 0 ? head + 1 : wan ? firstBreak : -1
    if (at >= 0) lines.splice(at, 0, roleLine(r, magi2 ? 'magi2' : wan ? 'wan' : 'seedance'))
    else lines.push('', roleLine(r, magi2 ? 'magi2' : wan ? 'wan' : 'seedance'))
  }
  return lines.join('\n')
}
