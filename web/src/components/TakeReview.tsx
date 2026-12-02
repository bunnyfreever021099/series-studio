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
const scoreTone = (score: number) => (score >= 8 ? 'hi' : score >= 5 ? 'mid' : 'lo')

/** Compact 1-line take review bar for Tab 3; triggers a review or jumps to Tab 4. */
export function TakeReviewBar({ review, busy = false, disabled = false, error = null, onRun, onOpen }: {
  review?: TakeReviewResult
  busy?: boolean
  disabled?: boolean
  error?: string | null
  onRun: () => void
  onOpen: () => void
}) {
  return (
    <div className="take-review-bar-wrap">
      <div className="take-review-bar">
        {busy ? (
          <>
            <div className="take-review-bar-main">
              <Spinner size="small" />
              <Text size="small">กำลังตรวจ take นี้… (ประมาณ 30–90 วิ)</Text>
            </div>
            <div className="take-review-bar-actions">
              <Button size="small" variant="invisible" onClick={onOpen}>เปิดแท็บตรวจ →</Button>
            </div>
          </>
        ) : review ? (
          <>
            <div className="take-review-bar-main">
              <span className={`take-review-pill s${scoreTone(review.score)}`} aria-label={`คะแนน ${review.score} จาก 10`}>
                {review.score}/10
              </span>
              <Label size="small" variant={VERDICT[review.verdict].variant}>{VERDICT[review.verdict].label}</Label>
              <span className="take-review-summary" title={review.summary}>{review.summary}</span>
            </div>
            <div className="take-review-bar-actions">
              <Button size="small" onClick={onOpen}>ดูผลตรวจ</Button>
            </div>
          </>
        ) : (
          <>
            <div className="take-review-bar-main">
              <Text size="small" className="muted">ยังไม่ตรวจ take นี้กับ storyboard</Text>
            </div>
            <div className="take-review-bar-actions">
              <Button size="small" leadingVisual={SparklesFillIcon} disabled={disabled} onClick={onRun}>
                ตรวจ take นี้
              </Button>
            </div>
          </>
        )}
      </div>
      {error && <Flash variant="danger">{error}</Flash>}
    </div>
  )
}

/** Check one take against the storyboard and main images, and show the result. */
export function TakeReview({
  sceneId,
  takePath,
  takeName,
  storyboard = null,
  review,
  busy: busyProp,
  disabled = false,
  error: errorProp,
  onRun,
  onReviewed,
  onGoPrompt,
}: {
  sceneId: string
  takePath: string
  takeName?: string
  storyboard?: string | null
  review?: TakeReviewResult
  busy?: boolean
  disabled?: boolean
  error?: string | null
  onRun?: () => void
  onReviewed?: (r: TakeReviewResult) => void
  onGoPrompt?: () => void
}) {
  const [localBusy, setLocalBusy] = useState(false)
  const [localErr, setLocalErr] = useState<string | null>(null)
  const [copied, setCopied] = useState(false)
  const localCheck = async () => {
    setLocalBusy(true)
    setLocalErr(null)
    try {
      const r = await api4.reviewTake(sceneId, takePath)
      onReviewed?.(r)
    } catch (e) {
      setLocalErr((e as Error).message)
    } finally {
      setLocalBusy(false)
    }
  }
  const busy = busyProp ?? localBusy
  const err = errorProp !== undefined ? errorProp : localErr
  const check = onRun ?? localCheck

  return (
    <div className="take-review">
      <div className="row-between wrap">
        <Text weight="semibold" size="small">ตรวจ {takeName ? `${takeName} ` : 'take นี้ '}กับ storyboard และภาพหลัก</Text>
        <Button size="small" leadingVisual={busy ? undefined : SparklesFillIcon} disabled={busy || disabled} onClick={() => void check()}>
          {busy ? <><Spinner size="small" /> กำลังตรวจ… (ประมาณ 30–90 วิ)</> : review ? 'ตรวจใหม่' : 'ตรวจกับ storyboard'}
        </Button>
      </div>
      {!review && !busy && (
        <>
          <Text as="p" size="small" className="muted">
            ดึงภาพจากคลิปมาเทียบกับ storyboard ใบหน้า ชุด และสถานที่ แล้วบอกว่าตรงไหนต้องแก้ prompt · ใช้ ChatGPT หรือ ACP agent ที่ตั้งค่าไว้
          </Text>
          <div className="review-preview-pair">
            <video key={takePath} className="review-video" src={fileUrl(takePath)} controls preload="metadata" />
            {storyboard && (
              <a className="review-sb-link" href={fileUrl(storyboard)} target="_blank" rel="noreferrer">
                <img className="review-sb-img" {...thumbProps(storyboard, 640)} alt="storyboard" />
              </a>
            )}
          </div>
        </>
      )}
      {err && <Flash variant="danger">{err}</Flash>}
      {review && (
        <div className="review-body">
          <div className="review-head">
            <span className={`review-score s${scoreTone(review.score)}`} aria-label={`คะแนน ${review.score} จาก 10`}>
              {review.score}<small>/10</small>
            </span>
            <div>
              <Label variant={VERDICT[review.verdict].variant}>{VERDICT[review.verdict].label}</Label>
              <Text as="p" size="small">{review.summary}</Text>
            </div>
          </div>
          <div className="review-columns">
            <div className="review-col">
              {review.checks.length > 0 && (
                <>
                  <Text weight="semibold" size="small">
                    รายการตรวจ ({review.checks.filter((c) => c.ok).length}/{review.checks.length} ผ่าน)
                  </Text>
                  <ul className="review-checks">
                    {review.checks.map((c, i) => (
                      <li key={i} className={c.ok ? 'ok' : 'bad'}>
                        {c.ok ? <CheckCircleFillIcon size={14} /> : <AlertIcon size={14} />}
                        <b>{c.area}</b>
                        <span>{c.note}</span>
                      </li>
                    ))}
                  </ul>
                </>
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
                  <div className="row-between wrap">
                    <Text weight="semibold" size="small">ควรแก้ prompt วิดีโอ</Text>
                    <div className="row-gap">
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
                      {onGoPrompt && (
                        <Button size="small" variant="invisible" onClick={onGoPrompt}>ไปแก้ prompt →</Button>
                      )}
                    </div>
                  </div>
                  <ul>{review.promptFixes.map((f, i) => <li key={i}>{f}</li>)}</ul>
                </div>
              )}
            </div>
            <div className="review-col">
              <video key={takePath} className="review-video" src={fileUrl(takePath)} controls preload="metadata" />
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
              {storyboard && (
                <details className="review-sb-fold">
                  <summary>ดูภาพ storyboard เทียบ</summary>
                  <a href={fileUrl(storyboard)} target="_blank" rel="noreferrer">
                    <img className="review-sb-img" {...thumbProps(storyboard, 640)} alt="storyboard" />
                  </a>
                </details>
              )}
            </div>
          </div>
          <Text as="p" size="small" className="muted">ตรวจเมื่อ {new Date(review.at).toLocaleString('th-TH')} · {review.model} · AI อาจพลาดได้ ดูคลิปจริงประกอบเสมอ</Text>
        </div>
      )}
    </div>
  )
}
