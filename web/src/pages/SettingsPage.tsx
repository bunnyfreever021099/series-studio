import { useEffect, useRef, useState } from 'react'
import {
  Button, Flash, FormControl, Heading, Label, LinkButton, Select, Spinner, Text, TextInput, ToggleSwitch, UnderlineNav,
} from '@primer/react'
import { CheckCircleFillIcon, KeyIcon, SignInIcon, SignOutIcon, SyncIcon, XCircleFillIcon, BookIcon, CpuIcon, SparklesFillIcon } from '@primer/octicons-react'
import TopBar from '../components/TopBar.tsx'
import KnowledgePanel from '../components/KnowledgePanel.tsx'
import { api2, api5, type AgentInfo, type Catalog, type LoginStatus, type SettingsResponse } from '../api.ts'
import { PromptBox } from '../components/suggest.tsx'
import { readNotifyPref, writeNotifyPref, systemPermission, showSystemNotification, type NotifyPref } from '../components/Notifications.tsx'

type Tab = 'models' | 'chat' | 'knowledge'

export default function SettingsPage() {
  const [tab, setTab] = useState<Tab>(() => (location.hash.slice(1) as Tab) || 'models')
  const [data, setData] = useState<SettingsResponse | null>(null)
  const [error, setError] = useState<string | null>(null)
  const reload = () => api2.settings().then(setData).catch((e: Error) => setError(e.message))
  useEffect(() => void reload(), [])
  useEffect(() => {
    history.replaceState(null, '', `#${tab}`)
  }, [tab])

  return (
    <div className="app-shell">
      <TopBar>
        <Text weight="semibold">ตั้งค่า</Text>
      </TopBar>
      <main className="home settings">
        <Heading as="h1" variant="medium" className="settings-title">
          ตั้งค่า
        </Heading>
        <UnderlineNav aria-label="หมวดตั้งค่า">
          <UnderlineNav.Item icon={CpuIcon} aria-current={tab === 'models' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); setTab('models') }}>
            Provider และโมเดล
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={BookIcon} aria-current={tab === 'knowledge' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); setTab('knowledge') }}>
            คลังความรู้
          </UnderlineNav.Item>
          <UnderlineNav.Item icon={SparklesFillIcon} aria-current={tab === 'chat' ? 'page' : undefined} onSelect={(e) => { e.preventDefault(); setTab('chat') }}>
            AI ผู้ช่วย (ไม่บังคับ)
          </UnderlineNav.Item>
        </UnderlineNav>
        <div className="settings-body">
          {error && <Flash variant="danger">{error}</Flash>}
          {!data && !error && <Spinner />}
          {data && tab === 'models' && <ModelsTab data={data} onChange={reload} />}
          {data && tab === 'chat' && <ChatTab data={data} onChange={reload} />}
          {tab === 'knowledge' && <KnowledgePanel />}
        </div>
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

