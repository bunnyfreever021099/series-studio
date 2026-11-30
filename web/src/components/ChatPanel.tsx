import { Fragment, useEffect, useRef, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button, Flash, IconButton, Label, Spinner, Text, Textarea } from '@primer/react'
import { CheckIcon, XIcon, PaperAirplaneIcon, SquareFillIcon, TrashIcon, ToolsIcon } from '@primer/octicons-react'
import { api2, api5, notifyDataChanged, proposalSourceLabel, type ChatItem, type PermissionAsk, type Proposal } from '../api.ts'
import { ASSET_META, SERIES_FIELDS, EPISODE_FIELDS } from '../../../shared/fields.ts'

const FIELD_LABEL: Record<string, string> = Object.fromEntries(
  [...SERIES_FIELDS, ...EPISODE_FIELDS, ...Object.values(ASSET_META).flatMap((m) => m.fields)].flatMap((g) => g.fields.map((f) => [f.key, f.label])),
)
Object.assign(FIELD_LABEL, {
  name: 'ชื่อ', title: 'ชื่อ', description: 'รายละเอียด', dialogue: 'บทพูด', duration: 'ความยาว (วิ)', characterIds: 'ตัวละคร',
  locationId: 'สถานที่', landmarks: 'Landmark', propIds: 'พร็อพ', synopsis: 'เรื่องย่อ',
  storyboardPrompt: 'Prompt storyboard', videoPrompt: 'Prompt วิดีโอ', sheetPrompt: 'Prompt ภาพหลัก',
})

