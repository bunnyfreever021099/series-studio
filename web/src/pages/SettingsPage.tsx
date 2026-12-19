import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import {
  Button, Dialog, Flash, FormControl, Heading, IconButton, Label, LinkButton, Select, Spinner, Text, TextInput, ToggleSwitch, UnderlineNav,
} from '@primer/react'
import {
  ArrowLeftIcon, CheckCircleFillIcon, GearIcon, KeyIcon, SignInIcon, SignOutIcon, SyncIcon, XCircleFillIcon, BookIcon, CpuIcon, SparklesFillIcon,
} from '@primer/octicons-react'
import TopBar from '../components/TopBar.tsx'
import KnowledgePanel from '../components/KnowledgePanel.tsx'
import { api2, api5, type AgentInfo, type Catalog, type LoginStatus, type SettingsResponse } from '../api.ts'
import { PromptBox } from '../components/suggest.tsx'
import { HAPPY_WAN, MAGI_2 } from '../../../shared/validate.ts'
import { readNotifyPref, writeNotifyPref, systemPermission, showSystemNotification, type NotifyPref } from '../components/Notifications.tsx'

type Tab = 'models' | 'providers' | 'chat' | 'general' | 'knowledge'

function parseTab(hash: string): Tab {
  if (hash === '#providers' || hash === '#flow') return 'providers'
  if (hash === '#chat') return 'chat'
  if (hash === '#knowledge') return 'knowledge'
  if (hash === '#general' || hash === '#notify' || hash === '#mcp') return 'general'
  return 'models'
}

export default function SettingsPage() {
  const nav = useNavigate()
  const [initHash] = useState(() => location.hash)
  const [tab, setTab] = useState<Tab>(() => parseTab(location.hash))
  const [knowDirty, setKnowDirty] = useState(false)
  const [pendingTab, setPendingTab] = useState<Tab | null>(null)
  const [data, setData] = useState<SettingsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = () => api2.settings().then(setData).catch((e: Error) => setError(e.message))
  useEffect(() => void reload(), [])
  useEffect(() => {
    history.replaceState(null, '', `#${tab}`)
  }, [tab])

  const requestTab = (next: Tab) => {
    if (tab === 'knowledge' && next !== 'knowledge' && knowDirty) setPendingTab(next)
    else setTab(next)
  }

  const s = data?.settings
  const imageLabel = s ? (data.imageModels.find((m) => m.id === s.imageModel)?.label ?? s.imageModel.split('/').pop() ?? s.imageModel) : ''
  const videoLabel = s ? (data.videoModels.find((m) => m.id === s.videoModel)?.label ?? s.videoModel.split('/').pop() ?? s.videoModel) : ''
  const videoRes = s ? (s.videoModel === MAGI_2 ? '1080p' : s.videoResolution) : ''
  const aiLabel = s
    ? s.chatAgent === 'builtin'
      ? (data.chat[s.chatProvider]?.signedIn ? 'ChatGPT ✓' : 'ChatGPT (ยังไม่ล็อกอิน)')
      : `ACP: ${s.chatAgent}`
    : ''

  return (
    <div className="app-shell">
      <TopBar>
        <Text weight="semibold">ตั้งค่า</Text>
      </TopBar>
      <main className="home settings">
        <div className="page-head">
          <div className="row-gap">
            <IconButton
              icon={ArrowLeftIcon}
              variant="invisible"
              aria-label="กลับ"
              title="กลับหน้าที่แล้ว"
              onClick={() => (window.history.length > 1 ? nav(-1) : nav('/'))}
            />
            <Heading as="h1" variant="medium">
              ตั้งค่า
            </Heading>
          </div>
        </div>

        {data && s && (
          <div className="scene-topbar settings-summary">
            <div className="scene-topbar-info">
              <button type="button" className="settings-chip" onClick={() => requestTab('models')}>
                <span className="muted">ภาพ:</span> <b>{imageLabel}</b>
              </button>
              <button type="button" className="settings-chip" onClick={() => requestTab('models')}>
                <span className="muted">วิดีโอ:</span> <b>{videoLabel} · {videoRes}</b>
              </button>
              <button type="button" className="settings-chip" onClick={() => requestTab('providers')}>
                <span className="muted">Key:</span> <b>OpenRouter {data.openrouterKey ? '✓' : '–'} · WaveSpeed {data.wavespeedKey ? '✓' : '–'}</b>
              </button>
              <button type="button" className="settings-chip" onClick={() => requestTab('chat')}>
                <span className="muted">AI:</span> <b>{aiLabel}</b>
              </button>
            </div>
            {s.mockGeneration && (
              <div className="scene-topbar-actions">
                <Label variant="attention">โหมดทดสอบ ($0)</Label>
              </div>
            )}
          </div>
        )}

        <UnderlineNav aria-label="หมวดตั้งค่า" hideIconsBreakpoint={null}>
          <UnderlineNav.Item icon={CpuIcon} aria-current={tab === 'models' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); requestTab('models') }}>
            โมเดล
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={KeyIcon} aria-current={tab === 'providers' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); requestTab('providers') }}>
            Provider &amp; API Keys
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={SparklesFillIcon} aria-current={tab === 'chat' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); requestTab('chat') }}>
            AI ผู้ช่วย &amp; Agent
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={GearIcon} aria-current={tab === 'general' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); requestTab('general') }}>
            ทั่วไป &amp; เชื่อมต่อ
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={BookIcon} aria-current={tab === 'knowledge' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); requestTab('knowledge') }}>
            คลังความรู้
          </UnderlineNav.Item>
        </UnderlineNav>

        <div className="settings-body">
          {error && <Flash variant="danger">{error}</Flash>}
          {!data && !error && <Spinner />}
          {data && tab === 'models' && <ModelsTab data={data} onChange={reload} onGoTab={requestTab} />}
          {data && tab === 'providers' && <ProvidersTab data={data} onChange={reload} onGoTab={requestTab} initHash={initHash} />}
          {data && tab === 'chat' && <ChatTab data={data} onChange={reload} />}
          {data && tab === 'general' && <GeneralTab data={data} onChange={reload} initHash={initHash} />}
          {tab === 'knowledge' && <KnowledgePanel onDirtyChange={setKnowDirty} />}
        </div>

        {pendingTab && (
          <Dialog
            title="ยังไม่ได้บันทึกไฟล์ในคลังความรู้"
            width="medium"
            onClose={() => setPendingTab(null)}
            footerButtons={[
              { content: 'กลับไปแก้ต่อ', onClick: () => setPendingTab(null) },
              {
                content: 'ทิ้งการแก้ไข',
                buttonType: 'danger',
                onClick: () => {
                  setKnowDirty(false)
                  setTab(pendingTab)
                  setPendingTab(null)
                },
              },
            ]}
          >
            <Text as="p">มีการแก้ไขที่ยังไม่บันทึกในแท็บ "คลังความรู้" หากสลับแท็บ การแก้ไขจะหายไป</Text>
          </Dialog>
        )}
      </main>
    </div>
  )
}