function ModelsTab({ data, onChange }: { data: SettingsResponse; onChange: () => void }) {
  const [key, setKey] = useState('')
  const [busy, setBusy] = useState(false)
  const [test, setTest] = useState<Awaited<ReturnType<typeof api2.testOpenRouterKey>> | null>(null)
  const [wsKey, setWsKey] = useState('')
  const [wsBusy, setWsBusy] = useState(false)
  const [wsTest, setWsTest] = useState<Awaited<ReturnType<typeof api2.testWavespeedKey>> | null>(null)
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
  const isMagi2 = s.videoModel === 'sand-ai/magi-2/reference-to-video'

  return (
    <>
      <section className="box">
        <div className="box-header">API Keys</div>
        <div className="box-body dialog-stack">
          <FormControl>
            <FormControl.Label>OpenRouter API key</FormControl.Label>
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
              <Button disabled={!data.openrouterKey || busy} onClick={async () => setTest(await api2.testOpenRouterKey())}>
                ทดสอบ
              </Button>
              {data.openrouterKey && (
                <Button
                  variant="danger"
                  disabled={busy}
                  onClick={async () => {
                    await api2.setOpenRouterKey(null)
                    setTest(null)
                    onChange()
                  }}
                >
                  ลบ key
                </Button>
              )}
            </div>
            <FormControl.Caption>
              ใช้กับโมเดลภาพและวิดีโอบน OpenRouter · เก็บที่ ~/.series-studio/credentials.json ไม่ส่งเข้า browser
            </FormControl.Caption>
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

          <FormControl>
            <FormControl.Label>WaveSpeed API key</FormControl.Label>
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
              <Button disabled={!data.wavespeedKey || wsBusy} onClick={async () => setWsTest(await api2.testWavespeedKey())}>
                ทดสอบ
              </Button>
              {data.wavespeedKey && (
                <Button
                  variant="danger"
                  disabled={wsBusy}
                  onClick={async () => {
                    await api2.setWavespeedKey(null)
                    setWsTest(null)
                    onChange()
                  }}
                >
                  ลบ key
                </Button>
              )}
            </div>
            <FormControl.Caption>
              ใช้กับโมเดลวิดีโอบน WaveSpeed AI (เช่น MAGI-2) · การทดสอบเช็คยอดเงินคงเหลือฟรี ไม่เสียเงิน
            </FormControl.Caption>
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

      {catErr && <Flash variant="warning">อ่านข้อมูลโมเดลจาก OpenRouter ไม่ได้: {catErr}</Flash>}

      <section className="box">
        <div className="box-header">สร้างภาพ (sheet, storyboard)</div>
        <div className="box-body">
          <div className="scene-grid">
            <FormControl>
              <FormControl.Label>Provider สร้างภาพ</FormControl.Label>
              <Select value={s.imageProvider} onChange={(e) => void set({ imageProvider: e.target.value as 'openrouter' | 'chatgpt' })}>
                {data.imageProviders.map((p) => (
                  <Select.Option key={p.id} value={p.id}>
                    {p.label}
                  </Select.Option>
                ))}
              </Select>
            </FormControl>
            <FormControl>
              <FormControl.Label>โมเดลสร้างภาพ</FormControl.Label>
              <Select value={s.imageModel} onChange={(e) => void set({ imageModel: e.target.value })}>
                {imageModelsForProvider.map((m) => (
                  <Select.Option key={m.id} value={m.id}>
                    {m.label} — {m.id}
                  </Select.Option>
                ))}
              </Select>
              {image && <FormControl.Caption>ราคา: {priceText(image.id, image.pricing)}</FormControl.Caption>}
            </FormControl>
          </div>
          {s.imageModel === 'openai/gpt-image-2.6-sunburst' && (
            <FormControl>
              <FormControl.Label>คุณภาพ (GPT Image)</FormControl.Label>
              <Select value={s.imageQuality} onChange={(e) => void set({ imageQuality: e.target.value })}>
                {['low', 'medium', 'high', 'xhigh', 'max'].map((q) => (
                  <Select.Option key={q} value={q}>{q}{q === 'high' ? ' (แนะนำสำหรับ sheet)' : ''}</Select.Option>
                ))}
              </Select>
              <FormControl.Caption>คิดเงินตาม token — คุณภาพสูงขึ้นแพงขึ้น ราคาจริงจะถูกบันทึกหลังเจนครั้งแรกและใช้เป็นราคาประมาณครั้งต่อไป</FormControl.Caption>
            </FormControl>
          )}
          {s.imageModel === 'chatgpt/gpt-image-2' && (
            <>
              <FormControl>
                <FormControl.Label>คุณภาพ (ChatGPT Image)</FormControl.Label>
                <Select value={['low', 'medium', 'high'].includes(s.imageQuality) ? s.imageQuality : 'high'} onChange={(e) => void set({ imageQuality: e.target.value })}>
                  {['low', 'medium', 'high'].map((q) => (
                    <Select.Option key={q} value={q}>{q}</Select.Option>
                  ))}
                </Select>
              </FormControl>
              <Flash variant={data.chat['openai-codex']?.signedIn ? 'default' : 'warning'}>
                สร้างภาพด้วยบัญชี ChatGPT ของคุณ (gpt-image-2) <b>ไม่ผ่าน OpenRouter และไม่คิดเงินเพิ่ม</b> แต่ใช้โควตาแพ็กเกจ ChatGPT · แนบภาพอ้างอิงได้สูงสุด 16 ภาพ
                <br />
                ต้องเข้าสู่ระบบแบบ <b>ChatGPT Codex</b> ในแท็บ AI ผู้ช่วย{data.chat['openai-codex']?.signedIn ? ' (เข้าสู่ระบบแล้ว)' : ' — ยังไม่ได้เข้าสู่ระบบ'}
                <br />
                ข้อจำกัด: เป็นช่องทางของ Codex ไม่ใช่ API สาธารณะ อาจเปลี่ยนได้ · ระบบเลือกขนาดและคุณภาพเองได้ (ทดสอบจริง: ขอ 16:9 ได้ 1672×941) · คุณภาพจริงอาจต่ำกว่าที่ขอ
              </Flash>
            </>
          )}
          {s.imageModel === 'bytedance-seed/seedream-5-5' && (
            <FormControl>
              <FormControl.Label>ความละเอียด (Seedream)</FormControl.Label>
              <Select value={s.imageResolution} onChange={(e) => void set({ imageResolution: e.target.value })}>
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
        <div className="box-header">ตรวจวิดีโออัตโนมัติ</div>
        <div className="box-body row-between">
          <div>
            <Text as="div" weight="semibold" id="review-label">ตรวจทุก take ใหม่กับ storyboard ทันทีที่เสร็จ</Text>
            <Text as="div" size="small" className="muted">
              ใช้ AI ผู้ช่วย (ChatGPT ที่เข้าสู่ระบบไว้) ดูภาพจากคลิปเทียบกับ storyboard และภาพหลัก — ใช้โควตา ChatGPT ไม่เสียเงิน · ปิดไว้ก็กดตรวจเองได้ที่ใต้วิดีโอของแต่ละซีน
            </Text>
          </div>
          <ToggleSwitch aria-labelledby="review-label" size="small" checked={s.autoReview} onClick={() => void set({ autoReview: !s.autoReview })} />
        </div>
      </section>

      <NotifySettings />

      <section className="box">
        <div className="box-header">โหมดทดสอบ</div>
        <div className="box-body row-between">
          <div>
            <Text as="div" weight="semibold" id="mock-label">ไม่เรียก API จริง (ไม่เสียเงิน)</Text>
            <Text as="div" size="small" className="muted">
              เปิดไว้เพื่อลองขั้นตอนทั้งหมด — ปุ่มสร้างภาพจะสร้างภาพสีเทาลายทางแทน มีป้าย "ทดสอบ"
            </Text>
          </div>
          <ToggleSwitch aria-labelledby="mock-label" size="small" checked={s.mockGeneration} onClick={() => void set({ mockGeneration: !s.mockGeneration })} />
        </div>
      </section>

      <section className="box">
        <div className="box-header">สร้างวิดีโอ</div>
        <div className="box-body">
          <div className="scene-grid">
            <FormControl>
              <FormControl.Label>Provider สร้างวิดีโอ</FormControl.Label>
              <Select value={s.videoProvider} onChange={(e) => void set({ videoProvider: e.target.value as 'openrouter' | 'wavespeed' })}>
                {data.videoProviders.map((p) => (
                  <Select.Option key={p.id} value={p.id}>
                    {p.label}
                  </Select.Option>
                ))}
              </Select>
            </FormControl>
            <FormControl>
              <FormControl.Label>โมเดลสร้างวิดีโอ</FormControl.Label>
              <Select value={s.videoModel} onChange={(e) => void set({ videoModel: e.target.value })}>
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
              ) : (
                video && (
                  <FormControl.Caption>
                    ยาว {video.durations[0]}–{video.durations[video.durations.length - 1]} วิ · {video.resolutions.join(' / ')} · สัดส่วน {video.aspectRatios.join(' ')} · ราคา: {priceText(video.id, video.pricing)}
                  </FormControl.Caption>
                )
              )}
            </FormControl>
          </div>
          <div className="scene-grid">
            <FormControl>
              <FormControl.Label>ความละเอียดเริ่มต้น</FormControl.Label>
              {isMagi2 ? (
                <Select value="1080p" disabled>
                  <Select.Option value="1080p">1080p (คงที่ตามโมเดล)</Select.Option>
                </Select>
              ) : (
                <>
                  <Select value={s.videoResolution} onChange={(e) => void set({ videoResolution: e.target.value })}>
                    {(video?.resolutions.length ? video.resolutions : ['480p', '720p', '1080p']).map((r) => (
                      <Select.Option key={r} value={r}>
                        {r}
                        {r === '480p' ? ' (draft — แนะนำ)' : ''}
                      </Select.Option>
                    ))}
                  </Select>
                  {video && !video.resolutions.includes(s.videoResolution) && (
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
            ตามวิธีที่ล็อกไว้: เจน draft 480p ก่อน take ที่ผ่านคือตัวจริง แล้วค่อย upscale (ไม่เจนใหม่ที่ความละเอียดสูง)
          </Text>
        </div>
      </section>

      <section className="box">
        <div className="box-header">Google Flow (ผ่านส่วนขยาย Chrome · ไม่บังคับ)</div>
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
      </section>
    </>
  )
}

// ---------------------------------------------------------------- ChatGPT
function ChatTab({ data, onChange }: { data: SettingsResponse; onChange: () => void }) {
  const s = data.settings
  const [login, setLogin] = useState<LoginStatus | null>(null)
  const [manual, setManual] = useState('')
  const [models, setModels] = useState<{ id: string; name: string; available: boolean }[] | null>(null)
  const [test, setTest] = useState<{ ok: boolean; text?: string; error?: string } | null>(null)
  const [testing, setTesting] = useState(false)
  const poll = useRef<ReturnType<typeof setInterval> | null>(null)
  const signedIn = data.chat[s.chatProvider]?.signedIn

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

  return (
    <>
      <AgentPicker data={data} onChange={onChange} />
      <section className="box">
        <div className="box-header">บัญชี ChatGPT สำหรับ AI ผู้ช่วยในตัวและปุ่ม "สร้าง prompt แนะนำ"</div>
        <div className="box-body">
          <FormControl>
            <FormControl.Label>วิธีเข้าสู่ระบบ</FormControl.Label>
            <Select value={s.chatProvider} onChange={(e) => void api2.updateSettings({ chatProvider: e.target.value as 'openai' }).then(onChange)}>
              {data.chatProviders.map((p) => (
                <Select.Option key={p.id} value={p.id}>
                  {p.label}
                </Select.Option>
              ))}
            </Select>
            <FormControl.Caption>{data.chatProviders.find((p) => p.id === s.chatProvider)?.hint} · ต้องมีแพ็กเกจ ChatGPT Plus หรือ Pro · ใช้ส่วนตัวเท่านั้น</FormControl.Caption>
          </FormControl>

          <div className="row-between">
            <div className="row-gap">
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
            {signedIn ? (
              <Button leadingVisual={SignOutIcon} onClick={async () => { await api2.logout(s.chatProvider); onChange() }}>
                ออกจากระบบ
              </Button>
            ) : (
              <Button variant="primary" leadingVisual={SignInIcon} onClick={() => void begin()} disabled={login?.state === 'waiting' || login?.state === 'exchanging'}>
                เข้าสู่ระบบด้วย ChatGPT
              </Button>
            )}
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

          <FormControl>
            <FormControl.Label>โมเดลแชต</FormControl.Label>
            {!models ? (
              <Spinner size="small" />
            ) : (
              <Select value={s.chatModel} onChange={(e) => void api2.updateSettings({ chatModel: e.target.value }).then(onChange)}>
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

          <div className="row-gap">
            <Button leadingVisual={SyncIcon} disabled={!signedIn || testing} onClick={async () => { setTesting(true); setTest(await api2.testChat()); setTesting(false) }}>
              {testing ? 'กำลังทดสอบ…' : 'ทดสอบการคุย'}
            </Button>
          </div>
          {test && (test.ok ? <Flash variant="success">{test.text}</Flash> : <Flash variant="danger">{test.error}</Flash>)}
        </div>
      </section>
      {data.mcp && <McpBox url={data.mcp.url} appDir={data.mcp.appDir} />}
    </>
  )
}

/** Which agent answers in the chat: the built-in assistant (ChatGPT) or an outside agent over ACP. */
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
      <div className="box-header">Agent ที่ตอบในแชต</div>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          เลือกได้ว่าจะให้ใครตอบในแชตของแต่ละเรื่อง agent ภายนอกเชื่อมผ่าน ACP และใช้ข้อมูลเรื่องผ่าน MCP ของแอป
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

/** How to let an outside agent (Claude Code, Codex, OpenCode …) use this app through MCP. */
function McpBox({ url, appDir }: { url: string; appDir: string }) {
  const stdio = `npm --prefix ${appDir} run --silent mcp`
  const noop = () => undefined
  return (
    <section className="box">
      <div className="box-header">เชื่อม agent อื่นผ่าน MCP (ไม่บังคับ)</div>
      <div className="box-body">
        <Text as="p" size="small" className="muted box-note">
          ให้ agent ที่คุณใช้อยู่ (Claude Code, Codex, OpenCode, Antigravity, Pi …) อ่านเรื่อง ตัวละคร ซีน ภาพหลัก และกฎในคลังความรู้ได้ และเสนอการแก้ไขเป็นการ์ดในแชตของแอปให้คุณกดอนุมัติ
          — agent บันทึกเอง สั่งเจนภาพหรือวิดีโอ หรือใช้เงินไม่ได้ · ใช้ได้เฉพาะในเครื่องนี้ และต้องเปิดแอป (npm run dev) ไว้
        </Text>
        <PromptBox label="URL (Streamable HTTP)" value={url} rows={1} onChange={noop} />
        <PromptBox label="Claude Code" value={`claude mcp add --transport http series-studio ${url}`} rows={1} onChange={noop} />
        <PromptBox label="Codex" value={`codex mcp add series-studio -- ${stdio}`} rows={1} onChange={noop} />
        <PromptBox label="OpenCode (opencode.json)" value={JSON.stringify({ mcp: { 'series-studio': { type: 'remote', url } } }, null, 2)} rows={5} onChange={noop} />
        <PromptBox label="agent ที่รับแค่คำสั่ง (stdio)" value={stdio} rows={1} onChange={noop} />
        <Text as="p" size="small" className="muted box-note">เพิ่ม <code>?series=&lt;id ของเรื่อง&gt;</code> ท้าย URL (หรือ <code>-- --series &lt;id&gt;</code> ท้ายคำสั่ง stdio) เพื่อจำกัดให้ agent เห็นแค่เรื่องเดียว</Text>
      </div>
    </section>
  )
}

/** Per-browser: toast in the app, and the OS notification while the app is in the background. */
function NotifySettings() {
  const [pref, setPref] = useState(readNotifyPref)
  const [perm, setPerm] = useState(systemPermission)
  const [tried, setTried] = useState(false)
  const set = (p: NotifyPref) => { setPref(p); writeNotifyPref(p) }
  const ask = async () => {
    if (!('Notification' in window)) return
    setPerm(await Notification.requestPermission())
    setTried(true)
  }
  const test = () =>
    showSystemNotification(
      { type: 'generation', id: `test-${Date.now()}`, status: 'done', media: 'video', what: 'วิดีโอ', title: 'นี่คือการแจ้งเตือนตัวอย่าง', series: 'Series Studio', url: '/settings', mock: true, error: null, at: new Date().toISOString() },
      () => undefined,
    )
  return (
    <section className="box" id="notify">
      <div className="box-header">แจ้งเตือนเมื่อสร้างเสร็จ</div>
      <div className="box-body dialog-stack">
        <div className="row-between">
          <div>
            <Text as="div" weight="semibold" id="toast-label">แสดงกล่องแจ้งในแอป</Text>
            <Text as="div" size="small" className="muted">มุมขวาล่าง เมื่อภาพหรือวิดีโอของทุกเรื่องสร้างเสร็จหรือไม่สำเร็จ มีลิงก์ไปที่ซีนหรือตัวละครนั้น</Text>
          </div>
          <ToggleSwitch aria-labelledby="toast-label" size="small" checked={pref.toast} onClick={() => set({ ...pref, toast: !pref.toast })} />
        </div>
        <div className="row-between">
          <div>
            <Text as="div" weight="semibold" id="system-label">แจ้งเตือนของเบราว์เซอร์ตอนไม่ได้ดูแอป</Text>
            <Text as="div" size="small" className="muted">
              เมื่อสลับไปแท็บหรือโปรแกรมอื่น จะเด้งแจ้งเตือนของระบบ และชื่อแท็บขึ้นจำนวนงานที่เสร็จ เช่น "(2) Series Studio" · กดแจ้งเตือนเพื่อกลับมาที่ซีนนั้น
            </Text>
          </div>
          <ToggleSwitch aria-labelledby="system-label" size="small" checked={pref.system} onClick={() => set({ ...pref, system: !pref.system })} />
        </div>
        {pref.system && (
          perm === 'unsupported' ? (
            <Flash variant="warning">เบราว์เซอร์นี้ไม่รองรับการแจ้งเตือน — ยังมีกล่องแจ้งในแอปและตัวเลขบนชื่อแท็บ</Flash>
          ) : perm === 'granted' ? (
            <div className="row-gap">
              <Text size="small" className="success">เบราว์เซอร์อนุญาตแล้ว</Text>
              <Button size="small" onClick={test}>ลองแจ้งเตือน</Button>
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
    </section>
  )
}
