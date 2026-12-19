import { useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Flash, Select, Text } from '@primer/react'
import { DeviceCameraIcon, ImageIcon, SparklesFillIcon, UploadIcon } from '@primer/octicons-react'
import { LAYER_KIND, KIND_LAYER, locLayerImage, locLayerImages, locLayerPrompt, landmarkViews, type LocLayer, type LocationImageKind } from '../../../shared/mainImage.ts'
import { locationScene3D } from '../../../shared/viz3d.ts'
import { api, api3, type VersionRef } from '../api.ts'
import { VersionGallery } from './generate.tsx'
import { PromptBox } from './suggest.tsx'
import { PlanSvg, planPng, spotCams } from './PlanView.tsx'
import { SpotCameraDialog } from './SpotCameraDialog.tsx'
import { LandmarkViews } from './LandmarkViews.tsx'
import type { Asset, Data } from '../../../shared/types.ts'

// A location's reference pictures in four layers, one tab each, all laid out the same way:
// what the AI uses it for → the picture in use → how to get one (generate / upload / draw from 3D) → all pictures of the layer.

export const LAYER_INFO: Record<LocLayer | 'camera', { tab: string; name: string; uses: string }> = {
  look: { tab: 'หน้าตา', name: 'Master Image', uses: 'รูปลักษณ์ วัสดุ สี และแสง' },
  iso: { tab: 'ทรง', name: 'Isometric', uses: 'รูปทรงวัตถุ ความสูง และความสัมพันธ์เชิงพื้นที่' },
  plan: { tab: 'ผัง', name: 'Spatial Map', uses: 'ตำแหน่ง ระยะห่าง และทิศทางของวัตถุ' },
  camera: { tab: 'กล้อง', name: 'Camera Map', uses: 'ตำแหน่งและทิศทางกล้อง' },
}
const OTHER_LAYERS: [LocationImageKind, string][] = [['photo', 'หน้าตา'], ['layout', 'ทรง'], ['plan', 'ผัง']]

function LayerHead({ layer }: { layer: LocLayer | 'camera' }) {
  const i = LAYER_INFO[layer]
  return (
    <Text as="p" size="small" className="layer-head">
      <b>{i.name}</b> — AI ใช้อ้างอิง{i.uses}
    </Text>
  )
}

