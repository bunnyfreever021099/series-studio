import { useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button, Flash, IconButton, Label, Spinner, Text, Textarea } from '@primer/react'
import { CheckIcon, XIcon, PaperAirplaneIcon, SquareFillIcon, TrashIcon, ToolsIcon, SparklesFillIcon, PaperclipIcon, FileIcon } from '@primer/octicons-react'
import { api2, api5, notifyDataChanged, proposalSourceLabel, type ChatItem, type ChatFile, type KnowledgeFile, fileUrl, thumbProps, type Generation, type ImageTarget, type PermissionAsk, type Proposal } from '../api.ts'
import { GenerateImageDialog } from './generate.tsx'
import { splitSkills, withSkills } from '../../../shared/skills.ts'
import { ConfirmDelete } from './dialogs.tsx'
import { GenerateVideoDialog } from './video.tsx'
import { Markdown } from './Markdown.tsx'
import { ChatModelPicker } from './ChatModelPicker.tsx'
import { ASSET_META, SERIES_FIELDS, EPISODE_FIELDS } from '../../../shared/fields.ts'

const FIELD_LABEL: Record<string, string> = Object.fromEntries(
  [...SERIES_FIELDS, ...EPISODE_FIELDS, ...Object.values(ASSET_META).flatMap((m) => m.fields)].flatMap((g) => g.fields.map((f) => [f.key, f.label])),
)
Object.assign(FIELD_LABEL, {
  name: 'ชื่อ', title: 'ชื่อ', description: 'รายละเอียด', dialogue: 'บทพูด', duration: 'ความยาว (วิ)', characterIds: 'ตัวละคร',
  locationId: 'สถานที่', landmarks: 'Landmark', propIds: 'พร็อพ', audioIds: 'เสียง', attachFromChat: 'ไฟล์เสียงจากแชต', synopsis: 'เรื่องย่อ',
  storyboardPrompt: 'Prompt storyboard', videoPrompt: 'Prompt วิดีโอ', sheetPrompt: 'Prompt ภาพหลัก', outfits: 'ชุดในซีน',
  moodTags: 'Mood & Tone', moodNote: 'บรรยากาศ/แสง/เสียง', acting: 'การแสดงตัวละคร',
  model: 'โมเดล', estimate: 'ค่าใช้จ่าย', clip: 'คลิป', refs: 'ภาพอ้างอิง',
})

const show = (v: unknown, names: Record<string, string>, key?: string) => {
  if (v == null || v === '') return '—'
  if (Array.isArray(v)) return v.map((x) => names[String(x)] ?? String(x)).join(', ') || '—'
  // e.g. a scene's outfits: { characterId: outfitId | '' } or acting: { characterId: cue }
  if (typeof v === 'object') {
    const emptyText = key === 'acting' ? '(ล้างค่า)' : 'ชุดหลัก'
    return Object.entries(v as Record<string, unknown>).map(([k, x]) => `${names[k] ?? k}: ${x ? (names[String(x)] ?? String(x)) : emptyText}`).join(', ') || '—'
  }
  return names[String(v)] ?? String(v)
}

const WORKFLOW_SHORTCUTS: { label: string; skills: string[]; prompt: string }[] = [
  {
    label: 'วางแผนซีน + Mood/การแสดง',
    skills: ['pipeline_rules.md', 'acting_and_staging.md', 'camera_and_lighting.md'],
    prompt: 'ช่วยวางแผนซีนนี้ตาม Workflow 5 ขั้น: กำหนด Mood & Tone, อารมณ์/การแสดงของแต่ละตัวละคร (acting), แผนท่ากล้อง/แสง แล้วเสนอแก้เข้าซีนเป็นการ์ด',
  },
  {
    label: 'เช็กพร้อมก่อนเจนวิดีโอ',
    skills: ['pipeline_rules.md', 'camera_and_lighting.md'],
    prompt: 'ช่วยตรวจความพร้อมก่อนเจนวิดีโอ (ภาพหลัก/ชุด, Mood & Tone, storyboard, กฎท่ากล้อง 6 ส่วน, ตัวตรวจ prompt, งบของตอน และความละเอียด Draft) แล้วสรุปจุดที่ควรแก้',
  },
  {
    label: 'แก้ prompt จาก take ที่พัง',
    skills: ['acting_and_staging.md', 'camera_and_lighting.md'],
    prompt: 'ช่วยวิเคราะห์โน้ตและผลตรวจ take ล่าสุดของซีนนี้ แล้วเสนอแก้เฉพาะจุดที่พัง (การแสดง/กล้อง/แสง/continuity) ใน videoPrompt เป็นการ์ด โดยคงส่วนที่ดีไว้',
  },
  {
    label: 'วางแผนทั้งตอน + งบ',
    skills: ['pipeline_rules.md', 'story_craft.md'],
    prompt: 'ช่วยสรุปสถานะ Workflow ทั้งตอนนี้ อ่านงบของตอนด้วย get_episode_budget และแนะนำลำดับทำซีนโดยเริ่มจากซีนตัวอย่าง Look Test 1 ซีนก่อน',
  },
]

