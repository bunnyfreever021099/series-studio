import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Dialog, Flash, IconButton, Text } from '@primer/react'
import { ArrowLeftIcon, ArrowRightIcon } from '@primer/octicons-react'
import { Scene3DViewport, type Scene3DHandle } from './Scene3DViewport.tsx'
import { PlanSvg, headingTo } from './PlanView.tsx'
import { viz3dAlbum, type LocationScene3D, type Vec3 } from '../../../shared/viz3d.ts'
import { api3 } from '../api.ts'
import type { Asset } from '../../../shared/types.ts'

// Place the camera for one spot on a top-down plan drawn from the location's 3D scene.
// The preview is the 3D scene seen from that camera; "ใช้มุมนี้" captures it into the 3D album (tagged with the spot)
// and links it as the spot's camera view, which the spot picture is then generated from (the tested 3D route).

const HEIGHTS = [
  ['stand', 'ยืน', 1.6],
  ['sit', 'นั่ง', 1.15],
  ['low', 'ต่ำใกล้พื้น', 0.5],
] as const
const TILTS = [
  ['level', 'มองตรง', 0],
  ['down', 'ก้มเล็กน้อย', -8],
  ['steep', 'ก้มมาก', -20],
] as const
const LENSES = [
  ['wide', 'กว้าง', 65],
  ['normal', 'ปกติ', 50],
  ['tele', 'แคบ (ซูม)', 32],
] as const
type HeightId = (typeof HEIGHTS)[number][0]
type LensId = (typeof LENSES)[number][0]
type TiltId = (typeof TILTS)[number][0]

const DEG = Math.PI / 180
const r2 = (n: number) => Math.round(n * 100) / 100

interface Cam { x: number; z: number; heading: number; height: HeightId; lens: LensId; tilt: TiltId }

const nearest = <T extends readonly (readonly [string, string, number])[]>(list: T, v: number) =>
  list.reduce((best, cur) => (Math.abs(cur[2] - v) < Math.abs(best[2] - v) ? cur : best))[0] as T[number][0]

function toThree(c: Cam): { position: Vec3; target: Vec3; fov: number } {
  const h = HEIGHTS.find((x) => x[0] === c.height)![2]
  const fov = LENSES.find((x) => x[0] === c.lens)![2]
  const dx = Math.sin(c.heading * DEG)
  const dz = -Math.cos(c.heading * DEG)
  const ty = h + Math.tan((TILTS.find((x) => x[0] === c.tilt) ?? TILTS[1])[2] * DEG) * 6
  return { position: [r2(c.x), h, r2(c.z)], target: [r2(c.x + dx * 6), r2(ty), r2(c.z + dz * 6)], fov }
}

function fromThree(p: { position: Vec3; target: Vec3; fov?: number }): Cam {
  return {
    x: p.position[0],
    z: p.position[2],
    heading: headingTo(p.position[0], p.position[2], p.target[0], p.target[2]),
    height: nearest(HEIGHTS, p.position[1]),
    lens: nearest(LENSES, p.fov ?? 50),
    tilt: nearest(TILTS, Math.atan2(p.target[1] - p.position[1], Math.hypot(p.target[0] - p.position[0], p.target[2] - p.position[2])) / DEG),
  }
}

function startCam(scene3d: LocationScene3D, asset: Asset, spot: string, linked?: string): Cam {
  const shot = linked ? viz3dAlbum(asset).find((s) => s.path === linked) : undefined
  if (shot) return fromThree(shot.camera)
  const preset = scene3d.cameras.find((c) => c.landmark === spot)
  if (preset) return fromThree(preset)
  const objs = scene3d.objects.filter((o) => o.landmark === spot)
  if (objs.length) {
    const tx = objs.reduce((s, o) => s + o.position[0], 0) / objs.length
    const tz = objs.reduce((s, o) => s + o.position[2], 0) / objs.length
    const len = Math.hypot(tx, tz)
    const [x, z] = len > 0.5 ? [tx - (tx / len) * 3, tz - (tz / len) * 3] : [tx, tz + 3]
    return { x, z, heading: headingTo(x, z, tx, tz), height: 'stand', lens: 'normal', tilt: 'down' }
  }
  return { x: 0, z: 0, heading: 0, height: 'stand', lens: 'normal', tilt: 'down' }
}

const COMPASS = ['เหนือ', 'ตะวันออกเฉียงเหนือ', 'ตะวันออก', 'ตะวันออกเฉียงใต้', 'ใต้', 'ตะวันตกเฉียงใต้', 'ตะวันตก', 'ตะวันตกเฉียงเหนือ']
const compass = (heading: number) => COMPASS[Math.round(heading / 45) % 8]

/** The camera the dialog opens with, exactly (a linked shot or a preset camera), before it is snapped to the choices. */
function startExact(scene3d: LocationScene3D, asset: Asset, spot: string, linked?: string) {
  const shot = linked ? viz3dAlbum(asset).find((s) => s.path === linked) : undefined
  if (shot) return shot.camera
  const preset = scene3d.cameras.find((c) => c.landmark === spot)
  return preset ? { position: preset.position, target: preset.target, fov: preset.fov ?? 50 } : null
}

