import { Link, useNavigate } from 'react-router-dom'
import { IconButton } from '@primer/react'
import { GearIcon, VideoIcon } from '@primer/octicons-react'

/** start: controls before the brand (menu button on phones). end: controls before the settings gear. */
export default function TopBar({ children, start, end }: { children?: React.ReactNode; start?: React.ReactNode; end?: React.ReactNode }) {
  const nav = useNavigate()
  return (
    <header className="topbar">
      {start}
      <Link to="/" className="brand" aria-label="Series Studio — เรื่องทั้งหมด">
        <VideoIcon size={20} />
        <span className="brand-name">Series Studio</span>
      </Link>
      <div className="topbar-crumbs">{children}</div>
      {end}
      <IconButton icon={GearIcon} variant="invisible" aria-label="ตั้งค่า" onClick={() => nav('/settings')} />
    </header>
  )
}
