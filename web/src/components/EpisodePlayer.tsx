import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Flash, FormControl, IconButton, Label, Select, Text } from '@primer/react'
import { DownloadIcon, PlayIcon, TrashIcon, VideoIcon } from '@primer/octicons-react'
import { api7, fileUrl, thumbProps, type ExportFile, type ExportJob, type TakeRef, type VersionRef } from '../api.ts'
import { ConfirmDelete } from './dialogs.tsx'
import { mainAudio } from '../../../shared/mainImage.ts'
import type { Asset, Scene } from '../../../shared/types.ts'

/** The clip a scene contributes: its chosen take, else the newest one (same rule as the export). */
function clipOf(sc: Scene) {
  const takes = (sc.data.takes as TakeRef[] | undefined) ?? []
  const pick = sc.data.activeTake as string | undefined
  return pick && takes.some((t) => t.path === pick) ? pick : takes.at(-1)?.path ?? null
}
const sbOf = (sc: Scene) => (sc.data.activeStoryboard as string | undefined) ?? ((sc.data.storyboards as VersionRef[] | undefined) ?? []).at(-1)?.path
const mmss = (s: number) => `${Math.floor(s / 60)}:${String(Math.floor(s % 60)).padStart(2, '0')}`
const mb = (n: number) => `${(n / 1024 / 1024).toFixed(1)} MB`

/** Watch the whole episode: the chosen take of every scene, one after another; and export it as one MP4. */
export function EpisodePlayer({ episodeId, scenes, audios = [], isMv = false }: { episodeId: string; scenes: Scene[]; audios?: Asset[]; isMv?: boolean }) {
  const list = scenes.map((sc, i) => ({ sc, n: i + 1, clip: clipOf(sc) }))
  const playable = list.filter((x) => x.clip)
  const [cur, setCur] = useState(0) // index into playable
  const [autoplay, setAutoplay] = useState(false)
  const video = useRef<HTMLVideoElement>(null)
  const now = playable[cur]

  useEffect(() => {
    if (autoplay) void video.current?.play().catch(() => undefined)
  }, [cur, autoplay])
  useEffect(() => {
    if (cur >= playable.length) setCur(0)
  }, [cur, playable.length])

  const jump = (i: number) => {
    setCur(i)
    setAutoplay(true)
  }
  const missing = list.filter((x) => !x.clip)
  const total = playable.reduce((s, x) => s + x.sc.duration, 0)

  return (
    <div className="ep-player">
      {playable.length === 0 ? (
        <Flash>ยังไม่มีซีนไหนมีวิดีโอ — สร้างหรือนำเข้าวิดีโอในหน้าซีนก่อน</Flash>
      ) : (
        <div className="player-layout">
          <div className="player-stage">
            <video
              ref={video}
              key={now?.clip ?? 'none'}
              src={now?.clip ? fileUrl(now.clip) : undefined}
              controls
              playsInline
              preload="auto"
              onPlay={() => setAutoplay(true)}
              onEnded={() => {
                if (cur < playable.length - 1) setCur(cur + 1)
                else setAutoplay(false)
              }}
            />
            {/* load the next clip early so the cut is quick */}
            {playable[cur + 1]?.clip && <link rel="preload" as="video" href={fileUrl(playable[cur + 1].clip!)} />}
            <div className="player-now">
              <Text weight="semibold">ซีน {now?.n} · {now?.sc.title || 'ไม่มีชื่อ'}</Text>
              <Text size="small" className="muted">คลิป {cur + 1}/{playable.length} · ทั้งตอนประมาณ {mmss(total)}</Text>
            </div>
          </div>
          <ol className="player-list" aria-label="ลำดับซีน">
            {list.map((x) => {
              const pi = playable.indexOf(x)
              const on = pi === cur && pi >= 0
              const sb = sbOf(x.sc)
              return (
                <li key={x.sc.id} className={`${on ? 'on' : ''}${x.clip ? '' : ' off'}`}>
                  <button type="button" disabled={!x.clip} onClick={() => jump(pi)} aria-current={on ? 'true' : undefined}>
                    <span className="pl-thumb">{sb ? <img {...thumbProps(sb, 160)} alt="" /> : <VideoIcon size={14} />}</span>
                    <span className="pl-text">
                      <span className="pl-title">{x.n}. {x.sc.title || 'ไม่มีชื่อ'}</span>
                      <span className="muted small">{x.clip ? `${x.sc.duration} วิ` : 'ยังไม่มีวิดีโอ — ข้าม'}</span>
                    </span>
                    {on && <PlayIcon size={14} />}
                  </button>
                </li>
              )
            })}
          </ol>
        </div>
      )}
      {missing.length > 0 && playable.length > 0 && (
        <Text as="p" size="small" className="muted">
          ข้าม {missing.length} ซีนที่ยังไม่มีวิดีโอ: {missing.map((x) => <Link key={x.sc.id} to={`scenes/${x.sc.id}#sc-video`}>{x.n}. {x.sc.title}</Link>).reduce<React.ReactNode[]>((a, el, i) => (i ? [...a, ', ', el] : [el]), [])}
        </Text>
      )}
      <ExportBox episodeId={episodeId} disabled={!playable.length} audios={audios} isMv={isMv} />
    </div>
  )
}