// ---------------------------------------------------------------- models
function priceText(id: string, pricing: Record<string, string>): string {
  if (pricing.duration_seconds_480p) return `480p $${pricing.duration_seconds_480p}/วิ · 720p $${pricing.duration_seconds_720p}/วิ · 1080p $${pricing.duration_seconds_1080p}/วิ`
  if (pricing.duration_seconds_with_audio_720p)
    return `360p $${Number(pricing.duration_seconds_with_audio_360p).toFixed(3)}/วิ · 720p $${Number(pricing.duration_seconds_with_audio_720p).toFixed(3)}/วิ · 1080p $${Number(pricing.duration_seconds_with_audio).toFixed(3)}/วิ`
  if (pricing.video_tokens) return `คิดตาม video token ($${pricing.video_tokens}/token) — หน้าโมเดลระบุ "ตั้งแต่ $0.1028/วิ"`
  if (pricing.image) return `$${pricing.image}/ภาพ`
  if (pricing.image_output) return `$${pricing.image_output}/token ภาพ`
  return id ? 'ไม่มีข้อมูลราคา' : ''
}

function ModelsTab({ data, onChange, onGoTab }: { data: SettingsResponse; onChange: () => void; onGoTab: (t: Tab) => void }) {
  const [cat, setCat] = useState<Catalog | null>(null)
  const [catErr, setCatErr] = useState<string | null>(null)
  useEffect(() => void api2.catalog().then(setCat).catch((e: Error) => setCatErr(e.message)), [])
  const s = data.settings
  const set = async (p: Partial<SettingsResponse['settings']>) => {
    await api2.updateSettings(p)
    onChange()
  }
  const imageModelsForProvider = data.imageModels.filter((m) => m.provider === s.imageProvider)
  const videoModelsForProvider = data.videoModels.filter((m) => m.provider === s.videoProvider)
  const video = cat?.video.find((v) => v.id === s.videoModel)
  const image = cat?.image.find((v) => v.id === s.imageModel)
  const isMagi2 = s.videoModel === MAGI_2
  const isHappyWan = s.videoModel === HAPPY_WAN
  const videoResolutions = isHappyWan ? ['480p', '720p', '1080p'] : (video?.resolutions.length ? video.resolutions : ['480p', '720p', '1080p'])
  const missingImageKey = !s.mockGeneration && s.imageProvider === 'openrouter' && !data.openrouterKey
  const missingVideoKey =
    !s.mockGeneration &&
    ((s.videoProvider === 'openrouter' && !data.openrouterKey) || (s.videoProvider === 'wavespeed' && !data.wavespeedKey))

  return (
    <>
      {catErr && <Flash variant="warning">อ่านข้อมูลโมเดลจาก OpenRouter ไม่ได้: {catErr}</Flash>}

      <div className="scene-split">
        <section className="box">
          <div className="box-header">สร้างภาพ (Sheet, Storyboard)</div>
          <div className="box-body">
            <FormControl>
              <FormControl.Label>Provider สร้างภาพ</FormControl.Label>
              <Select block value={s.imageProvider} onChange={(e) => void set({ imageProvider: e.target.value as 'openrouter' | 'chatgpt' })}>
                {data.imageProviders.map((p) => (
                  <Select.Option key={p.id} value={p.id}>
                    {p.label}
                  </Select.Option>
                ))}
              </Select>
            </FormControl>
            <FormControl>
              <FormControl.Label>โมเดลสร้างภาพ</FormControl.Label>
              <Select block value={s.imageModel} onChange={(e) => void set({ imageModel: e.target.value })}>
                {imageModelsForProvider.map((m) => (
                  <Select.Option key={m.id} value={m.id}>
                    {m.label} — {m.id}
                  </Select.Option>
                ))}
              </Select>
              {image && <FormControl.Caption>ราคา: {priceText(image.id, image.pricing)}</FormControl.Caption>}
            </FormControl>

            {missingImageKey && (
              <Flash variant="warning">
                <div className="row-between wrap">
                  <span>ยังไม่ได้ตั้ง OpenRouter API key สำหรับสร้างภาพ</span>
                  <Button size="small" variant="invisible" onClick={() => onGoTab('providers')}>
                    ตั้งค่า API Key →
                  </Button>
                </div>
              </Flash>
            )}

            {s.imageModel === 'openai/gpt-image-2.6-sunburst' && (
              <FormControl>
                <FormControl.Label>คุณภาพ (GPT Image)</FormControl.Label>
                <Select block value={s.imageQuality} onChange={(e) => void set({ imageQuality: e.target.value })}>
                  {['low', 'medium', 'high', 'xhigh', 'max'].map((q) => (
                    <Select.Option key={q} value={q}>{q}{q === 'high' ? ' (แนะนำสำหรับ sheet)' : ''}</Select.Option>
                  ))}
                </Select>
                <FormControl.Caption>คิดเงินตาม token — คุณภาพสูงขึ้นแพงขึ้น ราคาจริงถูกบันทึกหลังเจนครั้งแรก</FormControl.Caption>
              </FormControl>
            )}
            {s.imageModel === 'chatgpt/gpt-image-2' && (
              <>
                <FormControl>
                  <FormControl.Label>คุณภาพ (ChatGPT Image)</FormControl.Label>
                  <Select block value={['low', 'medium', 'high'].includes(s.imageQuality) ? s.imageQuality : 'high'} onChange={(e) => void set({ imageQuality: e.target.value })}>
                    {['low', 'medium', 'high'].map((q) => (
                      <Select.Option key={q} value={q}>{q}</Select.Option>
                    ))}
                  </Select>
                </FormControl>
                <Flash variant={data.chat['openai-codex']?.signedIn ? 'default' : 'warning'}>
                  <div className="row-between wrap">
                    <span>
                      ใช้โควตาแพ็กเกจ ChatGPT (<b>ไม่เสียเงินผ่าน OpenRouter</b>) · แนบได้สูงสุด 16 ภาพ ·{' '}
                      {data.chat['openai-codex']?.signedIn ? 'เข้าสู่ระบบ ChatGPT Codex แล้ว' : 'ต้องเข้าสู่ระบบแบบ ChatGPT Codex ก่อน'}
                    </span>
                    {!data.chat['openai-codex']?.signedIn && (
                      <Button size="small" variant="invisible" onClick={() => onGoTab('chat')}>
                        ไปตั้งค่าบัญชี ChatGPT →
                      </Button>
                    )}
                  </div>
                </Flash>
                <details className="settings-note-fold">
                  <summary>ข้อจำกัดของช่องทาง ChatGPT Image</summary>
                  <Text as="p" size="small" className="muted">
                    เป็นช่องทางของ Codex ไม่ใช่ API สาธารณะ อาจเปลี่ยนได้ · ระบบเลือกขนาดและคุณภาพเองได้ (ทดสอบจริง: ขอ 16:9 ได้ 1672×941) · คุณภาพจริงอาจต่ำกว่าที่ขอ
                  </Text>
                </details>
              </>
            )}
            {s.imageModel === 'bytedance-seed/seedream-5-5' && (
              <FormControl>
                <FormControl.Label>ความละเอียด (Seedream)</FormControl.Label>
                <Select block value={s.imageResolution} onChange={(e) => void set({ imageResolution: e.target.value })}>
                  {['1K', '1.5K', '2K'].map((r) => (
                    <Select.Option key={r} value={r}>{r} ($0.02){r === '2K' ? ' — แนะนำ' : ''}</Select.Option>
                  ))}
                </Select>
                <FormControl.Caption>+ $0.008 ต่อภาพอ้างอิงที่แนบ</FormControl.Caption>
              </FormControl>
            )}
          </div>
        </section>

        <section className="box">
          <div className="box-header">สร้างวิดีโอ</div>
          <div className="box-body">
            <FormControl>
              <FormControl.Label>Provider สร้างวิดีโอ</FormControl.Label>
              <Select block value={s.videoProvider} onChange={(e) => void set({ videoProvider: e.target.value as 'openrouter' | 'wavespeed' })}>
                {data.videoProviders.map((p) => (
                  <Select.Option key={p.id} value={p.id}>
                    {p.label}
                  </Select.Option>
                ))}
              </Select>
            </FormControl>
            <FormControl>
              <FormControl.Label>โมเดลสร้างวิดีโอ</FormControl.Label>
              <Select block value={s.videoModel} onChange={(e) => void set({ videoModel: e.target.value })}>
                {videoModelsForProvider.map((m) => (
                  <Select.Option key={m.id} value={m.id}>
                    {m.label} — {m.id}
                  </Select.Option>
                ))}
              </Select>
              {isMagi2 ? (
                <FormControl.Caption>
                  ยาว 4–30 วิ · 1080p คงที่ · สัดส่วน 16:9 9:16 1:1 4:3 3:4 21:9 · ราคา: $0.08/วิ (รวมเสียงและภาพอ้างอิง)
                </FormControl.Caption>
              ) : isHappyWan ? (
                <FormControl.Caption>
                  ยาว 2–45 วิ · 480p / 720p / 1080p · สัดส่วน 16:9 9:16 1:1 4:3 3:4 21:9 · สูงสุด 50 ภาพ + 10 เสียง · ราคา: 480p $0.0475/วิ · 720p $0.095/วิ · 1080p $0.19/วิ (ไม่คิดค่าเสียงและภาพอ้างอิงเพิ่ม)
                </FormControl.Caption>
              ) : (
                video && (
                  <FormControl.Caption>
                    ยาว {video.durations[0]}–{video.durations[video.durations.length - 1]} วิ · {video.resolutions.join(' / ')} · สัดส่วน {video.aspectRatios.join(' ')} · ราคา: {priceText(video.id, video.pricing)}
                  </FormControl.Caption>
                )
              )}
            </FormControl>

            {missingVideoKey && (
              <Flash variant="warning">
                <div className="row-between wrap">
                  <span>ยังไม่ได้ตั้ง {s.videoProvider === 'wavespeed' ? 'WaveSpeed' : 'OpenRouter'} API key สำหรับสร้างวิดีโอ</span>
                  <Button size="small" variant="invisible" onClick={() => onGoTab('providers')}>
                    ตั้งค่า API Key →
                  </Button>
                </div>
              </Flash>
            )}

            <div className="settings-inline-row">
              <FormControl className="grow">
                <FormControl.Label>ความละเอียดเริ่มต้น</FormControl.Label>
                {isMagi2 ? (
                  <Select block value="1080p" disabled>
                    <Select.Option value="1080p">1080p (คงที่ตามโมเดล)</Select.Option>
                  </Select>
                ) : (
                  <>
                    <Select block value={s.videoResolution} onChange={(e) => void set({ videoResolution: e.target.value })}>
                      {videoResolutions.map((r) => (
                        <Select.Option key={r} value={r}>
                          {r}
                          {r === '480p' ? ' (draft — แนะนำ)' : ''}
                        </Select.Option>
                      ))}
                    </Select>
                    {(video || isHappyWan) && !videoResolutions.includes(s.videoResolution) && (
                      <FormControl.Validation variant="error">โมเดลนี้ไม่รองรับ {s.videoResolution}</FormControl.Validation>
                    )}
                  </>
                )}
              </FormControl>
              <div className="field">
                <Text as="div" weight="semibold" size="small" className="field-label" id="audio-label">
                  สร้างเสียงด้วย
                </Text>
                <ToggleSwitch aria-labelledby="audio-label" size="small" checked={s.videoAudio} onClick={() => void set({ videoAudio: !s.videoAudio })} />
              </div>
            </div>

            <Text size="small" className="muted">
              แนะนำเริ่มเจน draft 480p เพื่อประหยัดก่อน เมื่อผ่านแล้วค่อยเลือก take ที่ดีที่สุดไปทำขั้นสุดท้าย
            </Text>
          </div>
        </section>
      </div>

      <section className="box">
        <div className="box-header">โหมดทดสอบ</div>
        <div className="box-body row-between">
          <div>
            <Text as="div" weight="semibold" id="mock-label">ไม่เรียก API จริง (ไม่เสียเงิน)</Text>
            <Text as="div" size="small" className="muted">
              เปิดไว้เพื่อลองขั้นตอนทั้งหมด — ปุ่มสร้างภาพและวิดีโอจะสร้างไฟล์ตัวอย่างในเครื่องแทน มีป้าย "ทดสอบ"
            </Text>
          </div>
          <ToggleSwitch aria-labelledby="mock-label" size="small" checked={s.mockGeneration} onClick={() => void set({ mockGeneration: !s.mockGeneration })} />
        </div>
      </section>
    </>
  )
}

