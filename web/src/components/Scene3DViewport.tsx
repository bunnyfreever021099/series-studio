import { forwardRef, useEffect, useImperativeHandle, useRef, useState } from 'react'
import * as THREE from 'three'
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js'
import type { LocationScene3D, MaterialKind, Scene3DObject, Vec3 } from '../../../shared/viz3d.ts'

export interface Scene3DHandle {
  setCamera: (position: Vec3, target: Vec3, fov?: number) => void
  getCamera: () => { position: Vec3; target: Vec3; fov: number }
  capturePng: (aspect: string) => Promise<Blob>
}

interface Props {
  scene3d: LocationScene3D
  aspect: string
  fov: number
  wireframe: boolean
  showGrid: boolean
  /** false = view only: no mouse orbit and no W A S D keys (the camera is set from outside with setCamera) */
  interactive?: boolean
  /** called once when this browser cannot draw 3D (WebGL off), so the page can switch off what needs it */
  onUnavailable?: () => void
}

/** Shown when the browser cannot create a WebGL context (e.g. graphics acceleration is off in Chrome's settings). */
export const NO_WEBGL_TITLE = 'เบราว์เซอร์นี้แสดงภาพ 3D ไม่ได้ (WebGL ปิดอยู่)'

const ASPECT_DIMS: Record<string, [number, number]> = {
  '16:9': [1280, 720],
  '9:16': [720, 1280],
  '1:1': [1024, 1024],
  '4:3': [1024, 768],
  '3:4': [768, 1024],
  '21:9': [1344, 576],
}

function makeMaterial(color: string, kind: MaterialKind = 'matte', wireframe = false): THREE.Material {
  const c = new THREE.Color(color)
  switch (kind) {
    case 'glass':
      return new THREE.MeshPhysicalMaterial({ color: c, transparent: true, opacity: 0.35, roughness: 0.1, metalness: 0.05, wireframe })
    case 'water':
      return new THREE.MeshStandardMaterial({ color: c, transparent: true, opacity: 0.72, roughness: 0.08, metalness: 0.2, wireframe })
    case 'metal':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.28, metalness: 0.85, wireframe })
    case 'wood':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.75, metalness: 0.05, wireframe })
    case 'fabric':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.92, metalness: 0, wireframe })
    case 'tile':
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.4, metalness: 0.1, wireframe })
    case 'emissive':
      return new THREE.MeshStandardMaterial({ color: c, emissive: c, emissiveIntensity: 0.9, roughness: 0.4, wireframe })
    default:
      return new THREE.MeshStandardMaterial({ color: c, roughness: 0.8, metalness: 0.05, wireframe })
  }
}

