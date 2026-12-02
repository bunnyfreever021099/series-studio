import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Flash, FormControl, Heading, IconButton, Spinner, Text, TextInput } from '@primer/react'
import { ArrowLeftIcon, TrashIcon, UploadIcon, XIcon, SparklesFillIcon, ImageIcon, StarIcon, StarFillIcon, DuplicateIcon } from '@primer/octicons-react'
import { mainImage, locationImageKind } from '../../../shared/mainImage.ts'
import { locationScene3D, viz3dAlbum } from '../../../shared/viz3d.ts'
import { useSeries } from './SeriesLayout.tsx'
import { FieldForm, SaveIndicator } from '../components/inputs.tsx'
import { GenerateImageDialog, VersionGallery } from '../components/generate.tsx'
import { api3, type VersionRef, DATA_CHANGED } from '../api.ts'
import { ConfirmDelete, LoadError, NameDialog } from '../components/dialogs.tsx'
import { SuggestAssetDialog, PromptBox } from '../components/suggest.tsx'
import { LandmarkViews } from '../components/LandmarkViews.tsx'
import { Outfits } from '../components/Outfits.tsx'
import { api, fileUrl, thumbProps } from '../api.ts'
import { useAutosave, useLoad } from '../hooks.ts'
import { ASSET_META, type AssetKind } from '../../../shared/fields.ts'
import type { Asset, Data } from '../../../shared/types.ts'

const SHEET_LABEL: Record<AssetKind, string> = {
  characters: 'สร้าง sheet ตัวละคร',
  locations: 'สร้าง location sheet',
  props: 'สร้าง sheet พร็อพ',
}

