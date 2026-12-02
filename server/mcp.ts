// MCP server: lets any agent (Claude Code, Codex, OpenCode, Antigravity, Pi …) read a series and PROPOSE changes.
// Same rules as the built-in assistant: reads are free; every write becomes a proposal card the user approves in the
// web app; nothing here generates images or video or spends money (plan_* only estimates).
// Transport: Streamable HTTP at /mcp (stateless, JSON responses), served by the main Hono server on 127.0.0.1.
import { Server } from '@modelcontextprotocol/sdk/server/index.js'
import { WebStandardStreamableHTTPServerTransport } from '@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js'
import {
  CallToolRequestSchema, ListResourcesRequestSchema, ListToolsRequestSchema, ReadResourceRequestSchema,
  type CallToolResult, type Tool,
} from '@modelcontextprotocol/sdk/types.js'
import * as D from './db.ts'
import * as AG from './agent.ts'
import * as K from './knowledge.ts'
import { planImage } from './images.ts'
import { planVideo } from './videos.ts'
import { episodeBudget } from './budget.ts'
import { thumb } from './thumbs.ts'
import { getSettings } from './settings.ts'
import { mainImage, locationImageKind } from '../shared/mainImage.ts'
import { sceneRefs, validateForModel } from '../shared/validate.ts'
import type { ImageRef } from '../shared/types.ts'

const VERSION = '1.0.0'
const INSTRUCTIONS = [
  'Series Studio holds an AI-generated series: series details and lore, characters, locations, props (each with a main image), episodes and scenes (with storyboard and video prompts).',
  'Start with list_series, then get_overview. Use the series details and lore as the source of truth.',
  'To change anything call a propose_* tool: it shows the user an approval card in the Series Studio web app; nothing is saved until they approve, so never claim a change is done.',
  'Items you propose to create do not exist until approved: do not reference their ids before that.',
  'You never start a paid generation. get_episode_budget reads episode/series spending and budget status; plan_image / plan_video report what one item would cost; propose_generate_image / propose_generate_video put a card in the web app, and the user confirms it in the cost dialog.',
  'Prompt-writing rules live in the knowledge files (list_knowledge / read_knowledge). Follow the 5-stage workflow and Draft-first recommendation in pipeline_rules.md; core scene directing is in shot_direction.md; for deeper references call read_knowledge on camera_and_lighting.md (camera moves, lighting, color, pacing, cut review) and acting_and_staging.md (performance plans, acting fixes, spatial blocking). Field values are in the user\'s language (Thai); image and video prompts are English.',
].join('\n')

const str = (description: string) => ({ type: 'string', description })
const SERIES_ID = { seriesId: str('Series id from list_series (not needed when the server URL already pins one with ?series=)') }

/** Read-only tools added for outside agents (the built-in chat only needs get_overview). */
const READ_TOOLS: Tool[] = [
  { name: 'list_series', description: 'List every series with id, title, logline and counts.', inputSchema: { type: 'object', properties: {} } },
  {
    name: 'get_item',
    description: 'Full detail of one character / location / prop (all fields, uploaded images, generated sheets, main image), episode, or scene (prompts, attached references, prompt-checker result for the current video model).',
    inputSchema: { type: 'object', properties: { id: str('id of a character, location, prop, episode or scene') }, required: ['id'] },
  },
  {
    name: 'view_image',
    description: 'Look at an image of the series (a path from get_item: main image, sheet, upload or storyboard). Returns a downscaled WebP.',
    inputSchema: { type: 'object', properties: { path: str('image path as returned by get_item'), width: { type: 'integer', enum: [320, 640, 1280], description: 'default 640' } }, required: ['path'] },
  },
  { name: 'list_knowledge', description: 'List the knowledge (prompt-rule) files and what each is used for.', inputSchema: { type: 'object', properties: {} } },
  { name: 'read_knowledge', description: 'Read one knowledge file (Markdown).', inputSchema: { type: 'object', properties: { name: str('file name, e.g. shot_direction.md') }, required: ['name'] } },
  {
    name: 'plan_image',
    description: 'Estimate generating a sheet (character/location/prop) or a storyboard (scene): model, price, references that would be attached, the exact prompt, and blocking problems. Does NOT generate.',
    inputSchema: { type: 'object', properties: { kind: { type: 'string', enum: ['asset', 'scene'] }, id: str('asset id or scene id') }, required: ['kind', 'id'] },
  },
  {
    name: 'plan_video',
    description: 'Estimate generating a scene video: model, resolution, price, references, prompt-checker result and blocking problems. Does NOT generate.',
    inputSchema: { type: 'object', properties: { sceneId: str('scene id') }, required: ['sceneId'] },
  },
]