/** Build a procedural 3D object whose local origin (0,0,0) is at its BOTTOM-CENTER. */
function buildObjectMesh(obj: Scene3DObject, wireframe: boolean): THREE.Group {
  const group = new THREE.Group()
  const [w, h, d] = obj.size
  const mat = makeMaterial(obj.color, obj.material, wireframe)
  const add = (geo: THREE.BufferGeometry, x: number, y: number, z: number, m: THREE.Material = mat) => {
    const mesh = new THREE.Mesh(geo, m)
    mesh.position.set(x, y, z)
    mesh.castShadow = true
    mesh.receiveShadow = true
    group.add(mesh)
    return mesh
  }

  switch (obj.shape) {
    case 'cylinder':
    case 'column':
      add(new THREE.CylinderGeometry(w / 2, w / 2, h, 20), 0, h / 2, 0)
      break
    case 'sphere':
      add(new THREE.SphereGeometry(Math.min(w, h, d) / 2, 20, 14), 0, h / 2, 0)
      break
    case 'cone':
      add(new THREE.ConeGeometry(Math.max(w, d) / 2, h, 20), 0, h / 2, 0)
      break
    case 'plane':
      add(new THREE.BoxGeometry(w, Math.max(0.03, h), d), 0, Math.max(0.015, h / 2), 0)
      break
    case 'table': {
      const topH = Math.min(0.08, h * 0.15)
      const legW = Math.min(0.08, w * 0.1, d * 0.1)
      add(new THREE.BoxGeometry(w, topH, d), 0, h - topH / 2, 0)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          add(new THREE.BoxGeometry(legW, h - topH, legW), sx * (w / 2 - legW), (h - topH) / 2, sz * (d / 2 - legW))
        }
      }
      break
    }
    case 'chair': {
      const seatH = h * 0.48
      const thick = Math.min(0.06, h * 0.08)
      add(new THREE.BoxGeometry(w, thick, d), 0, seatH, 0)
      add(new THREE.BoxGeometry(w, h - seatH, thick), 0, seatH + (h - seatH) / 2, -d / 2 + thick / 2)
      const lw = Math.min(0.06, w * 0.12)
      for (const sx of [-1, 1]) {
        for (const sz of [-1, 1]) {
          add(new THREE.BoxGeometry(lw, seatH, lw), sx * (w / 2 - lw), seatH / 2, sz * (d / 2 - lw))
        }
      }
      break
    }
    case 'sofa': {
      const baseH = h * 0.45
      const armW = Math.min(0.2, w * 0.14)
      add(new THREE.BoxGeometry(w, baseH, d), 0, baseH / 2, 0)
      add(new THREE.BoxGeometry(w, h - baseH, d * 0.25), 0, baseH + (h - baseH) / 2, -d * 0.375)
      add(new THREE.BoxGeometry(armW, h * 0.25, d), -w / 2 + armW / 2, baseH + h * 0.125, 0)
      add(new THREE.BoxGeometry(armW, h * 0.25, d), w / 2 - armW / 2, baseH + h * 0.125, 0)
      break
    }
    case 'bed': {
      const matH = h * 0.55
      add(new THREE.BoxGeometry(w, matH, d), 0, matH / 2, 0)
      add(new THREE.BoxGeometry(w, h, Math.min(0.15, d * 0.08)), 0, h / 2, -d / 2 + 0.07)
      break
    }
    case 'shelf': {
      const tiers = 4
      const sideW = Math.min(0.06, w * 0.08)
      add(new THREE.BoxGeometry(sideW, h, d), -w / 2 + sideW / 2, h / 2, 0)
      add(new THREE.BoxGeometry(sideW, h, d), w / 2 - sideW / 2, h / 2, 0)
      for (let i = 0; i <= tiers; i++) {
        add(new THREE.BoxGeometry(w, 0.04, d), 0, Math.max(0.02, (h / tiers) * i), 0)
      }
      break
    }
    case 'stairs': {
      const steps = Math.max(3, Math.min(12, Math.round(h / 0.22)))
      const sh = h / steps
      const sd = d / steps
      for (let i = 0; i < steps; i++) {
        add(new THREE.BoxGeometry(w, sh * (i + 1), sd), 0, (sh * (i + 1)) / 2, -d / 2 + sd * (i + 0.5))
      }
      break
    }
    case 'arch': {
      const postW = w * 0.22
      const topH = h * 0.24
      add(new THREE.BoxGeometry(postW, h - topH, d), -w / 2 + postW / 2, (h - topH) / 2, 0)
      add(new THREE.BoxGeometry(postW, h - topH, d), w / 2 - postW / 2, (h - topH) / 2, 0)
      add(new THREE.BoxGeometry(w, topH, d), 0, h - topH / 2, 0)
      break
    }
    case 'window': {
      const frame = makeMaterial('#4b5563', 'metal', wireframe)
      const glass = makeMaterial(obj.color, 'glass', wireframe)
      add(new THREE.BoxGeometry(w, h, Math.max(0.04, d * 0.3)), 0, h / 2, 0, glass)
      add(new THREE.BoxGeometry(w, 0.06, Math.max(0.08, d)), 0, 0.03, 0, frame)
      add(new THREE.BoxGeometry(w, 0.06, Math.max(0.08, d)), 0, h - 0.03, 0, frame)
      break
    }
    case 'door': {
      const frame = makeMaterial('#3f3f46', 'wood', wireframe)
      add(new THREE.BoxGeometry(w, h, d), 0, h / 2, 0)
      add(new THREE.BoxGeometry(w + 0.08, 0.06, d + 0.04), 0, h + 0.03, 0, frame)
      break
    }
    case 'lamp': {
      const stem = makeMaterial('#374151', 'metal', wireframe)
      const glow = makeMaterial(obj.color, 'emissive', wireframe)
      add(new THREE.CylinderGeometry(0.04, 0.14, h * 0.78, 12), 0, (h * 0.78) / 2, 0, stem)
      add(new THREE.ConeGeometry(Math.max(w, d) / 2, h * 0.25, 16), 0, h * 0.87, 0, glow)
      break
    }
    case 'tree': {
      const trunk = makeMaterial('#6b4423', 'wood', wireframe)
      const crown = makeMaterial(obj.color, 'foliage', wireframe)
      add(new THREE.CylinderGeometry(w * 0.1, w * 0.14, h * 0.45, 10), 0, h * 0.225, 0, trunk)
      add(new THREE.SphereGeometry(Math.max(w, d) * 0.48, 14, 10), 0, h * 0.68, 0, crown)
      break
    }
    case 'counter': {
      const topH = Math.min(0.08, h * 0.1)
      add(new THREE.BoxGeometry(w, h - topH, d * 0.92), 0, (h - topH) / 2, 0)
      add(new THREE.BoxGeometry(w + 0.06, topH, d), 0, h - topH / 2, 0)
      break
    }
    default:
      add(new THREE.BoxGeometry(w, h, d), 0, h / 2, 0)
  }

  group.position.set(obj.position[0], obj.position[1], obj.position[2])
  if (obj.rotation) {
    group.rotation.set(
      THREE.MathUtils.degToRad(obj.rotation[0]),
      THREE.MathUtils.degToRad(obj.rotation[1]),
      THREE.MathUtils.degToRad(obj.rotation[2]),
    )
  }
  return group
}