function ExportBox({ episodeId, disabled, audios, isMv }: { episodeId: string; disabled: boolean; audios: Asset[]; isMv: boolean }) {
  const [job, setJob] = useState<ExportJob | null>(null)
  const [files, setFiles] = useState<ExportFile[]>([])
  const [err, setErr] = useState<string | null>(null)
  const [del, setDel] = useState<ExportFile | null>(null)
  const [masterAudioId, setMasterAudioId] = useState('')
  const audioChoices = audios.filter((a) => !!mainAudio(a)?.path)
  const load = async () => {
    const r = await api7.exports(episodeId)
    setJob(r.job)
    setFiles(r.files)
    return r
  }
  useEffect(() => void load().catch((e: Error) => setErr(e.message)), [episodeId]) // eslint-disable-line react-hooks/exhaustive-deps
  const running = job?.status === 'running'
  useEffect(() => {
    if (!running) return
    const t = setInterval(() => void load().catch(() => undefined), 1500)
    return () => clearInterval(t)
  }, [running]) // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <section className="box">
      <div className="box-header row-between">
        <span>Export ทั้งตอนเป็นไฟล์เดียว</span>
        <Button
          size="small"
          leadingVisual={DownloadIcon}
          disabled={disabled || running}
          onClick={async () => {
            setErr(null)
            try {
              setJob(await api7.startExport(episodeId, masterAudioId || null))
            } catch (e) {
              setErr((e as Error).message)
            }
          }}
        >
          {running ? 'กำลัง export…' : 'Export เป็น MP4'}
        </Button>
      </div>
      <div className="box-body export-body">
        <Text as="p" size="small" className="muted">
          ต่อ take ที่เลือกของทุกซีนตามลำดับ ตัดชนตรง ๆ ไม่ใส่ fade หรือเอฟเฟกต์ · คลิปขนาดต่างกันจะถูกย่อให้พอดีกรอบของคลิปที่ใหญ่ที่สุด (ไม่ยืดภาพ) · คลิปที่ไม่มีเสียงจะใส่ความเงียบแทน
        </Text>
        {audioChoices.length > 0 && (
          <FormControl>
            <FormControl.Label>เสียงตอน Export (MV / Master Audio)</FormControl.Label>
            <Select block value={masterAudioId} onChange={(e) => setMasterAudioId(e.target.value)}>
              <Select.Option value="">ใช้เสียงจากคลิปแต่ละซีนตามเดิม</Select.Option>
              {audioChoices.map((a) => (
                <Select.Option key={a.id} value={a.id}>
                  วางเสียงมาสเตอร์ทับทั้งตอน: {a.name}
                </Select.Option>
              ))}
            </Select>
            {isMv && (
              <FormControl.Caption>
                โหมด MV: เลือกไฟล์เพลงมาสเตอร์ฉบับเต็มเพื่อให้เสียงคมชัดไร้รอยต่อเวลาตัดข้ามซีน
              </FormControl.Caption>
            )}
          </FormControl>
        )}
        {err && <Flash variant="danger">{err}</Flash>}
        {running && job && (
          <div className="pb-bar export-bar" role="progressbar" aria-valuenow={Math.round(job.progress * 100)} aria-valuemin={0} aria-valuemax={100} aria-label="ความคืบหน้าการ export">
            <span style={{ width: `${Math.round(job.progress * 100)}%` }} />
          </div>
        )}
        {job?.status === 'done' && job.masterAudioName && (
          <Text as="p" size="small" className="muted">
            Export ล่าสุดวางเสียงมาสเตอร์: {job.masterAudioName}
          </Text>
        )}
        {job?.status === 'error' && <Flash variant="danger">Export ไม่สำเร็จ: {job.error}</Flash>}
        {job && job.skipped.length > 0 && job.status !== 'error' && (
          <Text as="p" size="small" className="attention">ไม่มีวิดีโอ จึงไม่ได้ใส่: {job.skipped.join(', ')}</Text>
        )}
        {files.length > 0 && (
          <ul className="export-files">
            {files.map((f) => (
              <li key={f.path}>
                <a href={fileUrl(f.path)} download={f.name}><DownloadIcon size={14} /> {f.name}</a>
                {job?.file === f.path && <Label size="small" variant="success">ล่าสุด</Label>}
                <span className="muted small">{mb(f.size)} · {new Date(f.createdAt).toLocaleString('th-TH')}</span>
                <IconButton size="small" variant="invisible" icon={TrashIcon} aria-label={`ลบ ${f.name}`} onClick={() => setDel(f)} />
              </li>
            ))}
          </ul>
        )}
      </div>
      {del && (
        <ConfirmDelete
          what={`ไฟล์ ${del.name}`}
          detail="ไฟล์ export นี้จะถูกลบถาวร คลิปของแต่ละซีนยังอยู่ครบ export ใหม่ได้ทุกเมื่อ"
          onClose={() => setDel(null)}
          onConfirm={async () => {
            setFiles(await api7.deleteExport(episodeId, del.path))
            setDel(null)
          }}
        />
      )}
    </section>
  )
}
