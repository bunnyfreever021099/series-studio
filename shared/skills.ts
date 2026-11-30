// Header lines of a stored chat message from the user, so the chat can show chips for what came with it:
//   [skills: storyboard.md, shot_direction.md]     ← skills (knowledge files) picked with "/"
//   [files: series/…/chat/1_ab.png|frame.png ; …]  ← files the user attached (path|name)
//   <the user's text>
export interface FileRef { path: string; name: string }

const SKILLS = /^\[skills: ([^\]\n]*)\]\n?/
const FILES = /^\[files: ([^\]\n]*)\]\n?/
const clean = (s: string) => s.replace(/[|;\]\n]/g, '_')

export const withSkills = (skills: string[], text: string, files: FileRef[] = []) =>
  (skills.length ? `[skills: ${skills.join(', ')}]\n` : '') +
  (files.length ? `[files: ${files.map((f) => `${f.path}|${clean(f.name)}`).join(' ; ')}]\n` : '') +
  text

export function splitSkills(stored: string): { skills: string[]; files: FileRef[]; text: string } {
  let rest = stored
  let skills: string[] = []
  let files: FileRef[] = []
  const s = rest.match(SKILLS)
  if (s) {
    skills = s[1].split(',').map((x) => x.trim()).filter(Boolean)
    rest = rest.slice(s[0].length)
  }
  const f = rest.match(FILES)
  if (f) {
    files = f[1].split(' ; ').map((x) => { const [path, name] = x.split('|'); return { path: path.trim(), name: (name ?? path).trim() } }).filter((x) => x.path)
    rest = rest.slice(f[0].length)
  }
  return { skills, files, text: rest }
}
