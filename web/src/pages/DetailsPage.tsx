import { useEffect, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, FormControl, Heading, TextInput, Textarea } from '@primer/react'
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
