// ACP client: the chat can use an outside agent (Claude Code, Codex, OpenCode, Antigravity, Pi, or a custom command)
// instead of the built-in assistant. The agent runs as a child process speaking ACP over stdio; each series gets its
// own ACP session whose MCP server is this app's /mcp pinned to that series, so the agent reads the series and
// PROPOSES changes as approval cards exactly like the built-in assistant. File system and terminal delegation are not
// offered; anything the agent asks permission for is shown to the user in the chat.
import { withSkills, type FileRef } from '../shared/skills.ts'
import * as ATT from './attachments.ts'
import { spawn, execFileSync, type ChildProcess } from 'node:child_process'
import { mkdirSync } from 'node:fs'
import { join } from 'node:path'
import { Readable, Writable } from 'node:stream'
import { randomUUID } from 'node:crypto'
import * as acp from '@agentclientprotocol/sdk'
import * as D from './db.ts'
import * as AG from './agent.ts'
import { getSettings, updateSettings } from './settings.ts'

export interface AgentDef {
  id: string
  label: string
  command: string[]
  /** CLI whose presence (and login) the agent needs */
  needs: string | null
  hint: string
}

// Adapter versions pinned (checked 2026-11-30 on npm); OpenCode and Antigravity speak ACP natively.
export const AGENTS: AgentDef[] = [
  { id: 'claude', label: 'Claude Code', command: ['npx', '-y', '@agentclientprotocol/claude-agent-acp@0.113.0'], needs: 'claude', hint: 'ต้องติดตั้งและล็อกอิน Claude Code ในเครื่อง' },
  { id: 'codex', label: 'Codex', command: ['npx', '-y', '@agentclientprotocol/codex-acp@2.12.1'], needs: 'codex', hint: 'ต้องติดตั้งและล็อกอิน Codex CLI ในเครื่อง' },
  { id: 'opencode', label: 'OpenCode', command: ['opencode', 'acp'], needs: 'opencode', hint: 'ต้องติดตั้ง OpenCode' },
  { id: 'antigravity', label: 'Antigravity', command: ['agy', 'acp'], needs: 'agy', hint: 'ต้องติดตั้งและล็อกอิน Antigravity CLI (agy)' },
  { id: 'pi', label: 'Pi', command: ['npx', '-y', 'pi-acp@0.0.35'], needs: 'pi', hint: 'adapter จากชุมชน · ต้องติดตั้ง pi · บางเวอร์ชันไม่เชื่อม MCP ที่แอปส่งให้' },
]

const has = (cmd: string) => {
  try {
    execFileSync('sh', ['-c', `command -v ${cmd}`], { stdio: 'ignore' })
    return true
  } catch {
    return false
  }
}

export function listAgents() {
  return AGENTS.map((a) => ({ ...a, installed: a.needs ? has(a.needs) : true }))
}

/** The command for an agent id ('custom' reads the command from settings). */
function commandFor(agentId: string): { label: string; command: string[] } {
  if (agentId === 'custom') {
    const raw = getSettings().chatAgentCommand.trim()
    if (!raw) throw new Error('ยังไม่ได้ใส่คำสั่งของ agent (ตั้งค่า → AI ผู้ช่วย)')
    return { label: raw.split(/\s+/)[0], command: raw.split(/\s+/) }
  }
  const a = AGENTS.find((x) => x.id === agentId)
  if (!a) throw new Error(`ไม่รู้จัก agent ${agentId}`)
  if (a.needs && !has(a.needs)) throw new Error(`ยังไม่ได้ติดตั้ง ${a.label} (${a.needs}) ในเครื่องนี้ — ${a.hint}`)
  return a
}

// ---------------------------------------------------------------- permission requests (answered from the chat)
export interface PermissionAsk {
  id: string
  seriesId: string
  agent: string
  title: string
  options: { optionId: string; name: string; kind: string }[]
}
const asks = new Map<string, { ask: PermissionAsk; resolve: (r: acp.RequestPermissionResponse) => void }>()

