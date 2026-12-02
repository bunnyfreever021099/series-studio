import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Dialog, Flash, FormControl, IconButton, Label, Spinner, Text, Textarea } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, ImageIcon, SparklesFillIcon, VideoIcon, XIcon } from '@primer/octicons-react'
import { BatchBudgetNote } from './Budget.tsx'
import { api6, notifyDataChanged, type BatchRow, type QueueItem, type QueueKind } from '../api.ts'

const usd = (n: number | null | undefined, d = 3) => (n == null ? '—' : `$${n.toFixed(d)}`)
const KIND_TH: Record<QueueKind, string> = { prompt: 'เขียน prompt', storyboard: 'storyboard', video: 'วิดีโอ' }
/** inside a Thai sentence: the English word needs spaces around it */
const KIND_IN: Record<'storyboard' | 'video', string> = { storyboard: ' storyboard ', video: 'วิดีโอ' }
const STATUS_TH: Record<QueueItem['status'], string> = {
  queued: 'รอคิว', running: 'กำลังสร้าง', done: 'เสร็จ', failed: 'ไม่สำเร็จ', skipped: 'ข้าม', cancelled: 'ยกเลิก',
}

/**
 * Batch buttons + the episode's generation queue. Items run one at a time per kind on the server; this panel only
 * shows them and reloads the episode when one finishes.
 */
