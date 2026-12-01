import { useEffect, useState } from 'react'
import { ActionList, ActionMenu, Spinner, Text } from '@primer/react'
import { CpuIcon, LightBulbIcon, SyncIcon } from '@primer/octicons-react'
import { api11, type ChatModels } from '../api.ts'

/**
 * Model picker in the chat box. Built-in assistant: the ChatGPT model (same setting as the Settings page).
 * ACP agent: the agent's own model list (read when its session opens; the choice is kept per agent and applied
 * every time the agent starts). `refreshKey` reloads it, e.g. after each reply (the agent may have just started).
 */
export function ChatModelPicker({ seriesId, disabled, refreshKey, onError }: {
  seriesId: string
  disabled?: boolean
  refreshKey?: unknown
  onError: (msg: string) => void
}) {
  const [m, setM] = useState<ChatModels | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    void api11.chatModels(seriesId).then(setM).catch(() => setM(null))
  }, [seriesId, refreshKey])

  const run = async (f: () => Promise<ChatModels>) => {
    setBusy(true)
    try {
      setM(await f())
    } catch (e) {
      onError((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!m) return null
  const thought = m.thought
  const curThought = thought?.options.find((o) => o.id === thought.current)
  const thoughtName = (o: { id: string; name: string }) => LEVEL_TH[o.id.toLowerCase()] ?? o.name
  const cur = m.options.find((o) => o.id === m.current)
  const label = busy ? 'กำลังเปลี่ยน…' : cur?.name ?? m.current ?? (m.known ? (m.offers ? 'เลือกโมเดล' : 'โมเดลของ agent') : 'โมเดล')

  return (
    <>
    {thought && (
      <ActionMenu>
        <ActionMenu.Button
          size="small"
          variant="invisible"
          leadingVisual={LightBulbIcon}
          disabled={disabled || busy}
          aria-label={`ระดับการคิด: ${curThought ? thoughtName(curThought) : thought.current} — กดเพื่อเปลี่ยน`}
          className="chat-model-btn"
        >
          {LEVEL_SHORT[thought.current.toLowerCase()] ?? (curThought ? curThought.name : thought.current)}
        </ActionMenu.Button>
        <ActionMenu.Overlay width="small" align="end">
          <ActionList selectionVariant="single" aria-label="ระดับการคิด">
            <ActionList.GroupHeading>ระดับการคิด</ActionList.GroupHeading>
            {thought.options.map((o) => (
              <ActionList.Item key={o.id} selected={o.id === thought.current} onSelect={() => o.id !== thought.current && void run(() => api11.setChatThought(seriesId, o.id))}>
                {thoughtName(o)}
                {o.description && <ActionList.Description variant="block">{o.description}</ActionList.Description>}
              </ActionList.Item>
            ))}
          </ActionList>
          <Text as="p" size="small" className="muted chat-model-note">คิดมากขึ้น = ตอบช้าลงและใช้โควตามากขึ้น แต่วางแผนและเขียน prompt ได้ละเอียดกว่า</Text>
        </ActionMenu.Overlay>
      </ActionMenu>
    )}
    <ActionMenu>
      <ActionMenu.Button
        size="small"
        variant="invisible"
        leadingVisual={busy ? () => <Spinner size="small" /> : CpuIcon}
        disabled={disabled || busy}
        aria-label={`โมเดลที่ใช้ตอบ: ${label} — กดเพื่อเปลี่ยน`}
        className="chat-model-btn"
      >
        {label}
      </ActionMenu.Button>
      <ActionMenu.Overlay width="medium" align="end">
        <ActionList selectionVariant={m.offers ? 'single' : undefined} aria-label={`โมเดลของ ${m.label}`}>
          <ActionList.GroupHeading>{m.agentId === 'builtin' ? 'โมเดล ChatGPT ของ AI ในแอป' : `โมเดลของ ${m.label}`}</ActionList.GroupHeading>
          {!m.known && (
            <ActionList.Item onSelect={() => void run(() => api11.startAgent(seriesId))}>
              <ActionList.LeadingVisual><SyncIcon /></ActionList.LeadingVisual>
              เปิด {m.label} เพื่อดูรายการโมเดล
              <ActionList.Description variant="block">ยังไม่รู้ว่ามีโมเดลอะไรบ้าง จนกว่าจะเปิด agent (ไม่ส่งข้อความ ไม่ใช้โควตา)</ActionList.Description>
            </ActionList.Item>
          )}
          {m.known && !m.offers && (
            <ActionList.Item disabled>{m.label} ไม่มีให้เลือกโมเดลผ่าน ACP — เปลี่ยนได้ที่ตัว agent เอง</ActionList.Item>
          )}
          {m.options.map((o) => (
            <ActionList.Item key={o.id} selected={o.id === m.current} onSelect={() => o.id !== m.current && void run(() => api11.setChatModel(seriesId, o.id))}>
              {o.name}
              {(o.description || o.name !== o.id) && <ActionList.Description variant="block">{o.description || o.id}</ActionList.Description>}
            </ActionList.Item>
          ))}
        </ActionList>
        <Text as="p" size="small" className="muted chat-model-note">
          {m.agentId === 'builtin' ? 'ใช้กับทุกเรื่อง (ค่าเดียวกับหน้าตั้งค่า)' : `จำไว้สำหรับ ${m.label} ทุกเรื่อง · ใช้ตั้งแต่ข้อความถัดไป`}
        </Text>
      </ActionMenu.Overlay>
    </ActionMenu>
    </>
  )
}

/** short button text (the menu shows the full name) */
const LEVEL_SHORT: Record<string, string> = { default: 'ปกติ', off: 'ไม่คิด', none: 'ไม่คิด', minimal: 'น้อยสุด', low: 'น้อย', medium: 'กลาง', high: 'มาก', xhigh: 'มาก+', max: 'สูงสุด' }
/** Thai names for the common level ids (pi levels and the ones ACP agents use); other ids keep the agent's name. */
const LEVEL_TH: Record<string, string> = {
  default: 'คิดตามค่าเริ่มต้น', off: 'ไม่คิด', none: 'ไม่คิด', minimal: 'คิดน้อยสุด', low: 'คิดน้อย', medium: 'คิดปานกลาง',
  high: 'คิดมาก', xhigh: 'คิดมากพิเศษ', max: 'คิดสูงสุด',
}
