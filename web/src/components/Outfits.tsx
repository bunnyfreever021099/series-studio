import { useEffect, useRef, useState } from 'react'
import { Button, Flash, FormControl, IconButton, Text, TextInput, Textarea } from '@primer/react'
import { ChevronDownIcon, ChevronRightIcon, ImageIcon, PlusIcon, SparklesFillIcon, TrashIcon, UploadIcon } from '@primer/octicons-react'
import { defaultOutfitPrompt, mainImage, outfitImage, outfitList, type Outfit } from '../../../shared/mainImage.ts'
import { api, api3, api12, outfitTarget, thumbProps, type VersionRef } from '../api.ts'
import { ConfirmDelete } from './dialogs.tsx'
import { GenerateImageDialog, VersionGallery } from './generate.tsx'
import { PromptBox } from './suggest.tsx'
import type { Asset } from '../../../shared/types.ts'

/**
 * Outfits of a character: one person, several costumes. Each outfit has its own pictures (upload or generate — the
 * character's main image goes along so the face stays the same). A scene picks which outfit each character wears.
 */
export function Outfits({ asset, onAsset, beforeGenerate }: { asset: Asset; onAsset: (a: Asset) => void; beforeGenerate: () => Promise<void> }) {
  const list = outfitList(asset)
  const [open, setOpen] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const main = mainImage(asset)

  return (
    <section className="box" id="outfits">
      <div className="box-header row-between">
        <span>ชุดของตัวละคร <span className="muted">(ไม่บังคับ)</span></span>
        <Text size="small" className="muted">{list.length ? `${list.filter((o) => outfitImage(asset, o.id)).length}/${list.length} ชุดมีภาพ` : ''}</Text>
      </div>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          ตัวละครเดียวมีได้หลายชุด เช่น ชุดทำงานกับชุดนอน แต่ละซีนเลือกได้ว่าใส่ชุดไหน แทนการสร้างตัวละครซ้ำ · ชุดหลักคือภาพหลักของตัวละคร (ดูหรือเปลี่ยนได้ที่แท็บ "ภาพหลัก &amp; Sheet") · ภาพของแต่ละชุดไม่บังคับ: ชุดที่ไม่มีภาพจะใช้ภาพหลักแล้วบอกชุดเป็นคำบรรยาย (มีภาพชุดด้วยจะได้ชุดตรงกว่า)
        </Text>
        <ul className="lm-list">
          <li className="lm-row">
            <div className="lm-head static">
              <span className="lm-thumb">{main ? <img {...thumbProps(main.path, 160)} alt="" /> : <ImageIcon size={16} />}</span>
              <span className="lm-name">ชุดหลัก</span>
              <span className="muted small">{asset.data.outfit ? String(asset.data.outfit).slice(0, 60) : 'ภาพหลักของตัวละคร'}</span>
            </div>
          </li>
          {list.map((o) => (
            <OutfitRow key={o.id} asset={asset} outfit={o} open={open === o.id} onToggle={() => setOpen(open === o.id ? null : o.id)} onAsset={onAsset} beforeGenerate={beforeGenerate} />
          ))}
        </ul>
        {adding ? (
          <AddOutfit asset={asset} onDone={(a, id) => { onAsset(a); setAdding(false); if (id) setOpen(id) }} onCancel={() => setAdding(false)} />
        ) : (
          <Button size="small" leadingVisual={PlusIcon} onClick={() => setAdding(true)}>เพิ่มชุด</Button>
        )}
      </div>
    </section>
  )
}