export function answerPermission(id: string, optionId: string | null) {
  const x = asks.get(id)
  if (!x) throw new Error('คำขอนี้หมดอายุแล้ว')
  asks.delete(id)
  x.resolve({ outcome: optionId ? { outcome: 'selected', optionId } : { outcome: 'cancelled' } })
  AG.seriesEvents.emit(x.ask.seriesId, { type: 'permission_done', id })
}
export const pendingAsks = (seriesId: string) => [...asks.values()].map((x) => x.ask).filter((a) => a.seriesId === seriesId)

// ---------------------------------------------------------------- one running agent per series
interface Running {
  agentId: string
  label: string
  child: ChildProcess
  conn: acp.ClientConnection
  session: acp.ActiveSession
  stderr: string[]
  primed: boolean
  /** the agent's model / thought level choices, if it offers them (read from session/new, kept up to date) */
  config: AgentConfig
}

// ---------------------------------------------------------------- model + thought level choice
// ACP agents offer these as session config options with category "model" / "thought_level"
// (session/set_config_option). Older adapters use the unstable `models` field + session/set_model for the model.
export interface Choice { id: string; name: string; description?: string }
export interface AgentSelect { via: 'config' | 'legacy'; configId: string; current: string; options: Choice[] }
export type AgentPick = 'model' | 'thought'
interface AgentConfig { model: AgentSelect | null; thought: AgentSelect | null }
/** last lists seen per agent id, so the chat box can show them before the agent is started again */
const known = new Map<string, AgentConfig>()

type ConfigOption = { id: string; name: string; category?: string | null; type: string; currentValue?: unknown; options?: unknown }
function selectFrom(configOptions: ConfigOption[] | null | undefined, category: string): AgentSelect | null {
  const opt = (configOptions ?? []).find((o) => o.type === 'select' && (o.category === category || (category === 'model' && o.id === 'model')))
  if (!opt) return null
  const flat: Choice[] = []
  for (const o of (opt.options as { value?: string; name: string; description?: string | null; options?: { value: string; name: string; description?: string | null }[] }[] | undefined) ?? []) {
    if (o.options) for (const x of o.options) flat.push({ id: x.value, name: x.name, description: x.description ?? undefined })
    else if (o.value) flat.push({ id: o.value, name: o.name, description: o.description ?? undefined })
  }
  return flat.length ? { via: 'config', configId: opt.id, current: String(opt.currentValue ?? ''), options: flat } : null
}
function configFrom(configOptions: ConfigOption[] | null | undefined, legacy: unknown): AgentConfig {
  let model = selectFrom(configOptions, 'model')
  const l = legacy as { currentModelId?: string; availableModels?: { modelId: string; name: string; description?: string | null }[] } | null | undefined
  if (!model && l?.availableModels?.length)
    model = { via: 'legacy', configId: 'model', current: String(l.currentModelId ?? ''), options: l.availableModels.map((m) => ({ id: m.modelId, name: m.name, description: m.description ?? undefined })) }
  return { model, thought: selectFrom(configOptions, 'thought_level') }
}

async function sendSessionPick(
  conn: acp.ClientConnection,
  sessionId: string,
  config: AgentConfig,
  pick: AgentPick,
  value: string,
  label: string,
): Promise<AgentConfig> {
  const sel = config[pick]
  const what = pick === 'model' ? 'โมเดล' : 'ระดับการคิด'
  if (!sel) throw new Error(`${label} ไม่มีให้เลือก${what}`)
  if (!sel.options.some((o) => o.id === value)) throw new Error(`${label} ไม่มี${what} ${value}`)
  if (sel.current === value) return config
  const opts = { cancellationSignal: AbortSignal.timeout(30_000), stopWaitingOnCancel: true }
  if (sel.via === 'config') {
    const res = (await conn.agent.request(
      acp.methods.agent.session.setConfigOption,
      { sessionId, configId: sel.configId, value },
      opts,
    )) as { configOptions?: ConfigOption[] }
    // the response lists every option again (a new model can change the thought levels)
    const next = configFrom(res.configOptions, null)
    return {
      model: next.model ?? (pick === 'model' ? { ...sel, current: value } : config.model),
      thought: next.thought ?? (pick === 'thought' ? { ...sel, current: value } : null),
    }
  }
  await (conn.agent as unknown as { request: (m: string, p: unknown, o: unknown) => Promise<unknown> }).request('session/set_model', { sessionId, modelId: value }, opts)
  return { ...config, model: { ...sel, current: value } }
}

