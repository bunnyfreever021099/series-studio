import { useEffect, useRef, useState } from 'react'
import { TakeCompare, TakeNoteEditor } from './TakeCompare.tsx'
import { Link } from 'react-router-dom'
import { Button, Dialog, Flash, Label, Spinner, Text } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, ColumnsIcon, NoteIcon, PlayIcon, StarFillIcon, StarIcon, SparklesFillIcon } from '@primer/octicons-react'
import { api4, fileUrl, thumbProps, type Generation, type TakeNote, type TakeRef, type TakeReviewResult, type VideoPlan } from '../api.ts'
import { TakeReview, TakeReviewBar } from './TakeReview.tsx'
import { audioRefTag, refTag } from '../../../shared/validate.ts'
import type { CanvasVideoOverride } from '../../../shared/canvas.ts'
import { SceneBudgetNote } from './Budget.tsx'
import { ValidationView } from './suggest.tsx'

const usd = (n: number | null | undefined, d = 3) => (n == null ? '—' : `$${n.toFixed(d)}`)
const kindTh: Record<string, string> = { storyboard: 'storyboard', prevframe: 'เฟรมสุดท้ายของ', character: 'ภาพหลักตัวละคร', location: 'ภาพหลักสถานที่', landmark: 'ภาพ landmark', prop: 'ภาพหลักพร็อพ', custom: 'ภาพอ้างอิงเพิ่มเติม' }

