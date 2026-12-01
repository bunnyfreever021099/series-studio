import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, Outlet, useLocation, useNavigate, useOutletContext, useParams } from 'react-router-dom'
import { CounterLabel, Flash, IconButton, NavList, Spinner, Text } from '@primer/react'
import {
  BookIcon, PersonIcon, LocationIcon, PackageIcon, PlusIcon, SparklesFillIcon,
  SidebarExpandIcon, SidebarCollapseIcon, VideoIcon, ThreeBarsIcon, XIcon, ScreenFullIcon, ScreenNormalIcon,
} from '@primer/octicons-react'
import Resizer from '../components/Resizer.tsx'
import TopBar from '../components/TopBar.tsx'
import { NameDialog, LoadError } from '../components/dialogs.tsx'
import { api, api5, DATA_CHANGED } from '../api.ts'
import { useMedia } from '../hooks.ts'
import ChatPanel from '../components/ChatPanel.tsx'
import { outfitList } from '../../../shared/mainImage.ts'
import type { Episode, Series } from '../../../shared/types.ts'
import type { AssetKind } from '../../../shared/fields.ts'

export interface SeriesCtx {
  series: Series
  setSeries: (s: Series) => void
  episodes: Episode[]
  reloadEpisodes: () => Promise<void>
  counts: Record<AssetKind, number>
  reloadCounts: () => Promise<void>
}
export const useSeries = () => useOutletContext<SeriesCtx>()

const SIDE_DEFAULT = 260
const CHAT_DEFAULT = 340
const CONTENT_MIN = 360
function readNum(key: string, fallback: number) {
  try {
    const v = Number(localStorage.getItem(key))
    return localStorage.getItem(key) !== null && Number.isFinite(v) ? v : fallback
  } catch {
    return fallback
  }
}
function writeNum(key: string, v: number) {
  try { localStorage.setItem(key, String(v)) } catch { /* storage blocked: keep in memory only */ }
}