export function SpotCameraDialog({
  asset, spot, scene3d, linked, onAsset, onClose,
}: {
  asset: Asset
  spot: string
  scene3d: LocationScene3D
  /** the spot's current camera view (album path), if any */
  linked?: string
  onAsset: (a: Asset) => void
  onClose: () => void
}) {
  const [cam, setCamState] = useState<Cam>(() => startCam(scene3d, asset, spot, linked))
  // until the user changes something, use the opening camera exactly (not snapped to the height/tilt/lens choices)
  const [exact, setExact] = useState(() => startExact(scene3d, asset, spot, linked))
  const setCam: typeof setCamState = (v) => { setExact(null); setCamState(v) }
  const [busy, setBusy] = useState(false)
  // the browser cannot draw 3D: the plan still works, but there is no 3D picture to save
  const [noGl, setNoGl] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const viewport = useRef<Scene3DHandle>(null)
  const svg = useRef<SVGSVGElement>(null)
  const drag = useRef<'move' | 'turn' | null>(null)
  const three = exact ?? toThree(cam)

  useEffect(() => {
    viewport.current?.setCamera(three.position, three.target, three.fov)
  }, [three.position.join(), three.target.join(), three.fov]) // eslint-disable-line react-hooks/exhaustive-deps

  const [bw, , bd] = scene3d.bounds
  const clampX = (x: number) => Math.max(-bw / 2, Math.min(bw / 2, x))
  const clampZ = (z: number) => Math.max(-bd / 2, Math.min(bd / 2, z))

  const toWorld = (e: React.PointerEvent) => {
    const el = svg.current
    const m = el?.getScreenCTM()
    if (!el || !m) return null
    const pt = new DOMPoint(e.clientX, e.clientY).matrixTransform(m.inverse())
    return { x: pt.x, z: pt.y }
  }
  const onDown = (e: React.PointerEvent<SVGSVGElement>) => {
    const w = toWorld(e)
    if (!w) return
    e.currentTarget.setPointerCapture(e.pointerId)
    // drag the red dot = move the camera; press anywhere else = turn the camera toward that point (drag to adjust)
    if (Math.hypot(w.x - cam.x, w.z - cam.z) < 0.7) drag.current = 'move'
    else {
      drag.current = 'turn'
      setCam((c) => ({ ...c, heading: headingTo(c.x, c.z, w.x, w.z) }))
    }
  }
  const onMove = (e: React.PointerEvent<SVGSVGElement>) => {
    if (!drag.current) return
    const w = toWorld(e)
    if (!w) return
    if (drag.current === 'move') setCam((c) => ({ ...c, x: clampX(w.x), z: clampZ(w.z) }))
    else setCam((c) => (Math.hypot(w.x - c.x, w.z - c.z) < 0.3 ? c : { ...c, heading: headingTo(c.x, c.z, w.x, w.z) }))
  }
  // keyboard: arrows move the camera 25 cm on the plan, [ and ] turn it
  const onKey = (e: React.KeyboardEvent<SVGSVGElement>) => {
    const step = 0.25
    const mv: Record<string, [number, number]> = { ArrowUp: [0, -step], ArrowDown: [0, step], ArrowLeft: [-step, 0], ArrowRight: [step, 0] }
    if (mv[e.key]) {
      e.preventDefault()
      setCam((c) => ({ ...c, x: clampX(c.x + mv[e.key][0]), z: clampZ(c.z + mv[e.key][1]) }))
    } else if (e.key === '[' || e.key === ']') {
      e.preventDefault()
      setCam((c) => ({ ...c, heading: (c.heading + (e.key === '[' ? 345 : 15)) % 360 }))
    }
  }
  const onUp = () => { drag.current = null }


  const use = async () => {
    if (!viewport.current) return
    setBusy(true)
    setErr(null)
    try {
      viewport.current.setCamera(three.position, three.target, three.fov)
      const file = await viewport.current.capturePng('16:9')
      const before = new Set(viz3dAlbum(asset).map((s) => s.path))
      const name = `${spot} · มองไปทาง${compass(headingTo(three.position[0], three.position[2], three.target[0], three.target[2]))}`
      const withShot = await api3.captureViz3dShot(asset.id, { file, name, camera: three, landmark: spot })
      onAsset(withShot) // the shot is in the album now, even if linking it below fails
      const shot = viz3dAlbum(withShot).find((s) => !before.has(s.path))
      if (!shot) throw new Error('บันทึกภาพมุมกล้องไม่สำเร็จ')
      onAsset(await api3.landmark(asset.id, { name: spot, viz3dRef: shot.path }))
      onClose()
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }

  return (
    <Dialog
      title={`วางกล้องสำหรับ "${spot}"`}
      width="xlarge"
      className="spotcam-dialog"
      onClose={() => { if (!busy) onClose() }}
      footerButtons={[
        { content: 'ยกเลิก', disabled: busy, onClick: onClose },
        { content: busy ? 'กำลังบันทึก…' : 'ใช้มุมนี้', buttonType: 'primary', disabled: busy || noGl, onClick: () => void use() },
      ]}
    >
      <div className="spotcam">
        {err && <Flash variant="danger">{err}</Flash>}
        {noGl && <Flash variant="warning">กด “ใช้มุมนี้” ไม่ได้ เพราะเบราว์เซอร์นี้แสดงภาพ 3D ไม่ได้ (ต้องใช้ภาพ 3D เป็นมุมกล้อง) — วิธีเปิดอยู่ในกรอบภาพ 3D</Flash>}
        <div className="spotcam-grid">
          <figure className="spotcam-plan">
            <figcaption>ผังมุมบน (เหนืออยู่บน) — ลากจุดแดง = ย้ายกล้อง · คลิกหรือลากที่อื่น = หันกล้องไปทางนั้น</figcaption>
            <PlanSvg
              svgRef={svg}
              scene3d={scene3d}
              spot={spot}
              cams={[{ x: cam.x, z: cam.z, heading: cam.heading, fov: three.fov }]}
              tabIndex={0}
              onKeyDown={onKey}
              role="application"
              aria-label={`ผังมุมบน กล้องหันไปทาง${compass(cam.heading)} · ปุ่มลูกศร = ย้ายกล้อง · ปุ่ม [ และ ] = หมุนกล้อง`}
              onPointerDown={onDown}
              onPointerMove={onMove}
              onPointerUp={onUp}
              onPointerCancel={onUp}
            />
            <div className="spotcam-turn">
              <IconButton size="small" icon={ArrowLeftIcon} aria-label="หมุนกล้องไปทางซ้าย 15 องศา" onClick={() => setCam((c) => ({ ...c, heading: (c.heading + 345) % 360 }))} />
              <Text size="small" className="muted">หมุนกล้อง</Text>
              <IconButton size="small" icon={ArrowRightIcon} aria-label="หมุนกล้องไปทางขวา 15 องศา" onClick={() => setCam((c) => ({ ...c, heading: (c.heading + 15) % 360 }))} />
            </div>
          </figure>
          <figure className="spotcam-view">
            <figcaption>กล้องเห็นแบบนี้ (ภาพจากฉาก 3D)</figcaption>
            <div className="spotcam-viewport">
              <Scene3DViewport ref={viewport} scene3d={scene3d} aspect="16:9" fov={three.fov} wireframe={false} showGrid={false} interactive={false} onUnavailable={() => setNoGl(true)} />
            </div>
          </figure>
          <div className="spotcam-choices">
            <fieldset className="spotcam-choice">
              <legend>ความสูงกล้อง</legend>
              {HEIGHTS.map(([id, label]) => (
                <label key={id} className={`check-chip small-chip${cam.height === id ? ' on' : ''}`}>
                  <input type="radio" name="spotcam-height" checked={cam.height === id} onChange={() => setCam((c) => ({ ...c, height: id }))} />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="spotcam-choice">
              <legend>มุมก้ม</legend>
              {TILTS.map(([id, label]) => (
                <label key={id} className={`check-chip small-chip${cam.tilt === id ? ' on' : ''}`}>
                  <input type="radio" name="spotcam-tilt" checked={cam.tilt === id} onChange={() => setCam((c) => ({ ...c, tilt: id }))} />
                  {label}
                </label>
              ))}
            </fieldset>
            <fieldset className="spotcam-choice">
              <legend>เลนส์</legend>
              {LENSES.map(([id, label]) => (
                <label key={id} className={`check-chip small-chip${cam.lens === id ? ' on' : ''}`}>
                  <input type="radio" name="spotcam-lens" checked={cam.lens === id} onChange={() => setCam((c) => ({ ...c, lens: id }))} />
                  {label}
                </label>
              ))}
            </fieldset>
            <Text as="p" size="small" className="muted">
              กด "ใช้มุมนี้" แล้วภาพนี้จะเก็บในอัลบั้ม 3D และใช้เป็นมุมกล้องตอนสร้างภาพจุดนี้ · ต้องแก้ฉาก 3D เอง? <Link to="3d">เปิดหน้าฉาก 3D</Link>
            </Text>
          </div>
        </div>
      </div>
    </Dialog>
  )
}

/** Shown instead of the dialog when the location has no 3D scene yet. */
export function NoScene3D({ onClose }: { onClose: () => void }) {
  return (
    <Dialog title="ยังไม่มีฉาก 3D" onClose={onClose} footerButtons={[{ content: 'ปิด', onClick: onClose }]}>
      <div className="dialog-stack">
        <Text as="p" size="small">สถานที่นี้ยังไม่มีฉาก 3D จึงวาดผังให้วางกล้องไม่ได้ — สร้างฉาก 3D ที่หน้า 3D Viz Studio ก่อน (ใช้ AI สร้าง)</Text>
        <Link to="3d"><Button variant="primary" size="small">เปิด 3D Viz Studio</Button></Link>
      </div>
    </Dialog>
  )
}
