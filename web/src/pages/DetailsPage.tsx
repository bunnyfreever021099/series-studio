import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, FormControl, Heading, TextInput } from '@primer/react'
import { BackupBox } from '../components/Backup.tsx'
import { TrashIcon } from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { FieldForm, SaveIndicator } from '../components/inputs.tsx'
import { ConfirmDelete } from '../components/dialogs.tsx'
import { SERIES_FIELDS } from '../../../shared/fields.ts'
import { api, api3 } from '../api.ts'
import { useAutosave } from '../hooks.ts'
import type { Data } from '../../../shared/types.ts'

export default function DetailsPage() {
  const { series, setSeries } = useSeries()
  const nav = useNavigate()
  const [del, setDel] = useState(false)
  const [spend, setSpend] = useState<{ count: number; usd: number } | null>(null)
  useEffect(() => void api3.seriesGenerations(series.id).then((r) => setSpend(r.spend)).catch(() => undefined), [series.id])
  const save = useAutosave<{ title?: string; data?: Data }>(async (p) => setSeries(await api.updateSeries(series.id, p)))

  const patch = (p: { title?: string; data?: Data }) => {
    setSeries({ ...series, title: p.title ?? series.title, data: { ...series.data, ...p.data } })
    save.queue(p)
  }

  return (
    <div className="page">
      <div className="page-head">
        <Heading as="h1" variant="medium">
          รายละเอียดเรื่อง
        </Heading>
        <SaveIndicator state={save.state} />
      </div>

      <section className="box">
        <div className="box-body">
          <FormControl>
            <FormControl.Label>ชื่อเรื่อง</FormControl.Label>
            <TextInput block size="large" value={series.title} onChange={(e) => patch({ title: e.target.value })} />
          </FormControl>
        </div>
      </section>

      <FieldForm groups={SERIES_FIELDS} data={series.data} onChange={(d) => patch({ data: d })} />

      {spend && (
        <section className="box">
          <div className="box-body row-between">
            <span>ค่าใช้จ่ายจริงของเรื่องนี้ (ภาพ + วิดีโอ ผ่าน OpenRouter)</span>
            <b>${spend.usd.toFixed(3)} · {spend.count} งาน</b>
          </div>
        </section>
      )}

      <BackupBox seriesId={series.id} />

      <section className="box danger-zone">
        <div className="box-header">โซนอันตราย</div>
        <div className="box-body row-between">
          <span>ลบเรื่องนี้ พร้อมตัวละคร สถานที่ พร็อพ ตอน ซีน และไฟล์ภาพทั้งหมด</span>
          <Button variant="danger" leadingVisual={TrashIcon} onClick={() => setDel(true)}>
            ลบเรื่อง
          </Button>
        </div>
      </section>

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
