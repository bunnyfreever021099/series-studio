import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Dialog, Flash, FormControl, IconButton, Label, Spinner, Text, Textarea } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, ImageIcon, SparklesFillIcon, XIcon } from '@primer/octicons-react'
import { ASSET_META, type AssetKind } from '../../../shared/fields.ts'
import { api6, notifyDataChanged, type AssetBatchRow, type AssetQueueItem, type AssetQueueKind } from '../api.ts'

const usd = (n: number | null | undefined, d = 3) => (n == null ? '—' : `$${n.toFixed(d)}`)
const KIND_TH: Record<AssetQueueKind, string> = { prompt: 'เขียน prompt', sheet: 'สร้างภาพ sheet' }
const STATUS_TH: Record<AssetQueueItem['status'], string> = {
  queued: 'รอคิว',
  running: 'กำลังสร้าง',
  done: 'เสร็จ',
  failed: 'ไม่สำเร็จ',
  skipped: 'ข้าม',
  cancelled: 'ยกเลิก',
}

/**
 * Batch controls + queue for a series' characters / locations / props list page.
 * Runs sequentially on the server per kind (prompt vs sheet) so switching pages keeps the queue moving.
 */
export function AssetBatchQueue({
  seriesId,
  assetKind,
  onChanged,
}: {
  seriesId: string
  assetKind: AssetKind
  onChanged: () => void
}) {
  const meta = ASSET_META[assetKind]
  const [items, setItems] = useState<AssetQueueItem[]>([])
  const [dialog, setDialog] = useState<AssetQueueKind | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const done = useRef<Set<string>>(new Set())
  const first = useRef(true)

  const load = async () => {
    const list = await api6.assetQueue(seriesId, assetKind)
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
    done.current = new Set()
    void load().catch((e: Error) => setErr(e.message))
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seriesId, assetKind])
  useEffect(() => {
    const t = setInterval(() => void load().catch(() => undefined), active ? 3000 : 15000)
    return () => clearInterval(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, seriesId, assetKind])

  const run = async (f: () => Promise<AssetQueueItem[]>) => {
    setErr(null)
    try {
      setItems(await f())
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const counts = (k: AssetQueueKind) => {
    const of = items.filter((i) => i.kind === k)
    return { waiting: of.filter((i) => i.status === 'queued').length, running: of.find((i) => i.status === 'running') }
  }

  return (
    <section className="box batch">
      <div className="box-header row-between wrap">
        <span>ทำทีละหลาย{meta.single}</span>
        <div className="row-gap wrap">
          <Button size="small" leadingVisual={SparklesFillIcon} onClick={() => setDialog('prompt')}>
            ให้ AI เขียน prompt หลาย{meta.single}
          </Button>
          <Button size="small" variant="primary" leadingVisual={ImageIcon} onClick={() => setDialog('sheet')}>
            สร้างภาพ sheet หลาย{meta.single}
          </Button>
        </div>
      </div>
      <div className="box-body">
        {err && <Flash variant="danger">{err}</Flash>}
        {items.length === 0 ? (
          <Text as="p" size="small" className="muted">
            สั่งให้ AI เติมรายละเอียด + เขียน prompt หรือสร้างภาพ sheet หลาย{meta.single}ทีละรายการอัตโนมัติ ต่อคิวต่อเนื่องแม้สลับหน้า · งานสร้างภาพจะตรวจ prompt และยืนยันราคารวมครั้งเดียวก่อนเริ่ม
          </Text>
        ) : (
          <>
            <div className="row-between wrap queue-head">
              <Text size="small" className="muted">
                {(['prompt', 'sheet'] as AssetQueueKind[])
                  .map((k) => {
                    const c = counts(k)
                    const activeTxt = c.running
                      ? `${k === 'prompt' ? 'กำลังเขียน' : 'กำลังสร้าง'} "${c.running.assetName}"`
                      : 'ว่าง'
                    return c.running || c.waiting ? `${KIND_TH[k]}: ${activeTxt} · รออีก ${c.waiting}` : null
                  })
                  .filter(Boolean)
                  .join(' │ ') || 'คิวว่าง'}
              </Text>
              <div className="row-gap">
                {items.some((i) => i.status === 'queued') && (
                  <Button size="small" variant="danger" onClick={() => void run(() => api6.cancelAssetQueue(seriesId, assetKind, {}))}>
                    หยุดคิว (ยกเลิกที่รออยู่)
                  </Button>
                )}
                {items.some((i) => !['queued', 'running'].includes(i.status)) && (
                  <Button size="small" variant="invisible" onClick={() => void run(() => api6.clearAssetQueue(seriesId, assetKind))}>
                    ล้างรายการที่จบแล้ว
                  </Button>
                )}
              </div>
            </div>
            <ol className="queue-list">
              {items.map((i) => (
                <li key={i.id} className={`queue-item ${i.status}`}>
                  {i.kind === 'prompt' ? <SparklesFillIcon size={14} /> : <ImageIcon size={14} />}
                  <Link to={`${i.assetId}#visuals`} className="queue-title">{i.assetName}</Link>
                  <Label size="small" variant={i.status === 'done' ? 'success' : i.status === 'running' ? 'accent' : i.status === 'failed' || i.status === 'skipped' ? 'attention' : 'secondary'}>
                    {i.status === 'running' && <Spinner size="small" />} {i.status === 'running' && i.kind === 'prompt' ? 'กำลังเขียน' : STATUS_TH[i.status]}
                  </Label>
                  {i.error && <span className="queue-error small" title={i.error}>{i.error}</span>}
                  {i.status === 'queued' && (
                    <IconButton
                      size="small"
                      variant="invisible"
                      icon={XIcon}
                      aria-label={`ยกเลิก ${i.assetName}`}
                      onClick={() => void run(() => api6.cancelAssetQueue(seriesId, assetKind, { id: i.id }))}
                    />
                  )}
                </li>
              ))}
            </ol>
          </>
        )}
      </div>

      {dialog === 'prompt' && (
        <AssetPromptBatchDialog
          seriesId={seriesId}
          assetKind={assetKind}
          onClose={() => setDialog(null)}
          onQueued={(list) => {
            setItems(list)
            setDialog(null)
          }}
        />
      )}
      {dialog === 'sheet' && (
        <AssetSheetBatchDialog
          seriesId={seriesId}
          assetKind={assetKind}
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

function AssetPromptBatchDialog({
  seriesId,
  assetKind,
  onClose,
  onQueued,
}: {
  seriesId: string
  assetKind: AssetKind
  onClose: () => void
  onQueued: (q: AssetQueueItem[]) => void
}) {
  const meta = ASSET_META[assetKind]
  const [rows, setRows] = useState<AssetBatchRow[] | null>(null)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [mode, setMode] = useState<'follow' | 'fresh'>('follow')
  const [applyFields, setApplyFields] = useState(true)
  const [note, setNote] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api6
      .planAssetBatch(seriesId, assetKind, 'prompt')
      .then((r) => {
        setRows(r.rows)
        setPicked(new Set(r.rows.filter((x) => !x.has && !x.queued).map((x) => x.assetId)))
      })
      .catch((e: Error) => setErr(e.message))
  }, [seriesId, assetKind])

  const selectable = (rows ?? []).filter((r) => !r.queued)
  const chosen = (rows ?? []).filter((r) => picked.has(r.assetId) && !r.queued)
  const toggle = (id: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n })
  const aiModel = rows?.find((r) => r.model)?.model

  const start = async () => {
    setBusy(true)
    setErr(null)
    try {
      onQueued(await api6.startAssetPromptBatch(seriesId, assetKind, {
        assetIds: chosen.map((r) => r.assetId),
        mode,
        note: note.trim() || undefined,
        applyFields,
      }))
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={<><SparklesFillIcon /> ให้ AI เขียน prompt หลาย{meta.single}</>}
      width="xlarge"
      onClose={() => !busy && onClose()}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose, disabled: busy },
        {
          content: chosen.length ? `ให้ AI เขียน ${chosen.length} รายการ` : 'ยังไม่ได้เลือกรายการ',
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
              ['follow', 'ตามข้อมูลที่กรอก', 'คงรายละเอียดที่กรอกไว้ เติมให้เฉพาะช่องที่ยังว่าง แล้วเขียน prompt สำหรับสร้าง sheet'],
              ['fresh', 'แนะนำใหม่ทั้งหมด', 'ให้ AI ออกแบบรายละเอียดและ prompt ใหม่ทั้งหมด (ใช้ประวัติ/ภาพอ้างอิงเดิมประกอบได้)'],
            ] as const).map(([m, title, desc]) => (
              <label key={m} className={`mode-card${mode === m ? ' on' : ''}`}>
                <input type="radio" name="asset-batch-mode" value={m} checked={mode === m} disabled={busy} onChange={() => setMode(m)} />
                <span>
                  <b>{title}</b>
                  <span className="muted small">{desc}</span>
                </span>
              </label>
            ))}
          </fieldset>

          <label className="check-chip fit">
            <Checkbox checked={applyFields} disabled={busy} onChange={(e) => setApplyFields(e.target.checked)} />
            {assetKind === 'locations' ? 'เติมช่องรายละเอียดและ Landmark ที่ยังว่างด้วย' : 'เติมช่องรายละเอียดที่ยังว่างด้วย'}
          </label>

          <FormControl>
            <FormControl.Label>บอก AI เพิ่มสำหรับทุกรายการ (ไม่บังคับ)</FormControl.Label>
            <Textarea
              block
              rows={2}
              value={note}
              disabled={busy}
              placeholder={assetKind === 'characters'
                ? 'เช่น โทนชุดเรียบหรูร่วมสมัย สีเอิร์ธโทน เข้ากับเรื่อง'
                : assetKind === 'locations'
                  ? 'เช่น เน้นแสงธรรมชาติและจุด Landmark สำหรับฉากบทสนทนา'
                  : 'เช่น รายละเอียดพื้นผิวสมจริง เห็นรายละเอียดด้านหลังชัด'}
              onChange={(e) => setNote(e.target.value)}
            />
          </FormControl>

          <div className="row-between wrap">
            <Text size="small" className="muted">เลือกแล้ว {chosen.length}/{selectable.length} รายการ</Text>
            <div className="row-gap wrap">
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.filter((r) => !r.has).map((r) => r.assetId)))}>
                เลือกที่ยังขาด
              </Button>
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.map((r) => r.assetId)))}>
                เลือกทั้งหมด
              </Button>
              <Button size="small" variant="invisible" disabled={busy} onClick={() => setPicked(new Set())}>
                ล้าง
              </Button>
            </div>
          </div>

          {rows.length === 0 && <Text className="muted">ยังไม่มี{meta.single}ในเรื่องนี้</Text>}
          <ul className="batch-rows">
            {rows.map((r) => (
              <li key={r.assetId} className={r.queued ? 'blocked' : ''}>
                <label className="batch-row">
                  <Checkbox checked={picked.has(r.assetId)} disabled={r.queued || busy} onChange={(e) => toggle(r.assetId, e.target.checked)} />
                  <span className="batch-title">
                    <b>{r.n}. {r.name}</b>
                    {r.has && <Label size="small">มี prompt แล้ว — ติ๊กเพื่อเขียนใหม่</Label>}
                    {r.queued && <Label size="small" variant="accent">อยู่ในคิวแล้ว</Label>}
                  </span>
                  <span className="muted small">ภาพอ้างอิง {r.refs}</span>
                </label>
                {r.prompt && (
                  <details className="batch-prompt">
                    <summary className="small muted">ดู prompt เดิม</summary>
                    <pre className="prompt-preview">{r.prompt}</pre>
                  </details>
                )}
              </li>
            ))}
          </ul>
          {aiModel && <Text as="p" size="small" className="muted">ใช้โมเดล AI: <span className="mono">{aiModel}</span></Text>}
        </div>
      )}
    </Dialog>
  )
}

