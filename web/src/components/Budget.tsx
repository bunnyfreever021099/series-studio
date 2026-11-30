import { useEffect, useState } from 'react'
import { Button, Flash, IconButton, Text, TextInput } from '@primer/react'
import { AlertIcon, PencilIcon, XIcon } from '@primer/octicons-react'
import { api9, type BudgetAfter, type BudgetLevel, type EpisodeBudget } from '../api.ts'

const usd = (n: number, d = 2) => `$${n.toFixed(d)}`
const pct = (n: number, of: number) => `${Math.min(100, (n / of) * 100).toFixed(2)}%`
const LEVEL_TEXT: Record<BudgetLevel, string> = { none: '', ok: 'อยู่ในงบ', near: 'ใกล้เต็มงบ', over: 'เกินงบ' }

/**
 * Episode budget on the progress tab: set a budget, see what is spent, what is running or queued, and what it would
 * still take to finish every scene. Warns at 80 % and over — it never blocks a generation.
 */
export function BudgetCard({ episodeId, refreshKey }: { episodeId: string; refreshKey?: unknown }) {
  const [b, setB] = useState<EpisodeBudget | null>(null)
  const [edit, setEdit] = useState(false)
  const [draft, setDraft] = useState('')
  const [err, setErr] = useState<string | null>(null)
  useEffect(() => {
    void api9.budget(episodeId).then(setB).catch((e: Error) => setErr(e.message))
  }, [episodeId, refreshKey])

  const save = async (v: number | null) => {
    setErr(null)
    try {
      setB(await api9.setBudget(episodeId, v))
      setEdit(false)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  if (!b) return err ? <Flash variant="danger">{err}</Flash> : null

  const scale = Math.max(b.budget ?? 0, b.projected, 0.0001)
  const left = b.budget != null ? b.budget - b.projected : null
  const unknownNote = [
    b.toFinish.storyboardQuota && b.toFinish.scenesNeedingStoryboard ? 'storyboard ใช้โควตา ChatGPT (ไม่คิดเงิน)' : '',
    b.toFinish.unknown ? `storyboard ${b.toFinish.unknown} ซีนยังไม่ทราบราคา` : '',
  ].filter(Boolean)

  return (
    <section className={`budget-card ${b.level}`} aria-label="งบของตอน">
      <div className="budget-head">
        <div>
          <Text as="div" weight="semibold">งบของตอน</Text>
          {!edit && (
            <Text as="div" size="small" className="muted">
              {b.budget != null ? <>ตั้งไว้ <b className="budget-num">{usd(b.budget)}</b>{b.level !== 'ok' && <> · <span className={`budget-tag ${b.level}`}><AlertIcon size={12} /> {LEVEL_TEXT[b.level]}</span></>}</> : 'ยังไม่ได้ตั้งงบ — ตั้งไว้เพื่อให้แอปเตือนก่อนใช้เกิน'}
            </Text>
          )}
        </div>
        {edit ? (
          <form className="budget-edit" onSubmit={(e) => { e.preventDefault(); const v = draft.trim(); void save(v === '' ? null : Number(v)) }}>
            <TextInput size="small" leadingVisual="$" inputMode="decimal" autoFocus value={draft} onChange={(e) => setDraft(e.target.value)} aria-label="งบของตอน (ดอลลาร์)" placeholder="เช่น 20" style={{ width: 110 }} />
            <Button size="small" type="submit" variant="primary">บันทึก</Button>
            <Button size="small" variant="invisible" onClick={() => setEdit(false)}>ยกเลิก</Button>
          </form>
        ) : (
          <div className="budget-actions">
            <Button size="small" leadingVisual={PencilIcon} onClick={() => { setDraft(b.budget != null ? String(b.budget) : ''); setEdit(true) }}>{b.budget != null ? 'แก้งบ' : 'ตั้งงบ'}</Button>
            {b.budget != null && <IconButton size="small" variant="invisible" icon={XIcon} aria-label="เลิกใช้งบ" onClick={() => void save(null)} />}
          </div>
        )}
      </div>

      <div className="budget-meter" role="img" aria-label={`ใช้ไป ${usd(b.spent.total)} กำลังสร้างหรือรอคิว ${usd(b.committed.total)} ต้องใช้อีก ${usd(b.toFinish.total)}${b.budget != null ? ` จากงบ ${usd(b.budget)}` : ''}`}>
        <span className="seg spent" style={{ width: pct(b.spent.total, scale) }} />
        <span className="seg committed" style={{ width: pct(b.committed.total, scale) }} />
        <span className="seg finish" style={{ width: pct(b.toFinish.total, scale) }} />
        {b.budget != null && <span className="limit" style={{ left: pct(b.budget, scale) }} />}
      </div>

      <dl className="budget-figures">
        <div><dt><i className="dot spent" />ใช้ไปแล้ว</dt><dd>{usd(b.spent.total)}<small>storyboard {usd(b.spent.storyboard)} · วิดีโอ {usd(b.spent.video)}</small></dd></div>
        <div><dt><i className="dot committed" />กำลังสร้าง / รอคิว</dt><dd>{usd(b.committed.total)}<small>{b.committed.total ? `กำลังสร้าง ${usd(b.committed.running)} · ในคิว ${usd(b.committed.queued)}` : 'ไม่มี'}</small></dd></div>
        <div>
          <dt><i className="dot finish" />ต้องใช้อีกถึงจบตอน</dt>
          <dd>
            ≈ {usd(b.toFinish.total)}
            <small>
              {b.toFinish.scenesNeedingVideo || b.toFinish.scenesNeedingStoryboard
                ? `วิดีโอ ${b.toFinish.scenesNeedingVideo} ซีน · storyboard ${b.toFinish.scenesNeedingStoryboard} ซีน · ซีนละ 1 ครั้ง`
                : 'ทุกซีนมีวิดีโอแล้ว'}
            </small>
          </dd>
        </div>
        <div className="total"><dt>รวมเมื่อจบตอน</dt><dd>≈ {usd(b.projected)}{left != null && <small className={left < 0 ? 'over' : ''}>{left < 0 ? `เกินงบ ${usd(-left)}` : `เหลือในงบ ${usd(left)}`}</small>}</dd></div>
      </dl>

      {b.retakes && b.retakes.avg > 1.05 && b.toFinish.scenesNeedingVideo > 0 && (
        <Text as="p" size="small" className="muted">
          ที่ผ่านมาเรื่องนี้สร้างวิดีโอเฉลี่ย {b.retakes.avg.toFixed(1)} ครั้งต่อซีน — ถ้าทำซ้ำเท่าเดิม ต้องเผื่ออีกราว {usd(b.retakes.extra)} (รวม ≈ {usd(b.projected + b.retakes.extra)})
        </Text>
      )}
      <Text as="p" size="small" className="muted">
        ประมาณจากโมเดลและความละเอียดที่ตั้งไว้ตอนนี้ ไม่นับงานโหมดทดสอบ และไม่นับ take ที่นำเข้าจาก Google Flow
        {b.spent.estimated ? ` · ${b.spent.estimated} งานไม่ได้รับราคาจริงกลับมา ใช้ราคาประมาณแทน` : ''}
        {unknownNote.length ? ` · ${unknownNote.join(' · ')}` : ''}
        {b.series.count ? ` · ค่า sheet และภาพ landmark ของทั้งเรื่อง ${usd(b.series.total)} ไม่นับในงบตอน` : ''}
      </Text>
      {err && <Flash variant="danger">{err}</Flash>}
    </section>
  )
}

/** The budget line in a confirm dialog. Shows nothing when the episode has no budget or the job is free. */
export function BudgetNote({ after }: { after: Pick<BudgetAfter, 'budget' | 'used' | 'after' | 'level'> | null }) {
  if (!after || after.budget == null || after.after <= after.used) return null
  const text = (
    <>
      งบของตอน {usd(after.budget)} · ใช้และจองไว้แล้ว {usd(after.used)} · หลังงานนี้ {usd(after.after)} ({Math.round((after.after / after.budget) * 100)}%)
    </>
  )
  if (after.level === 'over')
    return <Flash variant="danger"><AlertIcon /> <b>เกินงบ {usd(after.after - after.budget)}</b> — {text} · ยังกดยืนยันได้ถ้าตั้งใจ</Flash>
  if (after.level === 'near') return <Flash variant="warning"><AlertIcon /> <b>ใกล้เต็มงบ</b> — {text}</Flash>
  return <Text as="p" size="small" className="muted">{text}</Text>
}

/** Budget line for one scene's job (storyboard or video). */
export function SceneBudgetNote({ sceneId, usd: cost }: { sceneId: string; usd: number | null | undefined }) {
  const [after, setAfter] = useState<BudgetAfter | null>(null)
  useEffect(() => {
    if (!cost) return setAfter(null)
    void api9.afterJob(sceneId, cost).then(setAfter).catch(() => setAfter(null))
  }, [sceneId, cost])
  return <BudgetNote after={after} />
}

/** Budget line for a batch: the episode's figures once, the total of the ticked scenes added locally. */
export function BatchBudgetNote({ episodeId, usd: cost }: { episodeId: string; usd: number }) {
  const [b, setB] = useState<EpisodeBudget | null>(null)
  useEffect(() => void api9.budget(episodeId).then(setB).catch(() => undefined), [episodeId])
  if (!b || b.budget == null || cost <= 0) return null
  const used = b.spent.total + b.committed.total
  const after = used + cost
  const level: BudgetLevel = after > b.budget + 1e-9 ? 'over' : after >= b.budget * 0.8 ? 'near' : 'ok'
  return <BudgetNote after={{ budget: b.budget, used, after, level }} />
}
