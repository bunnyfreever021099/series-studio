// Knowledge base: curated rule files in knowledge/*.md (sent to the AI), with version history,
// plus raw snapshots of the source skills in knowledge/sources/ for "pull latest skill" with a diff.
import { existsSync, mkdirSync, readFileSync, readdirSync, statSync, writeFileSync, copyFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, basename } from 'node:path'
import { createTwoFilesPatch } from 'diff'
import { ROOT } from './db.ts'

const KDIR = join(ROOT, 'knowledge')
const HIST = join(KDIR, '.history')
const SRC = join(KDIR, 'sources')

interface ManifestFile { name: string; title: string; usedBy: string[]; sources: string[] }
interface Manifest { files: ManifestFile[]; sources: Record<string, string> }

const manifest = (): Manifest => JSON.parse(readFileSync(join(KDIR, 'manifest.json'), 'utf8')) as Manifest
const safe = (name: string) => {
  const m = manifest().files.find((f) => f.name === name)
  if (!m || basename(name) !== name) throw new Error('ไม่พบไฟล์ในคลังความรู้')
  return m
}
const expand = (p: string) => (p.startsWith('~/') ? join(homedir(), p.slice(2)) : p)

export function listKnowledge() {
  return manifest().files.map((f) => {
    const p = join(KDIR, f.name)
    return { ...f, size: existsSync(p) ? statSync(p).size : 0, updatedAt: existsSync(p) ? statSync(p).mtime.toISOString() : null }
  })
}

export function readKnowledge(name: string): string {
  safe(name)
  return readFileSync(join(KDIR, name), 'utf8')
}

export function writeKnowledge(name: string, content: string) {
  safe(name)
  const p = join(KDIR, name)
  if (existsSync(p)) {
    const old = readFileSync(p, 'utf8')
    if (old === content) return listKnowledge().find((f) => f.name === name)
    const dir = join(HIST, name)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, `${new Date().toISOString().replace(/[:.]/g, '-')}.md`), old)
  }
  writeFileSync(p, content)
  return listKnowledge().find((f) => f.name === name)
}

export function knowledgeHistory(name: string) {
  safe(name)
  const dir = join(HIST, name)
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort().reverse().map((v) => ({ version: v, content: readFileSync(join(dir, v), 'utf8') }))
}

/** Compare every live skill source with its snapshot. */
export function checkSources() {
  const m = manifest()
  return Object.entries(m.sources).map(([snap, live]) => {
    const livePath = expand(live)
    const snapPath = join(SRC, snap)
    const usedBy = m.files.filter((f) => f.sources.includes(snap)).map((f) => f.name)
    if (!existsSync(livePath)) return { source: snap, livePath, usedBy, status: 'missing' as const, diff: '' }
    const a = existsSync(snapPath) ? readFileSync(snapPath, 'utf8') : ''
    const b = readFileSync(livePath, 'utf8')
    if (a === b) return { source: snap, livePath, usedBy, status: 'same' as const, diff: '' }
    return {
      source: snap, livePath, usedBy, status: 'changed' as const,
      diff: createTwoFilesPatch(`snapshot/${snap}`, `skill/${snap}`, a, b, '', '', { context: 2 }),
    }
  })
}

/** Accept the live skill file as the new snapshot. The curated rule files are NOT rewritten automatically. */
export function acceptSource(snap: string) {
  const m = manifest()
  const live = m.sources[snap]
  if (!live) throw new Error('ไม่พบแหล่งที่มา')
  copyFileSync(expand(live), join(SRC, snap))
  return checkSources().find((s) => s.source === snap)
}

/** Concatenate knowledge files for a system prompt. */
export function knowledgeFor(...names: string[]): string {
  return names.map((n) => `<<< ${n} >>>\n${readKnowledge(n)}`).join('\n\n')
}