/** Tabs 2–4 of a location: the look, isometric and plan pictures. */
export function LocationLayerPanel({
  asset, layer, patch, setAsset, flush, onGenerate, onSuggest,
}: {
  asset: Asset
  layer: LocLayer
  patch: (p: { data: Data }) => void
  setAsset: (f: (cur: Asset) => Asset) => void
  flush: () => Promise<void>
  /** open the generate dialog for this layer (look / iso only) */
  onGenerate: () => void
  /** open the AI helper that fills fields and writes this layer's prompt (look / iso only) */
  onSuggest: () => void
}) {
  const kind = LAYER_KIND[layer]
  const { uploads, sheets } = locLayerImages(asset, layer)
  const cur = locLayerImage(asset, layer)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const fileInput = useRef<HTMLInputElement>(null)
  const scene3d = layer === 'plan' ? locationScene3D(asset) : null
  const canGenerate = kind === 'photo' || kind === 'layout'
  const prompt = canGenerate ? locLayerPrompt(asset, kind) : ''
  const all: VersionRef[] = [...sheets, ...uploads.map((u) => ({ ...u, name: `${u.name} (อัปโหลด)` }))]

  const run = async (f: () => Promise<void>) => {
    setErr(null)
    setBusy(true)
    try { await f() } catch (e) { setErr((e as Error).message) } finally { setBusy(false) }
  }
  const pick = (path: string) => patch({ data: { locPicks: { ...((asset.data.locPicks as Data | undefined) ?? {}), [layer]: path } } })
  /** upload pictures into this layer (the first becomes its pick when it has none yet, or when pickNew) */
  const addFiles = (files: File[], pickNew = false) =>
    run(async () => {
      const imgs = files.filter((f) => f.type.startsWith('image/') || /\.(png|jpe?g|webp|gif)$/i.test(f.name))
      if (!imgs.length) return
      await flush()
      const before = new Set(asset.images.map((i) => i.path))
      const a = await api.uploadImages(asset.id, imgs)
      const added = a.images.filter((i) => !before.has(i.path)).map((i) => i.path)
      const imageKinds = { ...((asset.data.imageKinds as Data | undefined) ?? {}), ...Object.fromEntries(added.map((p) => [p, kind])) }
      setAsset((c) => ({ ...c, images: a.images }))
      patch({ data: { imageKinds, ...((cur && !pickNew) || !added.length ? {} : { locPicks: { ...((asset.data.locPicks as Data | undefined) ?? {}), [layer]: added[0] } }) } })
    })
  const moveTo = (path: string, to: LocationImageKind) =>
    patch({ data: { imageKinds: { ...((asset.data.imageKinds as Data | undefined) ?? {}), [path]: to } } })

  return (
    <div className="scene-panel location-layer" role="tabpanel" id={layer}>
      <LayerHead layer={layer} />
      {err && <Flash variant="danger">{err}</Flash>}
      <div className="scene-split">
        <div className="scene-col">
          <section className="box">
            <div className="box-header row-between">
              <span>ภาพ{LAYER_INFO[layer].tab}ที่ใช้อยู่</span>
              <Button size="small" leadingVisual={UploadIcon} disabled={busy} onClick={() => fileInput.current?.click()}>
                อัปโหลดภาพ{LAYER_INFO[layer].tab}
              </Button>
            </div>
            <div
              className="box-body dropzone"
              onDragOver={(e) => e.preventDefault()}
              onDrop={(e) => { e.preventDefault(); void addFiles([...e.dataTransfer.files]) }}
            >
              <VersionGallery
                versions={all}
                active={cur?.path}
                emptyText={
                  layer === 'plan'
                    ? 'ยังไม่มีผัง — อัปโหลดผังของคุณ หรือกด "เก็บผังนี้เป็นภาพผัง" ในกล่องผังจากฉาก 3D'
                    : `ยังไม่มีภาพ${LAYER_INFO[layer].tab} — อัปโหลด ลากรูปมาวาง หรือสร้างด้วย AI`
                }
                onSetActive={pick}
                activeNote={`ภาพนี้คือภาพ${LAYER_INFO[layer].tab}ที่ใช้อยู่ — หลังลบจะใช้ภาพที่สร้างล่าสุด หรือภาพที่อัปโหลดภาพแรกของชั้นนี้แทน`}
                onDelete={async (path) => {
                  if (asset.images.some((i) => i.path === path)) {
                    const a = await api.deleteImage(asset.id, path)
                    setAsset((c) => ({ ...c, images: a.images }))
                  } else {
                    const a = await api3.deleteVersion('asset', asset.id, path)
                    setAsset((c) => ({ ...c, data: { ...c.data, sheets: a.data.sheets, activeSheet: a.data.activeSheet } }))
                  }
                }}
              />
              {cur && (
                <label className="layer-move">
                  <Text size="small" className="muted">ภาพนี้อยู่ผิดชั้น? ย้ายไปที่</Text>
                  <Select size="small" value="" onChange={(e) => e.target.value && moveTo(cur.path, e.target.value as LocationImageKind)}>
                    <Select.Option value="" disabled>เลือกชั้น…</Select.Option>
                    {OTHER_LAYERS.filter(([k]) => k !== kind).map(([k, t]) => (
                      <Select.Option key={k} value={k}>{t} ({LAYER_INFO[KIND_LAYER[k]].name})</Select.Option>
                    ))}
                  </Select>
                </label>
              )}
              <Text as="p" size="small" className="muted">หรือลากรูปมาวางในกรอบนี้ · กดดาวที่ภาพเพื่อเลือกภาพที่ใช้</Text>
              <input
                ref={fileInput}
                type="file"
                accept="image/*"
                multiple
                hidden
                onChange={(e) => { void addFiles([...(e.target.files ?? [])]); e.target.value = '' }}
              />
            </div>
          </section>
        </div>

        <div className="scene-col">
          {canGenerate ? (
            <section className="box">
              <div className="box-header row-between">
                <span>สร้างภาพ{LAYER_INFO[layer].tab}ด้วย AI</span>
                <Button size="small" variant="primary" leadingVisual={SparklesFillIcon} disabled={busy || !prompt.trim()} onClick={onGenerate}>
                  สร้างภาพ{LAYER_INFO[layer].tab}
                </Button>
              </div>
              <div className="box-body">
                <Text as="p" size="small" className="muted box-note">ไม่จำเป็นต้องสร้าง — ถ้ามีภาพที่ใช้ได้อยู่แล้ว อัปโหลดทางซ้ายแทน</Text>
                <PromptBox
                  label={`Prompt ภาษาอังกฤษสำหรับภาพ${LAYER_INFO[layer].tab}`}
                  value={prompt}
                  rows={8}
                  placeholder={`พิมพ์ prompt เอง (ภาษาอังกฤษ) หรือกด "ให้ AI เขียน prompt"`}
                  onChange={(v) => patch({ data: { sheetPrompts: { ...((asset.data.sheetPrompts as Data | undefined) ?? {}), [kind]: v } } })}
                  actions={
                    <Button size="small" variant="invisible" leadingVisual={SparklesFillIcon} onClick={onSuggest}>
                      ให้ AI เขียน prompt
                    </Button>
                  }
                />
              </div>
            </section>
          ) : (
            <section className="box">
              <div className="box-header row-between">
                <span>ผังจากฉาก 3D</span>
                <Link to="3d"><Button size="small" leadingVisual={DeviceCameraIcon}>{scene3d ? 'แก้ฉาก 3D' : 'เปิด 3D Viz Studio'}</Button></Link>
              </div>
              <div className="box-body">
                {scene3d ? (
                  <>
                    <PlanSvg scene3d={scene3d} cams={[]} className="loc-plan-svg" role="img" aria-label="ผังที่วาดจากฉาก 3D เหนืออยู่ด้านบน" />
                    <div className="row-gap wrap">
                      <Button
                        size="small"
                        disabled={busy}
                        onClick={() =>
                          void planPng({ scene3d, cams: [] })
                            .then((blob) => addFiles([new File([blob], 'plan-from-3d.png', { type: 'image/png' })], true))
                            .catch((e: Error) => setErr(e.message))
                        }
                      >
                        เก็บผังนี้เป็นภาพผัง
                      </Button>
                      <Text size="small" className="muted">วาดจากฉาก 3D ตอนนี้ · เหนืออยู่ด้านบน</Text>
                    </div>
                  </>
                ) : (
                  <Text as="p" size="small" className="muted">ยังไม่มีฉาก 3D — จะใช้ผังที่อัปโหลดอย่างเดียวก็ได้</Text>
                )}
                <Text as="p" size="small" className="muted">
                  ผังที่อัปโหลดจะถูกแนบไปด้วยตอนกด "สร้างด้วย AI" ในหน้า 3D Viz Studio เพื่อให้ฉาก 3D วางของตามผัง (ยังไม่ได้ทดสอบว่าตรงแค่ไหน)
                </Text>
              </div>
            </section>
          )}
        </div>
      </div>
    </div>
  )
}