// ---------------------------------------------------------------- Providers & API Keys
function ProvidersTab({ data, onChange, onGoTab, initHash }: {
  data: SettingsResponse
  onChange: () => void
  onGoTab: (t: Tab) => void
  initHash: string
}) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<Awaited<ReturnType<typeof api2.testOpenRouterKey>> | null>(null)
  const [wsKey, setWsKey] = useState('')
  const [wsBusy, setWsBusy] = useState(false)
  const [wsTest, setWsTest] = useState<Awaited<ReturnType<typeof api2.testWavespeedKey>> | null>(null)
  const s = data.settings
  const codexSignedIn = data.chat['openai-codex']?.signedIn
  const chatSignedIn = data.chat[s.chatProvider]?.signedIn

  return (
    <>
      <div className="scene-split">
        <section className="box">
          <div className="box-header row-between">
            <span>OpenRouter API key</span>
            {data.openrouterKey ? <Label variant="success">บันทึกแล้ว</Label> : <Label>ยังไม่ตั้ง</Label>}
          </div>
          <div className="box-body">
            <FormControl>
              <FormControl.Label>คีย์สำหรับโมเดลภาพและวิดีโอบน OpenRouter</FormControl.Label>
              <div className="row-gap wrap">
                <TextInput
                  type="password"
                  leadingVisual={KeyIcon}
                  placeholder={data.openrouterKey ? `บันทึกไว้แล้ว: ${data.openrouterKey}` : 'sk-or-v1-…'}
                  value={key}
                  onChange={(e) => setKey(e.target.value)}
                  className="grow"
                  autoComplete="off"
                />
                <Button
                  size="small"
                  disabled={!key.trim() || busy}
                  onClick={async () => {
                    setBusy(true)
                    await api2.setOpenRouterKey(key.trim())
                    setKey('')
                    setTest(await api2.testOpenRouterKey())
                    setBusy(false)
                    onChange()
                  }}
                >
                  บันทึก
                </Button>
                <Button size="small" disabled={!data.openrouterKey || busy} onClick={async () => setTest(await api2.testOpenRouterKey())}>
                  ทดสอบ
                </Button>
                {data.openrouterKey && (
                  <Button
                    size="small"
                    variant="danger"
                    disabled={busy}
                    onClick={async () => {
                      await api2.setOpenRouterKey(null)
                      setTest(null)
                      onChange()
                    }}
                  >
                    ลบ
                  </Button>
                )}
              </div>
              <FormControl.Caption>เก็บที่ ~/.series-studio/credentials.json ไม่ส่งเข้า browser</FormControl.Caption>
            </FormControl>
            {test &&
              (test.ok ? (
                <Flash variant="success">
                  <CheckCircleFillIcon /> OpenRouter key ใช้ได้ · ใช้ไปแล้ว ${Number(test.usage ?? 0).toFixed(2)}
                  {test.limit != null ? ` · วงเงิน $${test.limit} · เหลือ $${Number(test.limitRemaining ?? 0).toFixed(2)}` : ' · ไม่จำกัดวงเงิน'}
                </Flash>
              ) : (
                <Flash variant="danger">
                  <XCircleFillIcon /> {test.error}
                </Flash>
              ))}
          </div>
        </section>

        <section className="box">
          <div className="box-header row-between">
            <span>WaveSpeed API key</span>
            {data.wavespeedKey ? <Label variant="success">บันทึกแล้ว</Label> : <Label>ยังไม่ตั้ง</Label>}
          </div>
          <div className="box-body">
            <FormControl>
              <FormControl.Label>คีย์สำหรับโมเดลวิดีโอบน WaveSpeed AI (เช่น MAGI-2, HappyWan)</FormControl.Label>
              <div className="row-gap wrap">
                <TextInput
                  type="password"
                  leadingVisual={KeyIcon}
                  placeholder={data.wavespeedKey ? `บันทึกไว้แล้ว: ${data.wavespeedKey}` : 'ws-…'}
                  value={wsKey}
                  onChange={(e) => setWsKey(e.target.value)}
                  className="grow"
                  autoComplete="off"
                />
                <Button
                  size="small"
                  disabled={!wsKey.trim() || wsBusy}
                  onClick={async () => {
                    setWsBusy(true)
                    await api2.setWavespeedKey(wsKey.trim())
                    setWsKey('')
                    setWsTest(await api2.testWavespeedKey())
                    setWsBusy(false)
                    onChange()
                  }}
                >
                  บันทึก
                </Button>
                <Button size="small" disabled={!data.wavespeedKey || wsBusy} onClick={async () => setWsTest(await api2.testWavespeedKey())}>
                  ทดสอบ
                </Button>
                {data.wavespeedKey && (
                  <Button
                    size="small"
                    variant="danger"
                    disabled={wsBusy}
                    onClick={async () => {
                      await api2.setWavespeedKey(null)
                      setWsTest(null)
                      onChange()
                    }}
                  >
                    ลบ
                  </Button>
                )}
              </div>
              <FormControl.Caption>การทดสอบเช็คยอดเงินคงเหลือฟรี ไม่เสียเงิน</FormControl.Caption>
            </FormControl>
            {wsTest &&
              (wsTest.ok ? (
                <Flash variant="success">
                  <CheckCircleFillIcon /> WaveSpeed key ใช้ได้
                  {wsTest.balance != null ? ` · ยอดเงินคงเหลือ $${Number(wsTest.balance).toFixed(2)}` : ''}
                </Flash>
              ) : (
                <Flash variant="danger">
                  <XCircleFillIcon /> {wsTest.error}
                </Flash>
              ))}
          </div>
        </section>
      </div>

      <section className="box">
        <div className="box-header row-between">
          <span>ChatGPT (โควตาแพ็กเกจ)</span>
          <Label variant={codexSignedIn || chatSignedIn ? 'success' : 'secondary'}>
            {codexSignedIn ? 'Codex เข้าสู่ระบบแล้ว' : chatSignedIn ? 'OpenAI เข้าสู่ระบบแล้ว' : 'ยังไม่เข้าสู่ระบบ'}
          </Label>
        </div>
        <div className="box-body row-between wrap">
          <div>
            <Text as="div" weight="semibold">ใช้สร้างภาพ ChatGPT Image และ AI ผู้ช่วยในตัว</Text>
            <Text as="div" size="small" className="muted">
              ChatGPT Codex: {codexSignedIn ? 'เชื่อมต่อแล้ว' : 'ยังไม่เข้าสู่ระบบ'} · ChatGPT (OAuth): {data.chat.openai?.signedIn ? 'เชื่อมต่อแล้ว' : 'ยังไม่เข้าสู่ระบบ'}
            </Text>
          </div>
          <Button size="small" onClick={() => onGoTab('chat')}>
            จัดการบัญชี ChatGPT →
          </Button>
        </div>
      </section>

      <details className="box settings-fold" id="flow" open={initHash === '#flow'}>
        <summary>
          <span>Google Flow (ส่วนขยาย Chrome · ไม่บังคับ)</span>
          <Label size="small" variant="secondary">ทางเลือกเสริม</Label>
        </summary>
        <div className="box-body">
          <Text as="p" size="small" className="muted box-note">
            ใช้เครดิต Flow ของคุณแทน OpenRouter: ในซีนกด <b>ส่งไป Google Flow</b> แผงของส่วนขยายข้าง Flow จะใส่ prompt และภาพอ้างอิงให้
            แล้ว<b>คุณกด Generate ใน Flow เอง</b> (ส่วนขยายไม่กดแทนและไม่ยุ่งกับ reCAPTCHA) จากนั้นกด "ส่งวิดีโอกลับ" ในแผง แล้วกด "ดาวน์โหลดสื่อ" ของคลิปใน Flow ส่วนขยายจะส่งไฟล์นั้นกลับเป็น take ใหม่ในซีน
            · Flow ไม่มี API ทางการ ถ้าหน้า Flow เปลี่ยน ส่วนขยายอาจใส่ภาพไม่ได้ ใช้ปุ่ม "นำเข้าวิดีโอ" ในซีนแทนได้เสมอ
          </Text>
          <ol className="steps">
            <li>เปิด <code>chrome://extensions</code> แล้วเปิด <b>Developer mode</b></li>
            <li>กด <b>Load unpacked</b> แล้วเลือกโฟลเดอร์ <code>{data.mcp?.appDir ?? '<โฟลเดอร์แอป>'}/extension</code></li>
            <li>เปิดโปรเจ็กต์ใน <a href="https://flow.google.com" target="_blank" rel="noreferrer">Google Flow</a> แล้วกดไอคอน Series Studio เพื่อเปิดแผงข้าง</li>
          </ol>
        </div>
      </details>
    </>
  )
}

