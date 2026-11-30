import { useEffect, useState } from 'react'
import { Link, useLocation } from 'react-router-dom'
import { Button, Flash, Text } from '@primer/react'
import { AlertIcon, LinkIcon, SyncIcon, XIcon } from '@primer/octicons-react'
import { api8, fileUrl, thumbProps, type PrevFrameInfo } from '../api.ts'
import type { Scene } from '../../../shared/types.ts'

/**
 * "Continue from the previous scene": take the last frame of the previous scene's chosen take and attach it to this
 * scene's storyboard and video, so positions, light and outfits carry across the cut.
 */
export function ContinueFromPrev({ scene, onChange }: { scene: Scene; onChange: (s: Scene) => void }) {
  const [info, setInfo] = useState<PrevFrameInfo | null>(null)
  const base = useLocation().pathname.split('/scenes/')[0] // the episode page, from the episode or a scene page
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const pf = (scene.data.prevFrame as PrevFrameInfo['current'] | undefined) ?? null
  useEffect(() => {
    void api8.prevFrame(scene.id).then(setInfo).catch(() => undefined)
  }, [scene.id, pf?.path])

  const act = async (f: () => Promise<Scene>) => {
    setBusy(true)
    setErr(null)
    try {
      const s = await f()
      // the server also renumbered @img in the video prompt
      onChange({ ...scene, data: { ...scene.data, prevFrame: s.data.prevFrame ?? null, videoPrompt: s.data.videoPrompt, videoRefs: s.data.videoRefs } })
    } catch (e) {
      setErr((e as Error).message)
    } finally {
      setBusy(false)
    }
  }
  if (!info) return null
  if (!info.prev) return null // first scene of the episode

  return (
    <div className={`continue-prev${pf ? ' on' : ''}`}>
      <div className="continue-thumb">
        {pf ? (
          <a href={fileUrl(pf.path)} target="_blank" rel="noreferrer"><img {...thumbProps(pf.path, 320)} alt={`เฟรมสุดท้ายของ ${pf.fromTitle}`} /></a>
        ) : (
          <LinkIcon size={16} />
        )}
      </div>
      <div className="continue-text">
        <Text as="div" weight="semibold" size="small">ต่อจากซีนก่อนหน้า <span className="muted">(ไม่บังคับ)</span></Text>
        {pf ? (
          <Text as="p" size="small" className="muted">
            แนบเฟรมสุดท้ายของ <Link to={`${base}/scenes/${pf.fromSceneId}#sc-video`}>{pf.fromTitle}</Link> ไปกับ storyboard และวิดีโอแล้ว — คลิปนี้จะเริ่มต่อจากภาพนั้น
          </Text>
        ) : (
          <Text as="p" size="small" className="muted">
            ใช้เฟรมสุดท้ายของ "{info.prev.title}" เป็นภาพอ้างอิง ให้ตำแหน่ง ทิศทาง ชุด และแสงต่อกันเนียนตอนตัดชน
            {!info.clip && ' · ซีนนั้นยังไม่มีวิดีโอ'}
          </Text>
        )}
        {info.stale && (
          <Text as="p" size="small" className="attention">
            <AlertIcon size={12} /> ซีนก่อนหน้าเปลี่ยน take ที่ใช้แล้ว — กด "ดึงใหม่" ให้ตรงกับ take ปัจจุบัน
          </Text>
        )}
        {pf && <Text as="p" size="small" className="muted">ลำดับภาพที่แนบ (@img) เลื่อนไป 1 — ถ้ามี prompt วิดีโออยู่แล้ว ให้สร้าง prompt ใหม่</Text>}
        {err && <Flash variant="danger">{err}</Flash>}
      </div>
      <div className="continue-actions">
        {pf ? (
          <>
            <Button size="small" leadingVisual={SyncIcon} disabled={busy || !info.clip} onClick={() => void act(() => api8.grabPrevFrame(scene.id))}>ดึงใหม่</Button>
            <Button size="small" variant="invisible" leadingVisual={XIcon} disabled={busy} onClick={() => void act(() => api8.dropPrevFrame(scene.id))}>เลิกใช้</Button>
          </>
        ) : (
          <Button size="small" leadingVisual={LinkIcon} disabled={busy || !info.clip} onClick={() => void act(() => api8.grabPrevFrame(scene.id))}>
            {busy ? 'กำลังดึง…' : 'ดึงเฟรมสุดท้าย'}
          </Button>
        )}
      </div>
    </div>
  )
}
