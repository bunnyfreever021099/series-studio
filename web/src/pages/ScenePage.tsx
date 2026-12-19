import { useEffect, useState } from 'react'
import { Link, useLocation, useNavigate, useParams } from 'react-router-dom'
import { Button, Heading, IconButton, Label, Spinner, Text } from '@primer/react'
import { ArrowLeftIcon, ChevronLeftIcon, ChevronRightIcon, ScreenFullIcon, WorkflowIcon } from '@primer/octicons-react'
import { useSeries } from './SeriesLayout.tsx'
import { SceneCard, type Pools } from './EpisodePage.tsx'
import { LoadError } from '../components/dialogs.tsx'
import { StoryboardViewer } from '../components/StoryboardViewer.tsx'
import { api, api3, DATA_CHANGED } from '../api.ts'
import { useLoad } from '../hooks.ts'
import { isMvProject } from '../../../shared/fields.ts'
import type { Scene } from '../../../shared/types.ts'

/** One scene on its own page (opened from the episode's grid view). */
export default function ScenePage() {
  const { eid = '', scid = '' } = useParams()
  const { series, episodes } = useSeries()
  const nav = useNavigate()
  const { data: scenes, setData: setScenes, error, reload } = useLoad(() => api.listScenes(eid), [eid])
  const [sbViewerOpen, setSbViewerOpen] = useState(false)
  const [poolsKey, setPoolsKey] = useState(0)
  const { data: pools, error: poolsError } = useLoad<Pools>(
    async () => {
      const [characters, locations, props, audios] = await Promise.all([
        api.listAssets(series.id, 'characters'),
        api.listAssets(series.id, 'locations'),
        api.listAssets(series.id, 'props'),
        api.listAssets(series.id, 'audios'),
      ])
      return { characters, locations, props, audios }
    },
    [series.id, poolsKey],
  )
  useEffect(() => {
    const h = () => {
      void reload()
      setPoolsKey((n) => n + 1)
    }
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [reload])

  const { hash } = useLocation()
  const loaded = !!scenes && !!pools
  useEffect(() => {
    if (!loaded || !hash) return
    const el = document.getElementById(decodeURIComponent(hash.slice(1)))
    if (!el) return
    el.scrollIntoView({ block: 'start' })
    el.classList.add('flash-target')
    const t = setTimeout(() => el.classList.remove('flash-target'), 1600)
    return () => clearTimeout(t)
  }, [loaded, hash, scid])

  const err = error ?? poolsError
  if (err) return <LoadError message={err} onRetry={() => { void reload(); setPoolsKey((n) => n + 1) }} />
  if (!scenes || !pools) return <Spinner />
  const i = scenes.findIndex((x) => x.id === scid)
  if (i < 0) return <LoadError message="ไม่พบซีนนี้ (อาจถูกลบไปแล้ว)" />
  const scene = scenes[i]
  const ep = episodes.find((e) => e.id === eid)
  const prev = scenes[i - 1]
  const next = scenes[i + 1]
  const back = `/series/${series.id}/episodes/${eid}`

  return (
    <div className="page scene-page-wrap">
      <div className="page-head">
        <div className="row-gap">
          <IconButton icon={ArrowLeftIcon} variant="invisible" aria-label={ep ? `กลับไปที่ตอน ${ep.title}` : 'กลับไปที่ตอน'} onClick={() => nav(back)} />
          {ep && <Label variant="accent">EP{String(ep.number).padStart(2, '0')}</Label>}
          <Heading as="h1" variant="medium">
            ซีน {i + 1} · {scene.title || 'ไม่มีชื่อ'}
          </Heading>
          <Text className="muted">· {scene.duration} วินาที</Text>
        </div>
        <nav className="row-gap" aria-label="ซีนอื่นในตอนนี้">
          <Button size="small" leadingVisual={ScreenFullIcon} onClick={() => setSbViewerOpen(true)}>
            Storyboard ทุกซีน
          </Button>
          <Button size="small" variant="invisible" leadingVisual={WorkflowIcon} onClick={() => nav(`${back}/scenes/${scene.id}/canvas`)}>
            มุมมองกระดาน
          </Button>
          <IconButton
            icon={ChevronLeftIcon}
            aria-label={prev ? `ซีนก่อนหน้า: ${prev.title}` : 'ไม่มีซีนก่อนหน้า'}
            disabled={!prev}
            onClick={() => prev && nav(`${back}/scenes/${prev.id}`)}
          />
          <Text size="small" className="muted scene-pager">ซีน {i + 1}/{scenes.length}</Text>
          <IconButton
            icon={ChevronRightIcon}
            aria-label={next ? `ซีนถัดไป: ${next.title}` : 'ไม่มีซีนถัดไป'}
            disabled={!next}
            onClick={() => next && nav(`${back}/scenes/${next.id}`)}
          />
        </nav>
      </div>

      <section className="box scene-page">
        <div className="box-body">
          <SceneCard
            key={scene.id}
            bare
            scene={scene}
            index={i}
            pools={pools}
            isMv={isMvProject(series.data)}
            open
            dragging={false}
            onOpenStoryboardViewer={() => setSbViewerOpen(true)}
            onToggle={() => nav(back)}
            onChange={(ns: Scene) => setScenes(scenes.map((x) => (x.id === ns.id ? ns : x)))}
            onDelete={async () => {
              await api.deleteScene(scene.id)
              nav(back)
            }}
          />
        </div>
      </section>

      {sbViewerOpen && (
        <StoryboardViewer
          scenes={scenes}
          initialSceneId={scene.id}
          episodeBaseUrl={back}
          onSetActiveStoryboard={async (sceneId, path) => {
            await api3.setActive('scene', sceneId, path)
            setScenes(scenes.map((x) => (x.id === sceneId ? { ...x, data: { ...x.data, activeStoryboard: path } } : x)))
          }}
          onClose={() => setSbViewerOpen(false)}
        />
      )}
    </div>
  )
}