// ---------------------------------------------------------------- ChatGPT & Agent
function ChatTab({ data, onChange }: { data: SettingsResponse; onChange: () => void }) {
  const s = data.settings
  const [login, setLogin] = useState<LoginStatus | null>(null)
  const [manual, setManual] = useState('')
  const [models, setModels] = useState<{ id: string; name: string; available: boolean }[] | null>(null)
  const [test, setTest] = useState<{ ok: boolean; text?: string; error?: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const poll = useRef<ReturnType<typeof setInterval> | null>(null)
  const signedIn = data.chat[s.chatProvider]?.signedIn
  const chatNeeded = s.chatAgent === 'builtin' || s.imageModel === 'chatgpt/gpt-image-2'

  useEffect(() => {
    setModels(null)
    api2.chatModels(s.chatProvider).then(setModels).catch(() => setModels([]))
  }, [s.chatProvider, signedIn])
  // pick a model automatically after sign-in if none chosen
  useEffect(() => {
    if (signedIn && models?.length && !models.some((m) => m.id === s.chatModel)) {
      const pick = models.find((m) => m.available) ?? models[0]
      void api2.updateSettings({ chatModel: pick.id }).then(onChange)
    }
  }, [signedIn, models, s.chatModel, onChange])
  useEffect(() => () => { if (poll.current) clearInterval(poll.current) }, [])

  const begin = async () => {
    setTest(null)
    const st = await api2.startLogin(s.chatProvider)
    setLogin(st)
    if (st.authUrl) window.open(st.authUrl, '_blank', 'noopener')
    if (poll.current) clearInterval(poll.current)
    poll.current = setInterval(async () => {
      const cur = await api2.loginStatus()
      setLogin(cur)
      if (!cur || cur.state === 'done' || cur.state === 'error') {
        if (poll.current) clearInterval(poll.current)
        onChange()
      }
    }, 1500)
  }

  const chatAccountBody = (
    <div className="box-body">
      <div className="field-grid">
        <FormControl className="field">
          <FormControl.Label>วิธีเข้าสู่ระบบ</FormControl.Label>
          <Select block value={s.chatProvider} onChange={(e) => void api2.updateSettings({ chatProvider: e.target.value as 'openai' }).then(onChange)}>
            {data.chatProviders.map((p) => (
              <Select.Option key={p.id} value={p.id}>
                {p.label}
              </Select.Option>
            ))}
          </Select>
          <FormControl.Caption>{data.chatProviders.find((p) => p.id === s.chatProvider)?.hint} · ต้องมีแพ็กเกจ ChatGPT Plus หรือ Pro</FormControl.Caption>
        </FormControl>

        <FormControl className="field">
          <FormControl.Label>โมเดลแชต</FormControl.Label>
          {!models ? (
            <Spinner size="small" />
          ) : (
            <Select block value={s.chatModel} onChange={(e) => void api2.updateSettings({ chatModel: e.target.value }).then(onChange)}>
              {!s.chatModel && <Select.Option value="">— เลือก —</Select.Option>}
              {models.map((m) => (
                <Select.Option key={m.id} value={m.id}>
                  {m.name}
                </Select.Option>
              ))}
            </Select>
          )}
          <FormControl.Caption>{signedIn ? 'รายชื่อโมเดลที่บัญชีนี้ใช้ได้' : 'เข้าสู่ระบบก่อนเพื่อดูโมเดลที่ใช้ได้จริง'}</FormControl.Caption>
        </FormControl>
      </div>

      <div className="row-between wrap">
        <div className="row-gap wrap">
          {signedIn ? (
            <Label variant="success" size="large">
              <CheckCircleFillIcon /> เข้าสู่ระบบแล้ว
            </Label>
          ) : (
            <Label size="large">ยังไม่ได้เข้าสู่ระบบ</Label>
          )}
          {signedIn && data.chat[s.chatProvider]?.expires && (
            <Text size="small" className="muted">
              โทเค็นต่ออายุอัตโนมัติ
            </Text>
          )}
        </div>
        <div className="row-gap wrap">
          <Button size="small" leadingVisual={SyncIcon} disabled={!signedIn || testing} onClick={async () => { setTesting(true); setTest(await api2.testChat()); setTesting(false) }}>
            {testing ? 'กำลังทดสอบ…' : 'ทดสอบการคุย'}
          </Button>
          {signedIn ? (
            <Button size="small" leadingVisual={SignOutIcon} onClick={async () => { await api2.logout(s.chatProvider); onChange() }}>
              ออกจากระบบ
            </Button>
          ) : (
            <Button size="small" variant="primary" leadingVisual={SignInIcon} onClick={() => void begin()} disabled={login?.state === 'waiting' || login?.state === 'exchanging'}>
              เข้าสู่ระบบด้วย ChatGPT
            </Button>
          )}
        </div>
      </div>

      {login && login.state !== 'done' && !signedIn && (
        <div className="login-box">
          {login.state === 'error' ? (
            <Flash variant="danger">เข้าสู่ระบบไม่สำเร็จ: {login.error}</Flash>
          ) : (
            <>
              <Text as="p">
                {login.state === 'exchanging' ? <><Spinner size="small" /> {login.message ?? 'กำลังรับโทเค็น…'}</> : 'เปิดหน้าเข้าสู่ระบบของ OpenAI แล้ว — เข้าสู่ระบบให้เสร็จในแท็บนั้น หน้านี้จะอัปเดตเอง'}
              </Text>
              {login.authUrl && login.state === 'waiting' && (
                <div className="row-gap">
                  <LinkButton href={login.authUrl} target="_blank" rel="noopener" variant="primary" size="small">
                    เปิดหน้าเข้าสู่ระบบ OpenAI
                  </LinkButton>
                  <Text size="small" className="muted">ถ้าแท็บไม่เปิดเอง (บาง browser บล็อก popup) กดปุ่มนี้</Text>
                </div>
              )}
              <FormControl>
                <FormControl.Label>ถ้าเข้าสู่ระบบเสร็จแต่หน้านี้ไม่อัปเดต: วาง URL สุดท้ายของแท็บนั้น (ขึ้นต้นด้วย http://127.0.0.1:1455/auth/callback…)</FormControl.Label>
                <div className="row-gap">
                  <TextInput className="grow" value={manual} onChange={(e) => setManual(e.target.value)} placeholder="http://127.0.0.1:1455/auth/callback?code=…" />
                  <Button disabled={!manual.trim()} onClick={async () => { await api2.submitManual(manual); setManual('') }}>ส่ง</Button>
                  <Button variant="invisible" onClick={async () => { await api2.cancelLogin(); setLogin(null) }}>ยกเลิก</Button>
                </div>
              </FormControl>
            </>
          )}
        </div>
      )}

      {test && (test.ok ? <Flash variant="success">{test.text}</Flash> : <Flash variant="danger">{test.error}</Flash>)}
    </div>
  )

  return (
    <>
      <AgentPicker data={data} onChange={onChange} />
      {chatNeeded ? (
        <section className="box">
          <div className="box-header">บัญชี ChatGPT (สำหรับโหมด "ในตัว (ChatGPT)" และสร้างภาพด้วย ChatGPT Image)</div>
          {chatAccountBody}
        </section>
      ) : (
        <details className="box settings-fold">
          <summary>
            <span>บัญชี ChatGPT (ไม่จำเป็นในโหมด ACP)</span>
            <Label size="small" variant={signedIn ? 'success' : 'secondary'}>
              {signedIn ? 'เข้าสู่ระบบแล้ว' : 'ยังไม่เข้าสู่ระบบ'}
            </Label>
          </summary>
          {chatAccountBody}
        </details>
      )}
    </>
  )
}

/** Which agent answers in the chat and "ให้ AI ช่วย" buttons: builtin ChatGPT or external ACP agent. */
function AgentPicker({ data, onChange }: { data: SettingsResponse; onChange: () => void }) {
  const s = data.settings
  const [agents, setAgents] = useState<AgentInfo[] | null>(null)
  const [cmd, setCmd] = useState(s.chatAgentCommand)
  useEffect(() => { void api5.agents().then(setAgents).catch(() => setAgents([])) }, [])
  const pick = (id: string) => void api2.updateSettings({ chatAgent: id }).then(onChange)
  const choices = [
    { id: 'builtin', label: 'ในตัว (ChatGPT)', hint: 'ใช้บัญชี ChatGPT ที่เข้าสู่ระบบด้านล่าง', installed: true },
    ...(agents ?? []),
    { id: 'custom', label: 'กำหนดเอง', hint: 'คำสั่งของ agent ที่พูด ACP ผ่าน stdio', installed: true },
  ]
  return (
    <section className="box">
      <div className="box-header">Agent ที่ใช้กับ AI ผู้ช่วยและปุ่ม "ให้ AI ช่วย"</div>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          เลือกได้ว่าจะให้ใครตอบในแชตและปุ่ม "ให้ AI ช่วย" / "ให้ AI เขียน prompt" (รวมถึงการตรวจที่ส่งภาพเมื่อ agent นั้นรองรับภาพ) · agent ภายนอกเชื่อมผ่าน ACP และใช้ข้อมูลเรื่องผ่าน MCP ของแอป
          — ทุกการแก้ไขยังเป็นการ์ดให้อนุมัติ และถ้า agent ขอสิทธิ์ทำอะไร จะขึ้นถามในแชตให้คุณตัดสินเอง
        </Text>
        <fieldset className="agent-pick">
          <legend className="sr-only">agent</legend>
          {choices.map((a) => (
            <label key={a.id} className={`mode-card${s.chatAgent === a.id ? ' on' : ''}${a.installed ? '' : ' off'}`}>
              <input type="radio" name="chat-agent" checked={s.chatAgent === a.id} onChange={() => pick(a.id)} />
              <span>
                <b>{a.label}</b>
                <span className="muted small">{a.installed ? a.hint : `ยังไม่ได้ติดตั้งในเครื่องนี้ · ${a.hint}`}</span>
              </span>
            </label>
          ))}
          {!agents && <Spinner size="small" />}
        </fieldset>
        {s.chatAgent === 'custom' && (
          <FormControl>
            <FormControl.Label>คำสั่ง (เช่น <code>npx -y some-agent-acp</code>)</FormControl.Label>
            <TextInput block value={cmd} onChange={(e) => setCmd(e.target.value)} onBlur={() => void api2.updateSettings({ chatAgentCommand: cmd.trim() }).then(onChange)} />
          </FormControl>
        )}
      </div>
    </section>
  )
}

// ---------------------------------------------------------------- General & Integrations
function GeneralTab({ data, onChange, initHash }: { data: SettingsResponse; onChange: () => void; initHash: string }) {
  const s = data.settings
  const [pref, setPref] = useState(readNotifyPref)
  const [perm, setPerm] = useState(systemPermission)
  const [tried, setTried] = useState(false)

  const setPrefState = (p: NotifyPref) => { setPref(p); writeNotifyPref(p) }
  const setSetting = async (p: Partial<SettingsResponse['settings']>) => {
    await api2.updateSettings(p)
    onChange()
  }
  const ask = async () => {
    if (!('Notification' in window)) return
    setPerm(await Notification.requestPermission())
    setTried(true)
  }
  const testNotify = () =>
    showSystemNotification(
      { type: 'generation', id: `test-${Date.now()}`, status: 'done', media: 'video', what: 'วิดีโอ', title: 'นี่คือการแจ้งเตือนตัวอย่าง', series: 'Series Studio', url: '/settings', mock: true, error: null, at: new Date().toISOString() },
      () => undefined,
    )

  return (
    <>
      <section className="box" id="notify">
        <div className="box-header">การทำงานอัตโนมัติและการแจ้งเตือน</div>
        <div className="box-body settings-rows">
          <div className="settings-row">
            <div className="row-between">
              <div>
                <Text as="div" weight="semibold" id="review-label">ตรวจทุก take ใหม่กับ storyboard ทันทีที่เสร็จ</Text>
                <Text as="div" size="small" className="muted">
                  ใช้ AI ผู้ช่วย (ChatGPT หรือ ACP agent ที่ตั้งค่าไว้) ดูภาพจากคลิปเทียบกับ storyboard และภาพหลัก · ปิดไว้ก็กดตรวจเองได้ที่แท็บ "4. ตรวจ Take" ของแต่ละซีน
                </Text>
              </div>
              <ToggleSwitch aria-labelledby="review-label" size="small" checked={s.autoReview} onClick={() => void setSetting({ autoReview: !s.autoReview })} />
            </div>
          </div>

          <div className="settings-row">
            <div className="row-between">
              <div>
                <Text as="div" weight="semibold" id="toast-label">แสดงกล่องแจ้งในแอป</Text>
                <Text as="div" size="small" className="muted">มุมขวาล่าง เมื่อภาพหรือวิดีโอของทุกเรื่องสร้างเสร็จหรือไม่สำเร็จ มีลิงก์ไปที่ซีนหรือรายการนั้น</Text>
              </div>
              <ToggleSwitch aria-labelledby="toast-label" size="small" checked={pref.toast} onClick={() => setPrefState({ ...pref, toast: !pref.toast })} />
            </div>
          </div>

          <div className="settings-row">
            <div className="row-between">
              <div>
                <Text as="div" weight="semibold" id="system-label">แจ้งเตือนของเบราว์เซอร์ตอนไม่ได้ดูแอป</Text>
                <Text as="div" size="small" className="muted">
                  เมื่อสลับไปแท็บหรือโปรแกรมอื่น จะเด้งแจ้งเตือนของระบบ และขึ้นจำนวนงานที่เสร็จบนชื่อแท็บ เช่น "(2) Series Studio"
                </Text>
              </div>
              <ToggleSwitch aria-labelledby="system-label" size="small" checked={pref.system} onClick={() => setPrefState({ ...pref, system: !pref.system })} />
            </div>
            {pref.system && (
              perm === 'unsupported' ? (
                <Flash variant="warning">เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน — ยังมีกล่องแจ้งในแอปและตัวเลขบนชื่อแท็บ</Flash>
              ) : perm === 'granted' ? (
                <div className="row-gap">
                  <Text size="small" className="success">เบราว์เซอร์อนุญาตแล้ว</Text>
                  <Button size="small" onClick={testNotify}>ลองแจ้งเตือน</Button>
                </div>
              ) : perm === 'denied' ? (
                <Flash variant="warning">
                  เบราว์เซอร์ปิดการแจ้งเตือนของเว็บนี้ไว้ — เปิดได้ที่ไอคอนข้างช่องที่อยู่เว็บ (การตั้งค่าเว็บไซต์ → การแจ้งเตือน → อนุญาต) แล้วโหลดหน้าใหม่
                </Flash>
              ) : (
                <div className="row-gap">
                  <Button size="small" variant="primary" onClick={() => void ask()}>อนุญาตการแจ้งเตือน</Button>
                  <Text size="small" className="muted">{tried ? 'ยังไม่ได้อนุญาต — กดอีกครั้งได้' : 'เบราว์เซอร์จะถามครั้งเดียว'}</Text>
                </div>
              )
            )}
          </div>
        </div>
      </section>

      {data.mcp && <McpFold url={data.mcp.url} appDir={data.mcp.appDir} defaultOpen={initHash === '#mcp'} />}
    </>
  )
}

type McpClient = 'claude' | 'codex' | 'opencode' | 'url' | 'stdio'

/** Collapsible MCP guide with 1-client-at-a-time pill switcher to avoid 5 stacked code blocks. */
function McpFold({ url, appDir, defaultOpen }: { url: string; appDir: string; defaultOpen?: boolean }) {
  const [client, setClient] = useState<McpClient>('claude')
  const stdio = `npm --prefix ${appDir} run --silent mcp`
  const noop = () => undefined
  const snippets: Record<McpClient, { label: string; value: string; rows: number }> = {
    claude: { label: 'Claude Code', value: `claude mcp add --transport http series-studio ${url}`, rows: 1 },
    codex: { label: 'Codex', value: `codex mcp add series-studio -- ${stdio}`, rows: 1 },
    opencode: { label: 'OpenCode (opencode.json)', value: JSON.stringify({ mcp: { 'series-studio': { type: 'remote', url } } }, null, 2), rows: 5 },
    url: { label: 'URL (Streamable HTTP)', value: url, rows: 1 },
    stdio: { label: 'agent ที่รับแค่คำสั่ง (stdio)', value: stdio, rows: 1 },
  }
  const cur = snippets[client]

  return (
    <details className="box settings-fold" id="mcp" open={defaultOpen}>
      <summary>
        <span>เชื่อม agent ภายนอกผ่าน MCP (ไม่บังคับ)</span>
        <Label size="small" variant="secondary">เฉพาะเครื่องนี้</Label>
      </summary>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          ให้ agent ที่คุณใช้อยู่ (Claude Code, Codex, OpenCode, Antigravity, Pi …) อ่านเรื่อง ตัวละคร ซีน ภาพหลัก และกฎในคลังความรู้ได้ และเสนอการแก้ไขเป็นการ์ดในแชตของแอปให้คุณกดอนุมัติ
          — agent บันทึกเอง สั่งเจนภาพหรือวิดีโอ หรือใช้เงินไม่ได้ · ใช้ได้เฉพาะในเครื่องนี้ และต้องเปิดแอป (npm run dev) ไว้
        </Text>
        <div className="mcp-tabs" role="group" aria-label="เลือกโปรแกรม agent">
          {([
            ['claude', 'Claude Code'],
            ['codex', 'Codex'],
            ['opencode', 'OpenCode'],
            ['url', 'URL'],
            ['stdio', 'stdio'],
          ] as const).map(([id, title]) => (
            <button
              key={id}
              type="button"
              className={`mcp-tab${client === id ? ' on' : ''}`}
              aria-pressed={client === id}
              onClick={() => setClient(id)}
            >
              {title}
            </button>
          ))}
        </div>
        <PromptBox label={cur.label} value={cur.value} rows={cur.rows} onChange={noop} />
        <Text as="p" size="small" className="muted box-note">
          เพิ่ม <code>?series=&lt;id ของเรื่อง&gt;</code> ท้าย URL (หรือ <code>-- --series &lt;id&gt;</code> ท้ายคำสั่ง stdio) เพื่อจำกัดให้ agent เห็นแค่เรื่องเดียว
        </Text>
      </div>
    </details>
  )
}
