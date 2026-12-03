import { useEffect, useState } from 'react'
import { Link, Navigate, useNavigate, useParams } from 'react-router-dom'
import { Button, Heading, Label, Spinner, Text, TextInput } from '@primer/react'
import { PlusIcon, PersonIcon, LocationIcon, PackageIcon, UnmuteIcon, ImageIcon, SearchIcon } from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { NameDialog, LoadError } from '../components/dialogs.tsx'
import { AssetBatchQueue } from '../components/AssetBatchQueue.tsx'
import { api, thumbProps, DATA_CHANGED } from '../api.ts'
import { useLoad } from '../hooks.ts'
import { mainImage, mainAudio, outfitList } from '../../../shared/mainImage.ts'
import { locationScene3D } from '../../../shared/viz3d.ts'
import { ASSET_KINDS, ASSET_META, type AssetKind } from '../../../shared/fields.ts'

export const KIND_ICON = { characters: PersonIcon, locations: LocationIcon, props: PackageIcon, audios: UnmuteIcon } as const

/** One-line summary under each card, picked from the most telling fields. */
function summary(kind: AssetKind, d: Record<string, unknown>): string {
  const keys = kind === 'characters' ? ['role', 'age', 'personality'] : kind === 'audios' ? ['category', 'description'] : ['description']
  return keys.map((k) => d[k]).filter((v) => typeof v === 'string' && v).join(' · ')
}

export default function AssetListPage() {
  const { kind = '' } = useParams()
  const { series, reloadCounts } = useSeries()
  const nav = useNavigate()
  const [creating, setCreating] = useState(false)
  const [query, setQuery] = useState('')
  const valid = (ASSET_KINDS as string[]).includes(kind)
  const { data, reload, error } = useLoad(() => (valid ? api.listAssets(series.id, kind as AssetKind) : Promise.resolve([])), [series.id, kind])
  useEffect(() => {
    setQuery('')
  }, [kind])
  useEffect(() => {
    const h = () => void reload()
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reload])
  if (!valid) return <Navigate to="../details" replace />
  const k = kind as AssetKind
  const meta = ASSET_META[k]
  const Icon = KIND_ICON[k]
  const q = query.trim().toLowerCase()
  const missingMain = data ? (k === 'audios' ? data.filter((a) => !mainAudio(a)).length : data.filter((a) => !mainImage(a)).length) : 0
  const filtered = data
    ? data.filter((a) => !q || a.name.toLowerCase().includes(q) || summary(k, a.data).toLowerCase().includes(q))
    : []

  return (
    <div className="page scene-page-wrap">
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
        <>
          {k !== 'audios' && <AssetBatchQueue seriesId={series.id} assetKind={k} onChanged={() => void reload()} />}
          <div className="asset-toolbar">
            <Text size="small" className="muted">
              {data.length} {meta.single}
              {missingMain > 0 ? (k === 'audios' ? ` · ยังไม่มีไฟล์เสียง ${missingMain}` : ` · ขาดภาพหลัก ${missingMain}`) : ''}
            </Text>
            {data.length > 4 && (
              <TextInput
                className="asset-search"
                size="small"
                leadingVisual={SearchIcon}
                value={query}
                placeholder={`ค้นหา${meta.single}…`}
                aria-label={`ค้นหา${meta.single}`}
                onChange={(e) => setQuery(e.target.value)}
              />
            )}
          </div>

          {filtered.length === 0 ? (
            <Text as="p" size="small" className="muted">ไม่พบ{meta.single}ที่ตรงกับ "{query.trim()}"</Text>
          ) : (
            <div className="asset-grid">
              {filtered.map((a) => {
                if (k === 'audios') {
                  const ma = mainAudio(a)
                  return (
                    <Link key={a.id} to={a.id} className="asset-card">
                      <div className={`asset-thumb ${k}`}>
                        <UnmuteIcon size={24} />
                        {!ma && <span className="asset-thumb-badge">ยังไม่มีไฟล์</span>}
                      </div>
                      <div className="asset-card-body">
                        <div className="asset-name">{a.name}</div>
                        <div className="asset-sub">{summary(k, a.data) || <span className="muted">ยังไม่มีรายละเอียด</span>}</div>
                        {ma && (
                          <div className="asset-card-badges">
                            <Label size="small" variant="success">{ma.duration != null ? `${ma.duration}s` : 'มีไฟล์เสียง'}</Label>
                          </div>
                        )}
                      </div>
                    </Link>
                  )
                }
                const main = mainImage(a)
                const extraOutfits = k === 'characters' ? outfitList(a).length : 0
                const landmarksCount = k === 'locations' && Array.isArray(a.data.landmarks)
                  ? a.data.landmarks.filter((x) => typeof x === 'string' && x.trim()).length
                  : 0
                const has3d = k === 'locations' && !!locationScene3D(a)
                const hasBadges = extraOutfits > 0 || landmarksCount > 0 || has3d
                return (
                  <Link key={a.id} to={a.id} className="asset-card">
                    <div className={`asset-thumb ${k}`}>
                      {main ? <img {...thumbProps(main.path, 320)} alt="" /> : <ImageIcon size={24} />}
                      {!main && <span className="asset-thumb-badge">ขาดภาพหลัก</span>}
                    </div>
                    <div className="asset-card-body">
                      <div className="asset-name">{a.name}</div>
                      <div className="asset-sub">{summary(k, a.data) || <span className="muted">ยังไม่มีรายละเอียด</span>}</div>
                      {hasBadges && (
                        <div className="asset-card-badges">
                          {extraOutfits > 0 && <Label size="small">+{extraOutfits} ชุด</Label>}
                          {landmarksCount > 0 && <Label size="small">{landmarksCount} จุด</Label>}
                          {has3d && <Label size="small" variant="accent">3D</Label>}
                        </div>
                      )}
                    </div>
                  </Link>
                )
              })}
            </div>
          )}
        </>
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
