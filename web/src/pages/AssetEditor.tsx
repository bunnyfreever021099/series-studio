import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button, Flash, FormControl, Heading, IconButton, Label, Spinner, Text, TextInput, Textarea } from '@primer/react'
import { ArrowLeftIcon, TrashIcon, UploadIcon, XIcon, SparklesFillIcon, ImageIcon, StarIcon, StarFillIcon, DuplicateIcon, CheckCircleFillIcon, DeviceCameraIcon, UnmuteIcon } from '@primer/octicons-react'
import { mainImage, locationImageKind, landmarkImage, outfitImage, outfitList, audioFiles, mainAudio } from '../../../shared/mainImage.ts'
import { locationScene3D, viz3dAlbum } from '../../../shared/viz3d.ts'
import { useSeries } from './SeriesLayout.tsx'
import { FieldForm, SaveIndicator } from '../components/inputs.tsx'
import { GenerateImageDialog, VersionGallery } from '../components/generate.tsx'
import { GenerateAudioDialog } from '../components/GenerateAudioDialog.tsx'
import { api3, type VersionRef, DATA_CHANGED } from '../api.ts'
import { ConfirmDelete, LoadError, NameDialog } from '../components/dialogs.tsx'
import { SuggestAssetDialog, PromptBox } from '../components/suggest.tsx'
import { LandmarkViews } from '../components/LandmarkViews.tsx'
import { Outfits } from '../components/Outfits.tsx'
import { api, fileUrl, thumbProps } from '../api.ts'
import { useAutosave, useLoad } from '../hooks.ts'
import { ASSET_KINDS, ASSET_META, type AssetKind } from '../../../shared/fields.ts'
import type { Asset, Data } from '../../../shared/types.ts'

const SHEET_LABEL: Record<AssetKind, string> = {
  characters: 'สร้าง sheet ตัวละคร',
  locations: 'สร้าง location sheet',
  props: 'สร้าง sheet พร็อพ',
  audios: '',
}

type AssetTab = 'details' | 'visuals' | 'extras'
const tabsForKind = (k: AssetKind | null): AssetTab[] =>
  k === 'props' || k === 'audios' ? ['details', 'visuals'] : ['details', 'visuals', 'extras']
const tabFromHash = (h: string, k: AssetKind | null): AssetTab => {
  if (h === '#visuals' || h === '#sheet') return 'visuals'
  if (k === 'characters' && h === '#outfits') return 'extras'
  if (k === 'locations' && (h === '#landmarks' || h === '#3d')) return 'extras'
  return 'details'
}