async function applySavedPicks(
  conn: acp.ClientConnection,
  sessionId: string,
  agentId: string,
  label: string,
  config: AgentConfig,
  stderr: string[],
): Promise<AgentConfig> {
  let cur = config
  for (const pick of ['model', 'thought'] as const) {
    const want = getSettings()[prefKey(pick)][agentId]
    const sel = cur[pick]
    if (want && sel && sel.current !== want && sel.options.some((o) => o.id === want)) {
      cur = await sendSessionPick(conn, sessionId, cur, pick, want, label).catch((e: Error) => {
        stderr.push(`ตั้ง ${pick} เป็น ${want} ไม่ได้: ${e.message}`)
        return cur
      })
    }
  }
  return cur
}

async function setPick(r: Running, pick: AgentPick, value: string) {
  r.config = await sendSessionPick(r.conn, r.session.sessionId, r.config, pick, value, r.label)
  known.set(r.agentId, r.config)
}

const prefKey = (pick: AgentPick) => (pick === 'model' ? 'chatAgentModels' : 'chatAgentThought')
/** What the chat box shows for the current ACP agent of a series. */
export function agentModels(seriesId: string) {
  const s = getSettings()
  const agentId = s.chatAgent
  const r = running.get(seriesId)
  const live = r && r.agentId === agentId ? r : null
  const cfg = live ? live.config : (known.get(agentId) ?? null)
  const view = (pick: AgentPick) => {
    const sel = cfg?.[pick] ?? null
    if (!sel) return null
    return { current: live ? sel.current : (s[prefKey(pick)][agentId] ?? sel.current), options: sel.options }
  }
  const model = view('model')
  return {
    agentId,
    label: live?.label ?? (() => { try { return commandFor(agentId).label } catch { return agentId } })(),
    running: !!live,
    /** false = the lists are not known yet (start the agent to read them) */
    known: !!cfg || !!live,
    offers: !!model,
    current: model?.current ?? null,
    options: model?.options ?? [],
    thought: view('thought'),
  }
}

/** Remember the choice for this agent and apply it now if the agent is running for this series. */
export async function chooseAgentOption(seriesId: string, pick: AgentPick, value: string) {
  if (busy.has(seriesId)) throw new Error('รอให้ AI ตอบเสร็จก่อนค่อยเปลี่ยน')
  const s = getSettings()
  const r = running.get(seriesId)
  if (r && r.agentId === s.chatAgent) await setPick(r, pick, value)
  else {
    const sel = known.get(s.chatAgent)?.[pick]
    if (sel && !sel.options.some((o) => o.id === value)) throw new Error(`ไม่มีตัวเลือก ${value}`)
  }
  updateSettings({ [prefKey(pick)]: { ...s[prefKey(pick)], [s.chatAgent]: value } })
  return agentModels(seriesId)
}

/** Open the agent for this series without sending anything (to read its model list). */
export async function warmAgent(seriesId: string) {
  const agentId = getSettings().chatAgent
  const r = running.get(seriesId)
  if (r && r.agentId === agentId) return agentModels(seriesId)
  if (busy.has(seriesId)) throw new Error('กำลังตอบอยู่')
  if (r) stopAgent(seriesId)
  await start(seriesId, agentId)
  return agentModels(seriesId)
}
const running = new Map<string, Running>()
const busy = new Set<string>()

export function stopAgent(seriesId: string) {
  const r = running.get(seriesId)
  if (!r) return
  running.delete(seriesId)
  r.conn.close()
  r.child.kill()
  for (const [id, x] of asks) if (x.ask.seriesId === seriesId) answerPermission(id, null)
}
export const stopAll = () => {
  ;[...running.keys()].forEach(stopAgent)
  stopOneShot()
}

export type AcpPart = { type: 'text'; text: string } | { type: 'image'; data: string; mimeType: string }

interface OneShotWorker {
  agentId: string
  commandKey: string
  label: string
  child: ChildProcess
  conn: acp.ClientConnection
  supportsImages: boolean
  canCloseSession: boolean
  stderr: string[]
  idleTimer: ReturnType<typeof setTimeout> | null
}

let oneShot: OneShotWorker | null = null
let oneShotChain: Promise<unknown> = Promise.resolve()