/** Confirm a paid video generation. Submits only on the confirm button; then the scene card tracks progress. */
export function GenerateVideoDialog({ sceneId, canvasOverride, onStarted, onClose }: { sceneId: string; canvasOverride?: CanvasVideoOverride; onStarted: (g: Generation) => void; onClose: () => void }) {
  const [plan, setPlan] = useState<VideoPlan | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const overrideRef = useRef(canvasOverride)
  overrideRef.current = canvasOverride
  const overrideKey = canvasOverride ? JSON.stringify(canvasOverride) : ''
  useEffect(() => void api4.planVideo(sceneId, overrideRef.current).then(setPlan).catch((e: Error) => setErr(e.message)), [sceneId, overrideKey])

  const blocked = !plan || plan.problems.length > 0 || !!plan.running
  const providerName = plan?.provider === 'wavespeed' ? 'WaveSpeed AI' : 'OpenRouter'
  const start = async () => {
    if (!plan) return
    setBusy(true)
    setErr(null)
    try {
      const g = await api4.startVideo(sceneId, plan.prompt, plan.estimate.usd, overrideRef.current)
      onStarted(g)
      onClose()
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={<><SparklesFillIcon /> สร้างวิดีโอ · {plan?.title ?? ''}</>}
      width="xlarge"
      onClose={onClose}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose },
        {
          content: plan?.mock ? 'สร้างวิดีโอทดสอบ (ไม่เสียเงิน)' : `ยืนยันสร้างวิดีโอ · ประมาณ ${usd(plan?.estimate.usd)}`,
          leadingVisual: SparklesFillIcon,
          buttonType: plan?.mock ? 'primary' : 'danger',
          onClick: start,
          disabled: blocked || busy,
        },
      ]}
    >
      {!plan && !err && <Spinner />}
      {err && <Flash variant="danger">{err}</Flash>}
      {plan && (
        <div className="dialog-stack">
          {plan.mock ? (
            <Flash variant="success">
              <CheckCircleFillIcon /> โหมดทดสอบ — สร้างวิดีโอแถบสีทดสอบในเครื่อง ไม่เรียก {providerName} ไม่เสียเงิน (<Link to="/settings#models">ตั้งค่า</Link>)
            </Flash>
          ) : (
            <Flash variant="warning">
              <AlertIcon /> กดยืนยันแล้วจะส่งงานให้ {providerName} และ<b>เสียเงินจริง</b> ประมาณ {usd(plan.estimate.usd)} · สร้างได้ทีละคลิป · งานที่ล้มเหลวไม่ถูกคิดเงิน
            </Flash>
          )}
          {!plan.mock && <SceneBudgetNote sceneId={sceneId} usd={plan.estimate.usd} />}
          {plan.running && <Flash variant="danger">มีวิดีโอกำลังสร้างอยู่ — รอให้เสร็จก่อน (ทีละคลิป)</Flash>}
          {plan.problems.map((p) => (
            <Flash key={p} variant="danger">{p}</Flash>
          ))}
          {plan.warnings?.map((w) => (
            <Flash key={w} variant="warning"><AlertIcon /> {w}</Flash>
          ))}
          <table className="plan-table">
            <tbody>
              <tr><th>Provider</th><td>{providerName}</td></tr>
              <tr><th>โมเดล</th><td className="mono">{plan.model}</td></tr>
              <tr>
                <th>โหมด</th>
                <td>
                  {plan.mode === 'image'
                    ? 'Image (1 ภาพตั้งต้น)'
                    : plan.mode === 'start-end'
                      ? 'Start → End (2 ภาพ เริ่มต้น–สิ้นสุด)'
                      : 'Reference (หลายภาพ + Storyboard)'}
                </td>
              </tr>
              <tr><th>ความยาว</th><td>{plan.duration} วินาที</td></tr>
              <tr>
                <th>ความละเอียด</th>
                <td>
                  {plan.resolution}{plan.resolution === '480p' || plan.resolution === '360p' ? ' (draft)' : ''}
                  {' · '}<Link to="/settings#models" onClick={onClose}>เปลี่ยนที่ตั้งค่า</Link>
                </td>
              </tr>
              <tr><th>สัดส่วน</th><td>{plan.aspect}</td></tr>
              <tr><th>เสียง</th><td>{plan.audio ? 'สร้างเสียงด้วย' : 'ไม่มีเสียง'}</td></tr>
              <tr>
                <th>ราคา</th>
                <td>
                  <b>{plan.mock ? '$0 (ทดสอบ)' : `≈ ${usd(plan.estimate.usd)}`}</b>
                  <div className="muted small">{plan.estimate.basis}</div>
                </td>
              </tr>
              {plan.mode && plan.mode !== 'reference' ? (
                <tr>
                  <th>{plan.mode === 'image' ? 'ภาพตั้งต้น' : 'เฟรมตั้งต้น'}</th>
                  <td>
                    <div className="ref-grid">
                      <figure className={`ref-fig${plan.frames?.first?.path ? '' : ' missing'}`}>
                        {plan.frames?.first?.path ? <img {...thumbProps(plan.frames.first.path, 160)} alt="" /> : <span>ไม่มีภาพ</span>}
                        <figcaption>
                          <b>{plan.mode === 'image' ? 'Image' : 'Start Frame'}</b>
                          {plan.frames?.first?.name ? ` · ${plan.frames.first.name}` : ''}
                        </figcaption>
                      </figure>
                      {plan.mode === 'start-end' && (
                        <figure className={`ref-fig${plan.frames?.last?.path ? '' : ' missing'}`}>
                          {plan.frames?.last?.path ? <img {...thumbProps(plan.frames.last.path, 160)} alt="" /> : <span>ไม่มีภาพ</span>}
                          <figcaption>
                            <b>End Frame</b>
                            {plan.frames?.last?.name ? ` · ${plan.frames.last.name}` : ''}
                          </figcaption>
                        </figure>
                      )}
                    </div>
                  </td>
                </tr>
              ) : (
                <tr>
                  <th>ภาพอ้างอิง</th>
                  <td>
                    <div className="ref-grid">
                      {plan.refs.map((r) => (
                        <figure key={r.n} className={`ref-fig${r.path ? '' : ' missing'}`}>
                          {r.path ? <img {...thumbProps(r.path, 160)} alt="" /> : <span>ไม่มีภาพ</span>}
                          <figcaption>
                            <b>{refTag(plan.model, r.n) ?? `ภาพที่ ${r.n}`}</b> {kindTh[r.kind]}{r.kind === 'prevframe' ? ` ${r.name}` : r.kind !== 'storyboard' ? ` · ${r.name}` : ''}{r.note ? ` · ${r.note}` : ''}
                          </figcaption>
                        </figure>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
              {(plan.audioRefs?.length ?? 0) > 0 && (
                <tr>
                  <th>เสียงอ้างอิง</th>
                  <td>
                    <div className="audio-list">
                      {plan.audioRefs!.map((ar) => (
                        <div key={ar.id} className="audio-row">
                          <div className="audio-meta">
                            <b>{audioRefTag(plan.model, ar.n) ?? `เสียง ${ar.n}`}</b>{' '}
                            <span>{ar.name}</span>
                            {ar.duration != null && <Label size="small">{ar.duration}s</Label>}
                          </div>
                          {ar.path ? <audio controls preload="metadata" src={fileUrl(ar.path)} className="audio-player" /> : <span className="muted small">ยังไม่มีไฟล์เสียง</span>}
                        </div>
                      ))}
                    </div>
                  </td>
                </tr>
              )}
            </tbody>
          </table>
          <div>
            <Text as="div" weight="semibold" size="small">Prompt ที่จะส่ง (ตรงตามนี้ทุกตัวอักษร)</Text>
            <pre className="prompt-preview">{plan.prompt || '(ว่าง)'}</pre>
          </div>
          <ValidationView v={plan.validation} />
        </div>
      )}
    </Dialog>
  )
}

/** All takes of a scene, newest first; star = the take used in the final edit. */
export function TakesGallery({
  takes,
  active,
  onSetActive,
  sceneId,
  reviews = {},
  onReviewed,
  notes = {},
  onNoted,
  storyboard = null,
  reviewingPath = null,
  reviewError = null,
  onRunReview,
  onOpenReview,
}: {
  takes: TakeRef[]
  active?: string
  onSetActive: (p: string) => void
  sceneId?: string
  /** data.takeReviews of the scene, by take path */
  reviews?: Record<string, TakeReviewResult>
  onReviewed?: (path: string, r: TakeReviewResult) => void
  /** data.takeNotes of the scene: the user's stars + note per take */
  notes?: Record<string, TakeNote>
  onNoted?: (path: string, n: TakeNote | null) => void
  /** the scene's storyboard in use, shown next to the takes when comparing */
  storyboard?: string | null
  reviewingPath?: string | null
  reviewError?: { path: string; message: string } | null
  onRunReview?: (path: string) => void
  onOpenReview?: (path: string) => void
}) {
  const [comparing, setComparing] = useState(false)
  if (!takes.length) return <div className="empty-takes"><Text className="muted">ยังไม่มีวิดีโอของซีนนี้ — กด “สร้างวิดีโอ” หรือ “นำเข้าวิดีโอ”</Text></div>
  const cur = takes.find((t) => t.path === active) ?? takes[takes.length - 1]
  return (
    <div className="versions">
      <video key={cur.path} className="take-player" src={fileUrl(cur.path)} controls preload="metadata" />
      {sceneId && onNoted && <TakeNoteEditor key={`n-${cur.path}`} sceneId={sceneId} path={cur.path} value={notes[cur.path]} label={cur.name} showName onSaved={(n) => onNoted(cur.path, n)} />}
      {sceneId && onOpenReview && onRunReview ? (
        <TakeReviewBar
          review={reviews[cur.path]}
          busy={reviewingPath === cur.path}
          disabled={!!reviewingPath && reviewingPath !== cur.path}
          error={reviewError?.path === cur.path ? reviewError.message : null}
          onRun={() => onRunReview(cur.path)}
          onOpen={() => onOpenReview(cur.path)}
        />
      ) : sceneId && onReviewed ? (
        <TakeReview key={`r-${cur.path}`} sceneId={sceneId} takePath={cur.path} review={reviews[cur.path]} onReviewed={(r) => onReviewed(cur.path, r)} />
      ) : null}
      <div className="version-strip">
        {[...takes].reverse().map((t) => {
          const on = t.path === cur.path
          const p = t.params ?? {}
          return (
            <button key={t.path} type="button" className={`take-tile${on ? ' on' : ''}`} onClick={() => onSetActive(t.path)} title={on ? 'take ที่ใช้' : 'ใช้ take นี้'}>
              <span className="row-gap">
                {on ? <StarFillIcon size={12} /> : <StarIcon size={12} />}
                <b>{t.name}</b>
                {t.mock && <Label size="small">ทดสอบ</Label>}
                {typeof (t as { promptVersion?: number }).promptVersion === 'number' && <span className="muted small" title="สร้างจาก prompt วิดีโอเวอร์ชันนี้ (ดูที่ปุ่มประวัติ)">prompt v{(t as { promptVersion?: number }).promptVersion}</span>}
                {!!notes[t.path]?.stars && <Label size="small" title="ดาวที่คุณให้">★ {notes[t.path].stars}/5</Label>}
                {!!notes[t.path]?.note?.trim() && <span className="take-has-note" title={notes[t.path].note}><NoteIcon size={12} aria-label="มีโน้ต" /></span>}
                {reviews[t.path] && (
                  <Label size="small" variant={reviews[t.path].score >= 8 ? 'success' : reviews[t.path].score >= 5 ? 'attention' : 'danger'} title="คะแนนจากการตรวจกับ storyboard">
                    {reviews[t.path].score}/10
                  </Label>
                )}
              </span>
              <span className="muted small">
                {p.source
                  ? p.source === 'flow' ? 'จาก Google Flow' : 'นำเข้าไฟล์'
                  : `${String(t.model ?? '').split('/')[1] ?? ''} · ${String(p.resolution ?? '')} · ${String(p.duration ?? '')} วิ`}
              </span>
              <span className="small">{t.mock ? '$0' : usd(t.cost)}</span>
            </button>
          )
        })}
      </div>
      {sceneId && onNoted && takes.length > 1 && (
        <div className="row-gap">
          <Button size="small" leadingVisual={ColumnsIcon} onClick={() => setComparing(true)}>เทียบ take ข้างกัน</Button>
          <Text size="small" className="muted">เล่น 2–3 take พร้อมกันข้าง storyboard ให้ดาวและจดโน้ตแต่ละอัน</Text>
        </div>
      )}
      {comparing && sceneId && onNoted && (
        <TakeCompare
          sceneId={sceneId}
          takes={takes}
          active={active}
          storyboard={storyboard}
          reviews={reviews}
          notes={notes}
          onSetActive={onSetActive}
          onNoted={onNoted}
          onClose={() => setComparing(false)}
        />
      )}
    </div>
  )
}
