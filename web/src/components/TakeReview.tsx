import { useState } from 'react'
import { Button, Flash, Label, Spinner, Text } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, CopyIcon, CheckIcon, SparklesFillIcon } from '@primer/octicons-react'
import { api4, fileUrl, thumbProps, type TakeReviewResult } from '../api.ts'

const VERDICT: Record<TakeReviewResult['verdict'], { label: string; variant: 'success' | 'attention' | 'danger' }> = {
  keep: { label: 'ใช้ได้เลย', variant: 'success' },
  usable: { label: 'พอใช้ / แก้เล็กน้อย', variant: 'attention' },
  redo: { label: 'ควรสร้างใหม่', variant: 'danger' },
}
const MATCH: Record<string, string> = { yes: 'ตรง', partly: 'ตรงบางส่วน', no: 'ไม่ตรง' }

/** Check one take against the storyboard and main images, and show the result. */
export function TakeReview({ sceneId, takePath, review, onReviewed }: {
  sceneId: string
  takePath: string
  review?: TakeReviewResult
  onReviewed: (r: TakeReviewResult) => void
}) {
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const check = async () => {
    setBusy(true)
    setErr(null)
    try {
      onReviewed(await api4.reviewTake(sceneId, takePath))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <div className="take-review">
      <div className="row-between wrap">
        <Text weight="semibold" size="small">ตรวจ take นี้กับ storyboard และภาพหลัก</Text>
        <Button size="small" leadingVisual={busy ? undefined : SparklesFillIcon} disabled={busy} onClick={() => void check()}>
          {busy ? <><Spinner size="small" /> กำลังตรวจ… (ประมาณ 30–90 วิ)</> : review ? 'ตรวจใหม่' : 'ตรวจกับ storyboard'}
        </Button>
      </div>
      {!review && !busy && (
        <Text as="p" size="small" className="muted">
          ดึงภาพจากคลิปมาเทียบกับ storyboard ใบหน้า ชุด และสถานที่ แล้วบอกว่าตรงไหนต้องแก้ prompt · ใช้โควตา ChatGPT ไม่เสียเงิน
        </Text>
      )}
      {err && <Flash variant="danger">{err}</Flash>}
      {review && (
        <div className="review-body">
          <div className="review-head">
            <span className={`review-score s${review.score >= 8 ? 'hi' : review.score >= 5 ? 'mid' : 'lo'}`} aria-label={`คะแนน ${review.score} จาก 10`}>
              {review.score}<small>/10</small>
            </span>
            <div>
              <Label variant={VERDICT[review.verdict].variant}>{VERDICT[review.verdict].label}</Label>
              <Text as="p" size="small">{review.summary}</Text>
            </div>
          </div>
          {review.checks.length > 0 && (
            <ul className="review-checks">
              {review.checks.map((c, i) => (
                <li key={i} className={c.ok ? 'ok' : 'bad'}>
                  {c.ok ? <CheckCircleFillIcon size={14} /> : <AlertIcon size={14} />}
                  <b>{c.area}</b>
                  <span>{c.note}</span>
                </li>
              ))}
            </ul>
          )}
          {review.frames.length > 0 && (
            <div className="review-frames">
              {review.frames.map((f, i) => {
                const p = review.panels.find((x) => x.frame === i + 1)
                return (
                  <figure key={f.path} className={p ? `m-${p.match}` : ''}>
                    <a href={fileUrl(f.path)} target="_blank" rel="noreferrer"><img {...thumbProps(f.path, 320)} alt={`เฟรม ${i + 1}`} /></a>
                    <figcaption>
                      <span>เฟรม {i + 1} · {f.time} วิ</span>
                      {p && <span title={p.note}>ช่อง {p.panel}: {MATCH[p.match]}</span>}
                    </figcaption>
                  </figure>
                )
              })}
            </div>
          )}
          {review.panels.some((p) => p.match !== 'yes' && p.note) && (
            <ul className="review-panels">
              {review.panels.filter((p) => p.match !== 'yes' && p.note).map((p, i) => (
                <li key={i}><b>ช่อง {p.panel}</b> ({MATCH[p.match]}): {p.note}</li>
              ))}
            </ul>
          )}
          {review.promptFixes.length > 0 && (
            <div className="review-fixes">
              <div className="row-between">
                <Text weight="semibold" size="small">ควรแก้ prompt วิดีโอ</Text>
                <Button
                  size="small"
                  variant="invisible"
                  leadingVisual={copied ? CheckIcon : CopyIcon}
                  onClick={async () => {
                    await navigator.clipboard.writeText(review.promptFixes.map((f) => `- ${f}`).join('\n'))
                    setCopied(true)
                    setTimeout(() => setCopied(false), 1500)
                  }}
                >
                  {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
                </Button>
              </div>
              <ul>{review.promptFixes.map((f, i) => <li key={i}>{f}</li>)}</ul>
            </div>
          )}
          <Text as="p" size="small" className="muted">ตรวจเมื่อ {new Date(review.at).toLocaleString('th-TH')} · {review.model} · AI อาจพลาดได้ ดูคลิปจริงประกอบเสมอ</Text>
        </div>
      )}
    </div>
  )
}
