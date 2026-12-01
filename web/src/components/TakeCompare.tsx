import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Flash, IconButton, Label, Text, Textarea } from '@primer/react'
import { CheckIcon, MuteIcon, PlayIcon, SquareFillIcon, StarFillIcon, StarIcon, SyncIcon, UnmuteIcon } from '@primer/octicons-react'
import { api4, fileUrl, thumbProps, type TakeNote, type TakeRef, type TakeReviewResult } from '../api.ts'

const MAX = 3
const clock = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`

/**
 * The user's verdict on one take: 0–5 stars and a short note. Saved on the scene; the AI prompt rewrite reads the
 * notes to fix what went wrong. Clicking the current star again clears the rating.
 */
export function TakeNoteEditor({ sceneId, path, value, onSaved, label, showName }: {
  sceneId: string
  path: string
  value?: TakeNote
  onSaved: (n: TakeNote | null) => void
  label?: string
  /** write the take's name before the stars (outside the compare view, where the card has no title) */
  showName?: boolean
}) {
  const [stars, setStars] = useState(value?.stars ?? 0)
  const [note, setNote] = useState(value?.note ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [err, setErr] = useState<string | null>(null)
  const saved = useRef({ stars: value?.stars ?? 0, note: value?.note ?? '' })

  const save = async (p: { stars?: number; note?: string }) => {
    setErr(null)
    setState('saving')
    try {
      const sc = await api4.setTakeNote(sceneId, path, p)
      const n = ((sc.data.takeNotes as Record<string, TakeNote> | undefined) ?? {})[path] ?? null
      saved.current = { stars: n?.stars ?? 0, note: n?.note ?? '' }
      onSaved(n)
      setState('saved')
    } catch (e) {
      setErr((e as Error).message)
      setState('idle')
    }
  }
  const rate = (n: number) => {
    const v = n === stars ? 0 : n
    setStars(v)
    void save({ stars: v })
  }

  return (
    <div className="take-note">
      <div className="take-note-head">
        {showName && label && <Text size="small" weight="semibold">{label}</Text>}
        <span className="take-stars" role="group" aria-label={`${label ?? 'take นี้'}: ให้ดาว`}>
          {[1, 2, 3, 4, 5].map((n) => (
            <IconButton
              key={n}
              size="small"
              variant="invisible"
              icon={n <= stars ? StarFillIcon : StarIcon}
              className={n <= stars ? 'on' : ''}
              aria-label={n === stars ? `ล้างดาว (ตอนนี้ ${n} ดาว)` : `ให้ ${n} ดาว`}
              aria-pressed={n <= stars}
              onClick={() => rate(n)}
            />
          ))}
        </span>
        <Text size="small" className="muted" aria-live="polite">
          {state === 'saving' ? 'กำลังบันทึก…' : state === 'saved' ? 'บันทึกแล้ว' : stars ? `${stars}/5` : 'ยังไม่ให้ดาว'}
        </Text>
      </div>
      <Textarea
        block
        rows={2}
        resize="vertical"
        value={note}
        onChange={(e) => { setNote(e.target.value); setState('idle') }}
        onBlur={(e) => { const v = e.currentTarget.value; if (v !== saved.current.note) void save({ note: v }) }}
        placeholder="ดีหรือไม่ดีตรงไหน เช่น มือเพี้ยนวิที่ 6, ชุดผิดสี — AI ใช้โน้ตนี้ตอนเขียน prompt ใหม่"
        aria-label={`โน้ตของ ${label ?? 'take นี้'}`}
      />
      {err && <Flash variant="danger">{err}</Flash>}
    </div>
  )
}

/** Play 2–3 takes side by side, next to the storyboard, in step; rate and note each, pick the one to use. */
export function TakeCompare({ sceneId, takes, active, storyboard, reviews, notes, onSetActive, onNoted, onClose }: {
  sceneId: string
  takes: TakeRef[]
  active?: string
  storyboard: string | null
  reviews: Record<string, TakeReviewResult>
  notes: Record<string, TakeNote>
  onSetActive: (path: string) => void
  onNoted: (path: string, n: TakeNote | null) => void
  onClose: () => void
}) {
  const newest = [...takes].reverse()
  const [picked, setPicked] = useState<string[]>(() => {
    const first = active && takes.some((t) => t.path === active) ? [active] : []
    return [...first, ...newest.map((t) => t.path).filter((p) => p !== active)].slice(0, MAX)
  })
  const [sound, setSound] = useState<string | null>(() => picked[0] ?? null)
  const [playing, setPlaying] = useState(false)
  const [t, setT] = useState(0)
  const [dur, setDur] = useState(0)
  const vids = useRef(new Map<string, HTMLVideoElement>())
  const shown = takes.filter((x) => picked.includes(x.path)).sort((a, b) => picked.indexOf(a.path) - picked.indexOf(b.path))
  const master = shown.find((x) => x.path === sound)?.path ?? shown[0]?.path

  const all = (f: (v: HTMLVideoElement) => void) => shown.forEach((x) => { const v = vids.current.get(x.path); if (v) f(v) })
  const play = () => { all((v) => void v.play().catch(() => undefined)); setPlaying(true) }
  const pause = () => { all((v) => v.pause()); setPlaying(false) }
  const seek = (s: number) => { all((v) => { v.currentTime = Math.min(s, v.duration || s) }); setT(s) }
  const restart = () => { seek(0); play() }
  const toggle = (path: string) =>
    setPicked((cur) => (cur.includes(path) ? cur.filter((p) => p !== path) : cur.length >= MAX ? cur : [...cur, path]))

  // a newly shown take joins at the current time, paused like the others
  useEffect(() => {
    pause()
    seek(0)
    if (sound && !picked.includes(sound)) setSound(picked[0] ?? null)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [picked.join('|')])

  return (
    <Dialog title="เทียบ take" width="xlarge" className="take-compare" onClose={() => { pause(); onClose() }}>
      <div className="dialog-stack">
        <div className="compare-pick" role="group" aria-label={`เลือก take ที่จะเทียบ (สูงสุด ${MAX})`}>
          <Text size="small" className="muted">เลือกได้สูงสุด {MAX}:</Text>
          {newest.map((x) => {
            const on = picked.includes(x.path)
            return (
              <Button key={x.path} size="small" variant={on ? 'primary' : 'default'} leadingVisual={on ? CheckIcon : undefined} aria-pressed={on} disabled={!on && picked.length >= MAX} onClick={() => toggle(x.path)}>
                {x.name}
              </Button>
            )
          })}
        </div>

        <div className="compare-controls">
          {playing ? (
            <Button size="small" leadingVisual={SquareFillIcon} onClick={pause}>หยุด</Button>
          ) : (
            <Button size="small" variant="primary" leadingVisual={PlayIcon} disabled={!shown.length} onClick={play}>เล่นพร้อมกัน</Button>
          )}
          <IconButton size="small" icon={SyncIcon} aria-label="เริ่มใหม่ทุกคลิป" onClick={restart} disabled={!shown.length} />
          <input
            type="range"
            className="compare-scrub"
            min={0}
            max={dur || 0}
            step={0.04}
            value={Math.min(t, dur || 0)}
            onChange={(e) => { pause(); seek(Number(e.target.value)) }}
            aria-label="เลื่อนเวลาทุกคลิปพร้อมกัน"
          />
          <span className="mono small compare-clock">{clock(t)} / {clock(dur)}</span>
        </div>

        <div className={`compare-grid n${shown.length + (storyboard ? 1 : 0)}`}>
          {storyboard && (
            <figure className="compare-card sb">
              <figcaption><b>Storyboard</b></figcaption>
              <a href={fileUrl(storyboard)} target="_blank" rel="noreferrer"><img {...thumbProps(storyboard, 640)} alt="storyboard ของซีน" /></a>
            </figure>
          )}
          {shown.map((x) => {
            const r = reviews[x.path]
            const inUse = x.path === active
            return (
              <figure key={x.path} className={`compare-card${inUse ? ' on' : ''}`}>
                <figcaption>
                  <b>{x.name}</b>
                  {x.mock && <Label size="small">ทดสอบ</Label>}
                  {r && <Label size="small" variant={r.score >= 8 ? 'success' : r.score >= 5 ? 'attention' : 'danger'} title="คะแนนจากการตรวจกับ storyboard">ตรวจ {r.score}/10</Label>}
                  <span className="spacer" />
                  <IconButton
                    size="small"
                    variant="invisible"
                    icon={x.path === sound ? UnmuteIcon : MuteIcon}
                    aria-label={x.path === sound ? `กำลังฟังเสียงของ ${x.name}` : `ฟังเสียงของ ${x.name}`}
                    aria-pressed={x.path === sound}
                    onClick={() => setSound(x.path)}
                  />
                </figcaption>
                <video
                  ref={(v) => { if (v) vids.current.set(x.path, v); else vids.current.delete(x.path) }}
                  src={fileUrl(x.path)}
                  muted={x.path !== sound}
                  playsInline
                  preload="auto"
                  onClick={() => (playing ? pause() : play())}
                  onLoadedMetadata={(e) => { const len = e.currentTarget.duration || 0; setDur((d) => Math.max(d, len)) }}
                  onTimeUpdate={(e) => { if (x.path === master) setT(e.currentTarget.currentTime) }}
                  onEnded={() => { if (x.path === master) setPlaying(false) }}
                />
                {r?.summary && <Text as="p" size="small" className="muted compare-summary">{r.summary}</Text>}
                <TakeNoteEditor key={x.path} sceneId={sceneId} path={x.path} value={notes[x.path]} label={x.name} onSaved={(n) => onNoted(x.path, n)} />
                {inUse ? (
                  <Text size="small" className="compare-inuse"><StarFillIcon size={12} /> take ที่ใช้ในตอน</Text>
                ) : (
                  <Button size="small" leadingVisual={StarIcon} onClick={() => onSetActive(x.path)}>ใช้ take นี้</Button>
                )}
              </figure>
            )
          })}
        </div>
        {!shown.length && <Text as="p" className="muted">เลือก take ด้านบนอย่างน้อย 1 อัน</Text>}
        <Text as="p" size="small" className="muted">กดที่คลิปเพื่อเล่นหรือหยุดทุกคลิป · เสียงมาจากคลิปที่เลือกลำโพงไว้ · โน้ตบันทึกเองเมื่อคลิกออกจากช่อง</Text>
      </div>
    </Dialog>
  )
}