/** Tiny safe markdown: **bold**, `code`, bullet lines, line breaks. */
function Md({ text }: { text: string }) {
  const lines = text.split('\n')
  return (
    <div className="md">
      {lines.map((l, i) => {
        const bullet = /^\s*[-*•]\s+/.test(l)
        const body = l.replace(/^\s*[-*•]\s+/, '')
        const parts = body.split(/(\*\*[^*]+\*\*|`[^`]+`)/g).map((p, j) =>
          p.startsWith('**') && p.endsWith('**') ? <b key={j}>{p.slice(2, -2)}</b> : p.startsWith('`') && p.endsWith('`') ? <code key={j}>{p.slice(1, -1)}</code> : <Fragment key={j}>{p}</Fragment>,
        )
        return bullet ? <div key={i} className="md-li">• {parts}</div> : l.trim() ? <div key={i}>{parts}</div> : <div key={i} className="md-gap" />
      })}
    </div>
  )
}

const show = (v: unknown, names: Record<string, string>) => {
  if (v == null || v === '') return '—'
  if (Array.isArray(v)) return v.map((x) => names[String(x)] ?? String(x)).join(', ') || '—'
  return names[String(v)] ?? String(v)
}

function ProposalCard({ p, names, onDecided }: { p: Proposal; names: Record<string, string>; onDecided: (p: Proposal) => void }) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const a = p.args
  const changes: [string, unknown][] = [
    ...(a.name !== undefined ? [['name', a.name] as [string, unknown]] : []),
    ...(a.title !== undefined ? [['title', a.title] as [string, unknown]] : []),
    ...Object.entries((a.fields as Record<string, unknown>) ?? {}),
    ...Object.entries(a).filter(([k]) => !['kind', 'id', 'episodeId', 'name', 'title', 'fields'].includes(k) && a[k] !== undefined),
  ]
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
        {p.status === 'approved' && <Label variant="success">บันทึกแล้ว</Label>}
        {p.status === 'rejected' && <Label>ไม่เอา</Label>}
        {p.status === 'failed' && <Label variant="danger">ไม่สำเร็จ</Label>}
      </div>
      <table className="proposal-table">
        <tbody>
          {changes.map(([k, v]) => (
            <tr key={k}>
              <th>{FIELD_LABEL[k] ?? k}</th>
              <td>
                {p.before && k in p.before && <div className="before">{show(p.before[k], names)}</div>}
                <div className="after">{show(v, names)}</div>
              </td>
            </tr>
          ))}
        </tbody>
      </table>
      {err && <Flash variant="danger">{err}</Flash>}
      {p.status === 'pending' && (
        <div className="row-gap">
          <Button size="small" variant="primary" leadingVisual={CheckIcon} disabled={busy} onClick={() => void decide(true)}>อนุมัติ</Button>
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
  const [agentName, setAgentName] = useState<string | null>(null)
  useEffect(() => {
    void api5.permissions(seriesId).then(setAsks).catch(() => undefined)
    void Promise.all([api2.settings(), api5.agents()])
      .then(([st, ag]) => {
        const id = st.settings.chatAgent
        setAgentName(id === 'builtin' ? null : id === 'custom' ? st.settings.chatAgentCommand.split(/\s+/)[0] : (ag.find((a) => a.id === id)?.label ?? id))
      })
      .catch(() => undefined)
  }, [seriesId])
  useEffect(
    () =>
      api5.listen(seriesId, (e) => {
        if (e.type === 'permission') return setAsks((cur) => [...cur.filter((a) => a.id !== e.ask.id), e.ask])
        if (e.type === 'permission_done') return setAsks((cur) => cur.filter((a) => a.id !== e.id))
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
    const m = pathname.match(/\/series\/[^/]+\/([^/]+)(?:\/([^/]+))?/)
    if (!m) return 'รายละเอียดเรื่อง'
    const id = m[2]
    const label: Record<string, string> = { details: 'รายละเอียดเรื่อง', characters: 'ตัวละคร', locations: 'สถานที่', props: 'พร็อพ', episodes: 'ตอน' }
    return `${label[m[1]] ?? m[1]}${id ? ` id=${id}${names[id] ? ` (${names[id]})` : ''}` : ''}`
  })()

  const send = async () => {
    const t = text.trim()
    if (!t || busy) return
    setText('')
    setError(null)
    setBusy(true)
    setItems((cur) => [...(cur ?? []), { type: 'user', text: t }, { type: 'assistant', text: '' }])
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
    })
    setTool(null)
    setBusy(false)
    setItems((cur) => (cur ?? []).filter((x) => x.type !== 'assistant' || x.text.trim()))
  }

  const pending = (items ?? []).filter((x): x is { type: 'proposal'; proposal: Proposal } => x.type === 'proposal' && x.proposal.status === 'pending')
  const update = (np: Proposal) => setItems((cur) => (cur ?? []).map((x) => (x.type === 'proposal' && x.proposal.id === np.id ? { ...x, proposal: np } : x)))

  return (
    <div className="chat">
      <div className="chat-log" role="log" aria-live="polite" aria-busy={busy} aria-label="บทสนทนากับ AI ผู้ช่วย">
        {!items && <Spinner size="small" />}
        {agentName && <Text as="p" size="small" className="muted agent-line">ตอบโดย {agentName} (ผ่าน ACP) · เปลี่ยนได้ที่ <Link to="/settings#chat">ตั้งค่า</Link></Text>}
        {items?.length === 0 && (
          <div className="chat-empty">
            <Text as="p" className="muted">
              ถามหรือสั่งได้เลย เช่น "คิดชื่อตอนที่ 2 ให้ 5 ชื่อ", "เพิ่มตัวละครคู่แข่งของนางเอก", "แตกตอน 1 เป็น 4 ซีน"
            </Text>
            <Text as="p" size="small" className="muted">
              ทุกอย่างที่ AI จะบันทึกขึ้นเป็นการ์ดให้กดอนุมัติก่อน · AI สร้างภาพ/วิดีโอเองไม่ได้ · ต้องเข้าสู่ระบบ ChatGPT ที่ <Link to="/settings#chat">ตั้งค่า</Link>
            </Text>
          </div>
        )}
        {items?.map((it, i) =>
          it.type === 'proposal' ? (
            <ProposalCard key={it.proposal.id} p={it.proposal} names={names} onDecided={update} />
          ) : it.type === 'user' ? (
            <div key={i} className="msg user">{it.text}</div>
          ) : (
            <div key={i} className="msg assistant">{it.text ? <Md text={it.text} /> : busy && i === items.length - 1 ? <Spinner size="small" /> : null}</div>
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
            <ToolsIcon size={12} /> {tool === 'get_overview' ? 'กำลังอ่านข้อมูลเรื่อง…' : 'กำลังเตรียมข้อเสนอ…'}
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
      <div className="chat-input">
        <Textarea
          block
          rows={3}
          resize="none"
          aria-label="ข้อความถึง AI ผู้ช่วย"
          value={text}
          placeholder="พิมพ์ข้อความ · Enter ส่ง · Shift+Enter ขึ้นบรรทัด"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) {
              e.preventDefault()
              void send()
            }
          }}
        />
        <div className="row-between">
          <IconButton
            size="small"
            variant="invisible"
            icon={TrashIcon}
            aria-label="ล้างแชต"
            disabled={busy || !items?.length}
            onClick={async () => {
              if (!confirm('ล้างประวัติแชตของเรื่องนี้? (การ์ดที่อนุมัติแล้วไม่ถูกย้อนกลับ)')) return
              await api5.clear(seriesId)
              setItems([])
            }}
          />
          {busy ? (
            <Button size="small" leadingVisual={SquareFillIcon} onClick={() => void api5.stop(seriesId)}>หยุด</Button>
          ) : (
            <Button size="small" variant="primary" leadingVisual={PaperAirplaneIcon} disabled={!text.trim()} onClick={() => void send()}>ส่ง</Button>
          )}
        </div>
      </div>
    </div>
  )
}