function AddOutfit({ asset, onDone, onCancel }: { asset: Asset; onDone: (a: Asset, newId?: string) => void; onCancel: () => void }) {
  const [name, setName] = useState('')
  const [desc, setDesc] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const add = async () => {
    setBusy(true)
    setErr(null)
    try {
      const a = await api12.createOutfit(asset.id, { name, description: desc })
      onDone(a, outfitList(a).at(-1)?.id)
    } catch (e) {
      setErr((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <form className="outfit-add" onSubmit={(e) => { e.preventDefault(); void add() }}>
      <FormControl required>
        <FormControl.Label>ชื่อชุด</FormControl.Label>
        <TextInput block autoFocus value={name} onChange={(e) => setName(e.target.value)} placeholder="เช่น ชุดนอน, ชุดไปงานแต่ง" maxLength={80} />
      </FormControl>
      <FormControl>
        <FormControl.Label>หน้าตาชุด</FormControl.Label>
        <Textarea block rows={2} resize="vertical" value={desc} onChange={(e) => setDesc(e.target.value)} placeholder="เสื้อผ้า รองเท้า เครื่องประดับ สี เช่น ชุดนอนผ้าซาตินสีฟ้าอ่อน แขนยาว รองเท้าแตะขนนุ่ม" />
      </FormControl>
      {err && <Flash variant="danger">{err}</Flash>}
      <div className="row-gap">
        <Button type="submit" size="small" variant="primary" disabled={!name.trim() || busy}>เพิ่ม</Button>
        <Button size="small" variant="invisible" onClick={onCancel}>ยกเลิก</Button>
      </div>
    </form>
  )
}

function OutfitRow({ asset, outfit: o, open, onToggle, onAsset, beforeGenerate }: {
  asset: Asset
  outfit: Outfit
  open: boolean
  onToggle: () => void
  onAsset: (a: Asset) => void
  beforeGenerate: () => Promise<void>
}) {
  const img = outfitImage(asset, o.id)
  const target = outfitTarget(asset.id, o.id)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const [generating, setGenerating] = useState(false)
  const [deleting, setDeleting] = useState<{ title: string }[] | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const fileInput = useRef<HTMLInputElement>(null)

  // name / description / prompt save themselves shortly after typing stops
  const [form, setForm] = useState({ name: o.name, description: o.description ?? '', prompt: o.prompt ?? '' })
  const saved = useRef({ ...form })
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  const flush = async (next = form) => {
    if (timer.current) clearTimeout(timer.current)
    timer.current = null
    const patch = Object.fromEntries(Object.entries(next).filter(([k, v]) => v !== saved.current[k as keyof typeof next]))
    if (!Object.keys(patch).length || !next.name.trim()) return
    try {
      onAsset(await api12.editOutfit(asset.id, o.id, patch))
      saved.current = { ...next }
      setErr(null)
    } catch (e) {
      setErr((e as Error).message)
    }
  }
  const edit = (k: keyof typeof form, v: string) => {
    const next = { ...form, [k]: v }
    setForm(next)
    if (timer.current) clearTimeout(timer.current)
    timer.current = setTimeout(() => void flush(next), 700)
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
    if (imgs.length) void run(() => api12.uploadOutfitImages(asset.id, o.id, imgs))
  }
  const all: VersionRef[] = [...(o.versions ?? []), ...(o.images ?? []).map((u) => ({ ...u, name: `${u.name} (อัปโหลด)` }))]

  return (
    <li className={`lm-row${open ? ' open' : ''}`}>
      <button type="button" className="lm-head" onClick={onToggle} aria-expanded={open}>
        {open ? <ChevronDownIcon /> : <ChevronRightIcon />}
        <span className="lm-thumb">{img ? <img {...thumbProps(img.path, 160)} alt="" /> : <ImageIcon size={16} />}</span>
        <span className="lm-name">{o.name}</span>
        <span className="muted small">{img ? (img.source === 'upload' ? 'ใช้ภาพที่อัปโหลด' : 'ใช้ภาพที่สร้าง') : 'ไม่มีภาพชุด — ใช้ภาพหลัก + คำบรรยายชุด'}</span>
      </button>
      {open && (
        <div
          className={`lm-body dropzone${dragOver ? ' over' : ''}`}
          onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
          onDragLeave={() => setDragOver(false)}
          onDrop={(e) => { e.preventDefault(); setDragOver(false); upload([...e.dataTransfer.files]) }}
        >
          {err && <Flash variant="danger">{err}</Flash>}
          <div className="outfit-fields">
            <FormControl>
              <FormControl.Label>ชื่อชุด</FormControl.Label>
              <TextInput block value={form.name} maxLength={80} onChange={(e) => edit('name', e.target.value)} onBlur={() => void flush()} />
            </FormControl>
            <FormControl>
              <FormControl.Label>หน้าตาชุด</FormControl.Label>
              <Textarea block rows={2} resize="vertical" value={form.description} onChange={(e) => edit('description', e.target.value)} onBlur={() => void flush()} />
              <FormControl.Caption>AI ใช้คำบรรยายนี้ตอนเขียน prompt ของซีนที่ใส่ชุดนี้</FormControl.Caption>
            </FormControl>
          </div>
          <div className="row-gap wrap">
            <Button size="small" leadingVisual={UploadIcon} disabled={busy} onClick={() => fileInput.current?.click()}>อัปโหลดภาพชุด</Button>
            <Button
              size="small"
              leadingVisual={SparklesFillIcon}
              disabled={busy}
              onClick={async () => {
                await beforeGenerate()
                await flush()
                setGenerating(true)
              }}
            >
              สร้างภาพชุด
            </Button>
            <Text size="small" className="muted">หรือลากรูปมาวางในกรอบนี้</Text>
            <span className="spacer" />
            <IconButton
              size="small"
              variant="invisible"
              icon={TrashIcon}
              aria-label={`ลบชุด ${o.name}`}
              onClick={() => void api12.outfitScenes(asset.id, o.id).then(setDeleting).catch(() => setDeleting([]))}
            />
          </div>
          <input ref={fileInput} type="file" accept="image/*" multiple hidden onChange={(e) => { upload([...(e.target.files ?? [])]); e.target.value = '' }} />
          <PromptBox
            label="Prompt ภาษาอังกฤษสำหรับสร้างภาพชุด (เว้นว่าง = ใช้ prompt ตั้งต้นที่เห็นจาง ๆ)"
            value={form.prompt}
            rows={5}
            placeholder={defaultOutfitPrompt(asset, { name: form.name, description: form.description })}
            onChange={(v) => edit('prompt', v)}
          />
          <Text as="p" size="small" className="muted">ตอนสร้างจะแนบภาพหลักของ {asset.name} (ให้หน้าและทรงผมเหมือนเดิม) และภาพที่อัปโหลดของชุดนี้ไปด้วย</Text>
          <VersionGallery
            versions={all}
            active={img?.path}
            emptyText="ยังไม่มีภาพของชุดนี้"
            onSetActive={(path) => void run(async () => { await api3.setActive('outfit', target, path); return api.getAsset(asset.id) })}
            activeNote="ภาพนี้คือภาพของชุดนี้ที่ใช้อยู่ — หลังลบจะใช้ภาพที่สร้างล่าสุด หรือภาพที่อัปโหลดภาพแรกแทน"
            onDelete={async (path) => {
              await api3.deleteVersion('outfit', target, path)
              onAsset(await api.getAsset(asset.id))
            }}
          />
          {generating && (
            <GenerateImageDialog kind="outfit" id={target} onDone={() => void api.getAsset(asset.id).then(onAsset)} onClose={() => setGenerating(false)} />
          )}
          {deleting && (
            <ConfirmDelete
              what={`ชุด "${o.name}"`}
              detail={`ภาพทั้งหมดของชุดนี้จะถูกลบถาวร กู้คืนไม่ได้${deleting.length ? ` · ${deleting.length} ซีนที่ใช้ชุดนี้ (${deleting.map((s) => s.title).slice(0, 4).join(', ')}${deleting.length > 4 ? ', …' : ''}) จะกลับไปใช้ชุดหลัก` : ''}`}
              onClose={() => setDeleting(null)}
              onConfirm={async () => {
                onAsset(await api12.deleteOutfit(asset.id, o.id))
                setDeleting(null)
              }}
            />
          )}
        </div>
      )}
    </li>
  )
}
