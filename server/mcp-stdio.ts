// stdio bridge for MCP clients that can only launch a command: forwards JSON-RPC lines from stdin to the running
// Series Studio server (http://127.0.0.1:<port>/mcp) and writes the replies to stdout. The app must be running.
//   npm run mcp                  → all series
//   npm run mcp -- --series <id> → pinned to one series
import { createInterface } from 'node:readline'

const port = Number(process.env.SERIES_STUDIO_API_PORT ?? 5181)
const i = process.argv.indexOf('--series')
const series = i > 0 ? process.argv[i + 1] : ''
const url = `http://127.0.0.1:${port}/mcp${series ? `?series=${encodeURIComponent(series)}` : ''}`
let session: string | null = null

const out = (msg: unknown) => process.stdout.write(JSON.stringify(msg) + '\n')

async function forward(line: string) {
  let msg: { id?: unknown }
  try {
    msg = JSON.parse(line)
  } catch {
    return
  }
  try {
    const r = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        accept: 'application/json, text/event-stream',
        ...(session ? { 'mcp-session-id': session } : {}),
      },
      body: line,
    })
    session = r.headers.get('mcp-session-id') ?? session
    const text = await r.text()
    if (!text) return // notification accepted (202)
    const body = JSON.parse(text) as unknown
    for (const m of Array.isArray(body) ? body : [body]) out(m)
  } catch (e) {
    if (msg.id !== undefined)
      out({ jsonrpc: '2.0', id: msg.id, error: { code: -32000, message: `Series Studio is not reachable at ${url} — start it with "npm run dev" (${(e as Error).message})` } })
  }
}

// keep replies in request order
let chain = Promise.resolve()
createInterface({ input: process.stdin }).on('line', (line) => {
  if (line.trim()) chain = chain.then(() => forward(line))
})
