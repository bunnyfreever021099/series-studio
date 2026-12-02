import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Flash, FormControl, Heading, Label, Text, TextInput, Textarea } from '@primer/react'
import { BackupBox } from '../components/Backup.tsx'
import { ImageIcon, TrashIcon, UploadIcon } from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { FieldForm, SaveIndicator } from '../components/inputs.tsx'
import { ConfirmDelete } from '../components/dialogs.tsx'
import { SERIES_FIELDS } from '../../../shared/fields.ts'
import { api, api3, fileUrl, thumbProps } from '../api.ts'
import { useAutosave } from '../hooks.ts'
import type { Data } from '../../../shared/types.ts'

export default function DetailsPage() {
  const { series, setSeries } = useSeries()
  const nav = useNavigate()
  const [del, setDel] = useState(false)
  const [spend, setSpend] = useState<{ count: number; usd: number } | null>(null)
  const coverInput = useRef<HTMLInputElement>(null)
  const [coverBusy, setCoverBusy] = useState(false)
  const [coverDrag, setCoverDrag] = useState(false)
  const [coverErr, setCoverErr] = useState<string | null>(null)
  useEffect(() => void api3.seriesGenerations(series.id).then((r) => setSpend(r.spend)).catch(() => undefined), [series.id])
  const save = useAutosave<{ title?: string; data?: Data }>(async (p) => setSeries(await api.updateSeries(series.id, p)))

  const patch = (p: { title?: string; data?: Data }) => {
    setSeries({ ...series, title: p.title ?? series.title, data: { ...series.data, ...p.data } })
    save.queue(p)
  }

  const uploadCover = async (list: File[]) => {
    const file = list.find((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name)) ?? list[0]
    if (!file) return
    setCoverErr(null)
    setCoverBusy(true)
    try {
      await save.flush()
      setSeries(await api.uploadSeriesCover(series.id, file))
    } catch (e) {
      setCoverErr((e as Error).message)
    } finally {
      setCoverBusy(false)
      if (coverInput.current) coverInput.current.value = ''
    }
  }

  const removeCover = async () => {
    setCoverErr(null)
    setCoverBusy(true)
    try {
      await save.flush()
      setSeries(await api.deleteSeriesCover(series.id))
    } catch (e) {
      setCoverErr((e as Error).message)
    } finally {
      setCoverBusy(false)
    }
  }

  const mainGroups = SERIES_FIELDS.filter((g) => !(g.fields.length === 1 && g.fields[0].key === 'notes'))

  return (
    <div className="page scene-page-wrap details-page">
      <div className="page-head">
        <Heading as="h1" variant="medium">
          รายละเอียดเรื่อง
        </Heading>
        <SaveIndicator state={save.state} />
      </div>

      <div className="details-body">
        <section
          className={`box details-cover-box dropzone${coverDrag ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setCoverDrag(true)
          }}
          onDragLeave={() => setCoverDrag(false)}
          onDrop={(e) => {
            e.preventDefault()
            setCoverDrag(false)
            void uploadCover([...e.dataTransfer.files])
          }}
          onPaste={(e) => {
            const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
            if (!imgs.length) return
            e.preventDefault()
            void uploadCover(imgs)
          }}
        >
          <div className="box-body details-cover-body">
            <div className="details-cover-thumb">
              {series.cover ? (
                <a href={fileUrl(series.cover)} target="_blank" rel="noreferrer" className="details-cover-link" title="เปิดรูปปกขนาดเต็ม">
                  <img {...thumbProps(series.cover, 640)} alt={`รูปปกเรื่อง ${series.title}`} />
                </a>
              ) : (
                <button
                  type="button"
                  className="details-cover-empty"
                  disabled={coverBusy}
                  onClick={() => coverInput.current?.click()}
                >
                  <ImageIcon size={24} />
                  <span>16:9</span>
                </button>
              )}
            </div>

            <div className="details-cover-meta">
              <div className="details-cover-head">
                <Text weight="semibold">รูปปกเรื่อง</Text>
                <Label variant="secondary">แสดงผลเท่านั้น · ไม่มีผลต่อ AI</Label>
              </div>
              <Text size="small" className="muted">
                ใช้แสดงบนการ์ดหน้าแรกเท่านั้น ไม่ส่งเข้า prompt หรือใช้เป็นภาพอ้างอิงของ AI — เลือกไฟล์, ลากวาง หรือวางภาพ (Ctrl+V)
              </Text>
              <div className="row-gap wrap">
                <input
                  ref={coverInput}
                  type="file"
                  accept="image/png,image/jpeg,image/webp,image/gif"
                  hidden
                  onChange={(e) => {
                    const files = [...(e.target.files ?? [])]
                    if (files.length) void uploadCover(files)
                  }}
                />
                <Button size="small" leadingVisual={UploadIcon} disabled={coverBusy} onClick={() => coverInput.current?.click()}>
                  {coverBusy ? 'กำลังอัปโหลด…' : series.cover ? 'เปลี่ยนรูปปก' : 'เพิ่มรูปปก'}
                </Button>
                {series.cover && (
                  <Button size="small" variant="invisible" leadingVisual={TrashIcon} disabled={coverBusy} onClick={() => void removeCover()}>
                    ลบรูปปก
                  </Button>
                )}
              </div>
              {coverErr && <Flash variant="danger">{coverErr}</Flash>}
            </div>
          </div>
        </section>

        <FieldForm
          compact
          groups={mainGroups}
          data={series.data}
          onChange={(d) => patch({ data: d })}
          firstGroupPrefix={
            <FormControl className="field field-wide">
              <FormControl.Label>ชื่อเรื่อง</FormControl.Label>
              <TextInput block size="large" value={series.title} onChange={(e) => patch({ title: e.target.value })} />
            </FormControl>
          }
        />

        <details className="scene-notes-fold" open={Boolean(String(series.data.notes ?? '').trim())}>
          <summary>หมายเหตุเพิ่มเติม</summary>
          <Textarea
            block
            rows={3}
            resize="vertical"
            aria-label="หมายเหตุเพิ่มเติม"
            value={String(series.data.notes ?? '')}
            onChange={(e) => patch({ data: { notes: e.target.value } })}
          />
        </details>

        {spend && (
          <section className="box">
            <div className="box-body row-between">
              <span>ค่าใช้จ่ายจริงของเรื่องนี้ (ภาพ + วิดีโอ ทุก Provider)</span>
              <b>${spend.usd.toFixed(3)} · {spend.count} งาน</b>
            </div>
          </section>
        )}

        <details className="box settings-fold">
          <summary>
            <span>แบ็กอัปและย้ายเรื่อง (.zip)</span>
            <span className="muted small">ดาวน์โหลดทั้งเรื่อง</span>
          </summary>
          <BackupBox seriesId={series.id} bare />
        </details>

        <div className="action-bar">
          <span className="spacer" />
          <Button variant="danger" size="small" leadingVisual={TrashIcon} onClick={() => setDel(true)}>
            ลบเรื่อง
          </Button>
        </div>
      </div>

      {del && (
        <ConfirmDelete
          what={`เรื่อง "${series.title}"`}
          detail="ข้อมูลทั้งหมดของเรื่องนี้ รวมถึงไฟล์ภาพในโฟลเดอร์ จะถูกลบถาวร กู้คืนไม่ได้"
          onClose={() => setDel(false)}
          onConfirm={async () => {
            await api.deleteSeries(series.id)
            nav('/')
          }}
        />
      )}
    </div>
  )
}
