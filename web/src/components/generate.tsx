import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Dialog, Flash, Label, Spinner, Text } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, ImageIcon, ScreenFullIcon, StarFillIcon, StarIcon, TrashIcon, SparklesFillIcon } from '@primer/octicons-react'
import { SceneBudgetNote } from './Budget.tsx'
import { api3, fileUrl, thumbProps, thumbUrl, type Generation, type ImagePlan, type VersionRef, type ImageTarget } from '../api.ts'
import type { CanvasImageOverride } from '../../../shared/canvas.ts'

const usd = (n: number | null | undefined, digits = 3) => (n == null ? '—' : `$${n.toFixed(digits)}`)

/**
 * Confirm-then-generate dialog. Shows model, settings, references, the exact prompt and the cost estimate.
 * Nothing is sent to OpenRouter until the user presses the confirm button.
 */
export function GenerateImageDialog({
  kind, id, canvasOverride, onDone, onStarted, onClose,
}: {
  kind: ImageTarget
  id: string
  canvasOverride?: CanvasImageOverride
  onDone: () => void
  /** called once the user confirmed and the generation started */
  onStarted?: (g: Generation) => void
  onClose: () => void
}) {
  const [plan, setPlan] = useState<ImagePlan | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [gen, setGen] = useState<Generation | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)
  const overrideRef = useRef(canvasOverride)
  overrideRef.current = canvasOverride
  const overrideKey = canvasOverride ? JSON.stringify(canvasOverride) : ''

  useEffect(() => {
    api3.planImage(kind, id, overrideRef.current).then(setPlan).catch((e: Error) => setErr(e.message))
    return () => { if (timer.current) clearInterval(timer.current) }
  }, [kind, id, overrideKey])

  const start = async () => {
    if (!plan) return
    setErr(null)
    try {
      const g = await api3.startImage(kind, id, plan.prompt, overrideRef.current)
      setGen(g)
      onStarted?.(g)
      const t0 = Date.now()
      timer.current = setInterval(async () => {
        setElapsed(Math.floor((Date.now() - t0) / 1000))
        const cur = await api3.generation(g.id)
        setGen(cur)
        if (cur.status !== 'running') {
          if (timer.current) clearInterval(timer.current)
          if (cur.status === 'done') onDone()
        }
      }, 2000)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  const running = gen?.status === 'running'
  const blocked = !plan || plan.problems.length > 0
  const viaChatGPT = plan?.provider === 'chatgpt'
  const costLabel = plan?.mock ? 'ไม่เสียเงิน (โหมดทดสอบ)' : viaChatGPT ? 'ใช้โควตา ChatGPT' : plan?.estimate.usd != null ? `ประมาณ ${usd(plan.estimate.usd)}` : 'ยังไม่ทราบราคาแน่นอน'

  return (
    <Dialog
      title={<><SparklesFillIcon /> {plan?.title ?? 'สร้างภาพ'}</>}
      width="xlarge"
      onClose={() => { if (!running) onClose() }}
      footerButtons={
        gen
          ? [{ content: running ? 'กำลังสร้าง…' : 'ปิด', onClick: onClose, disabled: running, buttonType: running ? 'default' : 'primary' }]
          : [
              { content: 'ยกเลิก', onClick: onClose },
              {
                content: plan?.mock ? 'สร้างภาพทดสอบ (ไม่เสียเงิน)' : `ยืนยันสร้างภาพ · ${costLabel}`,
                leadingVisual: SparklesFillIcon,
                buttonType: plan?.mock ? 'primary' : 'danger',
                onClick: start,
                disabled: blocked,
              },
            ]
      }
    >
      {!plan && !err && <Spinner />}
      {err && <Flash variant="danger">{err}</Flash>}
      {plan && !gen && (
        <div className="dialog-stack">
          {plan.mock ? (
            <Flash variant="success">
              <CheckCircleFillIcon /> โหมดทดสอบเปิดอยู่ — จะสร้างภาพสีเทาแทน ไม่เรียก OpenRouter และไม่เสียเงิน (ปิดได้ที่ <Link to="/settings#models">ตั้งค่า</Link>)
            </Flash>
          ) : (
            <Flash variant="warning">
              <AlertIcon /> {viaChatGPT ? <>การกดยืนยันจะส่งงานไปที่ ChatGPT ด้วยบัญชีของคุณ และ<b>ใช้โควตาแพ็กเกจ ChatGPT</b> (ไม่ผ่าน OpenRouter ไม่คิดเงินเพิ่ม)</> : <>การกดยืนยันจะเรียก OpenRouter และ<b>เสียเงินจริง</b> {costLabel}</>}
            </Flash>
          )}
          {(kind === 'scene' || kind === 'frame') && !plan.mock && !viaChatGPT && (
            <SceneBudgetNote sceneId={kind === 'frame' ? id.split('~')[0] : id} usd={plan.estimate.usd} />
          )}
          {plan.problems.map((p) => (
            <Flash key={p} variant="danger">{p}</Flash>
          ))}
          <table className="plan-table">
            <tbody>
              <tr><th>Provider</th><td>{viaChatGPT ? 'ChatGPT (โควตาแพ็กเกจ)' : 'OpenRouter'}</td></tr>
              <tr><th>โมเดล</th><td className="mono">{plan.model}</td></tr>
              <tr><th>สัดส่วน</th><td>{plan.aspect}</td></tr>
              {plan.quality && <tr><th>คุณภาพ</th><td>{plan.quality}</td></tr>}
              {plan.resolution && <tr><th>ความละเอียด</th><td>{plan.resolution}</td></tr>}
              <tr><th>จำนวน</th><td>1 ภาพ</td></tr>
              <tr>
                <th>ราคา</th>
                <td>
                  <b>{plan.mock ? '$0 (ทดสอบ)' : viaChatGPT ? 'ใช้โควตา ChatGPT (ไม่คิดเงินเพิ่ม)' : plan.estimate.usd != null ? `≈ ${usd(plan.estimate.usd)}` : 'ไม่ทราบล่วงหน้า'}</b>
                  <div className="muted small">{plan.estimate.basis}</div>
                </td>
              </tr>
              <tr>
                <th>ภาพอ้างอิง</th>
                <td>
                  {plan.refs.length === 0 ? (
                    <span className="muted">ไม่มี</span>
                  ) : (
                    <div className="ref-thumbs">
                      {plan.refs.map((r) => (
                        <img key={r.path} {...thumbProps(r.path, 160)} alt={r.name} title={r.name} />
                      ))}
                    </div>
                  )}
                  {plan.droppedRefs > 0 && <div className="attention small">โมเดลนี้รับภาพอ้างอิงไม่ได้/ได้ไม่ครบ — ตัดออก {plan.droppedRefs} ภาพ</div>}
                  {plan.warnings?.map((w) => <div key={w} className="attention small">{w}</div>)}
                </td>
              </tr>
            </tbody>
          </table>
          <div>
            <Text as="div" weight="semibold" size="small">Prompt ที่จะส่ง (ตรงตามนี้ทุกตัวอักษร)</Text>
            <pre className="prompt-preview">{plan.prompt || '(ว่าง)'}</pre>
          </div>
        </div>
      )}
      {gen && (
        <div className="dialog-stack">
          {gen.status === 'running' && (
            <Text>
              <Spinner size="small" /> กำลังสร้างภาพ… {elapsed} วิ {gen.mock ? '(ทดสอบ)' : '(ปกติ 10–90 วิ)'}
            </Text>
          )}
          {gen.status === 'error' && <Flash variant="danger">สร้างไม่สำเร็จ: {gen.error}</Flash>}
          {gen.status === 'done' && gen.output && (
            <>
              <Flash variant="success">
                <CheckCircleFillIcon /> เสร็จแล้ว · ค่าใช้จ่ายจริง {gen.mock ? '$0 (ทดสอบ)' : usd(gen.cost, 4)} · ตั้งเป็นเวอร์ชันที่ใช้แล้ว
              </Flash>
              <img className="gen-result" src={fileUrl(gen.output)} alt="ผลลัพธ์" />
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}

/** Version strip: every generated image; the one equal to `active` carries the star (none when the pick is elsewhere). */
export function VersionGallery({
  versions, active, onSetActive, onDelete, onOpenFull, emptyText, activeNote = 'ภาพนี้คือตัวที่ใช้อยู่ — หลังลบจะใช้เวอร์ชันล่าสุดที่เหลือแทน',
}: {
  versions: VersionRef[]
  active?: string
  onSetActive: (path: string) => void
  /** delete one version (after the user confirms) */
  onDelete?: (path: string) => Promise<void>
  /** open full-screen storyboard lightbox instead of raw image link */
  onOpenFull?: () => void
  emptyText: string
  activeNote?: string
}) {
  const [confirm, setConfirm] = useState<VersionRef | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  if (!versions.length) return <Text className="muted" size="small">{emptyText}</Text>
  const cur = versions.find((v) => v.path === active) ?? versions[versions.length - 1]
  return (
    <div className="versions">
      {onOpenFull ? (
        <button
          type="button"
          className="version-main version-main-btn"
          onClick={onOpenFull}
          title="คลิกเพื่อดูเต็มจอและกดเปลี่ยนซีน"
        >
          <img src={thumbUrl(cur.path, 1280)} decoding="async" alt={cur.name} />
          <span className="version-main-hint"><ScreenFullIcon size={12} /> ดูเต็มจอ / เปลี่ยนซีน</span>
        </button>
      ) : (
        <a href={fileUrl(cur.path)} target="_blank" rel="noreferrer" className="version-main">
          <img src={thumbUrl(cur.path, 1280)} decoding="async" alt={cur.name} />
        </a>
      )}
      <div className="version-strip">
        {[...versions].reverse().map((v) => {
          const on = v.path === active
          return (
            <figure key={v.path} className={`version-tile${on ? ' on' : ''}`}>
              <img {...thumbProps(v.path, 160)} alt={v.name} onClick={() => onSetActive(v.path)} />
              <figcaption>
                <button type="button" className="star" onClick={() => onSetActive(v.path)} aria-label={on ? 'เวอร์ชันที่ใช้' : 'ใช้เวอร์ชันนี้'} title={on ? 'เวอร์ชันที่ใช้' : 'ใช้เวอร์ชันนี้'}>
                  {on ? <StarFillIcon size={12} /> : <StarIcon size={12} />}
                </button>
                <span title={v.originalName ?? v.name}>{v.name}</span>
                {v.source === 'upload' ? <Label size="small">อัปโหลด</Label> : v.mock ? <Label size="small">ทดสอบ</Label> : v.cost != null && <span className="muted">{usd(v.cost)}</span>}
                {onDelete && (
                  <button type="button" className="star del" onClick={() => { setErr(null); setConfirm(v) }} aria-label={`ลบ ${v.name}`} title={`ลบ ${v.name}`}>
                    <TrashIcon size={12} />
                  </button>
                )}
              </figcaption>
            </figure>
          )
        })}
      </div>
      {confirm && onDelete && (
        <Dialog
          title={`ลบภาพ ${confirm.name}?`}
          onClose={() => !busy && setConfirm(null)}
          footerButtons={[
            { content: 'ยกเลิก', onClick: () => setConfirm(null), disabled: busy },
            {
              content: busy ? 'กำลังลบ…' : 'ลบภาพ',
              buttonType: 'danger',
              disabled: busy,
              onClick: async () => {
                setBusy(true)
                try {
                  await onDelete(confirm.path)
                  setConfirm(null)
                } catch (e) {
                  setErr((e as Error).message)
                } finally {
                  setBusy(false)
                }
              },
            },
          ]}
        >
          <div className="dialog-stack">
            <img className="confirm-thumb" {...thumbProps(confirm.path, 320)} alt={confirm.name} />
            <Text as="p">ไฟล์ภาพจะถูกลบถาวร กู้คืนไม่ได้{!confirm.mock && confirm.cost != null ? ` (ภาพนี้เสียไป ${usd(confirm.cost)})` : ''}</Text>
            {confirm.path === active && <Text as="p" className="attention">{activeNote}</Text>}
            {err && <Flash variant="danger">{err}</Flash>}
          </div>
        </Dialog>
      )}
    </div>
  )
}
