import { useState } from 'react'
import { Link, useNavigate } from 'react-router-dom'
import { Button, Heading, Label, Spinner, Text, Flash } from '@primer/react'
import { ImportButton } from '../components/Backup.tsx'
import { PlusIcon, PersonIcon, LocationIcon, PackageIcon, UnmuteIcon, VideoIcon } from '@primer/octicons-react'
import TopBar from '../components/TopBar.tsx'
import { NameDialog, LoadError } from '../components/dialogs.tsx'
import { api, thumbProps } from '../api.ts'
import { useLoad } from '../hooks.ts'

export default function Home() {
  const nav = useNavigate()
  const { data, error, reload } = useLoad(() => api.listSeries(), [])
  const [creating, setCreating] = useState(false)

  return (
    <div className="app-shell">
      <TopBar />
      <main className="home">
        <div className="home-head">
          <Heading as="h1" variant="medium">
            เรื่องทั้งหมด
          </Heading>
          <div className="row-gap wrap">
            <ImportButton />
            <Button variant="primary" leadingVisual={PlusIcon} onClick={() => setCreating(true)}>
              เรื่องใหม่
            </Button>
          </div>
        </div>

        {error && <LoadError message={error} onRetry={() => void reload()} />}
        {!data && !error && <Spinner />}
        {data && data.length === 0 && (
          <div className="blank">
            <VideoIcon size={32} />
            <Heading as="h2" variant="small">
              ยังไม่มีเรื่อง
            </Heading>
            <Text className="muted">เริ่มจากตั้งชื่อเรื่อง แล้วค่อยใส่รายละเอียด ตัวละคร สถานที่ และตอน</Text>
            <Button variant="primary" leadingVisual={PlusIcon} onClick={() => setCreating(true)}>
              สร้างเรื่องแรก
            </Button>
          </div>
        )}

        {data && data.length > 0 && (
          <div className="series-grid">
            {data.map((s) => {
              const genres = (s.data.genres as string[] | undefined) ?? []
              return (
                <Link key={s.id} to={`/series/${s.id}/details`} className="series-card">
                  <div className="series-cover">
                    {s.cover ? <img {...thumbProps(s.cover, 640)} alt="" /> : <span>{s.title.slice(0, 1)}</span>}
                  </div>
                  <div className="series-card-body">
                    <div className="series-title">{s.title}</div>
                    {typeof s.data.logline === 'string' && s.data.logline && <div className="series-logline">{s.data.logline}</div>}
                    {genres.length > 0 && (
                      <div className="label-row">
                        {genres.slice(0, 4).map((g) => (
                          <Label key={g} variant="accent">
                            {g}
                          </Label>
                        ))}
                      </div>
                    )}
                    <div className="series-stats">
                      <span title="ตัวละคร"><PersonIcon size={14} /> {s.counts.characters}</span>
                      <span title="สถานที่"><LocationIcon size={14} /> {s.counts.locations}</span>
                      <span title="พร็อพ"><PackageIcon size={14} /> {s.counts.props}</span>
                      {s.counts.audios > 0 && <span title="เสียง"><UnmuteIcon size={14} /> {s.counts.audios}</span>}
                      <span title="ตอน"><VideoIcon size={14} /> {s.counts.episodes} ตอน</span>
                    </div>
                  </div>
                </Link>
              )
            })}
          </div>
        )}
      </main>

      {creating && (
        <NameDialog
          title="สร้างเรื่องใหม่"
          label="ชื่อเรื่อง"
          onClose={() => setCreating(false)}
          onSubmit={async (title) => {
            const s = await api.createSeries(title)
            nav(`/series/${s.id}/details`)
          }}
        />
      )}
    </div>
  )
}
