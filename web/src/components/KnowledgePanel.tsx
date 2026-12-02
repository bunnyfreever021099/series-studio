import { useEffect, useState } from 'react'
import { Button, Dialog, Flash, Label, Spinner, Text, Textarea } from '@primer/react'
import { CheckIcon, HistoryIcon, SyncIcon, AlertIcon } from '@primer/octicons-react'
import { api2, type KnowledgeFile, type SourceCheck } from '../api.ts'

export default function KnowledgePanel({ onDirtyChange }: { onDirtyChange?: (dirty: boolean) => void } = {}) {
  const [files, setFiles] = useState<KnowledgeFile[] | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [content, setContent] = useState('')
  const [orig, setOrig] = useState('')
  const [histCount, setHistCount] = useState(0)
  const [history, setHistory] = useState<{ version: string; content: string }[] | null>(null)
  const [saved, setSaved] = useState(false)
  const [sources, setSources] = useState<SourceCheck[] | null>(null)
  const [checking, setChecking] = useState(false)
  const [pendingFile, setPendingFile] = useState<string | null>(null)

  useEffect(() => {
    api2.knowledge().then((f) => {
      setFiles(f)
      if (!sel && f[0]) setSel(f[0].name)
    })
  }, [sel])
  useEffect(() => {
    if (!sel) return
    setHistory(null)
    api2.readKnowledge(sel).then((r) => {
      setContent(r.content)
      setOrig(r.content)
      setHistCount(r.history)
    })
  }, [sel])

  const dirty = content !== orig
  useEffect(() => {
    onDirtyChange?.(dirty)
  }, [dirty, onDirtyChange])
  useEffect(() => () => onDirtyChange?.(false), [onDirtyChange])
  const file = files?.find((f) => f.name === sel)

  return (
    <div className="knowledge">
      <Text as="p" className="muted">
        ไฟล์กฎที่ส่งให้ AI ทุกครั้งที่กดสร้าง prompt — แก้ได้ทุกไฟล์ บันทึกแล้วเก็บเวอร์ชันเก่าไว้ให้ ไฟล์ต้นฉบับ (skill) เก็บสำเนาไว้ใน knowledge/sources
      </Text>

      <section className="box">
        <div className="box-header row-between">
          <span>ตรวจ skill ต้นฉบับว่ามีการแก้ไขไหม</span>
          <Button
            size="small"
            leadingVisual={SyncIcon}
            disabled={checking}
            onClick={async () => {
              setChecking(true)
              setSources(await api2.checkSources())
              setChecking(false)
            }}
          >
            {checking ? 'กำลังตรวจ…' : 'ดึงจาก skill ล่าสุด'}
          </Button>
        </div>
        {sources && (
          <div className="box-body">
            {sources.every((s) => s.status === 'same') && (
              <Text className="success">
                <CheckIcon /> ทุก skill ตรงกับสำเนาในคลังแล้ว ไม่มีอะไรเปลี่ยน
              </Text>
            )}
            {sources
              .filter((s) => s.status !== 'same')
              .map((s) => (
                <div key={s.source} className="source-change">
                  <div className="row-between">
                    <div>
                      <Text weight="semibold">{s.source}</Text>{' '}
                      {s.status === 'missing' ? <Label variant="danger">หาไฟล์ skill ไม่เจอ</Label> : <Label variant="attention">มีการแก้ไข</Label>}
                      <Text as="div" size="small" className="muted">
                        {s.livePath} · ใช้ใน: {s.usedBy.join(', ') || '—'}
                      </Text>
                    </div>
                    {s.status === 'changed' && (
                      <Button
                        size="small"
                        onClick={async () => {
                          const r = await api2.acceptSource(s.source)
                          setSources((cur) => cur?.map((x) => (x.source === s.source ? r : x)) ?? null)
                        }}
                      >
                        รับการเปลี่ยนแปลง
                      </Button>
                    )}
                  </div>
                  {s.diff && <pre className="diff">{s.diff.split('\n').slice(4).map((l, i) => <span key={i} className={l.startsWith('+') ? 'add' : l.startsWith('-') ? 'del' : l.startsWith('@@') ? 'hunk' : ''}>{l + '\n'}</span>)}</pre>}
                  {s.status === 'changed' && (
                    <Flash variant="warning">
                      <AlertIcon /> รับแล้วจะอัปเดตแค่สำเนาต้นฉบับ — ไฟล์กฎที่ใช้ ({s.usedBy.join(', ')}) ต้องแก้ตามเองถ้าต้องการ
                    </Flash>
                  )}
                </div>
              ))}
          </div>
        )}
      </section>

      {!files ? (
        <Spinner />
      ) : (
        <div className="knowledge-grid">
          <nav className="knowledge-list">
            {files.map((f) => (
              <button
                key={f.name}
                type="button"
                className={`kfile${f.name === sel ? ' active' : ''}`}
                onClick={() => {
                  if (f.name === sel) return
                  if (dirty) setPendingFile(f.name)
                  else setSel(f.name)
                }}
              >
                <span className="kfile-title">{f.title}</span>
                <span className="kfile-name">{f.name}</span>
              </button>
            ))}
          </nav>
          <div className="knowledge-editor">
            {file && (
              <>
                <div className="row-between">
                  <div className="label-row">
                    {file.usedBy.map((u) => (
                      <Label key={u}>{u}</Label>
                    ))}
                  </div>
                  <div className="row-gap">
                    {saved && !dirty && <Text size="small" className="success"><CheckIcon /> บันทึกแล้ว</Text>}
                    <Button size="small" leadingVisual={HistoryIcon} disabled={!histCount} onClick={async () => setHistory(history ? null : await api2.knowledgeHistory(file.name))}>
                      ประวัติ ({histCount})
                    </Button>
                    <Button size="small" disabled={!dirty} onClick={() => setContent(orig)}>
                      ยกเลิก
                    </Button>
                    <Button
                      size="small"
                      variant="primary"
                      disabled={!dirty}
                      onClick={async () => {
                        await api2.writeKnowledge(file.name, content)
                        setOrig(content)
                        setHistCount((n) => n + 1)
                        setSaved(true)
                      }}
                    >
                      บันทึก
                    </Button>
                  </div>
                </div>
                {history && (
                  <div className="history-list">
                    {history.map((h) => (
                      <div key={h.version} className="row-between">
                        <Text size="small" className="mono">{h.version.replace('.md', '')}</Text>
                        <Button size="small" variant="invisible" onClick={() => setContent(h.content)}>
                          โหลดเวอร์ชันนี้เข้าช่องแก้ไข
                        </Button>
                      </div>
                    ))}
                  </div>
                )}
                <Textarea block className="mono-area" rows={28} resize="vertical" value={content} onChange={(e) => { setContent(e.target.value); setSaved(false) }} />
              </>
            )}
          </div>
        </div>
      )}

      {pendingFile && (
        <Dialog
          title="ยังไม่ได้บันทึกการแก้ไข"
          width="medium"
          onClose={() => setPendingFile(null)}
          footerButtons={[
            { content: 'กลับไปแก้ต่อ', onClick: () => setPendingFile(null) },
            {
              content: 'ทิ้งการแก้ไข',
              buttonType: 'danger',
              onClick: () => {
                setSel(pendingFile)
                setPendingFile(null)
              },
            },
          ]}
        >
          <Text as="p">
            คุณมีการแก้ไขที่ยังไม่บันทึกในไฟล์ "{file?.title ?? sel}" หากเปลี่ยนไฟล์ การแก้ไขจะหายไป
          </Text>
        </Dialog>
      )}
    </div>
  )
}
