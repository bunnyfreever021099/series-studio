import { useMemo, type SVGProps, type Ref } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { viz3dAlbum, type LocationScene3D, type Scene3DObject, type Vec3 } from '../../../shared/viz3d.ts'
import { landmarkViews } from '../../../shared/mainImage.ts'
import type { Asset } from '../../../shared/types.ts'

// The location's top-down plan (north up), drawn from its 3D scene. Used to place a spot's camera,
// to show the whole place with every spot camera, and (when the user ticks it) exported as a PNG and attached
// to an image generation. All colours are inline attributes so the exported picture looks the same as on screen.

const ROUND_SHAPES = new Set(['sphere', 'cylinder', 'tree', 'column', 'lamp', 'plant', 'bush'])
const DEG = Math.PI / 180

/** A camera on the plan. heading: 0 = looking north (up), 90 = east. fov: vertical, of a 16:9 picture. */
export interface PlanCam { x: number; z: number; heading: number; fov: number; label?: string; spot?: string }

export const headingTo = (x: number, z: number, tx: number, tz: number) => ((Math.atan2(tx - x, -(tz - z)) / DEG) + 360) % 360

export function camFromThree(c: { position: Vec3; target: Vec3; fov?: number }): Omit<PlanCam, 'label' | 'spot'> {
  return { x: c.position[0], z: c.position[2], heading: headingTo(c.position[0], c.position[2], c.target[0], c.target[2]), fov: c.fov ?? 50 }
}

/** The camera of every spot that has one (its linked 3D shot). */
export function spotCams(asset: Asset): PlanCam[] {
  const album = viz3dAlbum(asset)
  const names = ((asset.data.landmarks as string[] | undefined) ?? []).filter((n) => n.trim())
  const views = landmarkViews(asset)
  return names.flatMap((n) => {
    const shot = views[n]?.viz3dRef ? album.find((s) => s.path === views[n].viz3dRef) : undefined
    return shot ? [{ ...camFromThree(shot.camera), label: n, spot: n }] : []
  })
}

const C = {
  floor: '#3b4a3a',
  edge: 'rgba(255,255,255,0.35)',
  mine: '#ffd33d',
  label: '#ffffff',
  halo: 'rgba(0,0,0,0.75)',
  cam: '#ff5050',
  cone: 'rgba(255,80,80,0.22)',
}

