import { useEffect, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { Button, Checkbox, Dialog, Flash, FormControl, Select, Spinner, Text, TextInput, Textarea } from '@primer/react'
import { AlertIcon, CheckCircleFillIcon, SparklesFillIcon, UnmuteIcon } from '@primer/octicons-react'
import { api3, fileUrl, type AudioGenInput, type AudioModelInfo, type AudioPlan, type Generation } from '../api.ts'
import type { Asset } from '../../../shared/types.ts'

const usd = (n: number | null | undefined) => (n == null ? '—' : `$${n.toFixed(4)}`)

function defaultMode(category: unknown): 'tts' | 'sfx' | 'bgm' {
  const s = String(category ?? '')
  if (/ดนตรี|bgm/i.test(s)) return 'bgm'
  if (/ประกอบ|sfx|บรรยากาศ|ambient/i.test(s)) return 'sfx'
  return 'tts'
}

export function GenerateAudioDialog({
  asset,
  onDone,
  onClose,
}: {
  asset: Asset
  onDone: () => void
  onClose: () => void
}) {
  const [models, setModels] = useState<AudioModelInfo[]>([])
  const [mode, setMode] = useState<'tts' | 'sfx' | 'bgm'>(() => defaultMode(asset.data.category))
  const [model, setModel] = useState('')

  const desc = String(asset.data.description ?? '').trim()
  const mood = String(asset.data.mood ?? '').trim()
  const [text, setText] = useState('')
  const [prompt, setPrompt] = useState(desc)
  const [tags, setTags] = useState([desc, mood].filter(Boolean).join(', '))
  const [lyrics, setLyrics] = useState('')
  const [voiceId, setVoiceId] = useState('')
  const [voiceDescription, setVoiceDescription] = useState('')
  const [referenceText, setReferenceText] = useState('')
  const [emotion, setEmotion] = useState('neutral')
  const [speed, setSpeed] = useState(1)
  const [pitch, setPitch] = useState(0)
  const [stability, setStability] = useState(0.5)
  const [duration, setDuration] = useState(() => (defaultMode(asset.data.category) === 'bgm' ? 30 : 5))
  const [loop, setLoop] = useState(false)
  const [promptInfluence, setPromptInfluence] = useState(0.3)

  const [plan, setPlan] = useState<AudioPlan | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [gen, setGen] = useState<Generation | null>(null)
  const [elapsed, setElapsed] = useState(0)
  const timer = useRef<ReturnType<typeof setInterval> | null>(null)

  useEffect(() => {
    api3
      .audioModels()
      .then((list) => {
        setModels(list)
        const first = list.find((m) => m.mode === mode) ?? list[0]
        if (first) {
          setModel(first.id)
          if (first.voices?.length) setVoiceId(first.voices[0])
        }
      })
      .catch((e: Error) => setErr(e.message))
    return () => { if (timer.current) clearInterval(timer.current) }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [])

  const modeModels = models.filter((m) => m.mode === mode)
  const info = models.find((m) => m.id === model)

  const switchMode = (nextMode: 'tts' | 'sfx' | 'bgm') => {
    setMode(nextMode)
    const first = models.find((m) => m.mode === nextMode)
    if (first) {
      setModel(first.id)
      setVoiceId(first.voices?.[0] ?? '')
    }
    if (nextMode === 'sfx' && duration > 30) setDuration(5)
    if (nextMode === 'bgm' && duration < 5) setDuration(30)
  }

  const inputPayload: AudioGenInput = {
    model,
    text,
    prompt,
    tags,
    lyrics,
    voiceId,
    voiceDescription,
    referenceText,
    emotion,
    speed,
    pitch,
    stability,
    duration,
    loop,
    promptInfluence,
  }

  useEffect(() => {
    if (!model || gen) return
    const t = setTimeout(() => {
      api3.planAudio(asset.id, inputPayload).then(setPlan).catch((e: Error) => setErr(e.message))
    }, 180)
    return () => clearTimeout(t)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [asset.id, model, mode, text, prompt, tags, lyrics, voiceId, voiceDescription, referenceText, emotion, speed, pitch, stability, duration, loop, promptInfluence, gen])

  const start = async () => {
    if (!plan) return
    setErr(null)
    try {
      const g = await api3.startAudio(asset.id, inputPayload)
      setGen(g)
      const t0 = Date.now()
      timer.current = setInterval(async () => {
        setElapsed(Math.floor((Date.now() - t0) / 1000))
        const cur = await api3.generation(g.id)
        setGen(cur)
        if (cur.status !== 'running') {
          if (timer.current) clearInterval(timer.current)
          if (cur.status === 'done') onDone()
        }
      }, 1500)
    } catch (e) {
      setErr((e as Error).message)
    }
  }

  const running = gen?.status === 'running'
  const blocked = !plan || plan.problems.length > 0

  return (
    <Dialog
      title={<><SparklesFillIcon /> สร้างเสียงด้วย AI · {asset.name}</>}
      width="xlarge"
      onClose={() => { if (!running) onClose() }}
      footerButtons={
        gen
          ? [{ content: running ? 'กำลังสร้าง…' : 'ปิด', onClick: onClose, disabled: running, buttonType: running ? 'default' : 'primary' }]
          : [
              { content: 'ยกเลิก', onClick: onClose },
              {
                content: plan?.mock ? 'สร้างเสียงทดสอบ (ไม่เสียเงิน)' : `ยืนยันสร้างเสียง · ประมาณ ${usd(plan?.estimate.usd)}`,
                leadingVisual: SparklesFillIcon,
                buttonType: plan?.mock ? 'primary' : 'danger',
                onClick: start,
                disabled: blocked,
              },
            ]
      }
    >
      {err && <Flash variant="danger">{err}</Flash>}
      {!gen ? (
        <div className="dialog-stack">
          <div className="row-gap wrap">
            {([
              ['tts', 'เสียงพูด (TTS / Clone)'],
              ['sfx', 'เสียงเอฟเฟกต์ (SFX / Ambient)'],
              ['bgm', 'เพลงประกอบ (BGM)'],
            ] as const).map(([m, label]) => (
              <Button key={m} size="small" variant={mode === m ? 'primary' : 'default'} onClick={() => switchMode(m)}>
                {label}
              </Button>
            ))}
          </div>

          <FormControl>
            <FormControl.Label>โมเดล (WaveSpeed AI)</FormControl.Label>
            <Select
              value={model}
              onChange={(e) => {
                const id = e.target.value
                setModel(id)
                const next = models.find((x) => x.id === id)
                if (next?.voices?.length) setVoiceId(next.voices[0])
              }}
            >
              {modeModels.map((m) => (
                <Select.Option key={m.id} value={m.id}>
                  {m.label}
                </Select.Option>
              ))}
            </Select>
            {info && <FormControl.Caption>{info.priceNote}</FormControl.Caption>}
          </FormControl>

          {mode === 'tts' && (
            <>
              <FormControl>
                <FormControl.Label>ข้อความบทพูด (Text)</FormControl.Label>
                <Textarea block rows={4} value={text} onChange={(e) => setText(e.target.value)} placeholder="พิมพ์บทพูดที่ต้องการให้ AI พูด..." />
              </FormControl>
              {model === 'wavespeed-ai/omnivoice/text-to-speech' && (
                <div className="scene-grid">
                  <FormControl>
                    <FormControl.Label>ลักษณะเสียง (ไม่บังคับ)</FormControl.Label>
                    <TextInput block value={voiceDescription} onChange={(e) => setVoiceDescription(e.target.value)} placeholder="เช่น female, warm, low pitch, calm" />
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>ความเร็ว ({speed}x)</FormControl.Label>
                    <TextInput type="number" step={0.1} min={0.5} max={2} value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value) || 1)} />
                  </FormControl>
                </div>
              )}
              {model === 'wavespeed-ai/omnivoice/voice-clone' && (
                <div className="scene-grid">
                  <FormControl>
                    <FormControl.Label>คำถอดเสียงต้นแบบ (ไม่บังคับ ช่วยให้โคลนแม่นขึ้น)</FormControl.Label>
                    <TextInput block value={referenceText} onChange={(e) => setReferenceText(e.target.value)} placeholder="ข้อความที่พูดในไฟล์เสียงหลัก" />
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>ความเร็ว ({speed}x)</FormControl.Label>
                    <TextInput type="number" step={0.1} min={0.5} max={2} value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value) || 1)} />
                  </FormControl>
                </div>
              )}
              {model === 'minimax/speech-2.6-hd' && (
                <div className="scene-grid">
                  <FormControl>
                    <FormControl.Label>เสียง (Voice)</FormControl.Label>
                    <Select value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                      {(info?.voices ?? []).map((v) => <Select.Option key={v} value={v}>{v}</Select.Option>)}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>อารมณ์ (Emotion)</FormControl.Label>
                    <Select value={emotion} onChange={(e) => setEmotion(e.target.value)}>
                      {(info?.emotions ?? []).map((em) => <Select.Option key={em} value={em}>{em}</Select.Option>)}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>ความเร็ว ({speed}x)</FormControl.Label>
                    <TextInput type="number" step={0.1} min={0.5} max={2} value={String(speed)} onChange={(e) => setSpeed(Number(e.target.value) || 1)} />
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>ระดับเสียง Pitch ({pitch})</FormControl.Label>
                    <TextInput type="number" step={1} min={-12} max={12} value={String(pitch)} onChange={(e) => setPitch(Number(e.target.value) || 0)} />
                  </FormControl>
                </div>
              )}
              {model === 'elevenlabs/eleven-v3' && (
                <div className="scene-grid">
                  <FormControl>
                    <FormControl.Label>เสียง (Voice)</FormControl.Label>
                    <Select value={voiceId} onChange={(e) => setVoiceId(e.target.value)}>
                      {(info?.voices ?? []).map((v) => <Select.Option key={v} value={v}>{v}</Select.Option>)}
                    </Select>
                  </FormControl>
                  <FormControl>
                    <FormControl.Label>ความนิ่งเสียง Stability ({stability})</FormControl.Label>
                    <TextInput type="number" step={0.1} min={0} max={1} value={String(stability)} onChange={(e) => setStability(Number(e.target.value) || 0.5)} />
                  </FormControl>
                </div>
              )}
            </>
          )}

          {mode === 'sfx' && (
            <>
              <FormControl>
                <FormControl.Label>คำบรรยายเสียง (Prompt ภาษาอังกฤษ)</FormControl.Label>
                <Textarea block rows={3} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="เช่น Soft rain tapping on cafe glass window, distant thunder" />
              </FormControl>
              <div className="scene-grid">
                <FormControl>
                  <FormControl.Label>ความยาว (0.5–30 วินาที)</FormControl.Label>
                  <TextInput type="number" step={0.5} min={0.5} max={30} value={String(duration)} onChange={(e) => setDuration(Number(e.target.value) || 5)} />
                </FormControl>
                <FormControl>
                  <FormControl.Label>Prompt Influence (0–1)</FormControl.Label>
                  <TextInput type="number" step={0.1} min={0} max={1} value={String(promptInfluence)} onChange={(e) => setPromptInfluence(Number(e.target.value) || 0.3)} />
                </FormControl>
              </div>
              <label className="check-chip">
                <Checkbox checked={loop} onChange={(e) => setLoop(e.target.checked)} />
                <span>ทำเสียงแบบวนลูป (Loop)</span>
              </label>
            </>
          )}

          {mode === 'bgm' && (
            <>
              <FormControl>
                <FormControl.Label>แนวเพลง / เครื่องดนตรี / อารมณ์ (Tags ภาษาอังกฤษ)</FormControl.Label>
                <TextInput block value={tags} onChange={(e) => setTags(e.target.value)} placeholder="เช่น warm acoustic guitar, lo-fi piano, gentle romantic, instrumental" />
              </FormControl>
              <FormControl>
                <FormControl.Label>เนื้อเพลง (ไม่บังคับ — เว้นว่างสำหรับเพลงบรรเลง)</FormControl.Label>
                <Textarea block rows={3} value={lyrics} onChange={(e) => setLyrics(e.target.value)} placeholder="[Verse] ..." />
              </FormControl>
              <FormControl>
                <FormControl.Label>ความยาว (5–240 วินาที)</FormControl.Label>
                <TextInput type="number" step={5} min={5} max={240} value={String(duration)} onChange={(e) => setDuration(Number(e.target.value) || 30)} />
              </FormControl>
            </>
          )}

          {plan && (
            <>
              {plan.mock ? (
                <Flash variant="success">
                  <CheckCircleFillIcon /> โหมดทดสอบเปิดอยู่ — จะสร้างไฟล์เสียงตัวอย่างในเครื่อง ไม่เรียก WaveSpeed AI และไม่เสียเงิน (<Link to="/settings#models">ตั้งค่า</Link>)
                </Flash>
              ) : (
                <Flash variant="warning">
                  <AlertIcon /> กดยืนยันแล้วจะส่งงานให้ WaveSpeed AI และ<b>เสียเงินจริง</b> ประมาณ {usd(plan.estimate.usd)}
                </Flash>
              )}
              {plan.problems.map((p) => (
                <Flash key={p} variant="danger">{p}</Flash>
              ))}
            </>
          )}
        </div>
      ) : (
        <div className="dialog-stack">
          {gen.status === 'running' && (
            <div className="row-gap">
              <Spinner />
              <Text>กำลังสร้างเสียง ({elapsed} วิ)…</Text>
            </div>
          )}
          {gen.status === 'error' && <Flash variant="danger">ไม่สำเร็จ: {gen.error}</Flash>}
          {gen.status === 'done' && gen.output && (
            <>
              <Flash variant="success">
                <CheckCircleFillIcon /> สร้างเสียงสำเร็จ{gen.cost != null ? ` · ค่าใช้จ่ายจริง $${gen.cost.toFixed(4)}` : ''}
              </Flash>
              <div className="row-gap">
                <UnmuteIcon size={16} />
                <audio controls src={fileUrl(gen.output)} className="audio-player" />
              </div>
            </>
          )}
        </div>
      )}
    </Dialog>
  )
}
