import { useEffect, useRef, useState } from 'react'
import { Link, useNavigate, useParams } from 'react-router-dom'
import { Button, Dialog, Flash, FormControl, Heading, IconButton, Label, Select, Spinner, Text, TextInput, Textarea } from '@primer/react'
import { ArrowLeftIcon, DeviceCameraIcon, SparklesFillIcon, TrashIcon, CodeIcon, PlusIcon } from '@primer/octicons-react'
import { api, api3, DATA_CHANGED, fileUrl, thumbProps } from '../api.ts'
import { useLoad } from '../hooks.ts'
import { useSeries } from './SeriesLayout.tsx'
import { LoadError, ConfirmDelete } from '../components/dialogs.tsx'
import { Scene3DViewport, type Scene3DHandle } from '../components/Scene3DViewport.tsx'
import { locationScene3D, viz3dAlbum, type LocationScene3D } from '../../../shared/viz3d.ts'

export default function Location3DPage() {
  const { aid = '' } = useParams()
  const nav = useNavigate()
  const { series } = useSeries()
  const { data: asset, setData, error, reload } = useLoad(() => api.getAsset(aid), [aid])

  const viewport = useRef<Scene3DHandle>(null)
  const [fov, setFov] = useState(45)
  const [wireframe, setWireframe] = useState(false)
  const [showGrid, setShowGrid] = useState(true)
  const [genNote, setGenNote] = useState('')
  const [generating, setGenerating] = useState(false)
  const [genErr, setGenErr] = useState<string | null>(null)

  const [shotName, setShotName] = useState('')
  const [shotLandmark, setShotLandmark] = useState('')
  const [capturing, setCapturing] = useState(false)
  const [jsonOpen, setJsonOpen] = useState(false)
  const [jsonText, setJsonText] = useState('')
  const [jsonErr, setJsonErr] = useState<string | null>(null)
  const [confirmDrop, setConfirmDrop] = useState(false)

  useEffect(() => {
    const h = () => void reload()
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reload])

  if (error) return <LoadError message={error} onRetry={() => void reload()} />
  if (!asset) return <Spinner />
  if (asset.kind !== 'locations') return <Flash variant="danger">หน้านี้ใช้ได้เฉพาะสถานที่</Flash>

  const scene3d = locationScene3D(asset)
  const album = viz3dAlbum(asset)
  const landmarks = ((asset.data.landmarks as string[] | undefined) ?? []).filter((x) => x.trim())
  const aspect = String(series.data.aspect ?? '16:9')

  const generate = async () => {
    setGenerating(true)
    setGenErr(null)
    try {
      const updated = await api3.generateScene3D(asset.id, genNote.trim() || undefined)
      setData(updated)
      setGenNote('')
    } catch (e) {
      setGenErr((e as Error).message)
    } finally {
      setGenerating(false)
    }
  }

  const capture = async () => {
    if (!viewport.current) return
    setCapturing(true)
    setGenErr(null)
    try {
      const blob = await viewport.current.capturePng(aspect)
      const cam = viewport.current.getCamera()
      const name = shotName.trim() || shotLandmark || `มุมที่ ${album.length + 1}`
      const updated = await api3.captureViz3dShot(asset.id, {
        file: blob,
        name,
        camera: cam,
        landmark: shotLandmark || undefined,
      })
      setData(updated)
      setShotName('')
    } catch (e) {
      setGenErr((e as Error).message)
    } finally {
      setCapturing(false)
    }
  }

  const saveBookmark = async () => {
    if (!scene3d || !viewport.current) return
    const cam = viewport.current.getCamera()
    const name = shotName.trim() || shotLandmark || `มุมกล้อง ${scene3d.cameras.length + 1}`
    const next: LocationScene3D = {
      ...scene3d,
      cameras: [
        ...scene3d.cameras,
        {
          id: `cam_${Date.now()}`,
          name,
          ...(shotLandmark ? { landmark: shotLandmark } : {}),
          position: cam.position,
          target: cam.target,
          fov: cam.fov,
        },
      ],
    }
    setData(await api3.saveScene3D(asset.id, next))
  }

  return (
    <div className="page scene-page-wrap">
      <div className="page-head">
        <div className="row-gap">
          <IconButton icon={ArrowLeftIcon} variant="invisible" aria-label="กลับ" onClick={() => nav('..', { relative: 'path' })} />
          <Heading as="h1" variant="medium">
            3D Viz · {asset.name}
          </Heading>
          <Label>ไม่บังคับ</Label>
        </div>
        <div className="row-gap wrap">
          {scene3d && (
            <>
              <Button
                size="small"
                leadingVisual={CodeIcon}
                onClick={() => {
                  setJsonText(JSON.stringify(scene3d, null, 2))
                  setJsonErr(null)
                  setJsonOpen(true)
                }}
              >
                แก้ JSON
              </Button>
              <Button size="small" variant="danger" leadingVisual={TrashIcon} onClick={() => setConfirmDrop(true)}>
                ลบฉาก 3D
              </Button>
            </>
          )}
        </div>
      </div>

      <section className="box">
        <div className="box-body dialog-stack">
          <Text size="small" className="muted">
            สร้างฉาก 3D blockout จากคำอธิบายสถานที่และภาพอ้างอิงที่อัปโหลด แล้วหมุน/เดินกล้อง (ลากเมาส์หรือกด W A S D / Q E) เพื่อแคปมุมกล้องเก็บไว้ในอัลบั้ม
            สำหรับใช้เป็นภาพไกด์มุมกล้องตอนสร้างภาพ landmark · สั่งให้ AI แชต / ACP agent ทางขวาช่วยสร้างหรือปรับฉาก 3D ให้ได้ด้วย
          </Text>
          <div className="row-gap wrap">
            <TextInput
              className="grow"
              placeholder="คำแนะนำเพิ่มเติม (ไม่บังคับ) เช่น ห้องแคบลงหน่อย มีเคาน์เตอร์บาร์ด้านซ้าย หน้าต่างใหญ่ด้านหลัง…"
              value={genNote}
              onChange={(e) => setGenNote(e.target.value)}
            />
            <Button variant="primary" leadingVisual={SparklesFillIcon} disabled={generating} onClick={() => void generate()}>
              {generating ? 'กำลังสร้างฉาก 3D…' : scene3d ? 'ให้ AI สร้าง/ปรับฉาก 3D ใหม่' : 'ให้ AI สร้างฉาก 3D'}
            </Button>
          </div>
          {genErr && <Flash variant="danger">{genErr}</Flash>}
        </div>
      </section>

      {!scene3d ? (
        <section className="box">
          <div className="box-body">
            <Text as="p" className="muted">
              ยังไม่มีฉาก 3D สำหรับสถานที่นี้ — กด <b>"ให้ AI สร้างฉาก 3D"</b> ด้านบน หรือพิมพ์บอก AI ผู้ช่วยในแผงแชตให้สร้าง 3D Viz ให้
            </Text>
          </div>
        </section>
      ) : (
        <div className="viz3d-layout">
          <div className="viz3d-main">
            <section className="box">
              <div className="box-header row-between wrap">
                <div className="row-gap wrap">
                  <Button size="small" onClick={() => setShowGrid((g) => !g)}>
                    {showGrid ? 'ซ่อนกริด' : 'แสดงกริด'}
                  </Button>
                  <Button size="small" onClick={() => setWireframe((w) => !w)}>
                    {wireframe ? 'โหมดทึบ' : 'โครงเส้น'}
                  </Button>
                  <label className="row-gap small muted">
                    FOV {fov}°
                    <input type="range" min={20} max={85} value={fov} onChange={(e) => setFov(Number(e.target.value))} />
                  </label>
                </div>
                <div className="row-gap wrap">
                  <Button
                    size="small"
                    onClick={() => {
                      const c = scene3d.cameras[0]
                      if (c) viewport.current?.setCamera(c.position, c.target, c.fov ?? 45)
                      else viewport.current?.setCamera([0, 1.7, Math.max(3, scene3d.bounds[2] * 0.45)], [0, 1, 0], 45)
                    }}
                  >
                    รีเซ็ตกล้อง
                  </Button>
                  <Button size="small" leadingVisual={PlusIcon} onClick={() => void saveBookmark()}>
                    บันทึกมุมกล้องนี้
                  </Button>
                </div>
              </div>

              <Scene3DViewport
                ref={viewport}
                scene3d={scene3d}
                aspect={aspect}
                fov={fov}
                wireframe={wireframe}
                showGrid={showGrid}
              />

              {scene3d.cameras.length > 0 && (
                <div className="viz3d-bookmarks">
                  <Text size="small" weight="semibold" className="muted">มุมกล้อง:</Text>
                  {scene3d.cameras.map((c) => (
                    <Button
                      key={c.id}
                      size="small"
                      onClick={() => {
                        if (c.fov) setFov(c.fov)
                        viewport.current?.setCamera(c.position, c.target, c.fov ?? fov)
                        if (c.landmark) setShotLandmark(c.landmark)
                        setShotName(c.name)
                      }}
                    >
                      {c.name}
                    </Button>
                  ))}
                </div>
              )}

              <div className="viz3d-capture-bar">
                <TextInput
                  placeholder="ชื่อภาพมุมนี้ (เช่น มุมเคาน์เตอร์)"
                  value={shotName}
                  onChange={(e) => setShotName(e.target.value)}
                  className="grow"
                />
                {landmarks.length > 0 && (
                  <Select value={shotLandmark} onChange={(e) => setShotLandmark(e.target.value)} aria-label="แท็ก landmark">
                    <Select.Option value="">— แท็ก landmark (ไม่บังคับ) —</Select.Option>
                    {landmarks.map((lm) => (
                      <Select.Option key={lm} value={lm}>{lm}</Select.Option>
                    ))}
                  </Select>
                )}
                <Button variant="primary" leadingVisual={DeviceCameraIcon} disabled={capturing} onClick={() => void capture()}>
                  {capturing ? 'กำลังแคป…' : `แคปภาพลงอัลบั้ม (${aspect})`}
                </Button>
              </div>
            </section>
          </div>

          <aside className="viz3d-album">
            <section className="box">
              <div className="box-header row-between">
                <span>อัลบั้ม 3D Viz</span>
                <Text size="small" className="muted">{album.length} ภาพ</Text>
              </div>
              <div className="box-body dialog-stack">
                {album.length === 0 ? (
                  <Text size="small" className="muted">
                    ยังไม่มีภาพที่แคป — หมุนกล้องไปยังมุมที่ต้องการแล้วกด "แคปภาพลงอัลบั้ม" จากนั้นกลับไปที่หน้า <Link to=".." relative="path">สถานที่</Link> เพื่อเลือกใช้ในแต่ละ landmark
                  </Text>
                ) : (
                  album.map((sh) => (
                    <div key={sh.id} className="viz3d-shot-card">
                      <a href={fileUrl(sh.path)} target="_blank" rel="noreferrer">
                        <img {...thumbProps(sh.path, 320)} alt={sh.name} />
                      </a>
                      <div className="viz3d-shot-meta">
                        <div className="row-between">
                          <Text size="small" weight="semibold">{sh.name}</Text>
                          {sh.landmark && <Label variant="accent">{sh.landmark}</Label>}
                        </div>
                        <div className="row-gap">
                          <Button
                            size="small"
                            onClick={() => {
                              setFov(sh.camera.fov)
                              viewport.current?.setCamera(sh.camera.position, sh.camera.target, sh.camera.fov)
                            }}
                          >
                            ไปมุมนี้
                          </Button>
                          <IconButton
                            size="small"
                            variant="danger"
                            icon={TrashIcon}
                            aria-label={`ลบภาพ ${sh.name}`}
                            onClick={async () => setData(await api3.deleteViz3dShot(asset.id, sh.path))}
                          />
                        </div>
                      </div>
                    </div>
                  ))
                )}
              </div>
            </section>
          </aside>
        </div>
      )}

      {jsonOpen && (
        <Dialog
          title="แก้ JSON ฉาก 3D (LocationScene3D)"
          width="xlarge"
          onClose={() => setJsonOpen(false)}
          footerButtons={[
            { content: 'ยกเลิก', onClick: () => setJsonOpen(false) },
            {
              content: 'บันทึก JSON',
              buttonType: 'primary',
              onClick: async () => {
                setJsonErr(null)
                try {
                  const parsed = JSON.parse(jsonText)
                  setData(await api3.saveScene3D(asset.id, parsed))
                  setJsonOpen(false)
                } catch (e) {
                  setJsonErr((e as Error).message)
                }
              },
            },
          ]}
        >
          <div className="dialog-stack">
            {jsonErr && <Flash variant="danger">{jsonErr}</Flash>}
            <FormControl>
              <FormControl.Label>scene3d JSON</FormControl.Label>
              <Textarea value={jsonText} onChange={(e) => setJsonText(e.target.value)} rows={20} block className="mono" />
            </FormControl>
          </div>
        </Dialog>
      )}

      {confirmDrop && (
        <ConfirmDelete
          what={`ฉาก 3D ของ "${asset.name}"`}
          detail="ลบข้อมูลโครงสร้าง 3D (ภาพที่แคปไว้ในอัลบั้มจะยังอยู่)"
          onClose={() => setConfirmDrop(false)}
          onConfirm={async () => {
            setData(await api3.deleteScene3D(asset.id))
            setConfirmDrop(false)
          }}
        />
      )}
    </div>
  )
}