function stopOneShot() {
  const w = oneShot
  if (!w) return
  oneShot = null
  if (w.idleTimer) clearTimeout(w.idleTimer)
  w.conn.close()
  w.child.kill()
}

function touchOneShot(w: OneShotWorker) {
  if (w.idleTimer) clearTimeout(w.idleTimer)
  w.idleTimer = setTimeout(() => {
    if (oneShot === w) stopOneShot()
  }, 600_000)
  w.idleTimer.unref()
}

function captureStderr(child: ChildProcess, stderr: string[]) {
  child.stderr!.on('data', (b: Buffer) => {
    stderr.push(...b.toString().split('\n').filter(Boolean))
    stderr.splice(0, Math.max(0, stderr.length - 20))
  })
}

const acpTimeout = (ms: number) => ({ cancellationSignal: AbortSignal.timeout(ms), stopWaitingOnCancel: true })

function oneShotWorkspace() {
  const dir = join(D.DATA_DIR, 'agent-workspace', '_oneshot')
  mkdirSync(dir, { recursive: true })
  return dir
}

async function ensureOneShot(agentId: string): Promise<OneShotWorker> {
  const { label, command } = commandFor(agentId)
  const commandKey = command.join('\0')
  if (oneShot && oneShot.agentId === agentId && oneShot.commandKey === commandKey && oneShot.child.exitCode === null && !oneShot.child.killed) {
    touchOneShot(oneShot)
    return oneShot
  }
  stopOneShot()
  const child = spawn(command[0], command.slice(1), {
    cwd: oneShotWorkspace(),
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1' },
  })
  const stderr: string[] = []
  captureStderr(child, stderr)
  await new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', (e) => reject(new Error(`เปิด ${label} ไม่ได้: ${e.message}`)))
  })
  const stream = acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>)
  const app = acp
    .client({ name: 'series-studio-oneshot' })
    .onRequest(acp.methods.client.session.requestPermission, async () => ({ outcome: { outcome: 'cancelled' as const } }))
  const conn = app.connect(stream)
  let init: acp.InitializeResponse
  try {
    init = await conn.agent.request(
      acp.methods.agent.initialize,
      {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'series-studio', version: '1.0.0' },
      },
      acpTimeout(120_000),
    )
  } catch (e) {
    conn.close()
    child.kill()
    throw new Error(`${label} ไม่ตอบ ACP: ${(e as Error).message}${stderr.length ? ` — ${stderr.slice(-3).join(' | ')}` : ''}`)
  }
  const w: OneShotWorker = {
    agentId,
    commandKey,
    label,
    child,
    conn,
    supportsImages: Boolean(init.agentCapabilities?.promptCapabilities?.image),
    canCloseSession: Boolean(init.agentCapabilities?.sessionCapabilities?.close),
    stderr,
    idleTimer: null,
  }
  child.once('exit', () => {
    if (oneShot === w) {
      if (w.idleTimer) clearTimeout(w.idleTimer)
      oneShot = null
    }
  })
  oneShot = w
  touchOneShot(w)
  return w
}

/** Run one stateless prompt through the currently selected ACP agent (reusing the warm process, isolated from tools/files). */
export function completeAcp(systemPrompt: string, parts: AcpPart[], signal?: AbortSignal): Promise<string> {
  const run = oneShotChain.then(
    () => runOneShot(systemPrompt, parts, signal),
    () => runOneShot(systemPrompt, parts, signal),
  )
  oneShotChain = run.catch(() => undefined)
  return run
}