/** Tab 5 of a location: the whole plan with every spot camera, then the spots (camera + picture of each). */
export function LocationCameraPanel({
  asset, onAsset, flush, onAddLandmark,
}: {
  asset: Asset
  onAsset: (a: Asset) => void
  flush: () => Promise<void>
  onAddLandmark: (name: string) => void
}) {
  const scene3d = locationScene3D(asset)
  const cams = spotCams(asset)
  const names = ((asset.data.landmarks as string[] | undefined) ?? []).filter((n) => n.trim())
  const [placing, setPlacing] = useState<string | null>(null)
  return (
    <div className="scene-panel location-layer" role="tabpanel" id="camera">
      <LayerHead layer="camera" />
      <section className="box">
        <div className="box-header">กล้องของทุกจุดบนผัง</div>
        <div className="box-body">
          {scene3d ? (
            <div className="loc-plan">
              <PlanSvg
                scene3d={scene3d}
                cams={cams}
                className="loc-plan-svg"
                role="img"
                aria-label="ผังสถานที่พร้อมกล้องของแต่ละจุด เหนืออยู่ด้านบน"
                onCamClick={(c) => { if (c.spot) void flush().then(() => setPlacing(c.spot!)) }}
              />
              <div className="loc-plan-side">
                <Text as="p" size="small" className="muted">
                  จุดแดงและกรวยคือกล้องของแต่ละจุด ({cams.length}/{names.length} จุดวางกล้องแล้ว) · กดที่กล้องเพื่อเปลี่ยนมุม · วางกล้องจุดอื่นได้ที่รายการด้านล่าง
                </Text>
                <Text as="p" size="small" className="muted">
                  ตอนสร้างภาพของจุด จะแนบภาพ 3D ที่กล้องเห็น — วิธีนี้ทดสอบแล้วว่าทำให้มุมกล้องตรง
                </Text>
              </div>
            </div>
          ) : (
            <div className="row-gap wrap">
              <ImageIcon size={16} />
              <Text size="small" className="muted">ยังไม่มีฉาก 3D จึงยังวางกล้องบนผังไม่ได้ — สร้างฉาก 3D ก่อน (ใช้ภาพหน้าตา ภาพทรง และผังที่อัปโหลดเป็นภาพอ้างอิง)</Text>
              <Link to="3d"><Button size="small" leadingVisual={DeviceCameraIcon}>เปิด 3D Viz Studio</Button></Link>
            </div>
          )}
        </div>
      </section>
      <LandmarkViews asset={asset} beforeGenerate={flush} onAsset={onAsset} onAddLandmark={onAddLandmark} />
      {placing && scene3d && (
        <SpotCameraDialog
          asset={asset}
          spot={placing}
          scene3d={scene3d}
          linked={landmarkViews(asset)[placing]?.viz3dRef}
          onAsset={onAsset}
          onClose={() => setPlacing(null)}
        />
      )}
    </div>
  )
}
