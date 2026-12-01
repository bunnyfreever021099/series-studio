import { useEffect, useMemo, useState } from 'react'
import { Button, Dialog, Flash, Label, SegmentedControl, Spinner, Text } from '@primer/react'
import { HistoryIcon, StarFillIcon } from '@primer/octicons-react'
import { api10, type PromptField, type PromptHistory, type PromptVersion } from '../api.ts'
import type { Scene } from '../../../shared/types.ts'

const SOURCE: Record<PromptVersion['source'], string> = {
  edit: 'แก้เอง',
  ai: 'AI เขียน',
  agent: 'AI ผู้ช่วย (อนุมัติ)',
  auto: 'เลข @img ปรับเอง',
  restore: 'ย้อนจากเวอร์ชันเก่า',
}
const when = (iso: string) => new Date(iso).toLocaleString('th-TH', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })

type Part = { t: string; op: 'same' | 'add' | 'del' }
/** Word-level diff (LCS over words and the spaces between them). Prompts are a few hundred words at most. */
export function diffWords(a: string, b: string): Part[] {
  const A = a.match(/\s+|[^\s]+/g) ?? []
  const B = b.match(/\s+|[^\s]+/g) ?? []
  const n = A.length
  const m = B.length
  const L = Array.from({ length: n + 1 }, () => new Uint32Array(m + 1))
  for (let i = n - 1; i >= 0; i--) for (let j = m - 1; j >= 0; j--) L[i][j] = A[i] === B[j] ? L[i + 1][j + 1] + 1 : Math.max(L[i + 1][j], L[i][j + 1])
  const out: Part[] = []
  const push = (t: string, op: Part['op']) => {
    const last = out[out.length - 1]
    if (last && last.op === op) last.t += t
    else out.push({ t, op })
  }
  let i = 0
  let j = 0
  while (i < n && j < m) {
    if (A[i] === B[j]) { push(A[i], 'same'); i++; j++ }
    else if (L[i + 1][j] >= L[i][j + 1]) push(A[i++], 'del')
    else push(B[j++], 'add')
  }
  while (i < n) push(A[i++], 'del')
  while (j < m) push(B[j++], 'add')
  return out
}

/** "History (n)" button for a scene prompt box; opens the versions dialog. */
export function PromptHistoryButton({ sceneId, field, label, beforeOpen, onRestored }: {
  sceneId: string
  field: PromptField
  label: string
  /** e.g. flush the editor's pending autosave so the newest text is a version */
  beforeOpen?: () => Promise<unknown>
  onRestored: (s: Scene) => void
}) {
  const [open, setOpen] = useState(false)
  return (
    <>
      <Button size="small" variant="invisible" leadingVisual={HistoryIcon} onClick={async () => { await beforeOpen?.(); setOpen(true) }}>
        ประวัติ
      </Button>
      {open && <PromptHistoryDialog sceneId={sceneId} field={field} label={label} onRestored={onRestored} onClose={() => setOpen(false)} />}
    </>
  )
}

