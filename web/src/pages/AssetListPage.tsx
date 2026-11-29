import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Button, Heading, Spinner, Text } from '@primer/react'
import { PlusIcon, PersonIcon, LocationIcon, PackageIcon, ImageIcon } from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { NameDialog, LoadError } from '../components/dialogs.tsx'
import { api, thumbProps, DATA_CHANGED } from '../api.ts'
import { useLoad } from '../hooks.ts'
import { mainImage } from '../../../shared/mainImage.ts'
import { ASSET_KINDS, ASSET_META, type AssetKind } from '../../../shared/fields.ts'

export const KIND_ICON = { characters: PersonIcon, locations: LocationIcon, props: PackageIcon } as const

/** One-line summary under each card, picked from the most telling fields. */
function summary(kind: AssetKind, d: Record<string, unknown>): string {
  const keys = kind === 'characters' ? ['role', 'age', 'personality'] : ['description']
  return keys.map((k) => d[k]).filter((v) => typeof v === 'string' && v).join(' · ')
}

export default function AssetListPage() {
  const { kind = '' } = useParams()
  const { series, reloadCounts } = useSeries()
  const nav = useNavigate()
  const [creating, setCreating] = useState(false)
  const valid = (ASSET_KINDS as string[]).includes(kind)
  const { data, reload, error } = useLoad(() => (valid ? api.listAssets(series.id, kind as AssetKind) : Promise.resolve([])), [series.id, kind])
  useEffect(() => {
    const h = () => void reload()
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reload])
  if (!valid) return <Navigate to="../details" replace />
  const k = kind as AssetKind
  const meta = ASSET_META[k]
  const Icon = KIND_ICON[k]

  return (
    <div className="page">
      <div className="page-head">
        <Heading as="h1" variant="medium">
          {meta.label}
        </Heading>
        <Button variant="primary" leadingVisual={PlusIcon} onClick={() => setCreating(true)}>
          เพิ่ม{meta.single}
        </Button>
      </div>

      {error && <LoadError message={error} onRetry={() => void reload()} />}
      {!data && !error && <Spinner />}
      {data && data.length === 0 && (
        <div className="blank">
          <Icon size={32} />
          <Text className="muted">ยังไม่มี{meta.single}ในเรื่องนี้</Text>
          <Button leadingVisual={PlusIcon} onClick={() => setCreating(true)}>
            เพิ่ม{meta.single}แรก
          </Button>
        </div>
      )}
      {data && data.length > 0 && (
        <div className="asset-grid">
          {data.map((a) => (
            <Link key={a.id} to={a.id} className="asset-card">
              <div className={`asset-thumb ${k}`}>
                {mainImage(a) ? <img {...thumbProps(mainImage(a)!.path, 320)} alt="" /> : <ImageIcon size={24} />}
              </div>
              <div className="asset-card-body">
                <div className="asset-name">{a.name}</div>
                <div className="asset-sub">{summary(k, a.data) || <span className="muted">ยังไม่มีรายละเอียด</span>}</div>
              </div>
            </Link>
          ))}
        </div>
      )}

      {creating && (
        <NameDialog
          title={`เพิ่ม${meta.single}`}
          label={`ชื่อ${meta.single}`}
          onClose={() => setCreating(false)}
          onSubmit={async (name) => {
            const a = await api.createAsset(series.id, k, name)
            await reloadCounts()
            nav(a.id)
          }}
        />
      )}
    </div>
  )
}