function AssetSheetBatchDialog({
  seriesId,
  assetKind,
  onClose,
  onQueued,
}: {
  seriesId: string
  assetKind: AssetKind
  onClose: () => void
  onQueued: (q: AssetQueueItem[]) => void
}) {
  const meta = ASSET_META[assetKind]
  const [rows, setRows] = useState<AssetBatchRow[] | null>(null)
  const [quota, setQuota] = useState(false)
  const [picked, setPicked] = useState<Set<string>>(new Set())
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    api6
      .planAssetBatch(seriesId, assetKind, 'sheet')
      .then((r) => {
        setRows(r.rows)
        setQuota(r.quota)
        setPicked(new Set(r.rows.filter((x) => !x.has && !x.queued && !x.problems.length).map((x) => x.assetId)))
      })
      .catch((e: Error) => setErr(e.message))
  }, [seriesId, assetKind])

  const selectable = (rows ?? []).filter((r) => !r.queued && !r.problems.length)
  const chosen = (rows ?? []).filter((r) => picked.has(r.assetId) && !r.queued && !r.problems.length)
  const mock = chosen.some((r) => r.mock)
  const total = chosen.reduce((s, r) => s + (r.usd ?? 0), 0)
  const unknown = chosen.some((r) => r.usd == null)
  const costLabel = mock ? '$0 (โหมดทดสอบ)' : quota ? 'ใช้โควตา ChatGPT' : `${unknown ? 'อย่างน้อย ' : ''}≈ ${usd(total)}`
  const toggle = (id: string, on: boolean) => setPicked((cur) => { const n = new Set(cur); if (on) n.add(id); else n.delete(id); return n })
  const imgModel = rows?.find((r) => r.model)?.model

  const start = async () => {
    setBusy(true)
    setErr(null)
    try {
      onQueued(await api6.startAssetSheetBatch(seriesId, assetKind, chosen.map((r) => ({ assetId: r.assetId, prompt: r.prompt, usd: r.usd }))))
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={<><ImageIcon /> สร้างภาพ sheet หลาย{meta.single}</>}
      width="xlarge"
      onClose={() => !busy && onClose()}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose, disabled: busy },
        {
          content: chosen.length ? `ยืนยัน ${chosen.length} รายการ · ${costLabel}` : 'ยังไม่ได้เลือกรายการ',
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
              {quota
                ? <>จะสร้างภาพ sheet ทีละภาพด้วยบัญชี ChatGPT ของคุณ (<b>ใช้โควตา</b>)</>
                : <>จะสร้างภาพ sheet ทีละภาพและ<b>เสียเงินจริง</b> {unknown ? 'ยังไม่ทราบราคาต่อภาพของโมเดลนี้ (ตั้งค่า → โมเดล)' : `รวมประมาณ ${usd(total)}`}</>}
              {' '}· ก่อนเริ่มแต่ละรายการจะตรวจซ้ำ ถ้า prompt เปลี่ยนจะข้าม · ยกเลิกรายการที่ยังรอได้ทุกเมื่อ
            </Flash>
          )}

          <div className="row-between wrap">
            <Text size="small" className="muted">เลือกแล้ว {chosen.length}/{selectable.length} รายการที่พร้อม</Text>
            <div className="row-gap wrap">
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.filter((r) => !r.has).map((r) => r.assetId)))}>
                เลือกที่ยังไม่มี sheet
              </Button>
              <Button size="small" disabled={busy} onClick={() => setPicked(new Set(selectable.map((r) => r.assetId)))}>
                เลือกทั้งหมดที่พร้อม
              </Button>
              <Button size="small" variant="invisible" disabled={busy} onClick={() => setPicked(new Set())}>
                ล้าง
              </Button>
            </div>
          </div>

          {rows.length === 0 && <Text className="muted">ยังไม่มี{meta.single}ในเรื่องนี้</Text>}
          <ul className="batch-rows">
            {rows.map((r) => {
              const blocked = r.problems.length > 0 || r.queued
              return (
                <li key={r.assetId} className={blocked ? 'blocked' : ''}>
                  <label className="batch-row">
                    <Checkbox checked={picked.has(r.assetId)} disabled={blocked || busy} onChange={(e) => toggle(r.assetId, e.target.checked)} />
                    <span className="batch-title">
                      <b>{r.n}. {r.name}</b>
                      {r.has && <Label size="small">มี sheet แล้ว — ติ๊กเพื่อสร้างใหม่</Label>}
                      {r.queued && <Label size="small" variant="accent">อยู่ในคิวแล้ว</Label>}
                    </span>
                    <span className="muted small">ภาพอ้างอิง {r.refs}</span>
                    <span className="batch-price">{r.mock ? '$0' : quota ? 'โควตา' : usd(r.usd)}</span>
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
          {imgModel && (
            <Text as="p" size="small" className="muted">
              โมเดล <span className="mono">{imgModel}</span> · ตั้งค่าโมเดลและคุณภาพภาพได้ที่หน้าตั้งค่า
            </Text>
          )}
        </div>
      )}
    </Dialog>
  )
}