async function runOneShot(systemPrompt: string, parts: AcpPart[], signal?: AbortSignal): Promise<string> {
  if (signal?.aborted) throw new Error('หยุดแล้ว')
  const agentId = getSettings().chatAgent
  let reused = !!(oneShot && oneShot.agentId === agentId)
  let w = await ensureOneShot(agentId)
  const needsImages = parts.some((p) => p.type === 'image')
  if (needsImages && !w.supportsImages) {
    throw new Error(`${w.label} ผ่าน ACP ไม่รองรับการส่งภาพโดยตรง — เปลี่ยนเป็น "ในตัว (ChatGPT)" หรือใช้ ACP agent ที่รองรับภาพในหน้าตั้งค่า`)
  }
  let session: acp.ActiveSession
  try {
    session = await w.conn.agent.buildSession(oneShotWorkspace()).start(acpTimeout(120_000))
  } catch (e) {
    if (!reused) {
      stopOneShot()
      throw new Error(`${w.label} เปิด session ไม่สำเร็จ: ${(e as Error).message}${w.stderr.length ? ` — ${w.stderr.slice(-2).join(' | ')}` : ''}`)
    }
    stopOneShot()
    w = await ensureOneShot(agentId)
    if (needsImages && !w.supportsImages) {
      throw new Error(`${w.label} ผ่าน ACP ไม่รองรับการส่งภาพโดยตรง — เปลี่ยนเป็น "ในตัว (ChatGPT)" หรือใช้ ACP agent ที่รองรับภาพในหน้าตั้งค่า`)
    }
    session = await w.conn.agent.buildSession(oneShotWorkspace()).start(acpTimeout(120_000))
  }

  let reply = ''
  const cancelSig = signal ? AbortSignal.any([signal, AbortSignal.timeout(180_000)]) : AbortSignal.timeout(180_000)
  try {
    const res = session.newSessionResponse as { configOptions?: ConfigOption[]; models?: unknown }
    const cfg = await applySavedPicks(w.conn, session.sessionId, agentId, w.label, configFrom(res.configOptions, res.models), w.stderr)
    known.set(agentId, cfg)

    const promptBlocks: acp.ContentBlock[] = [
      {
        type: 'text',
        text: `${systemPrompt}\n\nDo not call any tools, read files, or run shell commands. Reply directly with the requested output only.`,
      },
      ...parts.map((p): acp.ContentBlock =>
        p.type === 'text' ? { type: 'text', text: p.text } : { type: 'image', data: p.data, mimeType: p.mimeType },
      ),
    ]
    const done = session.prompt(promptBlocks, { cancellationSignal: cancelSig, stopWaitingOnCancel: true })
    done.catch(() => undefined)
    for (;;) {
      const m = await session.nextUpdate()
      if (m.kind === 'stop') break
      const u = m.update
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') reply += u.content.text
    }
    const promptRes = await done
    if (promptRes.stopReason === 'cancelled') throw new Error('หยุดแล้ว')
    if (promptRes.stopReason === 'refusal') throw new Error(`${w.label} ปฏิเสธคำขอนี้`)
    return reply.trim()
  } catch (e) {
    if (w.child.exitCode !== null || w.child.killed || (e as Error).name === 'TimeoutError') stopOneShot()
    const msg = (e as Error).message
    if (msg === 'หยุดแล้ว' || msg.includes('ปฏิเสธคำขอนี้')) throw e
    const tail = w.stderr.length ? ` — ${w.stderr.slice(-2).join(' | ')}` : ''
    throw new Error(`${w.label} ตอบกลับไม่สำเร็จ: ${msg}${tail}`)
  } finally {
    session.dispose()
    if (w.canCloseSession && w.child.exitCode === null && !w.child.killed) {
      await w.conn.agent.request(acp.methods.agent.session.close, { sessionId: session.sessionId }, acpTimeout(5000)).catch(() => undefined)
    }
    if (oneShot === w) touchOneShot(w)
  }
}

const tsxCli = join(D.ROOT, 'node_modules', 'tsx', 'dist', 'cli.mjs')