export default function SeriesLayout() {
  const { sid = '' } = useParams()
  const nav = useNavigate()
  const { pathname } = useLocation()
  const [series, setSeries] = useState<Series | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [episodes, setEpisodes] = useState<Episode[]>([])
  const [counts, setCounts] = useState<Record<AssetKind, number>>({ characters: 0, locations: 0, props: 0 })
  const [newEp, setNewEp] = useState(false)
  // phone (<768): menu = drawer, chat = full sheet. compact (<1200): chat floats over the page instead of taking a column.
  const phone = useMedia('(max-width: 767px)')
  const compact = useMedia('(max-width: 1199px)')
  // the AI chat is optional: closed until the user opens it; on wide screens the last choice is remembered
  const [chatOpen, setChatOpen] = useState(() => readNum('ss.chatOpen', 0) === 1 && !window.matchMedia('(max-width: 1199px)').matches)
  const [navOpen, setNavOpen] = useState(false)
  const menuBtn = useRef<HTMLButtonElement>(null)
  const chatBtn = useRef<HTMLButtonElement>(null)
  const drawer = useRef<HTMLElement>(null)
  const [names, setNames] = useState<Record<string, string>>({})
  // panel widths + sidebar visibility are remembered per browser (only a convenience: defaults when storage is unavailable)
  const [sideW, setSideW] = useState(() => readNum('ss.sideW', SIDE_DEFAULT))
  const [chatW, setChatW] = useState(() => readNum('ss.chatW', CHAT_DEFAULT))
  const [sideOpen, setSideOpen] = useState(() => readNum('ss.sideOpen', 1) === 1)
  const [chatFull, setChatFull] = useState(false)
  // cards waiting for approval (built-in assistant or outside agents through MCP) — shown on the ✨ button
  const [pending, setPending] = useState(0)
  useEffect(() => {
    // pending cards + permission requests from an outside agent
    const count = () =>
      Promise.all([api5.proposals(sid), api5.permissions(sid)])
        .then(([l, asks]) => setPending(l.filter((p) => p.status === 'pending').length + asks.length))
        .catch(() => undefined)
    void count()
    const stop = api5.listen(sid, () => void count())
    window.addEventListener(DATA_CHANGED, count)
    return () => { stop(); window.removeEventListener(DATA_CHANGED, count) }
  }, [sid])
  const shell = useRef<HTMLDivElement>(null)
  const sideBtn = useRef<HTMLButtonElement>(null)
  useEffect(() => writeNum('ss.sideW', sideW), [sideW])
  useEffect(() => writeNum('ss.chatW', chatW), [chatW])
  useEffect(() => writeNum('ss.sideOpen', sideOpen ? 1 : 0), [sideOpen])
  // leave at least CONTENT_MIN for the page between the two panels
  const room = (other: number) => (shell.current?.clientWidth ?? window.innerWidth) - other - CONTENT_MIN

  const reloadEpisodes = useCallback(async () => setEpisodes(await api.listEpisodes(sid)), [sid])
  const reloadCounts = useCallback(async () => {
    const [c, l, p] = await Promise.all([api.listAssets(sid, 'characters'), api.listAssets(sid, 'locations'), api.listAssets(sid, 'props')])
    setCounts({ characters: c.length, locations: l.length, props: p.length })
    setNames(Object.fromEntries([
      ...[...c, ...l, ...p].map((a) => [a.id, a.name]),
      // outfit ids → names, for proposal cards that change a scene's outfits
      ...c.flatMap((a) => outfitList(a).map((o) => [o.id, o.name])),
    ]))
  }, [sid])

  useEffect(() => {
    setSeries(null)
    api.getSeries(sid).then(setSeries).catch((e: Error) => setError(e.message))
    void reloadEpisodes()
    void reloadCounts()
  }, [sid, reloadEpisodes, reloadCounts])

  useEffect(() => {
    const h = () => {
      void reloadEpisodes()
      void reloadCounts()
      api.getSeries(sid).then(setSeries).catch(() => undefined)
    }
    window.addEventListener(DATA_CHANGED, h)
    return () => window.removeEventListener(DATA_CHANGED, h)
  }, [sid, reloadEpisodes, reloadCounts])

  // Real hrefs (open in new tab / copy link work); plain left-clicks stay in-app.
  const go = (path: string) => ({
    href: `/series/${sid}/${path}`,
    onClick: (e: React.MouseEvent) => {
      if (e.button !== 0 || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return
      e.preventDefault()
      nav(path)
    },
  })

  useEffect(() => { if (compact) setChatOpen(false) }, [compact])
  useEffect(() => { if (!compact) writeNum('ss.chatOpen', chatOpen ? 1 : 0) }, [chatOpen, compact])
  useEffect(() => { if (!phone) setNavOpen(false) }, [phone])
  useEffect(() => { setNavOpen(false); setChatFull(false) }, [pathname])
  useEffect(() => {
    if (navOpen) drawer.current?.querySelector<HTMLElement>('a, button')?.focus()
  }, [navOpen])
  const closeNav = () => { setNavOpen(false); menuBtn.current?.focus() }
  const closeChat = () => { setChatOpen(false); setChatFull(false); chatBtn.current?.focus() }
  const floatingChat = compact && chatOpen
  useEffect(() => {
    if (!navOpen && !floatingChat && !chatFull) return
    const h = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return
      if (navOpen) closeNav()
      else if (chatFull && !phone) setChatFull(false)
      else closeChat()
    }
    window.addEventListener('keydown', h)
    return () => window.removeEventListener('keydown', h)
  })

  const is = (p: string) => pathname.startsWith(`/series/${sid}/${p}`)

  if (error)
    return (
      <div className="app-shell">
        <TopBar />
        <main className="home">
          <LoadError
            message={error}
            onRetry={() => {
              setError(null)
              api.getSeries(sid).then(setSeries).catch((e: Error) => setError(e.message))
            }}
          />
        </main>
      </div>
    )

  return (
    <div className="app-shell">
      <TopBar
        start={phone ? (
          <IconButton ref={menuBtn} icon={ThreeBarsIcon} variant="invisible" unsafeDisableTooltip aria-label="เมนูของเรื่อง" aria-expanded={navOpen} aria-controls="series-nav" onClick={() => setNavOpen(true)} />
        ) : (
          <IconButton
            ref={sideBtn}
            className="topbar-toggle"
            icon={sideOpen ? SidebarCollapseIcon : SidebarExpandIcon}
            variant="invisible"
            unsafeDisableTooltip
            title={sideOpen ? 'ซ่อนเมนูของเรื่อง' : 'เปิดเมนูของเรื่อง'}
            aria-label="เมนูของเรื่อง"
            aria-expanded={sideOpen}
            aria-controls="series-nav"
            onClick={() => setSideOpen(!sideOpen)}
          />
        )}
        end={
          <span className="toggle-wrap">
          <IconButton
            ref={chatBtn}
            className="topbar-toggle"
            icon={SparklesFillIcon}
            variant="invisible"
            unsafeDisableTooltip
            title={chatOpen ? 'ซ่อน AI ผู้ช่วย' : 'เปิด AI ผู้ช่วย'}
            aria-label="AI ผู้ช่วย"
            aria-expanded={chatOpen}
            aria-controls="series-chat"
            onClick={() => (chatOpen ? closeChat() : setChatOpen(true))}
          />
          {pending > 0 && <span className="toggle-badge" aria-label={`${pending} การ์ดรออนุมัติ`}>{pending}</span>}
          </span>
        }
      >
        <Link to="/" className="crumb-link">เรื่องทั้งหมด</Link>
        <span className="crumb-sep">/</span>
        <Text weight="semibold" className="crumb-title" title={series?.title}>{series?.title ?? '…'}</Text>
      </TopBar>

      <div
        ref={shell}
        className={`series-shell${chatOpen ? ' chat-open' : ' chat-closed'}${navOpen ? ' nav-open' : ''}${chatFull && chatOpen ? ' chat-full' : ''}`}
        style={{
          '--side-w': `${sideW}px`,
          '--chat-w': `${chatW}px`,
          '--full-left': !phone && sideOpen ? `${sideW}px` : '0px',
          gridTemplateColumns: [
            !phone && sideOpen ? 'var(--side-w)' : '',
            'minmax(0, 1fr)',
            !compact && chatOpen && !chatFull ? 'var(--chat-w)' : '',
          ].join(' '),
        } as React.CSSProperties}
      >
        {!phone && sideOpen && (
          <Resizer label="ความกว้างเมนูของเรื่อง" edge="end" value={sideW} min={180} max={Math.min(480, room(!compact && chatOpen ? chatW : 0))} reset={SIDE_DEFAULT} onChange={setSideW} style={{ left: 'calc(var(--side-w) - 3px)' }} />
        )}
        {!compact && chatOpen && !chatFull && (
          <Resizer label="ความกว้างแชต" edge="start" value={chatW} min={280} max={Math.min(900, room(sideOpen ? sideW : 0))} reset={CHAT_DEFAULT} onChange={setChatW} style={{ right: 'calc(var(--chat-w) - 3px)' }} />
        )}
        {phone && navOpen && <button type="button" className="scrim" aria-label="ปิดเมนู" tabIndex={-1} onClick={closeNav} />}
        {compact && !phone && chatOpen && <button type="button" className="scrim chat-scrim" aria-label="ปิดแชต" tabIndex={-1} onClick={closeChat} />}
        <aside id="series-nav" ref={drawer} className="sidebar" aria-label="เมนูของเรื่อง" inert={phone && !navOpen} hidden={!phone && !sideOpen}>
          {phone && (
            <div className="drawer-head">
              <Text weight="semibold" className="crumb-title">{series?.title ?? '…'}</Text>
              <IconButton size="small" variant="invisible" icon={XIcon} aria-label="ปิดเมนู" onClick={closeNav} />
            </div>
          )}
          <NavList aria-label="เมนูเรื่อง">
            <NavList.Item {...go('details')} aria-current={is('details') ? 'page' : undefined}>
              <NavList.LeadingVisual><BookIcon /></NavList.LeadingVisual>
              รายละเอียดเรื่อง
            </NavList.Item>
            {([
              ['characters', 'ตัวละคร', PersonIcon],
              ['locations', 'สถานที่', LocationIcon],
              ['props', 'พร็อพ', PackageIcon],
            ] as const).map(([k, label, Icon]) => (
              <NavList.Item key={k} {...go(k)} aria-current={is(k) ? 'page' : undefined}>
                <NavList.LeadingVisual><Icon /></NavList.LeadingVisual>
                {label}
                <NavList.TrailingVisual><CounterLabel>{counts[k]}</CounterLabel></NavList.TrailingVisual>
              </NavList.Item>
            ))}
            <NavList.Group title="ตอน">
              {episodes.map((e) => (
                <NavList.Item
                  key={e.id}
                  {...go(`episodes/${e.id}`)}
                  aria-current={is(`episodes/${e.id}`) ? 'page' : undefined}
                >
                  <NavList.LeadingVisual><VideoIcon /></NavList.LeadingVisual>
                  <span className="ep-num">EP{String(e.number).padStart(2, '0')}</span> {e.title}
                </NavList.Item>
              ))}
              <NavList.Item as="button" onClick={() => setNewEp(true)}>
                <NavList.LeadingVisual><PlusIcon /></NavList.LeadingVisual>
                <span className="muted">เพิ่มตอน</span>
              </NavList.Item>
            </NavList.Group>
          </NavList>
        </aside>

        <main className="content">
          {series ? (
            <Outlet context={{ series, setSeries, episodes, reloadEpisodes, counts, reloadCounts } satisfies SeriesCtx} />
          ) : (
            <Spinner />
          )}
        </main>

        <aside id="series-chat" className="chat-panel" aria-label="AI ผู้ช่วย" hidden={!chatOpen}>
          <div className="chat-head">
            <Text weight="semibold">
              <SparklesFillIcon /> AI ผู้ช่วย
            </Text>
            <span className="spacer" />
            {!phone && (
              <IconButton
                size="small"
                variant="invisible"
                icon={chatFull ? ScreenNormalIcon : ScreenFullIcon}
                aria-label={chatFull ? 'ออกจากเต็มจอ' : 'แชตเต็มจอ'}
                aria-pressed={chatFull}
                unsafeDisableTooltip
                title={chatFull ? 'ออกจากเต็มจอ (Esc)' : 'แชตเต็มจอ'}
                onClick={() => setChatFull(!chatFull)}
              />
            )}
            <IconButton
              size="small"
              variant="invisible"
              icon={phone ? XIcon : SidebarExpandIcon}
              aria-label="ซ่อนแชต"
              unsafeDisableTooltip
              title="ซ่อนแชต"
              onClick={closeChat}
            />
          </div>
          {chatOpen && <ChatPanel seriesId={sid} names={{ ...names, ...Object.fromEntries(episodes.map((e) => [e.id, `EP${String(e.number).padStart(2, '0')} ${e.title}`])) }} />}
        </aside>
      </div>

      {newEp && (
        <NameDialog
          title="เพิ่มตอน"
          label={`ชื่อตอน (EP${String(episodes.length + 1).padStart(2, '0')})`}
          onClose={() => setNewEp(false)}
          onSubmit={async (title) => {
            const e = await api.createEpisode(sid, title)
            await reloadEpisodes()
            nav(`episodes/${e.id}`)
          }}
        />
      )}
    </div>
  )
}
