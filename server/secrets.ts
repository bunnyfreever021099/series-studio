// Secrets live outside the project, in a 0600 file: ~/.series-studio/credentials.json
// Never sent to the browser. Holds the OpenRouter key, the install device id and pi-ai credentials.
import { mkdirSync, readFileSync, writeFileSync, renameSync, chmodSync, existsSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import type { Credential, CredentialInfo, CredentialStore } from '@earendil-works/pi-ai'

const DIR = process.env.SERIES_STUDIO_SECRETS_DIR ?? join(homedir(), '.series-studio')
const FILE = join(DIR, 'credentials.json')

interface SecretFile {
  deviceId?: string
  openrouterKey?: string
  wavespeedKey?: string
  pi?: Record<string, Credential>
}

function load(): SecretFile {
  try {
    return existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf8')) as SecretFile) : {}
  } catch {
    return {}
  }
}
function save(s: SecretFile) {
  mkdirSync(DIR, { recursive: true, mode: 0o700 })
  const tmp = `${FILE}.${process.pid}.tmp`
  writeFileSync(tmp, JSON.stringify(s, null, 2), { mode: 0o600 })
  renameSync(tmp, FILE)
  chmodSync(FILE, 0o600)
}

// serialize every write in this process
let chain: Promise<unknown> = Promise.resolve()
function locked<T>(fn: () => Promise<T> | T): Promise<T> {
  const next = chain.then(fn, fn)
  chain = next.catch(() => undefined)
  return next
}

export const secrets = {
  getOpenRouterKey: () => load().openrouterKey ?? process.env.OPENROUTER_API_KEY,
  setOpenRouterKey: (key: string | null) =>
    locked(() => {
      const s = load()
      if (key) s.openrouterKey = key
      else delete s.openrouterKey
      save(s)
    }),
  getWavespeedKey: () => load().wavespeedKey ?? process.env.WAVESPEED_API_KEY,
  setWavespeedKey: (key: string | null) =>
    locked(() => {
      const s = load()
      if (key) s.wavespeedKey = key
      else delete s.wavespeedKey
      save(s)
    }),
  /** Is a pi-ai credential stored for this provider id (sync, for plan checks)? */
  hasPiCredential: (id: string) => !!load().pi?.[id],
  deviceId(): string {
    const s = load()
    if (s.deviceId) return s.deviceId
    s.deviceId = randomUUID()
    save(s)
    return s.deviceId
  },
}

/** pi-ai CredentialStore backed by the same file. */
export const credentialStore: CredentialStore = {
  async read(providerId) {
    return load().pi?.[providerId]
  },
  async list(): Promise<readonly CredentialInfo[]> {
    return Object.entries(load().pi ?? {}).map(([providerId, c]) => ({ providerId, type: c.type }))
  },
  modify(providerId, fn) {
    return locked(async () => {
      const s = load()
      const next = await fn(s.pi?.[providerId])
      if (next !== undefined) {
        s.pi = { ...(s.pi ?? {}), [providerId]: next }
        save(s)
      }
      return load().pi?.[providerId]
    })
  },
  delete(providerId) {
    return locked(() => {
      const s = load()
      if (s.pi) delete s.pi[providerId]
      save(s)
    })
  },
}

export const mask = (key?: string) => (key ? `${key.slice(0, 8)}…${key.slice(-4)}` : null)
