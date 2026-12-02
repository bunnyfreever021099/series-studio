import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Checkbox, Flash, Text } from '@primer/react'
import { DownloadIcon, UploadIcon } from '@primer/octicons-react'
import { api13 } from '../api.ts'

export const mb = (b: number) => (b < 1024 * 1024 ? `${Math.max(1, Math.round(b / 1024))} KB` : `${(b / 1024 / 1024).toFixed(b < 100 * 1024 * 1024 ? 1 : 0)} MB`)

/** Details page: download the whole series (data + every image and video) as one .zip. */
export function BackupBox({ seriesId, bare = false }: { seriesId: string; bare?: boolean }) {
  const [info, setInfo] = useState<{ files: number; bytes: number; exportsBytes: number } | null>(null)
  const [withExports, setWithExports] = useState(false)
  useEffect(() => void api13.backupInfo(seriesId).then(setInfo).catch(() => undefined), [seriesId])
  const size = info ? info.bytes + (withExports ? info.exportsBytes : 0) : 0
  const body = (
    <div className="box-body dialog-stack">
      <Text as="p" size="small" className="muted">
        ดาวน์โหลดทั้งเรื่องเป็นไฟล์ .zip ไฟล์เดียว: รายละเอียด ตัวละคร สถานที่ พร็อพ ชุด ตอน ซีน prompt พร้อมประวัติ ภาพ sheet storyboard วิดีโอทุก take และประวัติค่าใช้จ่าย · นำเข้าได้ที่หน้า "เรื่องทั้งหมด" บนเครื่องนี้หรือเครื่องอื่น (นำเข้าจะได้เรื่องใหม่ ไม่ทับเรื่องเดิม)
      </Text>
      <Text as="p" size="small" className="muted">ไม่รวม: แชตกับ AI ผู้ช่วย คิวที่ค้างอยู่ API key และค่าตั้งค่าของแอป</Text>
      {info && info.exportsBytes > 0 && (
        <label className="row-gap">
          <Checkbox checked={withExports} onChange={(e) => setWithExports(e.target.checked)} />
          <Text size="small">รวมไฟล์ MP4 ทั้งตอนที่ export ไว้ด้วย (+{mb(info.exportsBytes)} — สร้างใหม่ได้จากแท็บ "ดูทั้งตอน")</Text>
        </label>
      )}
      <div className="row-gap">
        <Button as="a" href={api13.backupUrl(seriesId, withExports)} leadingVisual={DownloadIcon} download>
          ดาวน์โหลด .zip
        </Button>
        {info && <Text size="small" className="muted">ภาพและวิดีโอ {info.files} ไฟล์ · ประมาณ {mb(size)}</Text>}
      </div>
    </div>
  )
  if (bare) return body
  return (
    <section className="box">
      <div className="box-header">แบ็กอัปและย้ายเรื่อง</div>
      {body}
    </section>
  )
}

/** Home page: import a backup .zip as a new series. */
export function ImportButton() {
  const nav = useNavigate()
  const pick = useRef<HTMLInputElement>(null)
  const [progress, setProgress] = useState<number | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const run = async (f: File) => {
    setErr(null)
    setProgress(0)
    try {
      const r = await api13.importSeries(f, setProgress)
      nav(`/series/${r.id}/details`)
    } catch (e) {
      setErr((e as Error).message)
      setProgress(null)
    }
  }
  return (
    <>
      <Button leadingVisual={UploadIcon} disabled={progress !== null} onClick={() => pick.current?.click()}>
        {progress === null ? 'นำเข้าจาก .zip' : progress < 1 ? `กำลังอัปโหลด ${Math.round(progress * 100)}%` : 'กำลังนำเข้า…'}
      </Button>
      <input ref={pick} type="file" accept=".zip,application/zip" hidden onChange={(e) => { const f = e.target.files?.[0]; e.target.value = ''; if (f) void run(f) }} />
      {err && <Flash variant="danger" className="import-err">{err}</Flash>}
    </>
  )
}
