import { useEffect, useId, useRef, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button, Flash, FormControl, Heading, IconButton, Label, Spinner, Text, TextInput, Textarea } from '@primer/react'
import { ArrowLeftIcon, TrashIcon, UploadIcon, XIcon, SparklesFillIcon, ImageIcon, StarIcon, StarFillIcon, DuplicateIcon, CheckCircleFillIcon, UnmuteIcon } from '@primer/octicons-react'
import { mainImage, locationSheetKind, landmarkImage, outfitImage, outfitList, audioFiles, mainAudio, locLayerImage, locLayerPrompt, type LocLayer } from '../../../shared/mainImage.ts'
import { useSeries } from './SeriesLayout.tsx'
import { FieldForm, SaveIndicator } from '../components/inputs.tsx'
import { GenerateImageDialog, VersionGallery } from '../components/generate.tsx'
import { GenerateAudioDialog } from '../components/GenerateAudioDialog.tsx'
import { api3, type VersionRef, DATA_CHANGED } from '../api.ts'
import { ConfirmDelete, LoadError, NameDialog } from '../components/dialogs.tsx'
import { SuggestAssetDialog, PromptBox } from '../components/suggest.tsx'
import { LocationLayerPanel, LocationCameraPanel, LAYER_INFO } from '../components/LocationLayers.tsx'
import { Outfits } from '../components/Outfits.tsx'
import { api, fileUrl, thumbProps } from '../api.ts'
import { useAutosave, useLoad } from '../hooks.ts'
import { ASSET_KINDS, ASSET_META, type AssetKind } from '../../../shared/fields.ts'
import type { Asset, Data } from '../../../shared/types.ts'

const SHEET_LABEL: Record<AssetKind, string> = {
  characters: 'สร้าง sheet ตัวละคร',
  locations: 'สร้างภาพรวม',
  props: 'สร้าง sheet พร็อพ',
  audios: '',
}

// a location has one tab per reference layer: look (Master), iso (Isometric), plan (Spatial Map), camera (Camera Map)
type AssetTab = 'details' | 'visuals' | 'extras' | LocLayer | 'camera'
const LOC_TABS: (LocLayer | 'camera')[] = ['look', 'iso', 'plan', 'camera']
const tabsForKind = (k: AssetKind | null): AssetTab[] =>
  k === 'locations' ? ['details', ...LOC_TABS] : k === 'props' || k === 'audios' ? ['details', 'visuals'] : ['details', 'visuals', 'extras']