export const Scene3DViewport = forwardRef<Scene3DHandle, Props>(function Scene3DViewport(
  { scene3d, aspect, fov, wireframe, showGrid, interactive = true, onUnavailable },
  ref,
) {
  const [noGl, setNoGl] = useState(false)
  const hostRef = useRef<HTMLDivElement>(null)
  const rendererRef = useRef<THREE.WebGLRenderer | null>(null)
  const sceneRef = useRef<THREE.Scene | null>(null)
  const cameraRef = useRef<THREE.PerspectiveCamera | null>(null)
  const controlsRef = useRef<OrbitControls | null>(null)
  const gridRef = useRef<THREE.GridHelper | null>(null)
  const keysRef = useRef<Set<string>>(new Set())

  useImperativeHandle(ref, () => ({
    setCamera(position, target, nextFov) {
      const cam = cameraRef.current
      const ctrl = controlsRef.current
      if (!cam || !ctrl) return
      cam.position.set(position[0], position[1], position[2])
      ctrl.target.set(target[0], target[1], target[2])
      if (nextFov) {
        cam.fov = nextFov
        cam.updateProjectionMatrix()
      }
      ctrl.update()
    },
    getCamera() {
      const cam = cameraRef.current
      const ctrl = controlsRef.current
      return {
        position: cam ? [Number(cam.position.x.toFixed(2)), Number(cam.position.y.toFixed(2)), Number(cam.position.z.toFixed(2))] : [0, 1.6, 4],
        target: ctrl ? [Number(ctrl.target.x.toFixed(2)), Number(ctrl.target.y.toFixed(2)), Number(ctrl.target.z.toFixed(2))] : [0, 1, 0],
        fov: cam ? Math.round(cam.fov) : 45,
      }
    },
    async capturePng(as) {
      const renderer = rendererRef.current
      const scene = sceneRef.current
      const cam = cameraRef.current
      if (!renderer || !scene || !cam) throw new Error(noGl ? NO_WEBGL_TITLE : '3D viewport ยังไม่พร้อม')
      const [w, h] = ASPECT_DIMS[as] ?? [1280, 720]
      const prevSize = new THREE.Vector2()
      renderer.getSize(prevSize)
      const prevAspect = cam.aspect
      const grid = gridRef.current
      const prevGrid = grid?.visible ?? false
      if (grid) grid.visible = false

      renderer.setSize(w, h, false)
      cam.aspect = w / h
      cam.updateProjectionMatrix()
      renderer.render(scene, cam)

      const blob = await new Promise<Blob>((resolve, reject) => {
        renderer.domElement.toBlob((b) => (b ? resolve(b) : reject(new Error('ไม่สามารถแคปภาพ PNG ได้'))), 'image/png')
      })

      if (grid) grid.visible = prevGrid
      renderer.setSize(prevSize.x, prevSize.y, false)
      cam.aspect = prevAspect
      cam.updateProjectionMatrix()
      return blob
    },
  }))

  // Initialize renderer, camera, controls, and animation loop once
  useEffect(() => {
    const host = hostRef.current
    if (!host) return
    // a browser with WebGL off throws here: show a message in place of the 3D view instead of taking the page down
    let renderer: THREE.WebGLRenderer
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
    } catch {
      setNoGl(true)
      onUnavailable?.()
      return
    }
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2))
    renderer.shadowMap.enabled = true
    renderer.shadowMap.type = THREE.PCFSoftShadowMap
    renderer.domElement.style.width = '100%'
    renderer.domElement.style.height = '100%'
    renderer.domElement.style.display = 'block'
    host.appendChild(renderer.domElement)

    const scene = new THREE.Scene()
    const cam = new THREE.PerspectiveCamera(fov, host.clientWidth / Math.max(1, host.clientHeight), 0.1, 300)
    const firstCam = scene3d.cameras[0]
    if (firstCam) {
      cam.position.set(...firstCam.position)
    } else {
      cam.position.set(0, 1.7, Math.max(3, scene3d.bounds[2] * 0.45))
    }

    const controls = new OrbitControls(cam, renderer.domElement)
    controls.enableDamping = interactive
    controls.dampingFactor = 0.08
    controls.enabled = interactive
    if (firstCam) controls.target.set(...firstCam.target)
    else controls.target.set(0, 1, 0)
    controls.update()

    rendererRef.current = renderer
    sceneRef.current = scene
    cameraRef.current = cam
    controlsRef.current = controls

    const resize = () => {
      const w = host.clientWidth
      const h = Math.max(1, host.clientHeight)
      renderer.setSize(w, h, false)
      cam.aspect = w / h
      cam.updateProjectionMatrix()
    }
    resize()
    const ro = new ResizeObserver(resize)
    ro.observe(host)

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.target instanceof HTMLInputElement || e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLSelectElement) return
      keysRef.current.add(e.key.toLowerCase())
    }
    const onKeyUp = (e: KeyboardEvent) => keysRef.current.delete(e.key.toLowerCase())
    if (interactive) {
      window.addEventListener('keydown', onKeyDown)
      window.addEventListener('keyup', onKeyUp)
    }

    let raf = 0
    const forward = new THREE.Vector3()
    const right = new THREE.Vector3()
    const tick = () => {
      raf = requestAnimationFrame(tick)
      const keys = keysRef.current
      if (keys.size) {
        const speed = 0.07
        cam.getWorldDirection(forward)
        forward.y = 0
        if (forward.lengthSq() > 0) forward.normalize()
        right.crossVectors(forward, cam.up).normalize()
        const move = new THREE.Vector3()
        if (keys.has('w') || keys.has('arrowup')) move.addScaledVector(forward, speed)
        if (keys.has('s') || keys.has('arrowdown')) move.addScaledVector(forward, -speed)
        if (keys.has('d') || keys.has('arrowright')) move.addScaledVector(right, speed)
        if (keys.has('a') || keys.has('arrowleft')) move.addScaledVector(right, -speed)
        if (keys.has('e')) move.y += speed
        if (keys.has('q')) move.y -= speed
        cam.position.add(move)
        controls.target.add(move)
      }
      controls.update()
      renderer.render(scene, cam)
    }
    tick()

    return () => {
      cancelAnimationFrame(raf)
      ro.disconnect()
      window.removeEventListener('keydown', onKeyDown)
      window.removeEventListener('keyup', onKeyUp)
      controls.dispose()
      renderer.dispose()
      renderer.domElement.remove()
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  // Rebuild scene contents when scene3d, wireframe, or showGrid change
  useEffect(() => {
    const scene = sceneRef.current
    if (!scene) return
    while (scene.children.length) scene.children.pop()

    scene.background = new THREE.Color(scene3d.background)
    const [bw, bh, bd] = scene3d.bounds

    // Floor
    const floorSize = scene3d.kind === 'outdoor' ? Math.max(bw, bd, 40) : bw
    const floorDepth = scene3d.kind === 'outdoor' ? Math.max(bw, bd, 40) : bd
    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(floorSize, floorDepth),
      makeMaterial(scene3d.floorColor, scene3d.floorMaterial ?? 'matte', wireframe),
    )
    floor.rotation.x = -Math.PI / 2
    floor.receiveShadow = true
    scene.add(floor)

    // Indoor walls
    if (scene3d.kind === 'indoor' && scene3d.walls?.length) {
      const wallMat = makeMaterial(scene3d.wallColor ?? '#d8d2c7', 'matte', wireframe)
      const t = 0.12
      const addWall = (w: number, h: number, d: number, x: number, y: number, z: number) => {
        const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), wallMat)
        m.position.set(x, y, z)
        m.receiveShadow = true
        scene.add(m)
      }
      if (scene3d.walls.includes('north')) addWall(bw, bh, t, 0, bh / 2, -bd / 2)
      if (scene3d.walls.includes('south')) addWall(bw, bh, t, 0, bh / 2, bd / 2)
      if (scene3d.walls.includes('west')) addWall(t, bh, bd, -bw / 2, bh / 2, 0)
      if (scene3d.walls.includes('east')) addWall(t, bh, bd, bw / 2, bh / 2, 0)
    }

    // Lights
    for (const l of scene3d.lights) {
      if (l.kind === 'ambient') {
        scene.add(new THREE.AmbientLight(l.color, l.intensity))
      } else if (l.kind === 'point') {
        const pl = new THREE.PointLight(l.color, l.intensity, 30)
        if (l.position) pl.position.set(...l.position)
        scene.add(pl)
      } else {
        const dl = new THREE.DirectionalLight(l.color, l.intensity)
        if (l.position) dl.position.set(...l.position)
        dl.castShadow = true
        dl.shadow.mapSize.set(1024, 1024)
        scene.add(dl)
      }
    }

    // Objects
    for (const obj of scene3d.objects) {
      scene.add(buildObjectMesh(obj, wireframe))
    }

    // Grid helper
    const grid = new THREE.GridHelper(Math.max(bw, bd, 10), Math.max(10, Math.round(Math.max(bw, bd))), 0x6b7280, 0x374151)
    grid.position.y = 0.005
    grid.visible = showGrid
    gridRef.current = grid
    scene.add(grid)
  }, [scene3d, wireframe, showGrid])

  useEffect(() => {
    const cam = cameraRef.current
    if (!cam) return
    cam.fov = fov
    cam.updateProjectionMatrix()
  }, [fov])

  const [aw, ah] = ASPECT_DIMS[aspect] ?? [1280, 720]
  return (
    <div className="viz3d-stage">
      <div ref={hostRef} className="viz3d-canvas" />
      {noGl && (
        <div className="viz3d-nogl" role="alert">
          <b>{NO_WEBGL_TITLE}</b>
          <span>
            Chrome: เปิด <code>chrome://settings/system</code> → เปิด “Use graphics acceleration when available” → กด Relaunch
          </span>
          <span className="muted">ส่วนอื่นของหน้านี้ยังใช้ได้ตามปกติ</span>
        </div>
      )}
      <div className="viz3d-frame-overlay" aria-hidden="true">
        <div className="viz3d-frame-guide" style={{ aspectRatio: `${aw} / ${ah}` }}>
          <span>กรอบภาพ {aspect}</span>
        </div>
      </div>
    </div>
  )
})
