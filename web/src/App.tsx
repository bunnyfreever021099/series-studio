import { lazy, Suspense } from 'react'
import { Navigate, Route, Routes } from 'react-router-dom'
import { Spinner } from '@primer/react'
import Home from './pages/Home.tsx'
import SeriesLayout from './pages/SeriesLayout.tsx'
import { NotificationsHost } from './components/Notifications.tsx'

// Pages load on first visit; the shell (home, series layout, chat) stays in the main bundle.
const DetailsPage = lazy(() => import('./pages/DetailsPage.tsx'))
const AssetListPage = lazy(() => import('./pages/AssetListPage.tsx'))
const AssetEditor = lazy(() => import('./pages/AssetEditor.tsx'))
const Location3DPage = lazy(() => import('./pages/Location3DPage.tsx'))
const EpisodePage = lazy(() => import('./pages/EpisodePage.tsx'))
const ScenePage = lazy(() => import('./pages/ScenePage.tsx'))
const SceneCanvasPage = lazy(() => import('./pages/SceneCanvasPage.tsx'))
const SettingsPage = lazy(() => import('./pages/SettingsPage.tsx'))

const page = (el: React.ReactNode) => <Suspense fallback={<Spinner />}>{el}</Suspense>

export default function App() {
  return (
    <>
    <NotificationsHost />
    <Routes>
      <Route path="/" element={<Home />} />
      <Route path="/settings" element={page(<SettingsPage />)} />
      <Route path="/series/:sid" element={<SeriesLayout />}>
        <Route index element={<Navigate to="details" replace />} />
        <Route path="details" element={page(<DetailsPage />)} />
        <Route path=":kind" element={page(<AssetListPage />)} />
        <Route path=":kind/:aid" element={page(<AssetEditor />)} />
        <Route path="locations/:aid/3d" element={page(<Location3DPage />)} />
        <Route path="episodes/:eid" element={page(<EpisodePage />)} />
        <Route path="episodes/:eid/scenes/:scid" element={page(<ScenePage />)} />
        <Route path="episodes/:eid/scenes/:scid/canvas" element={page(<SceneCanvasPage />)} />
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
    </>
  )
}