export function BatchQueue({ episodeId, onChanged }: { episodeId: string; onChanged: () => void }) {
  const [items, setItems] = useState<QueueItem[]>([])
  const [dialog, setDialog] = useState<QueueKind | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const done = useRef<Set<string>>(new Set())
  const first = useRef(true)

  const load = async () => {
    const list = await api6.queue(episodeId)
    // a newly finished item changes the scene: reload the board
    const fin = list.filter((i) => i.status === 'done').map((i) => i.id)
    const fresh = fin.some((id) => !done.current.has(id))
    done.current = new Set(fin)
    if (fresh && !first.current) {
      onChanged()
      notifyDataChanged()
    }
    first.current = false
    setItems(list)
    return list
  }
  const active = items.some((i) => i.status === 'queued' || i.status === 'running')
  useEffect(() => {
    first.current = true
    void load().catch((e: Error) => setErr(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [episodeId])
  useEffect(() => {
    // fast while something runs; slow otherwise, so a queue started elsewhere (another tab) still shows up
    const t = setInterval(() => void load().catch(() => undefined), active ? 3000 : 15000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, episodeId])

  const run = async (f: () => Promise<QueueItem[]>) => {
    setErr(null)
    try {
      setItems(await f())
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const counts = (k: QueueKind) => {
    const of = items.filter((i) => i.kind === k)
    return { waiting: of.filter((i) => i.status === 'queued').length, running: of.find((i) => i.status === 'running') }
  }

  return (
    <section className="box batch">
      <div className="box-header row-between wrap">
        <span>ทำทีละหลายซีน</span>
        <div className="row-gap wrap">
          <Button size="small" variant="primary" leadingVisual={SparklesFillIcon} onClick={() => setDialog('prompt')}>ให้ AI เขียน prompt หลายซีน</Button>
          <Button size="small" leadingVisual={ImageIcon} onClick={() => setDialog('storyboard')}>สร้าง storyboard หลายซีน</Button>
          <Button size="small" leadingVisual={VideoIcon} onClick={() => setDialog('video')}>สร้างวิดีโอหลายซีน</Button>
        </div>
      </div>
      <div className="box-body">
        {err && <Flash variant="danger">{err}</Flash>}
        {items.length === 0 ? (
          <Text as="p" size="small" className="muted">
            สั่งให้ AI เขียน prompt (storyboard + วิดีโอ + Mood/การแสดง), สร้าง storyboard หรือสร้างวิดีโอทีละหลายซีนแบบต่อคิวอัตโนมัติ — ทำงานทีละซีนต่อเนื่องแม้สลับหน้า · งานภาพ/วิดีโอจะตรวจ prompt และราคาก่อนเริ่มทุกซีน
          </Text>
        ) : (
          <>
            <div className="row-between wrap queue-head">
              <Text size="small" className="muted">
                {(['prompt', 'storyboard', 'video'] as QueueKind[])
                  .map((k) => {
                    const c = counts(k)
                    const activeTxt = c.running
                      ? `${k === 'prompt' ? 'กำลังเขียนซีน' : 'กำลังสร้างซีน'} "${c.running.sceneTitle}"`
                      : 'ว่าง'
                    return c.running || c.waiting ? `${KIND_TH[k]}: ${activeTxt} · รออีก ${c.waiting}` : null
                  })
                  .filter(Boolean)
                  .join(' │ ') || 'คิวว่าง'}
              </Text>
              <div className="row-gap">
                {items.some((i) => i.status === 'queued') && (
                  <Button size="small" variant="danger" onClick={() => void run(() => api6.cancel(episodeId, {}))}>หยุดคิว (ยกเลิกที่รออยู่)</Button>
                )}
                {items.some((i) => !['queued', 'running'].includes(i.status)) && (
                  <Button size="small" variant="invisible" onClick={() => void run(() => api6.clear(episodeId))}>ล้างรายการที่จบแล้ว</Button>
                )}
              </div>
            </div>
            <ol className="queue-list">
              {items.map((i) => (
                <li key={i.id} className={`queue-item ${i.status}`}>
                  {i.kind === 'prompt' ? <SparklesFillIcon size={14} /> : i.kind === 'video' ? <VideoIcon size={14} /> : <ImageIcon size={14} />}
                  <Link to={`scenes/${i.sceneId}#sc-${i.kind === 'storyboard' ? 'storyboard' : 'video'}`} className="queue-title">{i.sceneTitle}</Link>
                  <Label size="small" variant={i.status === 'done' ? 'success' : i.status === 'running' ? 'accent' : i.status === 'failed' || i.status === 'skipped' ? 'attention' : 'secondary'}>
                    {i.status === 'running' && <Spinner size="small" />} {i.status === 'running' && i.kind === 'prompt' ? 'กำลังเขียน' : STATUS_TH[i.status]}
                  </Label>
                  {i.usd != null && i.kind === 'video' && <span className="muted small">{usd(i.usd)}</span>}
                  {i.error && <span className="queue-error small" title={i.error}>{i.error}</span>}
                  {i.status === 'queued' && (
                    <IconButton size="small" variant="invisible" icon={XIcon} aria-label={`ยกเลิก ${i.sceneTitle}`} onClick={() => void run(() => api6.cancel(episodeId, { id: i.id }))} />
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>
      {dialog === 'prompt' && (
        <BatchPromptDialog
          episodeId={episodeId}
          onClose={() => setDialog(null)}
          onQueued={(list) => {
            setItems(list)
            setDialog(null)
          }}
        />
      )}
      {(dialog === 'storyboard' || dialog === 'video') && (
        <BatchDialog
          episodeId={episodeId}
          kind={dialog}
          onClose={() => setDialog(null)}
          onQueued={(list) => {
            setItems(list)
            setDialog(null)
          }}
        />
      )}
    </section>
  )
}

/** Pick scenes and ask AI to draft storyboard + video prompts (+ optional mood/acting) one scene at a time. */
function BatchPromptDialog({ episodeId, onClose, onQueued }: { episodeId: string; onClose: () => void; onQueued: (q: QueueItem[]) => void }) {
  const [rows, setRows] = useState<BatchRow[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'follow' | 'fresh'>('follow')
  const [applyMood, setApplyMood] = useState(true)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api6
      .planBatch(episodeId, 'prompt')
      .then((r) => {
        setRows(r.rows)
        setPicked(new Set(r.rows.filter((x) => !x.has && !x.queued).map((x) => x.sceneId)))
      })
      .catch((e: Error) => setErr(e.message))
  }, [episodeId])

  const selectable = (rows ?? []).filter((r) => !r.queued)
  const chosen = (rows ?? []).filter((r) => picked.has(r.sceneId) && !r.queued)
  const toggle = (id: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n })
  const aiModel = rows?.find((r) => r.model)?.model

  const start = async () => {
    setBusy(true)
    setErr(null)
    try {
      onQueued(await api6.startPromptBatch(episodeId, { sceneIds: chosen.map((r) => r.sceneId), mode, note: note.trim() || undefined, applyMood }))
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={<><SparklesFillIcon /> ให้ AI เขียน prompt หลายซีน</>}
      width="xlarge"
      onClose={() => !busy && onClose()}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose, disabled: busy },
        {
          content: chosen.length ? `ให้ AI เขียน ${chosen.length} ซีน` : 'ยังไม่ได้เลือกซีน',
          leadingVisual: SparklesFillIcon,
          buttonType: 'primary',
          disabled: !chosen.length || busy,
          onClick: start,
        },
      ]}
    >
      {!rows && !err && <Spinner />}
      {err && <Flash variant="danger">{err}</Flash>}
      {rows && (
        <div className="dialog-stack">
          <fieldset className="mode-pick">
            <legend>แนวทางการเขียน</legend>
            {([
              ['follow', 'ตามข้อมูลที่กรอก', 'คง Mood & Tone และการแสดงที่กรอกไว้ เติมให้เฉพาะช่องที่ยังว่าง แล้วเขียน prompt ตามนั้น'],
              ['fresh', 'แนะนำใหม่ทั้งหมด', 'ให้ AI ออกแบบ Mood & Tone, บรรยากาศ และการแสดงใหม่ให้สอดคล้องกับ prompt ที่เขียน'],
            ] as const).map(([m, title, desc]) => (
              <label key={m} className={`mode-card${mode === m ? ' on' : ''}`}>
                <input
                  type="radio"
                  name="batch-prompt-mode"
                  value={m}
                  checked={mode === m}
                  disabled={busy}
                  onChange={() => setMode(m)}
                />
                <span>
                  <b>{title}</b>
                  <span className="muted small">{desc}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="check-chip fit">
            <Checkbox checked={applyMood} disabled={busy} onChange={(e) => setApplyMood(e.target.checked)} />
            เติม Mood &amp; Tone และอารมณ์การแสดงลงซีนด้วย
          </label>

          <FormControl>
            <FormControl.Label>บอก AI เพิ่มสำหรับทุกซีน (ไม่บังคับ)</FormControl.Label>
            <Textarea
              block
              rows={2}
              value={note}
              disabled={busy}
              placeholder="เช่น เน้นจังหวะช้าๆ แสงเย็นอบอุ่น มุมกล้องใกล้ชิดต่อเนื่องระหว่างซีน"
              onChange={(e) => setNote(e.target.value)}
            />
          </FormControl>

          <div className="row-between wrap">
            <Text size="small" className="muted">เลือกแล้ว {chosen.length}/{selectable.length} ซีน</Text>
            <div className="row-gap wrap">
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.filter((r) => !r.has).map((r) => r.sceneId)))}>
                เลือกที่ยังขาด
              </Button>
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.map((r) => r.sceneId)))}>
                เลือกทุกซีน
              </Button>
              <Button size="small" variant="invisible" disabled={busy} onClick={() => setPicked(new Set())}>
                ล้าง
              </Button>
            </div>
          </div>

          {rows.length === 0 && <Text className="muted">ยังไม่มีซีนในตอนนี้</Text>}
          <ul className="batch-rows">
            {rows.map((r) => (
              <li key={r.sceneId} className={r.queued ? 'blocked' : ''}>
                <label className="batch-row">
                  <Checkbox checked={picked.has(r.sceneId)} disabled={r.queued || busy} onChange={(e) => toggle(r.sceneId, e.target.checked)} />
                  <span className="batch-title">
                    <b>{r.n}. {r.title || 'ไม่มีชื่อ'}</b>
                    {r.has && <Label size="small">มี prompt ครบแล้ว — ติ๊กเพื่อเขียนใหม่</Label>}
                    {r.queued && <Label size="small" variant="accent">อยู่ในคิวแล้ว</Label>}
                  </span>
                  <span className="muted small">ภาพอ้างอิง {r.refs}</span>
                </label>
                {r.prompt && (
                  <details className="batch-prompt">
                    <summary className="small muted">ดู prompt วิดีโอเดิม</summary>
                    <pre className="prompt-preview">{r.prompt}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {aiModel && (
            <Text as="p" size="small" className="muted">
              ใช้โมเดล AI: <span className="mono">{aiModel}</span> · ระบบเก็บประวัติ prompt เดิมไว้ทุกซีน ย้อนกลับได้จากปุ่ม "ประวัติ" ในหน้าซีน
            </Text>
          )}
        </div>
      )}
    </Dialog>
  )
}

/** Pick scenes and confirm the whole batch: each scene's prompt and price, and the total. */
function BatchDialog({ episodeId, kind, onClose, onQueued }: { episodeId: string; kind: 'storyboard' | 'video'; onClose: () => void; onQueued: (q: QueueItem[]) => void }) {
  const [rows, setRows] = useState<BatchRow[] | null>(null)
  const [quota, setQuota] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    api6
      .planBatch(episodeId, kind)
      .then((r) => {
        setRows(r.rows)
        setQuota(r.quota)
        setPicked(new Set(r.rows.filter((x) => !x.has && !x.queued && !x.problems.length).map((x) => x.sceneId)))
      })
      .catch((e: Error) => setErr(e.message))
  }, [episodeId, kind])

  const selectable = (rows ?? []).filter((r) => !r.queued && !r.problems.length)
  const chosen = (rows ?? []).filter((r) => picked.has(r.sceneId) && !r.queued && !r.problems.length)
  const mock = chosen.some((r) => r.mock)
  const total = chosen.reduce((s, r) => s + (r.usd ?? 0), 0)
  const unknown = chosen.some((r) => r.usd == null)
  const costLabel = mock ? '$0 (โหมดทดสอบ)' : kind === 'storyboard' && quota ? 'ใช้โควตา ChatGPT' : `${unknown ? 'อย่างน้อย ' : ''}≈ ${usd(total)}`
  const toggle = (id: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n })
  const start = async () => {
    setBusy(true)
    setErr(null)
    try {
      onQueued(await api6.startBatch(episodeId, kind, chosen.map((r) => ({ sceneId: r.sceneId, prompt: r.prompt, usd: r.usd }))))
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={<><SparklesFillIcon /> สร้าง{KIND_IN[kind]}หลายซีน</>}
      width="xlarge"
      onClose={() => !busy && onClose()}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose, disabled: busy },
        {
          content: chosen.length ? `ยืนยัน ${chosen.length} ซีน · ${costLabel}` : 'ยังไม่ได้เลือกซีน',
          leadingVisual: SparklesFillIcon,
          buttonType: mock ? 'primary' : 'danger',
          disabled: !chosen.length || busy,
          onClick: start,
        },
      ]}
    >
      {!rows && !err && <Spinner />}
      {err && <Flash variant="danger">{err}</Flash>}
      {rows && (
        <div className="dialog-stack">
          {mock ? (
            <Flash variant="success"><CheckCircleFillIcon /> โหมดทดสอบเปิดอยู่ — สร้างไฟล์ทดสอบ ไม่เสียเงิน</Flash>
          ) : (
            <Flash variant="warning">
              <AlertIcon />{' '}
              {kind === 'storyboard' && quota
                ? <>จะสร้าง storyboard ทีละภาพด้วยบัญชี ChatGPT ของคุณ (<b>ใช้โควตา</b>)</>
                : <>จะสร้างทีละ{kind === 'video' ? 'คลิป' : 'ภาพ'}และ<b>เสียเงินจริง</b> รวมประมาณ {usd(total)}</>}
              {' '}· ก่อนเริ่มแต่ละซีนจะตรวจซ้ำ ถ้า prompt หรือราคาเปลี่ยนจะข้าม · ยกเลิกซีนที่ยังรอได้ทุกเมื่อ
            </Flash>
          )}
          {!mock && !(kind === 'storyboard' && quota) && <BatchBudgetNote episodeId={episodeId} usd={total} />}
          <div className="row-between wrap">
            <Text size="small" className="muted">เลือกแล้ว {chosen.length}/{selectable.length} ซีนที่พร้อม</Text>
            <div className="row-gap wrap">
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.filter((r) => !r.has).map((r) => r.sceneId)))}>
                เลือกที่ยังขาด
              </Button>
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.map((r) => r.sceneId)))}>
                เลือกทั้งหมดที่พร้อม
              </Button>
              <Button size="small" variant="invisible" disabled={busy} onClick={() => setPicked(new Set())}>
                ล้าง
              </Button>
            </div>
          </div>
          {rows.length === 0 && <Text className="muted">ไม่มีซีนที่ใช้{KIND_IN[kind]}ในตอนนี้</Text>}
          <ul className="batch-rows">
            {rows.map((r) => {
              const blocked = r.problems.length > 0 || r.queued
              return (
                <li key={r.sceneId} className={blocked ? 'blocked' : ''}>
                  <label className="batch-row">
                    <Checkbox checked={picked.has(r.sceneId)} disabled={blocked} onChange={(e) => toggle(r.sceneId, e.target.checked)} />
                    <span className="batch-title">
                      <b>{r.n}. {r.title || 'ไม่มีชื่อ'}</b>
                      {r.has && <Label size="small">มี{KIND_IN[kind]}แล้ว — ติ๊กเพื่อสร้างใหม่</Label>}
                      {r.queued && <Label size="small" variant="accent">อยู่ในคิวแล้ว</Label>}
                    </span>
                    <span className="muted small">ภาพอ้างอิง {r.refs}</span>
                    <span className="batch-price">{r.mock ? '$0' : kind === 'storyboard' && quota ? 'โควตา' : usd(r.usd)}</span>
                  </label>
                  {r.problems.length > 0 && <div className="attention small batch-problem">{r.problems.join(' · ')}</div>}
                  {r.prompt && (
                    <details className="batch-prompt">
                      <summary className="small muted">ดู prompt ที่จะส่ง</summary>
                      <pre className="prompt-preview">{r.prompt}</pre>
                    </details>
                  )}
                </li>
              )
            })}
          </ul>
          {rows[0] && <Text as="p" size="small" className="muted">โมเดล <span className="mono">{rows.find((r) => r.model)?.model}</span> · ตั้งค่าโมเดลและความละเอียดได้ที่หน้าตั้งค่า</Text>}
        </div>
      )}
    </Dialog>
  )
}