export function PlanSvg({
  scene3d, spot, cams, svgRef, onCamClick, ...rest
}: {
  scene3d: LocationScene3D
  /** highlight this spot's objects */
  spot?: string
  cams: PlanCam[]
  svgRef?: Ref<SVGSVGElement>
  /** makes each camera clickable */
  onCamClick?: (c: PlanCam) => void
} & Omit<SVGProps<SVGSVGElement>, 'ref'>) {
  const [bw, , bd] = scene3d.bounds
  const pad = 0.6
  const minX = -bw / 2 - pad, minZ = -bd / 2 - pad, W = bw + pad * 2, D = bd + pad * 2
  const fs = Math.max(0.35, Math.min(bw, bd) / 22) // label size grows with the place so it stays readable

  // larger footprints first so small things stay visible on top; one label per spot
  const shapes = useMemo(() => [...scene3d.objects].sort((a, b) => b.size[0] * b.size[2] - a.size[0] * a.size[2]), [scene3d.objects])
  const labels = useMemo(() => {
    const seen = new Map<string, Scene3DObject>()
    for (const o of shapes) if (o.landmark && !seen.has(o.landmark)) seen.set(o.landmark, o)
    return [...seen.entries()]
  }, [shapes])
  const L = Math.hypot(bw, bd)
  const clipId = useMemo(() => `plan-clip-${Math.random().toString(36).slice(2, 8)}`, [])

  return (
    <svg ref={svgRef} viewBox={`${minX} ${minZ} ${W} ${D}`} xmlns="http://www.w3.org/2000/svg" fontFamily="sans-serif" {...rest}>
      <defs>
        <clipPath id={clipId}><rect x={-bw / 2} y={-bd / 2} width={bw} height={bd} /></clipPath>
      </defs>
      <rect x={-bw / 2} y={-bd / 2} width={bw} height={bd} fill={C.floor} />
      {shapes.map((o) => {
        const [x, , z] = o.position
        const [w, , d] = o.size
        const ry = o.rotation?.[1] ?? 0
        const mine = !!spot && o.landmark === spot
        const look = { fill: o.color, stroke: mine ? C.mine : C.edge, strokeWidth: mine ? 0.09 : 0.03, opacity: mine ? 1 : 0.9, transform: `rotate(${-ry} ${x} ${z})` }
        return ROUND_SHAPES.has(o.shape) ? (
          <ellipse key={o.id} cx={x} cy={z} rx={Math.max(w, 0.15) / 2} ry={Math.max(d, 0.15) / 2} {...look} />
        ) : (
          <rect key={o.id} x={x - Math.max(w, 0.08) / 2} y={z - Math.max(d, 0.08) / 2} width={Math.max(w, 0.08)} height={Math.max(d, 0.08)} {...look} />
        )
      })}
      <g clipPath={`url(#${clipId})`}>
        {cams.map((c, i) => {
          // the cone uses the horizontal angle of a 16:9 picture
          const hfov = 2 * Math.atan(Math.tan((c.fov * DEG) / 2) * (16 / 9))
          const ray = (a: number) => `${c.x + Math.sin(a) * L},${c.z - Math.cos(a) * L}`
          return <polygon key={i} points={`${c.x},${c.z} ${ray(c.heading * DEG - hfov / 2)} ${ray(c.heading * DEG + hfov / 2)}`} fill={C.cone} stroke={C.cam} strokeWidth={0.05} />
        })}
      </g>
      {labels.map(([name, o]) => (
        <text
          key={name}
          x={o.position[0]}
          y={o.position[2]}
          fontSize={fs}
          fontWeight={name === spot ? 700 : 400}
          fill={name === spot ? C.mine : C.label}
          stroke={C.halo}
          strokeWidth={fs * 0.24}
          paintOrder="stroke"
          textAnchor="middle"
          dominantBaseline="middle"
          pointerEvents="none"
        >
          {name}
        </text>
      ))}
      {cams.map((c, i) => {
        const hx = c.x + Math.sin(c.heading * DEG) * 1.1
        const hz = c.z - Math.cos(c.heading * DEG) * 1.1
        return (
          <g
            key={i}
            className={onCamClick ? 'plan-cam-hit' : undefined}
            onClick={onCamClick ? () => onCamClick(c) : undefined}
            role={onCamClick ? 'button' : undefined}
            aria-label={onCamClick && c.label ? `เปลี่ยนมุมกล้องของ ${c.label}` : undefined}
          >
            <line x1={c.x} y1={c.z} x2={hx} y2={hz} stroke={C.cam} strokeWidth={0.14} strokeLinecap="round" />
            <circle cx={c.x} cy={c.z} r={0.32} fill={C.cam} stroke="#fff" strokeWidth={0.07} />
            {c.label && (
              <text x={c.x} y={c.z + 0.75} fontSize={fs * 0.85} fill={C.cam} stroke={C.halo} strokeWidth={fs * 0.2} paintOrder="stroke" textAnchor="middle" dominantBaseline="middle">
                {c.label}
              </text>
            )}
          </g>
        )
      })}
      <text x={minX + pad * 0.5} y={minZ + pad * 0.55} fontSize={Math.max(0.35, pad * 0.6)} fontWeight={700} fill="#fff" dominantBaseline="middle">N ↑</text>
    </svg>
  )
}

/** Draw the plan into a PNG file (for attaching to an image generation). */
export async function planPng(props: { scene3d: LocationScene3D; spot?: string; cams: PlanCam[] }): Promise<Blob> {
  const [bw, , bd] = props.scene3d.bounds
  const width = 1600
  const height = Math.round((width * (bd + 1.2)) / (bw + 1.2))
  const markup = renderToStaticMarkup(<PlanSvg {...props} width={width} height={height} />)
  const url = URL.createObjectURL(new Blob([markup], { type: 'image/svg+xml' }))
  try {
    const img = new Image()
    await new Promise<void>((ok, bad) => {
      img.onload = () => ok()
      img.onerror = () => bad(new Error('วาดผังเป็นภาพไม่สำเร็จ'))
      img.src = url
    })
    const canvas = document.createElement('canvas')
    canvas.width = width
    canvas.height = height
    const ctx = canvas.getContext('2d')!
    ctx.fillStyle = '#1f2a1f'
    ctx.fillRect(0, 0, width, height)
    ctx.drawImage(img, 0, 0, width, height)
    return await new Promise<Blob>((ok, bad) => canvas.toBlob((b) => (b ? ok(b) : bad(new Error('วาดผังเป็นภาพไม่สำเร็จ'))), 'image/png'))
  } finally {
    URL.revokeObjectURL(url)
  }
}