/** The proposal + overview tools shared with the built-in chat, with a seriesId parameter added. */
function sharedTools(pinned: boolean): Tool[] {
  return AG.TOOLS.map((t) => {
    const p = t.parameters as { properties?: Record<string, unknown>; required?: string[] }
    return {
      name: t.name,
      description: t.description + (t.name.startsWith('propose_') ? ' Shows an approval card in the Series Studio web app; not saved until the user approves.' : ''),
      inputSchema: {
        type: 'object' as const,
        properties: { ...(pinned ? {} : SERIES_ID), ...(p.properties ?? {}) },
        required: [...(pinned ? [] : ['seriesId']), ...(p.required ?? [])],
      },
    }
  })
}

const ok = (data: unknown): CallToolResult => ({ content: [{ type: 'text', text: typeof data === 'string' ? data : JSON.stringify(data, null, 1) }] })
const fail = (text: string): CallToolResult => ({ content: [{ type: 'text', text }], isError: true })

function seriesOf(id: string): string | null {
  const a = D.getAsset(id)
  if (a) return a.seriesId
  const e = D.getEpisode(id)
  if (e) return e.seriesId
  const sc = D.getScene(id)
  return sc ? (D.getEpisode(sc.episodeId)?.seriesId ?? null) : null
}

function getItem(id: string) {
  const a = D.getAsset(id)
  if (a) {
    const main = mainImage(a)
    return {
      type: a.kind.slice(0, -1), id: a.id, seriesId: a.seriesId, name: a.name, fields: a.data,
      uploadedImages: a.images.map((i) => ({ path: i.path, name: i.name })),
      generatedSheets: ((a.data.sheets as ImageRef[] | undefined) ?? []).map((v) => ({ path: v.path, name: v.name })),
      mainImage: main ? { ...main, ...(a.kind === 'locations' ? { locationImageKind: locationImageKind(a) } : {}) } : null,
    }
  }
  const e = D.getEpisode(id)
  if (e) return { type: 'episode', ...e, budget: episodeBudget(e.id), scenes: D.listScenes(e.id).map((s) => ({ id: s.id, title: s.title, duration: s.duration })) }
  const sc = D.getScene(id)
  if (sc) {
    const ep = D.getEpisode(sc.episodeId)!
    const all = [...D.listAssets(ep.seriesId, 'characters'), ...D.listAssets(ep.seriesId, 'locations'), ...D.listAssets(ep.seriesId, 'props')]
    const refs = sceneRefs(sc, Object.fromEntries(all.map((x) => [x.id, x.name])), Object.fromEntries(all.map((x) => [x.id, x])))
    const model = getSettings().videoModel
    const vp = String(sc.data.videoPrompt ?? '')
    return {
      type: 'scene', ...sc, episode: { id: ep.id, number: ep.number, title: ep.title },
      videoModel: model, attachedReferences: refs,
      promptCheck: vp ? validateForModel(model, vp, refs, sc.duration) : null,
    }
  }
  return null
}

async function callTool(name: string, args: Record<string, unknown>, pinned: string | null, client: string): Promise<CallToolResult> {
  if (name === 'list_series')
    return ok(D.listSeries().map((s) => ({ id: s.id, title: s.title, logline: s.data.logline ?? '', counts: s.counts })))
  if (name === 'list_knowledge') return ok(K.listKnowledge().map((k) => ({ name: k.name, title: k.title, usedBy: k.usedBy })))
  if (name === 'read_knowledge') return ok(K.readKnowledge(String(args.name)))
  if (name === 'get_item') {
    const item = getItem(String(args.id))
    if (!item) return fail(`no item with id ${String(args.id)}`)
    if (pinned && seriesOf(String(args.id)) !== pinned) return fail('that item belongs to another series')
    return ok(item)
  }
  if (name === 'view_image') {
    const w = [320, 640, 1280].includes(Number(args.width)) ? Number(args.width) : 640
    const t = await thumb(w, String(args.path)).catch(() => null)
    if (!t) return fail(`cannot read image ${String(args.path)}`)
    return { content: [{ type: 'image', data: t.body.toString('base64'), mimeType: 'image/webp' }] }
  }
  if (name === 'plan_image') {
    const kind = args.kind === 'scene' ? 'scene' : 'asset'
    if (pinned && seriesOf(String(args.id)) !== pinned) return fail('that item belongs to another series')
    const p = planImage(kind, String(args.id))
    return ok({ ...p, note: 'Estimate only. The user starts the generation from the web app.' })
  }
  if (name === 'plan_video') {
    if (pinned && seriesOf(String(args.sceneId)) !== pinned) return fail('that scene belongs to another series')
    const p = planVideo(String(args.sceneId))
    return ok({ ...p, note: 'Estimate only. The user starts the generation from the web app.' })
  }

  // shared tools need a series
  const seriesId = pinned ?? (typeof args.seriesId === 'string' ? args.seriesId : '')
  if (!seriesId || !D.getSeries(seriesId)) return fail('unknown seriesId — call list_series first')
  const { seriesId: _drop, ...rest } = args
  if (name === 'get_overview') return ok(AG.overview(seriesId))
  if (name === 'view_item_image') {
    const r = AG.itemImagePath(seriesId, String(rest.id ?? ''), rest.landmark ? String(rest.landmark) : undefined)
    if ('error' in r) return fail(r.error)
    const t = await thumb(1280, r.path).catch(() => null)
    if (!t) return fail(`cannot read image ${r.path}`)
    return { content: [{ type: 'text', text: r.label }, { type: 'image', data: t.body.toString('base64'), mimeType: 'image/webp' }] }
  }
  if (name === 'get_prompt_guide') {
    const g = AG.promptGuide(seriesId, String(rest.sceneId ?? ''), rest.kind === 'video' ? 'video' : 'storyboard')
    return 'error' in g ? fail(String(g.error)) : ok(g)
  }
  if (name === 'get_episode_budget') {
    const r = AG.budgetReport(seriesId, rest.episodeId ? String(rest.episodeId) : undefined)
    return 'error' in r ? fail(String(r.error)) : ok(r)
  }
  if (name.startsWith('propose_')) {
    const r = AG.propose(seriesId, { name, arguments: rest as Parameters<typeof AG.propose>[1]["arguments"] }, `mcp:${client}`)
    return r.text.startsWith('error') ? fail(r.text) : ok(r.text)
  }
  return fail(`unknown tool ${name}`)
}