const tabFromHash = (h: string, k: AssetKind | null): AssetTab => {
  if (k === 'locations') {
    if (h === '#look' || h === '#visuals' || h === '#sheet') return 'look'
    if (h === '#iso') return 'iso'
    if (h === '#plan') return 'plan'
    if (h === '#camera' || h === '#landmarks' || h === '#3d') return 'camera'
    return 'details'
  }
  if (h === '#visuals' || h === '#sheet') return 'visuals'
  if (k === 'characters' && h === '#outfits') return 'extras'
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
  const tabRefs = useRef<Partial<Record<AssetTab, HTMLButtonElement | null>>>({})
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
    // from the latest state (not this render's copy), so an upload that just changed the image list is kept
    setData((cur) => (cur ? ({ ...cur, name: p.name ?? cur.name, data: { ...cur.data, ...p.data } } as Asset) : cur))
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
  // the layer the generate dialog and the AI prompt writer work on (look unless the user is in the isometric tab)
  const sheetKind = k === 'locations' ? locationSheetKind(asset) : null
  const tabKind: 'photo' | 'layout' = activeTab === 'iso' ? 'layout' : 'photo'
  const hasPrompt = k === 'locations' ? !!locLayerPrompt(asset, tabKind).trim() : !!sheetPrompt.trim()
  /** make the look / isometric layer the one generate and the AI helper work on, then run */
  const forKind = async (kind: 'photo' | 'layout', then: () => void) => {
    if (sheetKind !== kind) patch({ data: { sheetKind: kind } })
    await save.flush()
    then()
  }
  const setFromServer = (a: Asset) => setData((cur) => (cur ? ({ ...cur, data: { ...cur.data, landmarks: a.data.landmarks, landmarkViews: a.data.landmarkViews, scene3d: a.data.scene3d, viz3dAlbum: a.data.viz3dAlbum } } as Asset) : a))
  // a location's spots (landmarks) are listed, named and pictured together in tab 3, not in this form
  const mainGroups = meta.fields
    .filter((g) => !(g.fields.length === 1 && g.fields[0].key === 'notes'))
    .map((g) => (k === 'locations' ? { ...g, fields: g.fields.filter((f) => f.key !== 'landmarks') } : g))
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
              onClick={() => switchTab(k === 'locations' ? 'look' : 'visuals')}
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
              ) : k === 'locations' ? (
                (['look', 'iso', 'plan'] as const).map((l) => (
                  <Label key={l} variant={locLayerImage(asset, l) ? 'success' : 'secondary'}>
                    {LAYER_INFO[l].tab} {locLayerImage(asset, l) ? '✓' : '—'}
                  </Label>
                ))
              ) : main ? (
                <Label variant="success">มีภาพหลัก</Label>
              ) : (
                <Label variant="attention">ขาดภาพหลัก</Label>
              )}
              {k === 'characters' && outfits.length > 0 && <Label>{outfits.length + 1} ชุด</Label>}
              {k === 'locations' && landmarks.length > 0 && <Label>{landmarks.length} จุด</Label>}
            </div>
          </div>
          <div className="scene-topbar-actions">
            <Button
              size="small"
              variant={hasPrompt ? 'default' : 'primary'}
              leadingVisual={SparklesFillIcon}
              title={k === 'locations' ? `ให้ AI ช่วยเติมรายละเอียดที่ยังว่างและเขียน prompt ภาพ${tabKind === 'layout' ? 'ทรง' : 'หน้าตา'}` : 'ให้ AI ช่วยเติมรายละเอียดที่ยังว่างและเขียน prompt สำหรับสร้าง sheet'}
              onClick={() => void (k === 'locations' ? forKind(tabKind, () => setSuggesting(true)) : save.flush().then(() => setSuggesting(true)))}
            >
              {hasPrompt ? 'ให้ AI ช่วยใหม่' : 'ให้ AI ช่วยกรอก & เขียน prompt'}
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
          {k === 'locations' ? (
            LOC_TABS.map((t, i) => {
              const done = t === 'camera' ? null : !!locLayerImage(asset, t)
              return (
                <button
                  key={t}
                  ref={(el) => { tabRefs.current[t] = el }}
                  type="button"
                  role="tab"
                  id={`${tabUid}-${t}`}
                  className="scene-tab"
                  aria-selected={activeTab === t}
                  tabIndex={activeTab === t ? 0 : -1}
                  onClick={() => switchTab(t)}
                  title={`${LAYER_INFO[t].name} — ${LAYER_INFO[t].uses}`}
                >
                  {i + 2}. {LAYER_INFO[t].tab} <span className="muted small">{LAYER_INFO[t].name}</span>
                  {t === 'camera' ? (
                    landmarks.length > 0 && <span className="scene-tab-badge">{landmarksWithImg}/{landmarks.length} จุดมีภาพ</span>
                  ) : done ? (
                    <span className="scene-tab-badge ok" aria-label="มีภาพแล้ว"><CheckCircleFillIcon size={12} /></span>
                  ) : (
                    <span className="scene-tab-badge">ยังไม่มี</span>
                  )}
                </button>
              )
            })
          ) : (
            <>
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
                  <>2. ภาพหลัก &amp; Sheet</>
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
                3. ชุดเพิ่มเติม
                {outfits.length > 0 && <span className="scene-tab-badge">{outfitsWithImg}/{outfits.length} ชุด</span>}
              </button>
            )}
            </>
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
                      ? `ใช้ภาพ${main.source === 'upload' ? 'ที่อัปโหลด' : 'ที่สร้าง'} — แนบให้ตอนสร้าง storyboard และวิดีโอ`
                      : 'ยังไม่มี — อัปโหลดภาพที่มีอยู่แล้ว หรือสร้าง sheet ใหม่ แล้วจะใช้ภาพนั้นตอนสร้าง storyboard และวิดีโอ'}
                  </Text>
                  <Text as="p" size="small" className="muted">เปลี่ยนได้โดยกดดาว ☆ ที่ภาพอ้างอิงหรือ sheet ภาพใดก็ได้</Text>
                </div>
              </div>
            </section>

            <div className="scene-split">
              <div className="scene-col">
                <section className="box" id="sheet">
                  <div className="box-header row-between">
                    <span>{SHEET_LABEL[k].replace('สร้าง ', '')}</span>
                    <Button
                      size="small"
                      variant="primary"
                      leadingVisual={SparklesFillIcon}
                      onClick={async () => { await save.flush(); setGenerating(true) }}
                    >
                      {SHEET_LABEL[k]}
                    </Button>
                  </div>
                  <div className="box-body">
                    <Text as="p" size="small" className="muted box-note">ไม่จำเป็นต้องสร้าง — ถ้ามีภาพอ้างอิงที่ใช้ได้อยู่แล้ว กดดาวที่ภาพนั้นเป็นภาพหลักแทน</Text>
                    <PromptBox
                      label={`Prompt ภาษาอังกฤษ · ส่งให้โมเดลภาพตอนกด "${SHEET_LABEL[k]}" (หรือคัดลอกไปใช้ที่อื่นได้)`}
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

          </div>
        )}

        {k === 'locations' && (activeTab === 'look' || activeTab === 'iso' || activeTab === 'plan') && (
          <LocationLayerPanel
            key={activeTab}
            asset={asset}
            layer={activeTab}
            patch={patch}
            setAsset={(f) => setData((cur) => (cur ? f(cur) : cur))}
            flush={() => save.flush()}
            onGenerate={() => void forKind(activeTab === 'iso' ? 'layout' : 'photo', () => setGenerating(true))}
            onSuggest={() => void forKind(activeTab === 'iso' ? 'layout' : 'photo', () => setSuggesting(true))}
          />
        )}
        {k === 'locations' && activeTab === 'camera' && (
          <LocationCameraPanel
            asset={asset}
            flush={() => save.flush()}
            // only the spots (names, pictures, 3D labels) come from the server here; keep any field edits still being typed
            onAsset={setFromServer}
            onAddLandmark={(name) => {
              const clean = name.trim()
              const cur = ((asset.data.landmarks as string[] | undefined) ?? []).map((x) => x.trim()).filter(Boolean)
              if (!clean || cur.includes(clean)) return
              patch({ data: { landmarks: [...cur, clean] } })
              void save.flush()
            }}
          />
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
            // a location's prompt belongs to the layer it was written for (look or isometric)
            if (k === 'locations' && typeof d.sheetPrompt === 'string') {
              const { sheetPrompt: p, ...rest } = d
              patch({ data: { ...rest, sheetPrompts: { ...((asset.data.sheetPrompts as Data | undefined) ?? {}), [sheetKind ?? 'photo']: p } } })
            } else patch({ data: d })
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
