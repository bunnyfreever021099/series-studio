import { useEffect, useId, useState, type ReactNode } from 'react'
import { Button, Checkbox, Dialog, Flash, FormControl, Spinner, Text, Textarea } from '@primer/react'
import { CopyIcon, CheckIcon, AlertIcon, XCircleFillIcon, CheckCircleFillIcon, SparklesFillIcon } from '@primer/octicons-react'
import { Link } from 'react-router-dom'
import { api2, thumbProps, type AssetSuggestion, type SceneSuggestion, type PartRef, type CanvasSuggestResponse } from '../api.ts'
import { ASSET_META, type AssetKind } from '../../../shared/fields.ts'
import { normalizeVideoMode, refTag, type ValidationResult } from '../../../shared/validate.ts'
import type { Data } from '../../../shared/types.ts'

const show = (v: unknown) => (v == null ? '' : Array.isArray(v) ? v.join(', ') : String(v))
const fieldLabel = (kind: AssetKind, key: string) =>
  ASSET_META[kind].fields.flatMap((g) => g.fields).find((f) => f.key === key)?.label ?? key

function AiError({ message }: { message: string }) {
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

/** Ask the AI for field values + sheet prompt; the user ticks what to keep. */
export function SuggestAssetDialog({
  assetId, kind, existingLandmarks, current, onApply, onClose,
}: {
  assetId: string
  kind: AssetKind
  existingLandmarks: string[]
  /** the asset's current field values, shown next to each suggestion */
  current: Data
  onApply: (patch: Data) => void
  onClose: () => void
}) {
  const videoMode = normalizeVideoMode(current.videoMode, !!(current.lastFrame as { path?: string } | null | undefined)?.path)
  const [mode, setMode] = useState<'follow' | 'fresh'>('follow')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [res, setRes] = useState<AssetSuggestion | null>(null)
  const [pick, setPick] = useState<Record<string, boolean>>({})
  const [prompt, setPrompt] = useState('')
  const [landmarks, setLandmarks] = useState<Record<string, boolean>>({})

  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api2.suggestAsset(assetId, note.trim() || undefined, mode)
      setRes(r)
      setPrompt(r.prompt)
      setPick(Object.fromEntries(Object.keys(r.fields).map((k) => [k, true])))
      setLandmarks(Object.fromEntries((r.landmarks ?? []).filter((l) => mode === 'fresh' || !existingLandmarks.includes(l)).map((l) => [l, true])))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const apply = () => {
    // a location whose picture kind is not chosen yet gets no prompt from the AI: keep the one already there
    const patch: Data = prompt.trim() ? { sheetPrompt: prompt } : {}
    for (const [k, on] of Object.entries(pick)) if (on && res) patch[k] = res.fields[k]
    const newLm = Object.entries(landmarks).filter(([, on]) => on).map(([l]) => l)
    // follow: add to the user's landmarks · fresh: the ticked set replaces them
    if (mode === 'fresh' && Object.keys(landmarks).length) patch.landmarks = newLm
    else if (newLm.length) patch.landmarks = [...existingLandmarks, ...newLm]
    onApply(patch)
    onClose()
  }

  return (
    <Dialog
      title={<><SparklesFillIcon /> ให้ AI ช่วยกรอก &amp; เขียน prompt</>}
      width="xlarge"
      onClose={onClose}
      footerButtons={
        res
          ? [
              { content: 'ยกเลิก', onClick: onClose },
              { content: 'ถามใหม่', onClick: run, disabled: busy },
              { content: 'ใช้ที่เลือก', buttonType: 'primary', onClick: apply, disabled: busy },
            ]
          : [
              { content: 'ยกเลิก', onClick: onClose },
              { content: busy ? 'AI กำลังคิด…' : 'ให้ AI แนะนำ', buttonType: 'primary', onClick: run, disabled: busy },
            ]
      }
    >
      <div className="dialog-stack">
        <fieldset className="mode-pick">
          <legend>แบบไหน</legend>
          {([
            ['follow', 'ตามข้อมูลที่กรอก', 'ทุกช่องที่คุณกรอกไว้ใช้ตามเดิม (เช่น ผมดำ ก็ผมดำ) AI เติมเฉพาะช่องที่ว่าง แล้วเขียน prompt ตามข้อมูลนั้น'],
            ['fresh', 'แนะนำใหม่ทั้งหมด', 'AI ออกแบบใหม่ทุกช่องโดยไม่ยึดค่าที่กรอกไว้ คุณเลือกเองว่าจะแทนช่องไหน'],
          ] as const).map(([m, title, desc]) => (
            <label key={m} className={`mode-card${mode === m ? ' on' : ''}`}>
              <input
                type="radio"
                name="suggest-mode"
                value={m}
                checked={mode === m}
                disabled={busy}
                onChange={() => { setMode(m); setRes(null) }}
              />
              <span>
                <b>{title}</b>
                <span className="muted small">{desc}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <FormControl>
          <FormControl.Label>บอก AI เพิ่ม (ไม่บังคับ)</FormControl.Label>
          <Textarea block rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น อยากให้ดูลึกลับ ผมยาวสีเงิน / สถานที่สไตล์ญี่ปุ่น มี 2 ชั้น" />
          <FormControl.Caption>ยังไม่มีอะไรถูกบันทึกจนกว่าจะกด "ใช้ที่เลือก"</FormControl.Caption>
        </FormControl>
        {busy && <Text className="muted"><Spinner size="small" /> กำลังถาม AI… (ราว 10–40 วินาที)</Text>}
        {err && <AiError message={err} />}
        {res && (
          <>
            {res.notes && <Text as="p" className="muted">{res.notes}</Text>}
            {Object.keys(res.fields).length > 0 ? (
              <section className="box">
                <div className="box-header">{mode === 'fresh' ? 'ค่าใหม่ที่ AI เสนอ (ติ๊กช่องที่จะแทน)' : 'ค่าที่ AI เติมให้ช่องว่าง (ติ๊กเฉพาะที่จะใช้)'}</div>
                <div className="box-body suggest-fields">
                  {Object.entries(res.fields).map(([k, v]) => {
                    const cur = show(current[k])
                    return (
                      <label key={k} className="suggest-row">
                        <Checkbox checked={!!pick[k]} onChange={(e) => setPick({ ...pick, [k]: e.target.checked })} />
                        <span className="suggest-key">{fieldLabel(kind, k)}</span>
                        <span className="suggest-val">
                          {mode === 'fresh' && cur && cur !== show(v) && <span className="suggest-old">{cur}</span>}
                          {show(v)}
                        </span>
                      </label>
                    )
                  })}
                  {mode === 'fresh' && Object.entries(pick).some(([, on]) => !on) && (
                    <Text as="p" size="small" className="attention">prompt ด้านล่างเขียนจากค่าใหม่ทุกช่อง — ช่องที่ไม่ติ๊กอาจไม่ตรงกับ prompt แก้ prompt ให้ตรงก่อนกดใช้</Text>
                  )}
                </div>
              </section>
            ) : (
              <Text as="p" className="muted">ทุกช่องกรอกครบแล้ว AI เขียนแค่ prompt</Text>
            )}
            {Object.keys(landmarks).length > 0 && (
              <section className="box">
                <div className="box-header">{mode === 'fresh' ? 'Landmark ชุดใหม่ (แทนของเดิม ติ๊กที่จะเก็บ)' : 'Landmark ใหม่ที่ AI เสนอ'}</div>
                <div className="box-body check-row">
                  {Object.entries(landmarks).map(([l, on]) => (
                    <label key={l} className="check-chip">
                      <Checkbox checked={on} onChange={(e) => setLandmarks({ ...landmarks, [l]: e.target.checked })} />
                      {l}
                    </label>
                  ))}
                </div>
              </section>
            )}
            <FormControl>
              <FormControl.Label>{kind === 'locations' ? `Prompt สำหรับสร้างภาพ${current.sheetKind === 'layout' ? 'ทรง (Isometric)' : 'หน้าตา (Master Image)'} · แก้ได้` : 'Prompt สำหรับสร้าง sheet (แก้ได้)'}</FormControl.Label>
              <Textarea block rows={10} className="mono-area" value={prompt} onChange={(e) => setPrompt(e.target.value)} />
            </FormControl>
          </>
        )}
      </div>
    </Dialog>
  )
}

/** Ask the AI for empty/fresh scene mood & acting fields plus storyboard + video prompts; user ticks what to apply. */
export function SuggestSceneDialog({
  sceneId, current = {}, cast = [], onApply, onClose,
}: {
  sceneId: string
  current?: Data
  cast?: { id: string; name: string }[]
  onApply: (patch: Data) => void
  onClose: () => void
}) {
  const videoMode = normalizeVideoMode(current.videoMode, !!(current.lastFrame as { path?: string } | null | undefined)?.path)
  const [mode, setMode] = useState<'follow' | 'fresh'>('follow')
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [res, setRes] = useState<SceneSuggestion | null>(null)
  const [pickMoodTags, setPickMoodTags] = useState(true)
  const [pickMoodNote, setPickMoodNote] = useState(true)
  const [pickActing, setPickActing] = useState<Record<string, boolean>>({})

  const run = async () => {
    setBusy(true)
    setErr(null)
    try {
      const r = await api2.suggestScene(sceneId, note.trim() || undefined, mode)
      setRes(r)
      setPickMoodTags(Boolean(r.moodTags?.length))
      setPickMoodNote(Boolean(r.moodNote))
      setPickActing(Object.fromEntries(Object.keys(r.acting ?? {}).map((id) => [id, true])))
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  const curTags = Array.isArray(current.moodTags) ? (current.moodTags as unknown[]).map((x) => String(x).trim()).filter(Boolean).join(', ') : ''
  const curMoodNote = typeof current.moodNote === 'string' ? current.moodNote.trim() : ''
  const curActing = (current.acting && typeof current.acting === 'object' && !Array.isArray(current.acting) ? current.acting : {}) as Record<string, string>
  const castNames = Object.fromEntries(cast.map((c) => [c.id, c.name]))
  const hasSuggestedFields = Boolean(res && (res.moodTags?.length || res.moodNote || Object.keys(res.acting ?? {}).length))

  const apply = () => {
    if (!res) return
    const resMode = res.videoMode ?? videoMode
    const patch: Data = { videoPrompt: res.videoPrompt }
    if (resMode === 'reference') {
      patch.storyboardPrompt = res.storyboardPrompt
      patch.panels = res.panels
    } else if (resMode === 'image') {
      if (res.firstFramePrompt !== undefined) patch.firstFramePrompt = res.firstFramePrompt
    } else {
      if (res.firstFramePrompt !== undefined) patch.firstFramePrompt = res.firstFramePrompt
      if (res.lastFramePrompt !== undefined) patch.lastFramePrompt = res.lastFramePrompt
    }
    if (pickMoodTags && res.moodTags?.length) patch.moodTags = res.moodTags
    if (pickMoodNote && res.moodNote) patch.moodNote = res.moodNote
    const pickedActingEntries = Object.entries(res.acting ?? {}).filter(([cid]) => pickActing[cid])
    if (pickedActingEntries.length) {
      patch.acting = { ...curActing, ...Object.fromEntries(pickedActingEntries) }
    }
    onApply(patch)
    onClose()
  }

  const modeLabel =
    videoMode === 'image' ? 'ภาพตั้งต้น + วิดีโอ (Image)' : videoMode === 'start-end' ? 'เฟรม Start → End + วิดีโอ' : 'storyboard + วิดีโอ (Reference)'

  return (
    <Dialog
      title={<><SparklesFillIcon /> สร้าง prompt {modeLabel}</>}
      width="xlarge"
      onClose={onClose}
      footerButtons={
        res
          ? [
              { content: 'ยกเลิก', onClick: onClose },
              { content: 'ถามใหม่', onClick: run, disabled: busy },
              {
                content: 'ใช้ที่เลือก',
                buttonType: 'primary',
                disabled: busy,
                onClick: apply,
              },
            ]
          : [
              { content: 'ยกเลิก', onClick: onClose },
              { content: busy ? 'AI กำลังคิด…' : 'ให้ AI เขียน', buttonType: 'primary', onClick: run, disabled: busy },
            ]
      }
    >
      <div className="dialog-stack">
        <fieldset className="mode-pick">
          <legend>แบบไหน</legend>
          {([
            ['follow', 'ตามข้อมูลที่กรอก', 'คง Mood & Tone และการแสดงที่คุณกรอกไว้ เติมให้เฉพาะช่องที่ยังว่าง แล้วเขียน prompt ตามนั้น'],
            ['fresh', 'แนะนำใหม่ทั้งหมด', 'ให้ AI แนะนำ Mood & Tone, บรรยากาศ และการแสดงใหม่ทั้งหมด คุณติ๊กเลือกเองว่าจะแทนช่องไหน'],
          ] as const).map(([m, title, desc]) => (
            <label key={m} className={`mode-card${mode === m ? ' on' : ''}`}>
              <input
                type="radio"
                name="scene-suggest-mode"
                value={m}
                checked={mode === m}
                disabled={busy}
                onChange={() => { setMode(m); setRes(null) }}
              />
              <span>
                <b>{title}</b>
                <span className="muted small">{desc}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <FormControl>
          <FormControl.Label>บอก AI เพิ่ม (ไม่บังคับ)</FormControl.Label>
          <Textarea block rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น เปิดด้วยช็อตกว้าง จบที่ close-up หน้านางเอก · อยากได้อารมณ์ตึงเครียด แสงฝนตกตอนค่ำ" />
          <FormControl.Caption>ใช้รายละเอียดซีน บทพูด ตัวละคร สถานที่ landmark และพร็อพที่เลือกไว้ · ช่วยแนะนำ Mood &amp; Tone, บรรยากาศ และอารมณ์ตัวละครลงช่องที่ยังว่างได้ด้วย · AI ใช้บทพูดตามที่คุณเขียนเท่านั้น</FormControl.Caption>
        </FormControl>
        <Flash>
          AI จะดูภาพอ้างอิงจริง (ตัวละคร สถานที่ Landmark สูงสุด 8 ภาพ) เพื่อล็อกชุด หน้าตา ตำแหน่งวัตถุ และสัดส่วนฉาก (ครอปขอบห้องอัตโนมัติในช็อตใกล้) · หากโมเดลแชตในตั้งค่าไม่รองรับการดูภาพ ระบบจะสลับไปใช้ข้อความอย่างเดียวอัตโนมัติ
        </Flash>
        {busy && <Text className="muted"><Spinner size="small" /> กำลังถาม AI และตรวจ prompt… (ราว 20–60 วินาที)</Text>}
        {err && <AiError message={err} />}
        {res && (
          <>
            {res.notes && <Text as="p" className="muted">{res.notes}</Text>}
            {hasSuggestedFields && (
              <section className="box">
                <div className="box-header">
                  {mode === 'fresh' ? 'Mood & Tone และการแสดงใหม่ที่ AI เสนอ (ติ๊กช่องที่จะแทน)' : 'Mood & Tone และการแสดงที่ AI เติมให้ช่องว่าง (ติ๊กช่องที่จะกรอกลงซีน)'}
                </div>
                <div className="box-body suggest-fields">
                  {res.moodTags && res.moodTags.length > 0 && (
                    <label className="suggest-row">
                      <Checkbox checked={pickMoodTags} onChange={(e) => setPickMoodTags(e.target.checked)} />
                      <span className="suggest-key">Mood &amp; Tone ของซีน</span>
                      <span className="suggest-val">
                        {mode === 'fresh' && curTags && curTags !== res.moodTags.join(', ') && <span className="suggest-old">{curTags}</span>}
                        {res.moodTags.join(', ')}
                      </span>
                    </label>
                  )}
                  {res.moodNote && (
                    <label className="suggest-row">
                      <Checkbox checked={pickMoodNote} onChange={(e) => setPickMoodNote(e.target.checked)} />
                      <span className="suggest-key">บรรยากาศ แสง สี จังหวะ และเสียง</span>
                      <span className="suggest-val">
                        {mode === 'fresh' && curMoodNote && curMoodNote !== res.moodNote && <span className="suggest-old">{curMoodNote}</span>}
                        {res.moodNote}
                      </span>
                    </label>
                  )}
                  {Object.entries(res.acting ?? {}).map(([cid, cue]) => {
                    const prev = (curActing[cid] ?? '').trim()
                    return (
                      <label key={cid} className="suggest-row">
                        <Checkbox checked={!!pickActing[cid]} onChange={(e) => setPickActing({ ...pickActing, [cid]: e.target.checked })} />
                        <span className="suggest-key">การแสดงของ {castNames[cid] ?? cid}</span>
                        <span className="suggest-val">
                          {mode === 'fresh' && prev && prev !== cue && <span className="suggest-old">{prev}</span>}
                          {cue}
                        </span>
                      </label>
                    )
                  })}
                </div>
              </section>
            )}
            {(() => {
              const resMode = res.videoMode ?? videoMode
              if (resMode === 'image') {
                return (
                  <>
                    <PromptBox
                      label="Prompt ภาพตั้งต้น (Image)"
                      value={res.firstFramePrompt ?? ''}
                      onChange={(v) => setRes({ ...res, firstFramePrompt: v })}
                      rows={6}
                    />
                    <PromptBox
                      label="Prompt วิดีโอ (Image-to-Video)"
                      value={res.videoPrompt}
                      onChange={(v) => setRes({ ...res, videoPrompt: v })}
                      rows={16}
                    />
                  </>
                )
              }
              if (resMode === 'start-end') {
                return (
                  <>
                    <PromptBox
                      label="Prompt เฟรมเริ่มต้น (Start Frame)"
                      value={res.firstFramePrompt ?? ''}
                      onChange={(v) => setRes({ ...res, firstFramePrompt: v })}
                      rows={6}
                    />
                    <PromptBox
                      label="Prompt เฟรมสิ้นสุด (End Frame)"
                      value={res.lastFramePrompt ?? ''}
                      onChange={(v) => setRes({ ...res, lastFramePrompt: v })}
                      rows={6}
                    />
                    <PromptBox
                      label="Prompt วิดีโอ (Start → End)"
                      value={res.videoPrompt}
                      onChange={(v) => setRes({ ...res, videoPrompt: v })}
                      rows={16}
                    />
                  </>
                )
              }
              return (
                <>
                  <RefList refs={res.refs} />
                  <PromptBox label={`Prompt storyboard (${res.panels} ช่อง)`} value={res.storyboardPrompt} onChange={(v) => setRes({ ...res, storyboardPrompt: v })} rows={8} />
                  <PromptBox label="Prompt วิดีโอ" value={res.videoPrompt} onChange={(v) => setRes({ ...res, videoPrompt: v })} rows={18} />
                </>
              )
            })()}
            <ValidationView v={res.validation} />
          </>
        )}
      </div>
    </Dialog>
  )
}

const PART_KIND: Record<string, string> = {
  storyboard: 'storyboard', prevframe: 'เฟรมสุดท้ายของซีนก่อน', character: 'ตัวละคร', location: 'ภาพหน้าตาสถานที่', landmark: 'จุด', prop: 'พร็อพ', custom: 'ภาพอื่น',
}
const partKind = (r: { kind: string; layer?: string }) =>
  r.kind === 'location' && r.layer ? (r.layer === 'iso' ? 'ภาพทรงสถานที่' : 'ผังสถานที่') : (PART_KIND[r.kind] ?? r.kind)

/**
 * Write ONE prompt of the scene (video or storyboard) on its own. The user picks which images the AI looks at and
 * writes about; the images switched off are saved on the scene (data.refOff) so the clip is made with the same set.
 */
export function SuggestPartDialog({
  sceneId, target, onSetOff, onApply, onClose,
}: {
  sceneId: string
  target: 'video' | 'storyboard'
  /** save the keys of the images switched off (before the AI is asked) */
  onSetOff: (off: string[]) => Promise<void>
  onApply: (prompt: string) => void
  onClose: () => void
}) {
  const [refs, setRefs] = useState<PartRef[] | null>(null)
  const [on, setOn] = useState<Record<string, boolean>>({})
  const [note, setNote] = useState('')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [res, setRes] = useState<CanvasSuggestResponse | null>(null)
  const [text, setText] = useState('')
  const title = target === 'video' ? 'วิดีโอ' : 'storyboard'

  useEffect(() => {
    let live = true
    api2.scenePartRefs(sceneId)
      .then((r) => {
        if (!live) return
        setRefs(r)
        setOn(Object.fromEntries(r.map((x) => [x.key, x.on])))
      })
      .catch((e: Error) => live && setErr(e.message))
    return () => { live = false }
  }, [sceneId])

  const shown = (refs ?? []).filter((r) => !(target === 'storyboard' && r.kind === 'storyboard'))
  const usedCount = shown.filter((r) => on[r.key]).length

  const run = async () => {
    if (!refs) return
    setBusy(true)
    setErr(null)
    setRes(null)
    try {
      await onSetOff(refs.filter((r) => !on[r.key]).map((r) => r.key))
      const r = await api2.suggestPart(sceneId, { target, note: note.trim() || undefined })
      setRes(r)
      setText((target === 'video' ? r.videoPrompt : r.storyboardPrompt) ?? '')
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog title={`ให้ AI เขียน prompt ${title} อย่างเดียว`} width="large" onClose={onClose} footerButtons={[
      { buttonType: 'default', content: 'ปิด', onClick: onClose },
      { buttonType: 'default', content: 'บันทึกภาพที่เลือก', disabled: busy || !refs, onClick: async () => { if (!refs) return; await onSetOff(refs.filter((r) => !on[r.key]).map((r) => r.key)); onClose() } },
      { buttonType: 'default', content: res ? 'เขียนใหม่' : 'ให้ AI เขียน', disabled: busy || !refs, onClick: () => void run() },
      ...(res ? [{ buttonType: 'primary' as const, content: 'ใช้ prompt นี้', disabled: !text.trim(), onClick: () => { onApply(text.trim()); onClose() } }] : []),
    ]}>
      <div className="suggest-body">
        <Text as="p" className="muted">
          เขียนเฉพาะ prompt {title} (ไม่แตะ Mood, การแสดง และ prompt ส่วนอื่น) · เลือกภาพที่ AI จะดูและเขียนถึง
        </Text>
        <fieldset className="suggest-fieldset">
          <legend className="small">ภาพที่ใช้ ({usedCount}/{shown.length})</legend>
          {!refs && !err && <Text className="muted"><Spinner size="small" /> กำลังโหลดภาพ…</Text>}
          {shown.map((r) => (
            <label key={r.key} className="suggest-row">
              <Checkbox checked={!!on[r.key]} onChange={(e) => setOn({ ...on, [r.key]: e.target.checked })} />
              <span className="chip-thumb">{r.path ? <img {...thumbProps(r.path, 160)} alt="" /> : null}</span>
              <span className="suggest-key">{partKind(r)}{r.kind !== 'storyboard' && r.kind !== 'prevframe' ? ` · ${r.name}` : ''}</span>
              {!r.path && <Text size="small" className="muted">ไม่มีภาพ — ใช้แค่ชื่อ</Text>}
            </label>
          ))}
        </fieldset>
        <Text as="p" size="small" className="muted">
          ภาพที่ไม่ติ๊กจะไม่ถูกส่งให้ AI และไม่ถูกแนบตอนสร้างวิดีโอของซีนนี้ · ภาพของสถานที่ (หน้าตา ทรง ผัง) และรูปของจุด คือช่องเดียวกับช่อง “ส่ง…” ในส่วนสถานที่ของแท็บ 1 (เอาติ๊กรูปจุดออก จุดนั้นยังอยู่ในซีน) · กด “บันทึกภาพที่เลือก” เพื่อเปลี่ยนเฉพาะภาพ โดยไม่ให้ AI เขียน prompt ใหม่
        </Text>
        <FormControl>
          <FormControl.Label>บอก AI เพิ่ม (ไม่บังคับ)</FormControl.Label>
          <Textarea block rows={2} value={note} onChange={(e) => setNote(e.target.value)} placeholder="เช่น เปิดด้วยช็อตกว้าง จบที่ close-up · ตัดให้สั้นลง" />
        </FormControl>
        {busy && <Text className="muted"><Spinner size="small" /> กำลังถาม AI และตรวจ prompt… (ราว 20–60 วินาที)</Text>}
        {err && <AiError message={err} />}
        {res && (
          <>
            {res.notes && <Text as="p" className="muted">{res.notes}</Text>}
            <PromptBox
              label={target === 'video' ? `Prompt วิดีโอ (${text.trim() ? text.trim().split(/\s+/).length : 0} คำ)` : `Prompt storyboard${res.panels ? ` (${res.panels} ช่อง)` : ''}`}
              value={text}
              onChange={setText}
              rows={target === 'video' ? 12 : 8}
            />
            {res.validation && <ValidationView v={res.validation} />}
          </>
        )}
      </div>
    </Dialog>
  )
}

/** model: the video model in Settings — decides how the prompt names each image (@img3 / Image 3 / in words) */
export function RefList({ refs, model = '' }: { refs: { n: number; kind: string; name: string; layer?: string }[]; model?: string }) {
  const kindTh: Record<string, string> = { storyboard: 'storyboard', prevframe: 'เฟรมสุดท้ายของ', character: 'ภาพหลักตัวละคร', location: 'ภาพหน้าตาสถานที่', landmark: 'ภาพ landmark', prop: 'ภาพหลักพร็อพ', custom: 'ภาพอ้างอิงเพิ่มเติม' }
  return (
    <div className="ref-list">
      <Text size="small" weight="semibold">ภาพที่ส่งไป:</Text>
      {refs.map((r) => (
        <span key={r.n} className="ref-chip">
          <b>{refTag(model, r.n) ?? `ภาพที่ ${r.n}`}</b> {r.kind === 'location' && r.layer ? (r.layer === 'iso' ? 'ภาพทรงสถานที่' : 'ผังสถานที่') : kindTh[r.kind]}{r.kind === 'prevframe' ? ` ${r.name}` : r.kind !== 'storyboard' ? ` · ${r.name}` : ''}
        </span>
      ))}
    </div>
  )
}

export function PromptBox({ label, value, onChange, rows = 8, placeholder, actions }: { label: string; value: string; onChange: (v: string) => void; rows?: number; placeholder?: string; actions?: ReactNode }) {
  const [copied, setCopied] = useState(false)
  const id = useId()
  return (
    <div className="prompt-box">
      <div className="row-between">
        <Text as="label" htmlFor={id} weight="semibold" size="small">{label}</Text>
        <span className="row-gap">
        {actions}
        <Button
          size="small"
          variant="invisible"
          aria-label={copied ? 'คัดลอกแล้ว' : `คัดลอก ${label}`}
          leadingVisual={copied ? CheckIcon : CopyIcon}
          disabled={!value}
          onClick={async () => {
            await navigator.clipboard.writeText(value)
            setCopied(true)
            setTimeout(() => setCopied(false), 1500)
          }}
        >
          {copied ? 'คัดลอกแล้ว' : 'คัดลอก'}
        </Button>
        </span>
      </div>
      <Textarea id={id} block rows={rows} resize="vertical" className="mono-area" value={value} placeholder={placeholder} onChange={(e) => onChange(e.target.value)} />
    </div>
  )
}

export function ValidationView({ v }: { v: ValidationResult }) {
  if (!v.errors.length && !v.warnings.length)
    return (
      <Text className="success" size="small">
        <CheckCircleFillIcon /> prompt ผ่านการตรวจครบ
      </Text>
    )
  return (
    <div className="validation">
      {v.errors.map((e) => (
        <div key={e} className="danger"><XCircleFillIcon size={12} /> {e}</div>
      ))}
      {v.warnings.map((w) => (
        <div key={w} className="attention"><AlertIcon size={12} /> {w}</div>
      ))}
    </div>
  )
}
