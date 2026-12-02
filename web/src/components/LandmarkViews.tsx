import { useEffect, useRef, useState } from 'react'
import { Button, Dialog, Flash, IconButton, Label, Select, Text, TextInput } from '@primer/react'
import { ChevronDownIcon, ChevronRightIcon, DeviceCameraIcon, ImageIcon, PlusIcon, SparklesFillIcon, TrashIcon, UploadIcon, XIcon } from '@primer/octicons-react'
import { Link } from 'react-router-dom'
import { defaultLandmarkPrompt, landmarkImage, landmarkViews, type LandmarkView } from '../../../shared/mainImage.ts'
import { viz3dAlbum } from '../../../shared/viz3d.ts'
import { api, api3, landmarkTarget, thumbProps, type VersionRef } from '../api.ts'
import { ConfirmDelete } from './dialogs.tsx'
import { GenerateImageDialog, VersionGallery } from './generate.tsx'
import { PromptBox } from './suggest.tsx'
import type { Asset } from '../../../shared/types.ts'

/**
 * Pictures of each landmark of a location: upload a photo of the spot or generate one, and pick the main picture.
 * A scene that picks the landmark sends that picture with the storyboard and the video, so the spot looks exact.
 */
export function LandmarkViews({
  asset,
  onAsset,
  beforeGenerate,
  onAddLandmark,
}: {
  asset: Asset
  onAsset: (a: Asset) => void
  beforeGenerate: () => Promise<void>
  onAddLandmark?: (name: string) => void
}) {
  const names = (asset.data.landmarks as string[] | undefined)?.filter((n) => n.trim()) ?? []
  const views = landmarkViews(asset)
  const orphans = Object.keys(views).filter((n) => !names.includes(n) && ((views[n].images ?? []).length || (views[n].versions ?? []).length))
  const [open, setOpen] = useState<string | null>(null)
  const [newName, setNewName] = useState('')
  const submitAdd = (e: React.FormEvent) => {
    e.preventDefault()
    const clean = newName.trim()
    if (!clean || !onAddLandmark) return
    if (!names.includes(clean)) onAddLandmark(clean)
    setOpen(clean)
    setNewName('')
  }

  return (
    <section className="box" id="landmarks">
      <div className="box-header row-between">
        <span>ภาพ Landmark <span className="muted">(ไม่บังคับ)</span></span>
        <Text size="small" className="muted">{names.filter((n) => landmarkImage(asset, n)).length}/{names.length} จุดมีภาพ</Text>
      </div>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          ภาพของจุดใดจุดหนึ่งในสถานที่ ใช้เมื่อฉากต้องการให้เห็นจุดนั้นชัดๆ ซีนที่เลือก landmark นี้จะแนบภาพนี้ไปตอนสร้าง storyboard และวิดีโอด้วย จุดไหนไม่มีภาพก็ใช้ภาพหลักของสถานที่ตามเดิม
        </Text>
        <Text as="p" size="small" className="muted box-note">
          ถ้าซีนที่ใช้จุดนี้มี prompt วิดีโออยู่แล้ว ให้สร้าง prompt ใหม่หลังเพิ่มภาพ เพราะลำดับภาพที่แนบ (@img) จะเลื่อนไป
        </Text>
        {names.length === 0 ? (
          <Text size="small" className="muted">ยังไม่มี landmark — เพิ่มชื่อจุดด้านล่าง หรือจัดการรายการทั้งหมดในแท็บ "1. ข้อมูลสถานที่"</Text>
        ) : (
          <ul className="lm-list">
            {names.map((n) => (
              <LandmarkRow
                key={n}
                asset={asset}
                name={n}
                view={views[n] ?? {}}
                open={open === n}
                onToggle={() => setOpen(open === n ? null : n)}
                onAsset={onAsset}
                beforeGenerate={beforeGenerate}
              />
            ))}
          </ul>
        )}
        {onAddLandmark && (
          <form className="lm-quick-add" onSubmit={submitAdd}>
            <TextInput
              size="small"
              aria-label="เพิ่มชื่อจุด Landmark ใหม่"
              value={newName}
              placeholder="เพิ่มชื่อจุด Landmark ใหม่ เช่น โซฟาติดหน้าต่าง"
              onChange={(e) => setNewName(e.target.value)}
            />
            <Button type="submit" size="small" leadingVisual={PlusIcon} disabled={!newName.trim()}>
              เพิ่มจุด
            </Button>
          </form>
        )}
        {orphans.length > 0 && <Orphans asset={asset} orphans={orphans} names={names} onAsset={onAsset} />}
      </div>
    </section>
  )
}