export function PromptHistoryDialog({ sceneId, field, label, onRestored, onClose }: {
  sceneId: string
  field: PromptField
  label: string
  onRestored: (s: Scene) => void
  onClose: () => void
}) {
  const [h, setH] = useState<PromptHistory | null>(null)
  const [sel, setSel] = useState<number | null>(null)
  const [mode, setMode] = useState<'diff' | 'full'>('diff')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const load = () =>
    api10.promptHistory(sceneId, field).then((r) => {
      setH(r)
      setSel((s) => s ?? r.versions[0]?.n ?? null)
    }).catch((e: Error) => setErr(e.message))
  useEffect(() => void load(), [sceneId, field]) // eslint-disable-line react-hooks/exhaustive-deps

  const v = h?.versions.find((x) => x.n === sel) ?? null
  const prev = h && v ? h.versions.find((x) => x.n < v.n) ?? null : null
  const parts = useMemo(() => (v && prev ? diffWords(prev.text, v.text) : null), [v, prev])
  const changes = parts ? parts.filter((p) => p.op !== 'same' && p.t.trim()).length : 0

  const restore = async () => {
    if (!v) return
    setBusy(true)
    setErr(null)
    try {
      onRestored(await api10.restorePrompt(sceneId, field, v.n))
      setSel(null)
      await load()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={<><HistoryIcon /> ประวัติ {label}</>}
      width="xlarge"
      className="prompt-history"
      onClose={onClose}
      footerButtons={[
        { content: 'ปิด', onClick: onClose },
        {
          content: v && v.n === h?.current ? 'เวอร์ชันนี้ใช้อยู่แล้ว' : `ใช้ v${v?.n ?? ''} เป็น prompt ตอนนี้`,
          buttonType: 'primary',
          disabled: !v || v.n === h?.current || busy,
          onClick: restore,
        },
      ]}
    >
      {!h && !err && <Spinner />}
      {err && <Flash variant="danger">{err}</Flash>}
      {h && !h.versions.length && <Text as="p" className="muted">ยังไม่มีประวัติ — จะเริ่มเก็บเมื่อมี prompt</Text>}
      {h && v && (
        <div className="ph-layout">
          <ol className="ph-list" aria-label="เวอร์ชันของ prompt (ใหม่สุดก่อน)">
            {h.versions.map((x) => (
              <li key={x.n}>
                <button type="button" className={`ph-item${x.n === sel ? ' on' : ''}`} aria-current={x.n === sel} onClick={() => setSel(x.n)}>
                  <span className="ph-item-head">
                    <b>v{x.n}</b>
                    {x.n === h.current && <Label size="small" variant="accent">ใช้อยู่</Label>}
                    <span className="muted small">{when(x.updatedAt)}</span>
                  </span>
                  <span className="muted small">
                    {x.source === 'restore' ? `ย้อนจาก v${h.versions.find((o) => o.n < x.n && o.text.trim() === x.text.trim())?.n ?? '?'}` : SOURCE[x.source]}
                  </span>
                  {x.made.length > 0 && (
                    <span className="ph-made">
                      {x.made.map((m) => (
                        <span key={m.path} className={`ph-chip${m.inUse ? ' on' : ''}`} title={m.inUse ? `${m.name} (ที่ใช้อยู่)` : m.name}>
                          {m.inUse && <StarFillIcon size={10} />} {m.name}
                        </span>
                      ))}
                    </span>
                  )}
                </button>
              </li>
            ))}
          </ol>
          <div className="ph-view">
            <div className="row-between">
              <Text size="small" className="muted">
                {prev ? (mode === 'diff' ? `เทียบ v${v.n} กับ v${prev.n} · เปลี่ยน ${changes} จุด` : `ข้อความเต็มของ v${v.n}`) : `v${v.n} คือเวอร์ชันแรก`}
                {v.made.length ? ` · สร้าง${field === 'videoPrompt' ? 'วิดีโอ' : ' storyboard '}จากเวอร์ชันนี้: ${v.made.map((m) => m.name).join(', ')}` : ''}
              </Text>
              {prev && (
                <SegmentedControl aria-label="มุมมอง" size="small" onChange={(i) => setMode(i === 0 ? 'diff' : 'full')}>
                  <SegmentedControl.Button selected={mode === 'diff'}>ที่เปลี่ยน</SegmentedControl.Button>
                  <SegmentedControl.Button selected={mode === 'full'}>ข้อความเต็ม</SegmentedControl.Button>
                </SegmentedControl>
              )}
            </div>
            <pre className="ph-text">
              {parts && mode === 'diff'
                ? parts.map((p, i) => (p.op === 'same' ? <span key={i}>{p.t}</span> : p.op === 'add' ? <ins key={i}>{p.t}</ins> : <del key={i}>{p.t}</del>))
                : v.text}
            </pre>
            {parts && mode === 'diff' && <Text as="p" size="small" className="muted">สีเขียว = เพิ่มในเวอร์ชันนี้ · ขีดฆ่าสีแดง = ลบออกจากเวอร์ชันก่อน</Text>}
          </div>
        </div>
      )}
    </Dialog>
  )
}