export default function AssetEditor() {
  const { kind = '', aid = '' } = useParams()
  const { reloadCounts } = useSeries()
  const nav = useNavigate()
  const { hash } = useLocation()
  const kindParam: AssetKind | null = (ASSET_KINDS as string[]).includes(kind) ? (kind as AssetKind) : null
  const tabUid = useId()
  const [tab, setTab] = useState<AssetTab>(() => tabFromHash(hash, kindParam))
  const tabRefs = useRef<Record<AssetTab, HTMLButtonElement | null>>({ details: null, visuals: null, extras: null })
  useEffect(() => {
    setTab(tabFromHash(hash, kindParam))
  }, [aid, hash, kindParam])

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
  const [genAudio, setGenAudio] = useState(false)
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
    const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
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

  const availTabs = tabsForKind(k)
  const activeTab: AssetTab = availTabs.includes(tab) ? tab : 'details'
  const sheets = (asset.data.sheets as VersionRef[] | undefined) ?? []
  const totalImages = asset.images.length + sheets.length
  const sheetPrompt = String(asset.data.sheetPrompt ?? '')
  const outfits = k === 'characters' ? outfitList(asset) : []
  const outfitsWithImg = outfits.filter((o) => !!outfitImage(asset, o.id)).length
  const landmarks = k === 'locations' ? ((asset.data.landmarks as string[] | undefined)?.filter((n) => n.trim()) ?? []) : []
  const landmarksWithImg = landmarks.filter((n) => !!landmarkImage(asset, n)).length
  const s3d = k === 'locations' ? locationScene3D(asset) : null
  const vizShots = k === 'locations' ? viz3dAlbum(asset) : []
  const mainGroups = meta.fields.filter((g) => !(g.fields.length === 1 && g.fields[0].key === 'notes'))
  const hasNotes = meta.fields.some((g) => g.fields.some((f) => f.key === 'notes'))
  const filledCount = mainGroups.flatMap((g) => g.fields).filter((f) => {
    const v = asset.data[f.key]
    return Array.isArray(v) ? v.length > 0 : typeof v === 'string' ? v.trim().length > 0 : v != null && v !== ''
  }).length
  const firstFieldType = mainGroups[0]?.fields[0]?.type
  const firstFieldIsWide = firstFieldType === 'textarea' || firstFieldType === 'chips' || firstFieldType === 'list'

  const switchTab = (next: AssetTab) => {
    setTab(next)
    tabRefs.current[next]?.scrollIntoView({ block: 'nearest', inline: 'nearest' })
  }
  const onTabKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const idx = availTabs.indexOf(activeTab)
    let next: AssetTab | null = null
    if (e.key === 'ArrowRight') next = availTabs[(idx + 1) % availTabs.length]
    else if (e.key === 'ArrowLeft') next = availTabs[(idx - 1 + availTabs.length) % availTabs.length]
    else if (e.key === 'Home') next = availTabs[0]
    else if (e.key === 'End') next = availTabs[availTabs.length - 1]
    if (!next) return
    e.preventDefault()
    switchTab(next)
    requestAnimationFrame(() => tabRefs.current[next!]?.focus())
  }

  const audioList = k === 'audios' ? audioFiles(asset) : []
  const pickedAudio = k === 'audios' ? mainAudio(asset) : null
  const uploadAudio = async (files: File[]) => {
    const auds = files.filter((f) => /\.(mp3|wav|m4a|ogg|flac|aac)$/i.test(f.name) || f.type.startsWith('audio/'))
    if (!auds.length) return
    setUploading(true)
    setUploadErr(null)
    try {
      const a = await api.uploadAudioFiles(asset.id, auds)
      setData((cur) => (cur ? { ...cur, data: a.data } : a))
    } catch (e) {
      setUploadErr((e as Error).message)
    } finally {
      setUploading(false)
    }
  }

  return (
    <div className="page scene-page-wrap asset-page">
      <div className="page-head">
        <div className="row-gap">
          <IconButton icon={ArrowLeftIcon} variant="invisible" aria-label="กลับ" onClick={() => nav('..', { relative: 'path' })} />
          <Heading as="h1" variant="medium">
            {asset.name}
          </Heading>
          <Label variant="accent">{meta.single}</Label>
        </div>
        <div className="row-gap">
          <SaveIndicator state={save.state} />
          <Button leadingVisual={DuplicateIcon} onClick={async () => { await save.flush(); setDuplicating(true) }}>
            สร้างซ้ำ
          </Button>
        </div>
      </div>

      <div className="asset-body">
        <div className="scene-topbar asset-topbar">
          <div className="asset-topbar-main">
            <button
              type="button"
              className="asset-topbar-thumb"
              onClick={() => switchTab('visuals')}
              title={k === 'audios' ? 'ดูไฟล์เสียง' : 'ดูภาพหลักและ Sheet'}
            >
              {k === 'audios' ? <UnmuteIcon size={18} /> : main ? <img {...thumbProps(main.path, 160)} alt="" /> : <ImageIcon size={18} />}
            </button>
            <div className="scene-topbar-info">
              {k === 'audios' ? (
                pickedAudio ? (
                  <Text size="small" className="muted">
                    <CheckCircleFillIcon /> ไฟล์เสียงหลัก: <b>{pickedAudio.name}</b>{pickedAudio.duration != null ? ` (${pickedAudio.duration}s)` : ''}
                  </Text>
                ) : (
                  <Text size="small" className="muted">ยังไม่มีไฟล์เสียง — อัปโหลดในแท็บ 2. ไฟล์เสียง</Text>
                )
              ) : main ? (
                <Label variant="success">มีภาพหลัก</Label>
              ) : (
                <Label variant="attention">ขาดภาพหลัก</Label>
              )}
              {k === 'locations' && main && (
                <Label variant="secondary">{locationImageKind(asset) === 'layout' ? 'ผัง isometric' : 'ภาพสถานที่จริง'}</Label>
              )}
              {k === 'characters' && outfits.length > 0 && <Label>{outfits.length + 1} ชุด</Label>}
              {k === 'locations' && landmarks.length > 0 && <Label>{landmarks.length} Landmark</Label>}
              {k === 'locations' && s3d && <Label variant="accent">3D พร้อม</Label>}
            </div>
          </div>
          <div className="scene-topbar-actions">
            <Button
              size="small"
              variant={sheetPrompt ? 'default' : 'primary'}
              leadingVisual={SparklesFillIcon}
              title="ให้ AI ช่วยเติมรายละเอียดที่ยังว่างและเขียน prompt สำหรับสร้าง sheet"
              onClick={async () => { await save.flush(); setSuggesting(true) }}
            >
              {sheetPrompt ? 'ให้ AI ช่วยใหม่' : 'ให้ AI ช่วยกรอก & เขียน prompt'}
            </Button>
          </div>
        </div>

        <div className="scene-tablist" role="tablist" aria-label="ส่วนของรายการ" onKeyDown={onTabKeyDown}>
          <button
            ref={(el) => { tabRefs.current.details = el }}
            type="button"
            role="tab"
            id={`${tabUid}-details`}
            className="scene-tab"
            aria-selected={activeTab === 'details'}
            tabIndex={activeTab === 'details' ? 0 : -1}
            onClick={() => switchTab('details')}
          >
            1. ข้อมูล{meta.single}
            {filledCount > 0 && (
              <span className="scene-tab-badge ok" aria-label="มีข้อมูลแล้ว"><CheckCircleFillIcon size={12} /></span>
            )}
          </button>
          <button
            ref={(el) => { tabRefs.current.visuals = el }}
            type="button"
            role="tab"
            id={`${tabUid}-visuals`}
            className="scene-tab"
            aria-selected={activeTab === 'visuals'}
            tabIndex={activeTab === 'visuals' ? 0 : -1}
            onClick={() => switchTab('visuals')}
          >
            {k === 'audios' ? (
              <>
                2. ไฟล์เสียง
                {!pickedAudio ? (
                  <span className="scene-tab-badge warn">ยังไม่มีไฟล์</span>
                ) : (
                  <span className="scene-tab-badge ok">{audioList.length} ไฟล์ ✓</span>
                )}
              </>
            ) : (
              <>
                2. ภาพหลัก &amp; Sheet
                {!main ? (
                  <span className="scene-tab-badge warn">ขาดภาพหลัก</span>
                ) : (
                  <span className="scene-tab-badge ok">{totalImages} ภาพ ✓</span>
                )}
              </>
            )}
          </button>
          {k !== 'props' && k !== 'audios' && (
            <button
              ref={(el) => { tabRefs.current.extras = el }}
              type="button"
              role="tab"
              id={`${tabUid}-extras`}
              className="scene-tab"
              aria-selected={activeTab === 'extras'}
              tabIndex={activeTab === 'extras' ? 0 : -1}
              onClick={() => switchTab('extras')}
            >
              {k === 'characters' ? '3. ชุดเพิ่มเติม' : '3. Landmark & 3D'}
              {k === 'characters' && outfits.length > 0 ? (
                <span className="scene-tab-badge">{outfitsWithImg}/{outfits.length} ชุด</span>
              ) : k === 'locations' && landmarks.length > 0 ? (
                <span className="scene-tab-badge">{landmarksWithImg}/{landmarks.length} จุด</span>
              ) : k === 'locations' && s3d ? (
                <span className="scene-tab-badge ok">3D</span>
              ) : null}
            </button>
          )}
        </div>

        {activeTab === 'details' && (
          <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-details`} id="details">
            <FieldForm
              compact
              groups={mainGroups}
              data={asset.data}
              onChange={(d) => patch({ data: d })}
              firstGroupPrefix={
                <FormControl className={firstFieldIsWide ? 'field field-wide' : 'field'}>
                  <FormControl.Label>ชื่อ{meta.single}</FormControl.Label>
                  <TextInput block value={asset.name} onChange={(e) => patch({ name: e.target.value })} />
                </FormControl>
              }
            />
            {hasNotes && (
              <details className="scene-notes-fold" open={Boolean(String(asset.data.notes ?? '').trim())}>
                <summary>หมายเหตุเพิ่มเติม</summary>
                <Textarea
                  block
                  rows={3}
                  resize="vertical"
                  aria-label="หมายเหตุเพิ่มเติม"
                  value={String(asset.data.notes ?? '')}
                  onChange={(e) => patch({ data: { notes: e.target.value } })}
                />
              </details>
            )}
            <div className="action-bar">
              <Text size="small" className="muted">
                <Link to=".." relative="path">← กลับไปหน้ารายการ{meta.label}</Link>
              </Text>
              <span className="spacer" />
              <Button variant="danger" size="small" leadingVisual={TrashIcon} onClick={() => setDel(true)}>
                ลบ{meta.single}
              </Button>
            </div>
          </div>
        )}

        {activeTab === 'visuals' && k === 'audios' && (
          <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-visuals`} id="visuals">
            <section className="box">
              <div className="box-header row-between">
                <span>ไฟล์เสียง ({audioList.length})</span>
                <div className="row-gap">
                  <Button size="small" variant="primary" leadingVisual={SparklesFillIcon} onClick={async () => { await save.flush(); setGenAudio(true) }}>
                    สร้างเสียงด้วย AI
                  </Button>
                  <Button size="small" leadingVisual={UploadIcon} onClick={() => fileInput.current?.click()} disabled={uploading}>
                    {uploading ? 'กำลังอัปโหลด…' : 'อัปโหลดไฟล์เสียง'}
                  </Button>
                </div>
              </div>
              <div
                className={`box-body dropzone dialog-stack${dragOver ? ' over' : ''}`}
                onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                onDragLeave={() => setDragOver(false)}
                onDrop={(e) => {
                  e.preventDefault()
                  setDragOver(false)
                  void uploadAudio([...e.dataTransfer.files])
                }}
              >
                {uploadErr && <Flash variant="danger">{uploadErr}</Flash>}
                <Text size="small" className="muted">
                  รองรับ .mp3, .wav, .m4a, .ogg, .flac, .aac · กดดาว ☆ เพื่อเลือกไฟล์เสียงหลักที่จะส่งให้ซีนและโมเดลวิดีโอ (เช่น WaveSpeed MAGI-2)
                </Text>
                {audioList.length === 0 ? (
                  <Text className="muted">ลากไฟล์เสียงมาวางตรงนี้ หรือกด "อัปโหลดไฟล์เสียง"</Text>
                ) : (
                  <div className="audio-list">
                    {audioList.map((au) => {
                      const isMain = pickedAudio?.path === au.path
                      return (
                        <div key={au.path} className={`audio-row${isMain ? ' on' : ''}`}>
                          <button
                            type="button"
                            className="star"
                            aria-pressed={isMain}
                            aria-label={isMain ? `${au.name} คือไฟล์หลัก` : `ใช้ ${au.name} เป็นไฟล์หลัก`}
                            title={isMain ? 'ไฟล์เสียงหลัก' : 'ใช้เป็นไฟล์เสียงหลัก'}
                            onClick={async () => {
                              const a = await api.setActiveAudio(asset.id, au.path)
                              setData((cur) => (cur ? { ...cur, data: a.data } : a))
                            }}
                          >
                            {isMain ? <StarFillIcon size={14} /> : <StarIcon size={14} />}
                          </button>
                          <div className="audio-meta">
                            <Text size="small" weight="semibold">{au.name}</Text>
                            {au.duration != null && <Label size="small">{au.duration}s</Label>}
                          </div>
                          <audio controls preload="metadata" src={fileUrl(au.path)} className="audio-player" />
                          <IconButton
                            size="small"
                            variant="invisible"
                            icon={XIcon}
                            aria-label="ลบไฟล์เสียง"
                            onClick={async () => {
                              const a = await api.deleteAudioFile(asset.id, au.path)
                              setData((cur) => (cur ? { ...cur, data: a.data } : a))
                            }}
                          />
                        </div>
                      )
                    })}
                  </div>
                )}
                <input
                  ref={fileInput}
                  type="file"
                  accept=".mp3,.wav,.m4a,.ogg,.flac,.aac,audio/*"
                  multiple
                  hidden
                  onChange={(e) => {
                    void uploadAudio([...(e.target.files ?? [])])
                    e.target.value = ''
                  }}
                />
              </div>
            </section>
          </div>
        )}

        {activeTab === 'visuals' && k !== 'audios' && (
          <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-visuals`} id="visuals">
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

            <div className="scene-split">
              <div className="scene-col">
                <section className="box" id="sheet">
                  <div className="box-header row-between">
                    <span>{SHEET_LABEL[k].replace('สร้าง ', '')}</span>
                    <Button size="small" variant="primary" leadingVisual={SparklesFillIcon} onClick={async () => { await save.flush(); setGenerating(true) }}>
                      {SHEET_LABEL[k]}
                    </Button>
                  </div>
                  <div className="box-body">
                    <Text as="p" size="small" className="muted box-note">ไม่จำเป็นต้องสร้าง — ถ้ามีภาพอ้างอิงที่ใช้ได้อยู่แล้ว กดดาวที่ภาพนั้นเป็นภาพหลักแทน</Text>
                    <PromptBox
                      label="ภาษาอังกฤษ · ส่งให้โมเดลภาพตอนกดสร้าง sheet (หรือคัดลอกไปใช้ที่อื่นได้)"
                      value={sheetPrompt}
                      rows={8}
                      placeholder='พิมพ์ prompt เอง (ภาษาอังกฤษ) — หรือกด "ให้ AI ช่วยกรอก & เขียน prompt" ด้านบน'
                      onChange={(v) => patch({ data: { sheetPrompt: v } })}
                    />
                    <VersionGallery
                      versions={sheets}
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
              </div>

              <div className="scene-col">
                <section className="box">
                  <div className="box-header row-between">
                    <span>ภาพอ้างอิง ({asset.images.length})</span>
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
                    onPaste={(e) => {
                      const imgs = [...e.clipboardData.files].filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
                      if (!imgs.length) return
                      e.preventDefault()
                      void upload(imgs)
                    }}
                  >
                    {uploadErr && <Flash variant="danger">{uploadErr}</Flash>}
                    {asset.images.length === 0 ? (
                      <Text className="muted">
                        ลากรูปมาวาง, วางจากคลิปบอร์ด หรือกด "อัปโหลดภาพ" — {k === 'characters' ? 'รูปหน้า / ชุด / sheet ที่มีอยู่แล้ว' : k === 'locations' ? 'รูปสถานที่จริงที่อยากถอดสไตล์' : 'รูปพร็อพ'}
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
              </div>
            </div>
          </div>
        )}

        {activeTab === 'extras' && k !== 'props' && k !== 'audios' && (
          <div className="scene-panel" role="tabpanel" aria-labelledby={`${tabUid}-extras`}>
            {k === 'characters' && (
              <Outfits
                asset={asset}
                beforeGenerate={() => save.flush()}
                // only the outfits come from the server here; keep any field edits still being typed
                onAsset={(a) => setData((cur) => (cur ? ({ ...cur, data: { ...cur.data, outfits: a.data.outfits } } as Asset) : a))}
              />
            )}

            {k === 'locations' && (
              <>
                <section className="box" id="3d">
                  <div className="box-header row-between">
                    <span>3D Viz Studio <span className="muted">(ไม่บังคับ · ใช้แทน/เสริมผัง isometric เพื่อหามุมกล้อง landmark)</span></span>
                    <Link to="3d">
                      <Button size="small" leadingVisual={DeviceCameraIcon}>เปิดหน้า 3D Viz Studio</Button>
                    </Link>
                  </div>
                  <div className="box-body">
                    <Text size="small" className="muted">
                      {s3d
                        ? `มีฉาก 3D แล้ว (${s3d.objects.length} วัตถุ, ${s3d.cameras.length} มุมกล้อง) · อัลบั้ม 3D มี ${vizShots.length} ภาพ — เปิดหน้า 3D เพื่อหมุนกล้องและแคปมุมเพิ่ม แล้วเลือกใช้ใน Landmark ด้านล่างได้`
                        : 'ยังไม่ได้สร้างฉาก 3D — เปิดหน้า 3D Viz Studio เพื่อสร้างฉาก 3D blockout จากภาพอ้างอิงและแคปมุมกล้องไว้ใช้สร้าง landmark'}
                    </Text>
                  </div>
                </section>

                <LandmarkViews
                  asset={asset}
                  beforeGenerate={() => save.flush()}
                  // only the landmark pictures come from the server here; keep any field edits still being typed
                  onAsset={(a) => setData((cur) => (cur ? ({ ...cur, data: { ...cur.data, landmarkViews: a.data.landmarkViews } } as Asset) : a))}
                  onAddLandmark={(name) => {
                    const clean = name.trim()
                    const cur = ((asset.data.landmarks as string[] | undefined) ?? []).map((x) => x.trim()).filter(Boolean)
                    if (!clean || cur.includes(clean)) return
                    patch({ data: { landmarks: [...cur, clean] } })
                    void save.flush()
                  }}
                />
              </>
            )}
          </div>
        )}
      </div>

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
      {genAudio && k === 'audios' && (
        <GenerateAudioDialog asset={asset} onDone={() => void reload()} onClose={() => setGenAudio(false)} />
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