function LandmarkRow({
  asset, name, view, open, onToggle, onAsset, beforeGenerate,
}: {
  asset: Asset
  name: string
  view: LandmarkView
  open: boolean
  onToggle: () => void
  onAsset: (a: Asset) => void
  beforeGenerate: () => Promise<void>
}) {
  const main = landmarkImage(asset, name)
  const target = landmarkTarget(asset.id, name)
  const uploads = view.images ?? []
  const gens = view.versions ?? []
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [picking3d, setPicking3d] = useState(false)
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)
  const album = viz3dAlbum(asset)
  const linked3d = view.viz3dRef ? album.find((s) => s.path === view.viz3dRef) : undefined

  // the prompt saves itself shortly after typing stops
  const [prompt, setPrompt] = useState(view.prompt ?? '')
  const saved = useRef(view.prompt ?? '')
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const savePrompt = async (v: string) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    if (v === saved.current) return
    saved.current = v
    onAsset(await api3.landmark(asset.id, { name, prompt: v }))
  }
  useEffect(() => () => { if (timer.current) clearTimeout(timer.current) }, [])

  const run = async (f: () => Promise<Asset>) => {
    setErr(null)
    setBusy(true)
    try {
      onAsset(await f())
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  const upload = (files: File[]) => {
    const imgs = files.filter((f) => f.type.startsWith('image/'))
    if (imgs.length) void run(() => api3.uploadLandmarkImages(asset.id, name, imgs))
  }
  const pick = (path: string) => void run(async () => { await api3.setActive('landmark', target, path); return reloadAsset(asset.id) })

  const all: VersionRef[] = [...gens, ...uploads.map((u) => ({ ...u, name: `${u.name} (อัปโหลด)` }))]

  return (
    <li className={`lm-row${open ? ' open' : ''}`}>
      <button type="button" className="lm-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        <span className="lm-thumb">{main ? <img {...thumbProps(main.path, 160)} alt="" /> : <ImageIcon size={16} />}</span>
        <span className="lm-name">{name}</span>
        <span className="muted small">{main ? (main.source === 'upload' ? 'ใช้ภาพที่อัปโหลด' : 'ใช้ภาพที่สร้าง') : 'ยังไม่มีภาพ'}</span>
      </button>
      {open && (
        <div
          className={`lm-body dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); upload([...e.dataTransfer.files]) }}
        >
          {err && <Flash variant="danger">{err}</Flash>}
          <div className="row-gap wrap">
            <Button size="small" leadingVisual={UploadIcon} disabled={busy} onClick={() => fileInput.current?.click()}>
              อัปโหลดภาพจุดนี้
            </Button>
            <Button size="small" leadingVisual={DeviceCameraIcon} disabled={busy} onClick={() => setPicking3d(true)}>
              {linked3d ? 'เปลี่ยนมุม 3D Viz' : 'เลือกมุมจากอัลบั้ม 3D Viz'}
            </Button>
            <Button
              size="small"
              leadingVisual={SparklesFillIcon}
              disabled={busy}
              onClick={async () => {
                await beforeGenerate()
                await savePrompt(prompt)
                setGenerating(true)
              }}
            >
              สร้างภาพ landmark
            </Button>
            <Text size="small" className="muted">หรือลากรูปมาวางในกรอบนี้</Text>
          </div>
          {linked3d && (
            <div className="lm-viz3d-chip">
              <img {...thumbProps(linked3d.path, 160)} alt={linked3d.name} />
              <div className="grow">
                <Text size="small" weight="semibold">มุมกล้อง 3D ที่ผูกไว้: {linked3d.name}</Text>
                <Text as="div" size="small" className="muted">ตอนกดสร้างภาพ landmark จะแนบภาพ 3D นี้เพื่อให้มุมกล้องและตำแหน่งตรงกัน</Text>
              </div>
              <IconButton
                size="small"
                variant="invisible"
                icon={XIcon}
                aria-label="เอาภาพ 3D ออก"
                onClick={() => void run(() => api3.landmark(asset.id, { name, viz3dRef: null }))}
              />
            </div>
          )}
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
          <PromptBox
            label="Prompt ภาษาอังกฤษสำหรับสร้างภาพจุดนี้ (เว้นว่าง = ใช้ prompt ตั้งต้นที่เห็นจาง ๆ)"
            value={prompt}
            rows={5}
            placeholder={defaultLandmarkPrompt(asset, name)}
            onChange={(v) => {
              setPrompt(v)
              if (timer.current) clearTimeout(timer.current)
              timer.current = setTimeout(() => void savePrompt(v), 700)
            }}
          />
          <Text as="p" size="small" className="muted">ตอนสร้างจะแนบภาพหลักของสถานที่ และภาพที่อัปโหลดของจุดนี้ไปด้วย เพื่อให้หน้าตาเข้ากับสถานที่เดิม</Text>
          <VersionGallery
            versions={all}
            active={main?.path}
            emptyText="ยังไม่มีภาพของจุดนี้"
            onSetActive={pick}
            activeNote="ภาพนี้คือภาพของจุดนี้ที่ใช้อยู่ — หลังลบจะใช้ภาพที่สร้างล่าสุด หรือภาพที่อัปโหลดภาพแรกแทน"
            onDelete={async (path) => {
              await api3.deleteVersion('landmark', target, path)
              onAsset(await reloadAsset(asset.id))
            }}
          />
          {generating && (
            <GenerateImageDialog
              kind="landmark"
              id={target}
              onDone={() => void reloadAsset(asset.id).then(onAsset)}
              onClose={() => setGenerating(false)}
            />
          )}
          {picking3d && (
            <Dialog
              title={`เลือกมุมกล้อง 3D Viz สำหรับ "${name}"`}
              width="large"
              onClose={() => setPicking3d(false)}
              footerButtons={[{ content: 'ปิด', onClick: () => setPicking3d(false) }]}
            >
              {album.length === 0 ? (
                <div className="dialog-stack">
                  <Text as="p" size="small" className="muted">
                    ยังไม่มีภาพในอัลบั้ม 3D Viz ของสถานที่นี้ — ไปที่หน้า 3D Viz Studio เพื่อสร้างฉากและแคปภาพมุมกล้องก่อน
                  </Text>
                  <Link to="3d">
                    <Button variant="primary" size="small">เปิดหน้า 3D Viz Studio</Button>
                  </Link>
                </div>
              ) : (
                <div className="viz3d-picker-grid">
                  {[...album]
                    .sort((a, b) => Number(b.landmark === name) - Number(a.landmark === name))
                    .map((sh) => (
                      <button
                        key={sh.id}
                        type="button"
                        className={`viz3d-pick-card${sh.path === view.viz3dRef ? ' on' : ''}`}
                        onClick={() => {
                          void run(() => api3.landmark(asset.id, { name, viz3dRef: sh.path }))
                          setPicking3d(false)
                        }}
                      >
                        <img {...thumbProps(sh.path, 320)} alt={sh.name} />
                        <div className="viz3d-pick-label">
                          <span>{sh.name}</span>
                          {sh.landmark && <Label variant={sh.landmark === name ? 'success' : 'secondary'}>{sh.landmark}</Label>}
                        </div>
                      </button>
                    ))}
                </div>
              )}
            </Dialog>
          )}
        </div>
      )}
    </li>
  )
}

/** Pictures saved under a name that is no longer in the landmark list (renamed or removed). */
function Orphans({ asset, orphans, names, onAsset }: { asset: Asset; orphans: string[]; names: string[]; onAsset: (a: Asset) => void }) {
  const [err, setErr] = useState<string | null>(null)
  const [dropping, setDropping] = useState<string | null>(null)
  const free = names.filter((n) => !landmarkImage(asset, n))
  return (
    <div className="lm-orphans">
      <Text as="div" weight="semibold" size="small">ภาพของ landmark ที่ไม่อยู่ในรายการแล้ว</Text>
      <Text as="p" size="small" className="muted">ถ้าเปลี่ยนชื่อ landmark ให้ย้ายภาพไปที่ชื่อใหม่ ถ้าไม่ใช้แล้วลบได้</Text>
      {err && <Flash variant="danger">{err}</Flash>}
      {orphans.map((o) => {
        const m = landmarkImage(asset, o)
        return (
          <div key={o} className="lm-orphan">
            <span className="lm-thumb">{m ? <img {...thumbProps(m.path, 160)} alt="" /> : <ImageIcon size={16} />}</span>
            <span className="lm-name">{o}</span>
            <Select
              size="small"
              aria-label={`ย้ายภาพของ ${o} ไปที่`}
              value=""
              disabled={!free.length}
              onChange={async (e) => {
                setErr(null)
                try { onAsset(await api3.landmark(asset.id, { name: o, moveTo: e.target.value })) } catch (x) { setErr((x as Error).message) }
              }}
            >
              <Select.Option value="" disabled>{free.length ? 'ย้ายไปที่…' : 'ไม่มีจุดที่ว่าง'}</Select.Option>
              {free.map((n) => <Select.Option key={n} value={n}>{n}</Select.Option>)}
            </Select>
            <IconButton
              size="small"
              variant="invisible"
              icon={TrashIcon}
              aria-label={`ลบภาพทั้งหมดของ ${o}`}
              onClick={() => setDropping(o)}
            />
          </div>
        )
      })}
      {dropping && (
        <ConfirmDelete
          what={`ภาพทั้งหมดของ "${dropping}"`}
          detail="ไฟล์ภาพที่อัปโหลดและที่สร้างของจุดนี้จะถูกลบถาวร กู้คืนไม่ได้"
          onClose={() => setDropping(null)}
          onConfirm={async () => {
            onAsset(await api3.landmark(asset.id, { name: dropping, drop: true }))
            setDropping(null)
          }}
        />
      )}
    </div>
  )
}

const reloadAsset = (id: string) => api.getAsset(id)