async function start(seriesId: string, agentId: string): Promise<Running> {
  const { label, command } = commandFor(agentId)
  const child = spawn(command[0], command.slice(1), {
    cwd: workspace(seriesId),
    stdio: ['pipe', 'pipe', 'pipe'],
    env: { ...process.env, NO_COLOR: '1' },
  })
  const stderr: string[] = []
  child.stderr!.on('data', (b: Buffer) => {
    stderr.push(...b.toString().split('\n').filter(Boolean))
    stderr.splice(0, Math.max(0, stderr.length - 20))
  })
  const spawned = new Promise<void>((resolve, reject) => {
    child.once('spawn', resolve)
    child.once('error', (e) => reject(new Error(`เปิด ${label} ไม่ได้: ${e.message}`)))
  })
  await spawned
  child.once('exit', () => running.get(seriesId)?.child === child && running.delete(seriesId))

  const stream = acp.ndJsonStream(Writable.toWeb(child.stdin!) as WritableStream<Uint8Array>, Readable.toWeb(child.stdout!) as ReadableStream<Uint8Array>)
  const app = acp
    .client({ name: 'series-studio' })
    .onRequest(acp.methods.client.session.requestPermission, async ({ params }) => {
      const ask: PermissionAsk = {
        id: randomUUID(),
        seriesId,
        agent: label,
        title: String(params.toolCall.title ?? params.toolCall.toolCallId ?? 'คำขอสิทธิ์'),
        options: params.options.map((o) => ({ optionId: o.optionId, name: o.name, kind: o.kind })),
      }
      return new Promise<acp.RequestPermissionResponse>((resolve) => {
        asks.set(ask.id, { ask, resolve })
        AG.seriesEvents.emit(seriesId, { type: 'permission', ask })
        // nobody answered within 10 minutes → decline
        setTimeout(() => asks.has(ask.id) && answerPermission(ask.id, null), 600_000).unref()
      })
    })
  const conn = app.connect(stream)
  const timeout = (ms: number) => ({ cancellationSignal: AbortSignal.timeout(ms), stopWaitingOnCancel: true })
  let init: acp.InitializeResponse
  try {
    init = await conn.agent.request(
      acp.methods.agent.initialize,
      {
        protocolVersion: acp.PROTOCOL_VERSION,
        clientCapabilities: { fs: { readTextFile: false, writeTextFile: false }, terminal: false },
        clientInfo: { name: 'series-studio', version: '1.0.0' },
      },
      timeout(120_000), // npx may download the adapter on first use
    )
  } catch (e) {
    child.kill()
    throw new Error(`${label} ไม่ตอบ ACP: ${(e as Error).message}${stderr.length ? ` — ${stderr.slice(-3).join(' | ')}` : ''}`)
  }
  // our MCP server pinned to this series: HTTP when the agent supports it, else the stdio bridge
  const port = Number(process.env.SERIES_STUDIO_API_PORT ?? 5181)
  const mcp: acp.McpServer = init.agentCapabilities?.mcpCapabilities?.http
    ? { type: 'http', name: 'series-studio', url: `http://127.0.0.1:${port}/mcp?series=${seriesId}`, headers: [] }
    : { name: 'series-studio', command: process.execPath, args: [tsxCli, join(D.ROOT, 'server', 'mcp-stdio.ts'), '--series', seriesId], env: [] }
  const session = await conn.agent.buildSession(workspace(seriesId)).withMcpServer(mcp).start(timeout(120_000))
  const res = session.newSessionResponse as { configOptions?: ConfigOption[]; models?: unknown }
  const r: Running = { agentId, label, child, conn, session, stderr, primed: false, config: configFrom(res.configOptions, res.models) }
  // the model and thought level picked in the chat box for this agent (model first: it can change the levels)
  r.config = await applySavedPicks(conn, session.sessionId, agentId, label, r.config, stderr)
  known.set(agentId, r.config)
  running.set(seriesId, r)
  return r
}

/** An empty folder per series as the agent's working directory — the series itself is reached through MCP only. */
function workspace(seriesId: string) {
  const dir = join(D.DATA_DIR, 'agent-workspace', seriesId)
  mkdirSync(dir, { recursive: true })
  return dir
}

function primer(seriesId: string) {
  const s = D.getSeries(seriesId)!
  return [
    `You are the AI assistant inside "Series Studio" for the AI-generated series "${s.title}" (series id ${seriesId}).`,
    'Answer in Thai, short and practical. For series data, work only through the "series-studio" MCP tools: get_overview / get_item / view_image / read_knowledge to read,',
    'propose_* to change anything (each call shows the user an approval card; nothing is saved until they approve — never claim it is saved).',
    'You may use your own web search / web fetch tools when you need external facts or references. Do not edit local files or run shell commands. You never start a paid generation yourself: propose_generate_image / propose_generate_video put a card the user confirms in the cost dialog.',
    'To write a scene\'s storyboard or video prompt: get_prompt_guide first, then propose_update_scene with storyboardPrompt / videoPrompt (not only in chat).',
    'Use the series details and lore as the source of truth; follow the 5-stage workflow and Draft-first recommendation in pipeline_rules.md, read story_craft.md and shot_direction.md before planning episodes or scenes, and call read_knowledge on camera_and_lighting.md (22 camera moves, look-alike pairs, lighting setups, color palettes, pacing & cut review) or acting_and_staging.md (performance plans, acting repairs & spatial blocking) when designing or fixing scenes and shots.',
  ].join('\n')
}