function ProposalCard({ p, names, onDecided }: { p: Proposal; names: Record<string, string>; onDecided: (p: Proposal) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const a = p.args
  const changes: [string, unknown][] = [
    ...(a.name !== undefined ? [['name', a.name] as [string, unknown]] : []),
    ...(a.title !== undefined ? [['title', a.title] as [string, unknown]] : []),
    ...Object.entries((a.fields as Record<string, unknown>) ?? {}),
    ...Object.entries(a).filter(([k]) => !['kind', 'id', 'episodeId', 'name', 'title', 'fields', 'targetKind', 'targetId'].includes(k) && a[k] !== undefined),
  ]
  // image / video generation: approved only by confirming in the app's cost dialog
  const gen = /^propose_generate_(image|video)$/.test(p.tool) ? (p.tool.endsWith('video') ? 'video' : 'image') : null
  const [dialog, setDialog] = useState(false)
  const approveWith = async (g: Generation) => {
    try {
      onDecided(await api5.decide(p.id, true, g.id))
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const decide = async (approve: boolean) => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api5.decide(p.id, approve)
      onDecided(r)
      if (r.status === 'approved') notifyDataChanged()
      if (r.status === 'failed') setErr(r.result)
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className={`proposal ${p.status}`}>
      <div className="proposal-head">
        <ToolsIcon size={14} />
        <b>{p.summary}</b>
        {proposalSourceLabel(p.source) && <Label variant="accent" title="เสนอผ่าน MCP จาก agent ภายนอก">จาก {proposalSourceLabel(p.source)}</Label>}
        {p.status === 'approved' && <Label variant="success">{gen ? 'เริ่มสร้างแล้ว' : 'บันทึกแล้ว'}</Label>}
        {p.status === 'rejected' && <Label>ไม่เอา</Label>}
        {p.status === 'failed' && <Label variant="danger">ไม่สำเร็จ</Label>}
      </div>
      <table className="proposal-table">
        <tbody>
          {changes.map(([k, v]) => (
            <tr key={k}>
              <th>{FIELD_LABEL[k] ?? k}</th>
              <td>
                {p.before && k in p.before && <div className="before">{show(p.before[k], names, k)}</div>}
                <div className="after">{show(v, names, k)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {err && <Flash variant="danger">{err}</Flash>}
      {gen && p.status === 'pending' && <Text as="p" size="small" className="muted">ยังไม่สร้างจนกว่าคุณจะกดยืนยันในหน้ารายละเอียด</Text>}
      {gen && p.status === 'approved' && <Text as="p" size="small" className="muted">ผลจะอยู่ในหน้าของรายการนั้น</Text>}
      {dialog && gen === 'image' && (
        <GenerateImageDialog
          kind={a.targetKind as ImageTarget}
          id={String(a.targetId)}
          onStarted={(g) => void approveWith(g)}
          onDone={() => notifyDataChanged()}
          onClose={() => setDialog(false)}
        />
      )}
      {dialog && gen === 'video' && (
        <GenerateVideoDialog sceneId={String(a.targetId)} onStarted={(g) => void approveWith(g)} onClose={() => setDialog(false)} />
      )}
      {p.status === 'pending' && (
        <div className="row-gap">
          {gen ? (
            <Button size="small" variant="primary" leadingVisual={SparklesFillIcon} disabled={busy} onClick={() => setDialog(true)}>
              ดูรายละเอียดและค่าใช้จ่าย
            </Button>
          ) : (
            <Button size="small" variant="primary" leadingVisual={CheckIcon} disabled={busy} onClick={() => void decide(true)}>อนุมัติ</Button>
          )}
          <Button size="small" leadingVisual={XIcon} disabled={busy} onClick={() => void decide(false)}>ไม่เอา</Button>
        </div>
      )}
    </div>
  )
}

export default function ChatPanel({ seriesId, names }: { seriesId: string; names: Record<string, string> }) {
  const [items, setItems] = useState<ChatItem[] | null>(null)
  const [text, setText] = useState('')
  const [busy, setBusy] = useState(false)
  const [tool, setTool] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)
  const bottom = useRef<HTMLDivElement>(null)
  const { pathname } = useLocation()

  useEffect(() => {
    setItems(null)
    api5.history(seriesId).then(setItems).catch(() => setItems([]))
  }, [seriesId])
  useEffect(() => {
    bottom.current?.scrollIntoView({ block: 'end' })
  }, [items, tool])
  // cards from outside agents (MCP) arrive live; decisions made elsewhere update the card
  // permission requests from an outside agent (ACP) — the user decides, nothing is answered automatically
  const [asks, setAsks] = useState<PermissionAsk[]>([])
  // who answers here: the built-in assistant (provider + model) or an outside agent through ACP
  const [who, setWho] = useState<{ name: string; detail: string } | null>(null)
  useEffect(() => {
    void api5.permissions(seriesId).then(setAsks).catch(() => undefined)
  }, [seriesId])
  useEffect(() => {
    void Promise.all([api2.settings(), api5.agents()])
      .then(([st, ag]) => {
        const s = st.settings
        const id = s.chatAgent
        if (id === 'builtin') {
          const prov = st.chatProviders.find((p) => p.id === s.chatProvider)?.label ?? s.chatProvider
          setWho({ name: 'AI ในแอป', detail: prov })
        } else {
          const name = id === 'custom' ? s.chatAgentCommand.split(/\s+/)[0] || 'agent ของคุณ' : (ag.find((a) => a.id === id)?.label ?? id)
          setWho({ name, detail: 'agent ภายนอก ผ่าน ACP' })
        }
      })
      .catch(() => undefined)
  }, [seriesId, pathname])
  const [clearing, setClearing] = useState(false)
  useEffect(
    () =>
      api5.listen(seriesId, (e) => {
        if (e.type === 'permission') return setAsks((cur) => [...cur.filter((a) => a.id !== e.ask.id), e.ask])
        if (e.type === 'permission_done') return setAsks((cur) => cur.filter((a) => a.id !== e.id))
        if (e.type === 'cleared') return setItems([])
        setItems((cur) => {
          const list = cur ?? []
          const has = list.some((x) => x.type === 'proposal' && x.proposal.id === e.proposal.id)
          if (has) return list.map((x) => (x.type === 'proposal' && x.proposal.id === e.proposal.id ? { ...x, proposal: e.proposal } : x))
          return e.type === 'proposal' ? [...list, { type: 'proposal', proposal: e.proposal }] : list
        })
      }),
    [seriesId],
  )

  const page = (() => {
    const m = pathname.match(/\/series\/[^/]+\/([^/]+)(?:\/([^/]+))?(?:\/scenes\/([^/]+))?/)
    if (!m) return 'รายละเอียดเรื่อง'
    const id = m[2]
    const scId = m[3]
    const label: Record<string, string> = { details: 'รายละเอียดเรื่อง', characters: 'ตัวละคร', locations: 'สถานที่', props: 'พร็อพ', episodes: 'ตอน' }
    return `${label[m[1]] ?? m[1]}${id ? ` id=${id}${names[id] ? ` (${names[id]})` : ''}` : ''}${scId ? ` · ซีน id=${scId}${names[scId] ? ` (${names[scId]})` : ''}` : ''}`
  })()

  // "/" in the chat box: pick a skill (knowledge file) to attach to this message
  const [kfiles, setKfiles] = useState<KnowledgeFile[]>([])
  const [skills, setSkills] = useState<string[]>([])
  const [slash, setSlash] = useState<{ start: number; end: number; query: string; active: number } | null>(null)
  const input = useRef<HTMLTextAreaElement>(null)
  useEffect(() => void api2.knowledge().then(setKfiles).catch(() => undefined), [])
  const cmd = (name: string) => name.replace(/\.md$/, '')
  const matches = slash
    ? kfiles.filter((f) => !skills.includes(f.name) && (cmd(f.name).toLowerCase().includes(slash.query.toLowerCase()) || f.title.toLowerCase().includes(slash.query.toLowerCase())))
    : []
  const detectSlash = (value: string, pos: number) => {
    const m = value.slice(0, pos).match(/(^|\s)\/([^\s/]*)$/)
    setSlash(m ? { start: pos - m[2].length - 1, end: pos, query: m[2], active: 0 } : null)
  }
  const pickSkill = (f: KnowledgeFile) => {
    if (!slash) return
    const next = (text.slice(0, slash.start) + text.slice(slash.end)).replace(/^\s+/, '')
    setText(next)
    setSkills((cur) => (cur.includes(f.name) ? cur : [...cur, f.name]))
    setSlash(null)
    requestAnimationFrame(() => input.current?.focus())
  }
  const applyShortcut = (w: (typeof WORKFLOW_SHORTCUTS)[number]) => {
    const valid = kfiles.length ? w.skills.filter((s) => kfiles.some((f) => f.name === s)) : w.skills
    setSkills((cur) => [...new Set([...cur, ...valid])])
    setText(w.prompt)
    setSlash(null)
    requestAnimationFrame(() => input.current?.focus())
  }

  // files for the next message: uploaded as soon as they are picked, dropped or pasted
  const [files, setFiles] = useState<ChatFile[]>([])
  const [uploading, setUploading] = useState(0)
  const [dropping, setDropping] = useState(false)
  const filePick = useRef<HTMLInputElement>(null)
  const addFiles = async (list: File[]) => {
    if (!list.length) return
    setError(null)
    setUploading((n) => n + list.length)
    try {
      const up = await api5.chatFiles(seriesId, list)
      setFiles((cur) => [...cur, ...up].slice(0, 8))
    } catch (e) {
      setError((e as Error).message)
    } finally {
      setUploading((n) => n - list.length)
    }
  }

  const send = async () => {
    const t = text.trim() || (files.length ? 'ดูไฟล์ที่แนบ' : '')
    if (!t || busy || uploading) return
    const sk = skills
    const fl = files
    setText('')
    setSkills([])
    setFiles([])
    setSlash(null)
    setError(null)
    setBusy(true)
    setItems((cur) => [...(cur ?? []), { type: 'user', text: withSkills(sk, t, fl) }, { type: 'assistant', text: '' }])
    const appendText = (delta: string) =>
      setItems((cur) => {
        const list = [...(cur ?? [])]
        const last = list[list.length - 1]
        if (last?.type === 'assistant') list[list.length - 1] = { ...last, text: last.text + delta }
        else list.push({ type: 'assistant', text: delta })
        return list
      })
    await api5.send(seriesId, t, page, (e) => {
      if (e.type === 'text') {
        setTool(null)
        appendText(e.delta)
      } else if (e.type === 'tool') setTool(e.name)
      else if (e.type === 'proposal') setItems((cur) => [...(cur ?? []), { type: 'proposal', proposal: e.proposal }, { type: 'assistant', text: '' }])
      else if (e.type === 'error') setError(e.message)
    }, sk, fl)
    setTool(null)
    setBusy(false)
    setItems((cur) => (cur ?? []).filter((x) => x.type !== 'assistant' || x.text.trim()))
  }

  const pending = (items ?? []).filter((x): x is { type: 'proposal'; proposal: Proposal } => x.type === 'proposal' && x.proposal.status === 'pending')
  const update = (np: Proposal) => setItems((cur) => (cur ?? []).map((x) => (x.type === 'proposal' && x.proposal.id === np.id ? { ...x, proposal: np } : x)))

  return (
    <div className="chat">
      {who && (
        <div className="agent-line">
          <Text size="small" className="muted">ตอบโดย</Text> <b>{who.name}</b> <Text size="small" className="muted">· {who.detail} ·</Text>{' '}
          <Link to="/settings#chat">เปลี่ยน</Link>
        </div>
      )}
      <div className="chat-log" role="log" aria-live="polite" aria-busy={busy} aria-label="บทสนทนากับ AI ผู้ช่วย">
        {!items && <Spinner size="small" />}
        {items?.length === 0 && (
          <div className="chat-empty">
            <Text as="p" className="muted">
              ถามหรือสั่งได้เลย เช่น "คิดชื่อตอนที่ 2 ให้ 5 ชื่อ", "เพิ่มตัวละครคู่แข่งของนางเอก", "แตกตอน 1 เป็น 4 ซีน"
            </Text>
            <Text as="p" size="small" className="muted">
              ทุกอย่างที่ AI จะบันทึกขึ้นเป็นการ์ดให้กดอนุมัติก่อน · ภาพและวิดีโอจะสร้างเมื่อคุณกดยืนยันในหน้ารายละเอียดค่าใช้จ่ายเท่านั้น · ใช้งานได้ทั้ง ChatGPT และ ACP agent ที่เลือกไว้ใน <Link to="/settings#chat">ตั้งค่า</Link>
            </Text>
          </div>
        )}
        {items?.map((it, i) =>
          it.type === 'proposal' ? (
            <ProposalCard key={it.proposal.id} p={it.proposal} names={names} onDecided={update} />
          ) : it.type === 'user' ? (
            <div key={i} className="msg user">
              {(() => {
                const m = splitSkills(it.text)
                return (
                  <>
                    {m.skills.length > 0 && (
                      <div className="skill-chips in-msg">
                        {m.skills.map((s) => <span key={s} className="skill-chip">/{cmd(s)}</span>)}
                      </div>
                    )}
                    {m.files.length > 0 && <FileStrip files={m.files} />}
                    {m.text}
                  </>
                )
              })()}
            </div>
          ) : (
            <div key={i} className="msg assistant">{it.text ? <Markdown text={it.text} /> : busy && i === items.length - 1 ? <Spinner size="small" /> : null}</div>
          ),
        )}
        {asks.map((a) => (
          <div key={a.id} className="permission" role="alertdialog" aria-label={`${a.agent} ขอสิทธิ์`}>
            <div className="proposal-head">
              <ToolsIcon size={14} />
              <b>{a.agent} ขอสิทธิ์</b>
            </div>
            <Text as="p" size="small">{a.title}</Text>
            <div className="row-gap wrap">
              {a.options.map((o) => (
                <Button
                  key={o.optionId}
                  size="small"
                  variant={o.kind.startsWith('allow') ? (o.kind === 'allow_once' ? 'primary' : 'default') : 'danger'}
                  onClick={() => void api5.answerPermission(a.id, o.optionId).then(() => setAsks((cur) => cur.filter((x) => x.id !== a.id)))}
                >
                  {o.name}
                </Button>
              ))}
            </div>
          </div>
        ))}
        {tool && (
          <Text size="small" className="muted tool-line">
            <ToolsIcon size={12} /> {
              tool === 'get_overview'
                ? 'กำลังอ่านข้อมูลเรื่อง…'
                : tool === 'get_episode_budget'
                  ? 'กำลังอ่านงบของตอน…'
                  : tool === 'get_prompt_guide'
                    ? 'กำลังอ่านกฎ prompt…'
                    : tool === 'read_knowledge'
                      ? 'กำลังอ่านคลังความรู้…'
                      : tool === 'view_item_image'
                        ? 'กำลังดูภาพ…'
                        : 'กำลังเตรียมข้อเสนอ…'
            }
          </Text>
        )}
        {error && <Flash variant="danger">{error}{/ChatGPT/.test(error) && <> — <Link to="/settings#chat">ตั้งค่า</Link></>}</Flash>}
        <div ref={bottom} />
      </div>
      {pending.length > 1 && (
        <div className="chat-bulk">
          <Text size="small">{pending.length} ข้อเสนอรออนุมัติ</Text>
          <Button
            size="small"
            onClick={async () => {
              for (const p of pending) update(await api5.decide(p.proposal.id, true))
              notifyDataChanged()
            }}
          >
            อนุมัติทั้งหมด
          </Button>
        </div>
      )}
      <div
        className={`chat-input${dropping ? ' dropping' : ''}`}
        onDragOver={(e) => {
          if (![...e.dataTransfer.types].includes('Files')) return
          e.preventDefault()
          setDropping(true)
        }}
        onDragLeave={() => setDropping(false)}
        onDrop={(e) => {
          if (!e.dataTransfer.files.length) return
          e.preventDefault()
          setDropping(false)
          void addFiles([...e.dataTransfer.files])
        }}
      >
        {(files.length > 0 || uploading > 0) && (
          <FileStrip
            files={files}
            uploading={uploading}
            onRemove={(p) => setFiles((cur) => cur.filter((f) => f.path !== p))}
          />
        )}
        {slash && (
          <ul className="slash-menu" role="listbox" id="slash-menu" aria-label="แนบ skill">
            {matches.length === 0 ? (
              <li className="muted small">ไม่พบ skill ที่ตรงกับ "/{slash.query}"</li>
            ) : (
              matches.map((f, i) => (
                <li
                  key={f.name}
                  id={`slash-${i}`}
                  role="option"
                  aria-selected={i === slash.active}
                  className={i === slash.active ? 'on' : ''}
                  onMouseDown={(e) => { e.preventDefault(); pickSkill(f) }}
                  onMouseEnter={() => setSlash({ ...slash, active: i })}
                >
                  <code>/{cmd(f.name)}</code>
                  <span>{f.title}</span>
                </li>
              ))
            )}
          </ul>
        )}
        {(items?.length ?? 0) > 0 ? (
          <details className="chat-workflows-fold">
            <summary>ทางลัด Workflow</summary>
            <div className="chat-workflows" aria-label="ทางลัด Workflow">
              {WORKFLOW_SHORTCUTS.map((w) => (
                <button key={w.label} type="button" className="chat-workflow-btn" disabled={busy} onClick={() => applyShortcut(w)}>
                  {w.label}
                </button>
              ))}
            </div>
          </details>
        ) : (
          <div className="chat-workflows" aria-label="ทางลัด Workflow">
            {WORKFLOW_SHORTCUTS.map((w) => (
              <button key={w.label} type="button" className="chat-workflow-btn" disabled={busy} onClick={() => applyShortcut(w)}>
                {w.label}
              </button>
            ))}
          </div>
        )}
        {skills.length > 0 && (
          <div className="skill-chips">
            {skills.map((s) => (
              <span key={s} className="skill-chip" title={kfiles.find((f) => f.name === s)?.title}>
                /{cmd(s)}
                <button type="button" aria-label={`เอา skill ${cmd(s)} ออก`} onClick={() => setSkills((cur) => cur.filter((x) => x !== s))}>
                  <XIcon size={12} />
                </button>
              </span>
            ))}
          </div>
        )}
        <Textarea
          ref={input}
          role="combobox"
          aria-expanded={!!slash}
          aria-controls="slash-menu"
          aria-autocomplete="list"
          aria-activedescendant={slash && matches.length ? `slash-${slash.active}` : undefined}
          block
          rows={3}
          resize="none"
          aria-label="ข้อความถึง AI ผู้ช่วย"
          value={text}
          placeholder="พิมพ์ข้อความ · / แนบ skill · ลากไฟล์หรือวางภาพได้ · Enter ส่ง"
          onChange={(e) => {
            setText(e.target.value)
            detectSlash(e.target.value, e.target.selectionStart ?? e.target.value.length)
          }}
          onClick={(e) => detectSlash(e.currentTarget.value, e.currentTarget.selectionStart ?? 0)}
          onPaste={(e) => {
            const pasted = [...e.clipboardData.files]
            if (!pasted.length) return
            e.preventDefault()
            void addFiles(pasted)
          }}
          onBlur={() => setSlash(null)}
          onKeyDown={(e) => {
            if (slash && !e.nativeEvent.isComposing) {
              if (e.key === 'Escape') {
                e.preventDefault()
                return setSlash(null)
              }
              if (matches.length && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) {
                e.preventDefault()
                const d = e.key === 'ArrowDown' ? 1 : -1
                return setSlash({ ...slash, active: (slash.active + d + matches.length) % matches.length })
              }
              if (matches.length && (e.key === 'Enter' || e.key === 'Tab')) {
                e.preventDefault()
                return pickSkill(matches[slash.active])
              }
            }
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="chat-actions">
          <IconButton
            size="small"
            variant="invisible"
            icon={TrashIcon}
            aria-label="ล้างแชต"
            disabled={busy || !items?.length}
            onClick={() => setClearing(true)}
          />
          <IconButton
            size="small"
            variant="invisible"
            icon={PaperclipIcon}
            aria-label="แนบภาพหรือไฟล์"
            disabled={busy || files.length >= 8}
            onClick={() => filePick.current?.click()}
          />
          <input
            ref={filePick}
            type="file"
            multiple
            hidden
            accept=".png,.jpg,.jpeg,.webp,.gif,.mp3,.wav,.m4a,.ogg,.flac,.aac,.txt,.md,.markdown,.csv,.tsv,.json,.srt,.vtt,.fountain,.html,.htm,.xml,.yaml,.yml,.pdf,.docx"
            onChange={(e) => {
              void addFiles([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
          <span className="spacer" />
          <ChatModelPicker seriesId={seriesId} disabled={busy} refreshKey={`${busy}${pathname}`} onError={setError} />
          {busy ? (
            <Button size="small" leadingVisual={SquareFillIcon} onClick={() => void api5.stop(seriesId)}>หยุด</Button>
          ) : (
            <Button size="small" variant="primary" leadingVisual={PaperAirplaneIcon} disabled={(!text.trim() && !files.length) || uploading > 0} onClick={() => void send()}>ส่ง</Button>
          )}
        </div>
      </div>
      {clearing && (
        <ConfirmDelete
          what="ประวัติแชตของเรื่องนี้"
          detail="ข้อความและการ์ดในแชตจะถูกลบ การ์ดที่ยังไม่ได้ตัดสินจะหายไปด้วย ส่วนที่อนุมัติแล้วยังอยู่ในข้อมูลตามเดิม"
          onClose={() => setClearing(false)}
          onConfirm={async () => {
            await api5.clear(seriesId)
            setItems([])
            setAsks([])
            setClearing(false)
          }}
        />
      )}
    </div>
  )
}

/** Attached files: image thumbnails, audio players, and document names (with remove buttons while composing). */
function FileStrip({ files, uploading = 0, onRemove }: { files: { path: string; name: string }[]; uploading?: number; onRemove?: (path: string) => void }) {
  const isImg = (p: string) => /\.(png|jpe?g|webp|gif)$/i.test(p)
  const isAud = (p: string) => /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(p)
  return (
    <div className="file-strip">
      {files.map((f) => (
        <span key={f.path} className={`file-chip${isImg(f.path) ? ' img' : isAud(f.path) ? ' aud' : ''}`} title={f.name}>
          {isAud(f.path) ? (
            <div className="file-audio-wrap">
              <a href={fileUrl(f.path)} target="_blank" rel="noreferrer">{f.name}</a>
              <audio controls preload="metadata" src={fileUrl(f.path)} className="chat-audio-player" />
            </div>
          ) : (
            <a href={fileUrl(f.path)} target="_blank" rel="noreferrer">
              {isImg(f.path) ? <img {...thumbProps(f.path, 160)} alt={f.name} /> : <><FileIcon size={14} /><span>{f.name}</span></>}
            </a>
          )}
          {onRemove && (
            <button type="button" aria-label={`เอา ${f.name} ออก`} onClick={() => onRemove(f.path)}>
              <XIcon size={12} />
            </button>
          )}
        </span>
      ))}
      {uploading > 0 && <span className="file-chip"><Spinner size="small" /><span>กำลังอัปโหลด…</span></span>}
    </div>
  )
}
