import { useState } from 'react'
import { Link } from 'react-router-dom'
import { Dialog, Flash, Spinner, Text, Textarea } from '@primer/react'
import { SparklesFillIcon } from '@primer/octicons-react'
import { api2, type CanvasSuggestResponse } from '../../api.ts'
import { PromptBox, RefList, ValidationView } from '../suggest.tsx'
import { toRefItems, type CanvasRefInput } from '../../../../shared/canvas.ts'
import type { VideoMode } from '../../../../shared/validate.ts'

function AiSuggestError({ message }: { message: string }) {
  const needsLogin = /ChatGPT|ACP|ตั้งค่า|โมเดลแชต|ยังไม่ได้ติดตั้ง|คำสั่งของ agent/.test(message)
  return (
    <Flash variant="danger">
      {message}
      {needsLogin && (
        <>
          {' '}
          — <Link to="/settings#chat">ไปหน้าตั้งค่า</Link>
        </>
      )}
    </Flash>
  )
}

export function CanvasSuggestDialog({
  sceneId,
  target,
  videoMode,
  frameRole,
  hasFirstFrame,
  hasLastFrame,
  refs,
  layout,
  currentPrompt,
  storyboardContext,
  videoModel,
  onApply,
  onClose,
}: {
  sceneId: string
  target: 'storyboard' | 'frame' | 'video'
  videoMode?: VideoMode
  frameRole?: 'first' | 'last'
  hasFirstFrame?: boolean
  hasLastFrame?: boolean
  refs: CanvasRefInput[]
  layout?: string
  currentPrompt: string
  storyboardContext?: { prompt?: string; layout?: string }
  videoModel: string
  onApply: (prompt: string) => void
  onClose: () => void
}) {
  const hasExisting = !!currentPrompt.trim()
  const [mode, setMode] = useState<'fresh' | 'adapt'>(hasExisting ? 'adapt' : 'fresh')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [res, setRes] = useState<CanvasSuggestResponse | null>(null)
  const [prompt, setPrompt] = useState('')

  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api2.suggestCanvas(sceneId, {
        target,
        ...(videoMode ? { videoMode } : {}),
        ...(frameRole ? { frameRole } : {}),
        ...(hasFirstFrame !== undefined ? { hasFirstFrame } : {}),
        ...(hasLastFrame !== undefined ? { hasLastFrame } : {}),
        refs,
        ...(layout ? { layout } : {}),
        mode: hasExisting ? mode : 'fresh',
        ...(hasExisting && mode === 'adapt' ? { currentPrompt } : {}),
        ...(storyboardContext ? { storyboardContext } : {}),
        ...(note.trim() ? { userNote: note.trim() } : {}),
      })
      setRes(r)
      setPrompt((target === 'video' ? r.videoPrompt : r.storyboardPrompt) ?? '')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const apply = () => {
    if (!prompt.trim()) return
    onApply(prompt)
    onClose()
  }

  const wiredItems = toRefItems(refs)
  const missingCount = refs.filter((r) => !r.path).length

  return (
    <Dialog
      title={
        <>
          <SparklesFillIcon /> ให้ AI ช่วยคิด prompt{' '}
          {target === 'storyboard' ? 'Storyboard' : target === 'frame' ? (frameRole === 'last' ? 'End Frame' : 'ภาพเฟรม') : 'วิดีโอ'}{' '}
          (จากสายที่ต่อบน Canvas)
        </>
      }
      width="xlarge"
      onClose={onClose}
      footerButtons={
        res
          ? [
              { content: 'ยกเลิก', onClick: onClose },
              { content: 'ถามใหม่', onClick: run, disabled: busy },
              { content: 'ใช้กับ Node นี้', buttonType: 'primary', onClick: apply, disabled: busy || !prompt.trim() },
            ]
          : [
              { content: 'ยกเลิก', onClick: onClose },
              { content: busy ? 'กำลังให้ AI คิด…' : 'ให้ AI คิด', leadingVisual: SparklesFillIcon, buttonType: 'primary', onClick: run, disabled: busy },
            ]
      }
    >
      <div className="dialog-stack">
        <Text size="small" className="muted">
          AI จะอ่านข้อมูลซีน, Mood &amp; Tone, อารมณ์ตัวละคร และรายการภาพที่ต่อสายเข้า Node นี้เท่านั้น (ไม่แก้ข้อมูลในหน้าฟอร์มซีน)
        </Text>
        <Flash>
          AI จะดูภาพอ้างอิงที่ต่อสายจริง (ตัวละคร สถานที่ Landmark สูงสุด 8 ภาพ) เพื่อล็อกชุด หน้าตา ตำแหน่งวัตถุ และสัดส่วนฉาก (ครอปขอบห้องอัตโนมัติในช็อตใกล้) · หากโมเดลแชตในตั้งค่าไม่รองรับการดูภาพ ระบบจะสลับไปใช้ข้อความอย่างเดียวอัตโนมัติ
        </Flash>

        {wiredItems.length > 0 ? (
          <RefList refs={wiredItems} model={videoModel} />
        ) : (
          <Flash variant="warning">Node นี้ยังไม่ได้ต่อสายภาพอ้างอิงเข้าด้านซ้าย — AI จะเขียนแบบใช้ข้อความอย่างเดียว</Flash>
        )}
        {missingCount > 0 && (
          <Flash variant="warning">มี {missingCount} สายที่ยังไม่มีไฟล์ภาพ — แนะนำให้เพิ่ม/เลือกภาพก่อนเจนจริง</Flash>
        )}

        {hasExisting && (
          <fieldset className="mode-pick">
            <legend>จัดการ prompt เดิมใน Node</legend>
            <label className={`mode-card${mode === 'adapt' ? ' on' : ''}`}>
              <input type="radio" name="canvas-suggest-mode" checked={mode === 'adapt'} onChange={() => setMode('adapt')} />
              <span>
                <Text weight="semibold">ปรับจาก prompt เดิมให้ตรงสายที่ต่อ</Text>
                <Text size="small" className="muted">รักษาจังหวะช็อต/สไตล์เดิมไว้ แล้วปรับเลขภาพอ้างอิงและบทบาทให้ตรงกับสายที่ต่อตอนนี้</Text>
              </span>
            </label>
            <label className={`mode-card${mode === 'fresh' ? ' on' : ''}`}>
              <input type="radio" name="canvas-suggest-mode" checked={mode === 'fresh'} onChange={() => setMode('fresh')} />
              <span>
                <Text weight="semibold">เขียนใหม่ทั้งหมด</Text>
                <Text size="small" className="muted">ออกแบบ prompt ใหม่จากข้อมูลซีน + Mood &amp; Tone + สายภาพที่ต่ออยู่</Text>
              </span>
            </label>
          </fieldset>
        )}

        <div>
          <Text as="div" weight="semibold" size="small" className="field-label">
            ความต้องการเพิ่มเติมสำหรับ Node นี้ (ไม่บังคับ)
          </Text>
          <Textarea
            block
            rows={2}
            placeholder="เช่น อยากลองมุม close-up เน้นแววตา, ไม่เอา storyboard ใช้เป็นภาพบรรยากาศแทน ฯลฯ"
            value={note}
            onChange={(e) => setNote(e.target.value)}
          />
        </div>

        {busy && (
          <div className="row-gap">
            <Spinner size="small" />
            <Text size="small" className="muted">กำลังให้ AI ออกแบบ prompt…</Text>
          </div>
        )}
        {err && <AiSuggestError message={err} />}

        {res && (
          <>
            {res.notes && <Flash>{res.notes}</Flash>}
            <PromptBox
              label={
                target === 'storyboard'
                  ? `Prompt storyboard (${res.panels ?? '?'} ช่อง)`
                  : target === 'frame'
                    ? 'Prompt ภาพเฟรม (1 ภาพ)'
                    : 'Prompt วิดีโอ'
              }
              value={prompt}
              onChange={setPrompt}
              rows={target === 'video' ? 16 : 9}
            />
            {res.validation && <ValidationView v={res.validation} />}
          </>
        )}
      </div>
    </Dialog>
  )
}