// ---------------------------------------------------------------- a chat turn
export async function runAcpChat(seriesId: string, userText: string, page: string, emit: (e: AG.ChatEvent) => void, skills: string[] = [], files: FileRef[] = []) {
  if (busy.has(seriesId)) throw new Error('กำลังตอบอยู่ — รอสักครู่หรือกดหยุด')
  busy.add(seriesId)
  const agentId = getSettings().chatAgent
  let reply = ''
  try {
    AG.saveTurn(seriesId, 'user', withSkills(skills, userText, files))
    let r = running.get(seriesId)
    if (r && r.agentId !== agentId) {
      stopAgent(seriesId)
      r = undefined
    }
    if (!r) {
      emit({ type: 'tool', name: `เปิด ${commandFor(agentId).label}…` })
      r = await start(seriesId, agentId)
    }
    const attached = AG.skillBlock(skills)
    // documents go in as text; images are named by path for the MCP view_image tool
    const fileParts: string[] = []
    for (const f of files) {
      const abs = ATT.check(seriesId, f.path)
      if (ATT.isImage(f.path)) {
        fileParts.push(`Attached image "${f.name}": look at it with the series-studio view_image tool, path "${f.path}".`)
      } else if (ATT.isAudio(f.path)) {
        const meta = await ATT.audioMeta(abs)
        fileParts.push(
          `Attached audio "${f.name}": path "${f.path}", duration ${meta.duration != null ? `${meta.duration}s` : 'unknown'}, codec ${meta.codec ?? 'unknown'}, size ${meta.size} bytes. Use propose_create_audio or propose_update_audio with attachFromChat="${f.path}" to save it into an audio asset.`,
        )
      } else {
        fileParts.push(`=== Attached file "${f.name}" ===\n${await ATT.documentText(abs)}\n=== end of "${f.name}" ===`)
      }
    }
    const text = `${r.primed ? '' : primer(seriesId) + '\n\n'}(ผู้ใช้กำลังดูหน้า: ${page || 'รายละเอียดเรื่อง'})\n\n${attached ? attached + '\n\n## The user\'s message\n' : ''}${userText}${fileParts.length ? '\n\n' + fileParts.join('\n\n') : ''}`
    r.primed = true
    const done = r.session.prompt(text)
    for (;;) {
      const m = await r.session.nextUpdate()
      if (m.kind === 'stop') break
      const u = m.update
      if (u.sessionUpdate === 'agent_message_chunk' && u.content.type === 'text') {
        reply += u.content.text
        emit({ type: 'text', delta: u.content.text })
      } else if (u.sessionUpdate === 'tool_call') emit({ type: 'tool', name: u.title })
      else if (u.sessionUpdate === 'config_option_update') {
        const c = configFrom((u as { configOptions?: ConfigOption[] }).configOptions, null)
        r.config = { model: c.model ?? r.config.model, thought: c.thought }
        known.set(r.agentId, r.config)
      }
    }
    const res = await done
    if (res.stopReason === 'cancelled') throw new Error('หยุดแล้ว')
    if (res.stopReason === 'refusal') throw new Error(`${r.label} ปฏิเสธคำขอนี้`)
    emit({ type: 'done' })
  } catch (e) {
    const r = running.get(seriesId)
    const tail = r?.stderr.length ? ` — ${r.stderr.slice(-2).join(' | ')}` : ''
    emit({ type: 'error', message: `${(e as Error).message}${tail}` })
    if (r && !r.child.exitCode) {
      /* keep the agent for the next turn unless it died */
    } else stopAgent(seriesId)
  } finally {
    if (reply.trim()) AG.saveTurn(seriesId, 'assistant', reply)
    busy.delete(seriesId)
  }
}

export async function cancelAcp(seriesId: string) {
  const r = running.get(seriesId)
  if (!r) return
  await r.conn.agent.notify(acp.methods.agent.session.cancel, { sessionId: r.session.sessionId }).catch(() => undefined)
}
