import { Link, useLocation, useNavigate } from 'react-router-dom'
import { IconButton } from '@primer/react'
import { GearIcon, VideoIcon } from '@primer/octicons-react'

/** start: controls before the brand (menu button on phones). end: controls before the settings gear. */
export default function TopBar({ children, start, end }: { children?: React.ReactNode; start?: React.ReactNode; end?: React.ReactNode }) {
  const nav = useNavigate()
  const { pathname } = useLocation()
  const onSettings = pathname === '/settings'
  return (
    <header className="topbar">
      {start}
      <Link to="/" className="brand" aria-label="Series Studio — เรื่องทั้งหมด">
        <VideoIcon size={20} />
        <span className="brand-name">Series Studio</span>
      </Link>
      <div className="topbar-crumbs">{children}</div>
      {end}
      <IconButton
        className="topbar-gear"
        icon={GearIcon}
        variant="invisible"
        aria-current={onSettings ? 'page' : undefined}
        title={onSettings ? 'กลับจากหน้าตั้งค่า' : 'ตั้งค่า'}
        aria-label={onSettings ? 'กลับจากหน้าตั้งค่า' : 'ตั้งค่า'}
        onClick={() => (onSettings ? (window.history.length > 1 ? nav(-1) : nav('/')) : nav('/settings'))}
      />
    </header>
  )
}