export default function AssetEditor() {
  const { kind = '', aid = '' } = useParams()
  const { reloadCounts } = useSeries()
  const nav = useNavigate()
  const { data: asset, setData, error, reload } = useLoad(() => api.getAsset(aid), [aid])
  const save = useAutosave<{ name?: string; data?: Data }>(async (p) => {
    const a = await api.updateAsset(aid, p)
    setData((cur) => (cur ? { ...cur, updatedAt: a.updatedAt } : a))
  })
  const fileInput = useRef<HTMLInputElement>(null)
  const [uploading, setUploading] = useState(false)
  const [uploadErr, setUploadErr] = useState<string | null>(null)
  const [del, setDel] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const [suggesting, setSuggesting] = useState(false)
  useEffect(() => {
    const h = () => void save.flush().then(() => reload())
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reload, save])
  const [generating, setGenerating] = useState(false)
  const [duplicating, setDuplicating] = useState(false)

  if (error) return <LoadError message={error} onRetry={() => void reload()} />
  if (!asset) return <Spinner />
  if (asset.kind !== kind) return <Flash variant="danger">ไม่พบข้อมูล</Flash>
  const k = asset.kind
  const meta = ASSET_META[k]

  const main = mainImage(asset)
  const setMain = async (path: string) => {
    await api3.setActive('asset', asset.id, path)
    setData({ ...asset, data: { ...asset.data, activeSheet: path } } as Asset)
  }
  const patch = (p: { name?: string; data?: Data }) => {
    setData({ ...asset, name: p.name ?? asset.name, data: { ...asset.data, ...p.data } } as Asset)
    save.queue(p)
  }
  const upload = async (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (!imgs.length) return
    setUploading(true)
    setUploadErr(null)
    try {
      const a = await api.uploadImages(asset.id, imgs)
      setData((cur) => (cur ? { ...cur, images: a.images } : a))
    } catch (e) {
      setUploadErr((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="page">
      <div className="page-head">
        <div className="row-gap">
          <IconButton icon={ArrowLeftIcon} variant="invisible" aria-label="กลับ" onClick={() => nav('..', { relative: 'path' })} />
          <Heading as="h1" variant="medium">
            {asset.name}
          </Heading>
          <Text className="muted">· {meta.single}</Text>
        </div>
        <div className="row-gap">
          <SaveIndicator state={save.state} />
          <Button leadingVisual={DuplicateIcon} onClick={async () => { await save.flush(); setDuplicating(true) }}>
            สร้างซ้ำ
          </Button>
        </div>
      </div>

      <section className="box">
        <div className="box-body">
          <FormControl>
            <FormControl.Label>ชื่อ{meta.single}</FormControl.Label>
            <TextInput block value={asset.name} onChange={(e) => patch({ name: e.target.value })} />
          </FormControl>
        </div>
      </section>

      <FieldForm groups={meta.fields} data={asset.data} onChange={(d) => patch({ data: d })} />

      <section className="box">
        <div className="box-header row-between">
          <span>ภาพอ้างอิง</span>
          <Button size="small" leadingVisual={UploadIcon} onClick={() => fileInput.current?.click()} disabled={uploading}>
            {uploading ? 'กำลังอัปโหลด…' : 'อัปโหลดภาพ'}
          </Button>
        </div>
        <div
          className={`box-body dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => {
            e.preventDefault()
            setDragOver(true)
          }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => {
            e.preventDefault()
            setDragOver(false)
            void upload([...e.dataTransfer.files])
          }}
        >
          {uploadErr && <Flash variant="danger">{uploadErr}</Flash>}
          {asset.images.length === 0 ? (
            <Text className="muted">
              ลากรูปมาวางตรงนี้ หรือกด "อัปโหลดภาพ" — {k === 'characters' ? 'รูปหน้า / ชุด / sheet ที่มีอยู่แล้ว' : k === 'locations' ? 'รูปสถานที่จริงที่อยากถอดสไตล์' : 'รูปพร็อพ'}
            </Text>
          ) : (
            <div className="image-grid">
              {asset.images.map((img) => (
                <figure key={img.path} className={`image-tile${main?.path === img.path ? ' on' : ''}`}>
                  <a href={fileUrl(img.path)} target="_blank" rel="noreferrer">
                    <img {...thumbProps(img.path, 320)} alt={img.name} />
                  </a>
                  <figcaption>
                    <button
                      type="button"
                      className="star"
                      aria-pressed={main?.path === img.path}
                      aria-label={main?.path === img.path ? `${img.name} คือภาพหลัก` : `ใช้ ${img.name} เป็นภาพหลัก`}
                      title={main?.path === img.path ? 'ภาพหลัก' : 'ใช้เป็นภาพหลัก'}
                      onClick={() => void setMain(img.path)}
                    >
                      {main?.path === img.path ? <StarFillIcon size={12} /> : <StarIcon size={12} />}
                    </button>
                    <span title={img.name}>{img.name}</span>
                    <IconButton
                      size="small"
                      variant="invisible"
                      icon={XIcon}
                      aria-label="ลบภาพ"
                      onClick={async () => {
                        const a = await api.deleteImage(asset.id, img.path)
                        setData((cur) => (cur ? { ...cur, images: a.images } : a))
                      }}
                    />
                  </figcaption>
                </figure>
              ))}
            </div>
          )}
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            multiple
            hidden
            onChange={(e) => {
              void upload([...(e.target.files ?? [])])
              e.target.value = ''
            }}
          />
        </div>
      </section>

      <section className="box main-image">
        <div className="box-body">
          <div className="main-image-thumb">
            {main ? <img {...thumbProps(main.path, 320)} alt={`ภาพหลักของ${asset.name}`} /> : <ImageIcon size={24} />}
          </div>
          <div className="main-image-text">
            <Text as="div" weight="semibold">ภาพหลัก</Text>
            <Text as="p" size="small" className="muted">
              {main
                ? `ใช้ภาพ${main.source === 'upload' ? 'อ้างอิงที่อัปโหลด' : ' sheet ที่สร้าง'} — แนบให้ตอนสร้าง storyboard และวิดีโอ`
                : 'ยังไม่มี — อัปโหลดภาพที่มีอยู่แล้ว หรือสร้าง sheet ใหม่ แล้วจะใช้ภาพนั้นตอนสร้าง storyboard และวิดีโอ'}
            </Text>
            <Text as="p" size="small" className="muted">เปลี่ยนได้โดยกดดาว ☆ ที่ภาพอ้างอิงหรือ sheet ภาพใดก็ได้</Text>
            {k === 'locations' && main && (
              <fieldset className="loc-kind">
                <legend>ภาพนี้คือ</legend>
                {([
                  ['photo', 'ภาพสถานที่จริง', 'ใช้หน้าตาของที่นี่ตรงๆ เป็นฉากได้'],
                  ['layout', 'ผังสถานที่ (isometric)', 'ใช้ดูผังและตำแหน่ง ไม่ใช่ฉากหลัง'],
                ] as const).map(([v, t, d]) => (
                  <label key={v} className={`check-chip small-chip${locationImageKind(asset) === v ? ' on' : ''}`} title={d}>
                    <input type="radio" name="loc-kind" checked={locationImageKind(asset) === v} onChange={() => patch({ data: { mainImageKind: v } })} />
                    {t}
                  </label>
                ))}
                {asset.data.mainImageKind == null && <Text size="small" className="muted">(เลือกให้อัตโนมัติจากที่มาของภาพ)</Text>}
              </fieldset>
            )}
          </div>
        </div>
      </section>

      <section className="box">
        <div className="box-header row-between">
          <span>{SHEET_LABEL[k].replace('สร้าง ', '')}</span>
          <Button size="small" leadingVisual={SparklesFillIcon} onClick={async () => { await save.flush(); setGenerating(true) }}>
            {SHEET_LABEL[k]}
          </Button>
        </div>
        <div className="box-body">
          <Text as="p" size="small" className="muted box-note">ไม่จำเป็นต้องสร้าง — ถ้ามีภาพอ้างอิงที่ใช้ได้อยู่แล้ว กดดาวที่ภาพนั้นเป็นภาพหลักแทน</Text>
          <PromptBox
            label="ภาษาอังกฤษ · ส่งให้โมเดลภาพตอนกดสร้าง sheet (หรือคัดลอกไปใช้ที่อื่นได้)"
            value={String(asset.data.sheetPrompt ?? '')}
            rows={8}
            placeholder='พิมพ์ prompt เอง (ภาษาอังกฤษ) — หรือให้ AI ช่วยเขียนจากกล่องท้ายหน้า'
            onChange={(v) => patch({ data: { sheetPrompt: v } })}
          />
          <VersionGallery
            versions={(asset.data.sheets as VersionRef[] | undefined) ?? []}
            active={main?.source === 'sheet' ? main.path : undefined}
            emptyText='ยังไม่มี sheet ที่สร้าง'
            onSetActive={(path) => void setMain(path)}
            activeNote="ภาพนี้คือภาพหลัก — หลังลบจะใช้ sheet ล่าสุดที่เหลือ หรือภาพอ้างอิงภาพแรกแทน"
            onDelete={async (path) => {
              const a = await api3.deleteVersion('asset', asset.id, path)
              setData((cur) => (cur ? { ...cur, data: a.data } : cur))
            }}
          />
        </div>
      </section>

      {k === 'characters' && (
        <Outfits
          asset={asset}
          beforeGenerate={() => save.flush()}
          // only the outfits come from the server here; keep any field edits still being typed
          onAsset={(a) => setData((cur) => (cur ? ({ ...cur, data: { ...cur.data, outfits: a.data.outfits } } as Asset) : a))}
        />
      )}

      {k === 'locations' && (
        <section className="box">
          <div className="box-header row-between">
            <span>3D Viz Studio <span className="muted">(ไม่บังคับ · ใช้แทน/เสริมผัง isometric เพื่อหามุมกล้อง landmark)</span></span>
            <Link to="3d">
              <Button size="small">เปิดหน้า 3D Viz Studio</Button>
            </Link>
          </div>
          <div className="box-body">
            {(() => {
              const s3d = locationScene3D(asset)
              const shots = viz3dAlbum(asset)
              return (
                <Text size="small" className="muted">
                  {s3d
                    ? `มีฉาก 3D แล้ว (${s3d.objects.length} วัตถุ, ${s3d.cameras.length} มุมกล้อง) · อัลบั้ม 3D มี ${shots.length} ภาพ — เปิดหน้า 3D เพื่อหมุนกล้องและแคปมุมเพิ่ม แล้วเลือกใช้ใน Landmark ด้านล่างได้`
                    : 'ยังไม่ได้สร้างฉาก 3D — เปิดหน้า 3D Viz Studio เพื่อสร้างฉาก 3D blockout จากภาพอ้างอิงและแคปมุมกล้องไว้ใช้สร้าง landmark'}
                </Text>
              )
            })()}
          </div>
        </section>
      )}

      {k === 'locations' && (
        <LandmarkViews
          asset={asset}
          beforeGenerate={() => save.flush()}
          // only the landmark pictures come from the server here; keep any field edits still being typed
          onAsset={(a) => setData((cur) => (cur ? ({ ...cur, data: { ...cur.data, landmarkViews: a.data.landmarkViews } } as Asset) : a))}
        />
      )}

      <section className="box ai-assist">
        <div className="box-body">
          <div className="ai-assist-text">
            <Text as="div" weight="semibold"><SparklesFillIcon /> ให้ AI ช่วย <span className="muted">(ไม่บังคับ)</span></Text>
            <Text as="p" size="small" className="muted">เติมช่องรายละเอียดที่ยังว่าง และเขียน prompt สำหรับ sheet ให้ — ดูก่อนแล้วเลือกเองว่าจะใช้อะไร ใช้บัญชี ChatGPT ที่ตั้งค่าไว้</Text>
          </div>
          <Button leadingVisual={SparklesFillIcon} onClick={async () => { await save.flush(); setSuggesting(true) }}>
            สร้าง prompt แนะนำ
          </Button>
        </div>
      </section>

      <section className="box danger-zone">
        <div className="box-body row-between">
          <span>ลบ{meta.single}นี้ (ซีนที่เลือกไว้จะถูกเอาออกอัตโนมัติ)</span>
          <Button variant="danger" leadingVisual={TrashIcon} onClick={() => setDel(true)}>
            ลบ{meta.single}
          </Button>
        </div>
      </section>
      <Text as="p" size="small" className="muted">
        <Link to=".." relative="path">← กลับไปหน้ารายการ{meta.label}</Link>
      </Text>

      {duplicating && (
        <NameDialog
          title={`สร้างซ้ำจาก "${asset.name}"`}
          label={`ชื่อ${meta.single}ใหม่ — เช่น ${asset.name} (ชุดแดง)`}
          initial={`${asset.name} (สำเนา)`}
          submitLabel="สร้างซ้ำ"
          note="คัดลอกรายละเอียดทุกช่อง ภาพอ้างอิง และ sheet ที่สร้างแล้วไปด้วย แก้เฉพาะส่วนที่ต่าง (เช่น ชุด) แล้วสร้าง sheet ใหม่ได้"
          onClose={() => setDuplicating(false)}
          onSubmit={async (name) => {
            const b = await api.duplicateAsset(asset.id, name)
            await reloadCounts()
            nav(`../${b.id}`, { relative: 'path' })
          }}
        />
      )}
      {generating && (
        <GenerateImageDialog kind="asset" id={asset.id} onDone={() => void reload()} onClose={() => setGenerating(false)} />
      )}

      {suggesting && (
        <SuggestAssetDialog
          assetId={asset.id}
          kind={k}
          existingLandmarks={(asset.data.landmarks as string[] | undefined) ?? []}
          current={asset.data}
          onClose={() => setSuggesting(false)}
          onApply={(d) => {
            patch({ data: d })
            void save.flush()
          }}
        />
      )}

      {del && (
        <ConfirmDelete
          what={`${meta.single} "${asset.name}"`}
          detail="ข้อมูลและภาพอ้างอิงของรายการนี้จะถูกลบถาวร และจะถูกเอาออกจากทุกซีนที่เลือกไว้"
          onClose={() => setDel(false)}
          onConfirm={async () => {
            await api.deleteAsset(asset.id)
            await reloadCounts()
            nav('..', { relative: 'path' })
          }}
        />
      )}
    </div>
  )
}