function buildServer(pinned: string | null) {
  const server = new Server({ name: 'series-studio', version: VERSION }, { capabilities: { tools: {}, resources: {} }, instructions: INSTRUCTIONS })
  server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools: [...READ_TOOLS, ...sharedTools(!!pinned)] }))
  server.setRequestHandler(CallToolRequestSchema, async (req) => {
    const client = (server.getClientVersion()?.name ?? 'agent').replace(/[^\w.-]+/g, '-').slice(0, 40)
    try {
      return await callTool(req.params.name, (req.params.arguments ?? {}) as Record<string, unknown>, pinned, client)
    } catch (e) {
      return fail((e as Error).message)
    }
  })
  server.setRequestHandler(ListResourcesRequestSchema, async () => ({
    resources: K.listKnowledge().map((k) => ({ uri: `knowledge://${k.name}`, name: k.name, description: k.title, mimeType: 'text/markdown' })),
  }))
  server.setRequestHandler(ReadResourceRequestSchema, async (req) => {
    const name = req.params.uri.replace(/^knowledge:\/\//, '')
    return { contents: [{ uri: req.params.uri, mimeType: 'text/markdown', text: K.readKnowledge(name) }] }
  })
  return server
}

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/

type Session = { server: Server; transport: WebStandardStreamableHTTPServerTransport; seen: number }
const sessions = new Map<string, Session>()
// drop sessions idle for an hour
setInterval(() => {
  for (const [id, x] of sessions) if (Date.now() - x.seen > 3_600_000) { void x.transport.close(); sessions.delete(id) }
}, 600_000).unref()

const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } })

/** Handle an HTTP request to /mcp. One MCP session per client (mcp-session-id header), so the client's name is known. */
export async function handleMcp(req: Request): Promise<Response> {
  // only local callers: refuse browser pages from other sites (DNS rebinding / CSRF against localhost)
  const host = req.headers.get('host') ?? ''
  const origin = req.headers.get('origin')
  if (!LOCAL.test(host) || (origin && !LOCAL.test(new URL(origin).host))) return json(403, { error: 'forbidden' })

  const sid = req.headers.get('mcp-session-id')
  if (sid) {
    const x = sessions.get(sid)
    if (!x) return json(404, { jsonrpc: '2.0', error: { code: -32001, message: 'Session not found — reconnect' }, id: null })
    x.seen = Date.now()
    return x.transport.handleRequest(req)
  }
  // new session (the request must be an initialize call; the transport checks)
  const pinned = new URL(req.url).searchParams.get('series')
  if (pinned && !D.getSeries(pinned)) return json(404, { error: 'unknown series' })
  const server = buildServer(pinned)
  const transport: WebStandardStreamableHTTPServerTransport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: () => crypto.randomUUID(),
    enableJsonResponse: true,
    onsessioninitialized: (id) => void sessions.set(id, { server, transport, seen: Date.now() }),
    onsessionclosed: (id) => void sessions.delete(id),
  })
  await server.connect(transport)
  return transport.handleRequest(req)
}
