// Side panel beside Google Flow: lists Flow jobs from Series Studio and drives the Flow tab on the user's click.
const $ = (s) => document.querySelector(s)
const send = (msg) => chrome.runtime.sendMessage(msg)
const state = { messages: {} }

async function flowTab() {
  const [tab] = await chrome.tabs.query({ active: true, lastFocusedWindow: true })
  if (!tab || !/^https:\/\/(flow\.google\.com|labs\.google\/fx)\//.test(tab.url || '')) throw new Error('เปิดแท็บ Google Flow (หน้าโปรเจ็กต์) ให้อยู่ด้านหน้าก่อน')
  return tab
}
async function toTab(msg) {
  const tab = await flowTab()
  try {
    return await chrome.tabs.sendMessage(tab.id, msg)
  } catch {
    throw new Error('ยังเชื่อมกับหน้า Flow ไม่ได้ — รีเฟรชหน้า Flow หนึ่งครั้งแล้วลองใหม่')
  }
}

function say(id, text, kind = 'ok') {
  state.messages[id] = { text, kind }
  render()
}

async function fill(job) {
  say(job.id, 'กำลังเตรียมภาพอ้างอิง…', 'warn')
  try {
    const refs = job.refs.length ? (await send({ type: 'refs', refs: job.refs })).images || [] : []
    const r = await toTab({ type: 'fill', prompt: job.prompt, images: refs })
    if (!r.ok) return say(job.id, r.promptError || r.error || 'ใส่ไม่สำเร็จ', 'bad')
    const imgText = !refs.length ? '' : r.attached ? ` · แนบภาพ ${r.attached} ภาพ${r.unsure ? ' (ตรวจในช่อง Flow ว่าภาพขึ้นครบไหม ถ้าไม่ขึ้นให้ลากภาพจากแผงนี้ไปวาง)' : ''}` : ' · แนบภาพอัตโนมัติไม่ได้ — ลากภาพจากแผงนี้ไปวางในช่องของ Flow'
    say(job.id, `ใส่ prompt แล้ว${imgText} · ตรวจรุ่น สัดส่วน ความยาว แล้วกด Generate ใน Flow เอง`, r.unsure || (refs.length && !r.attached) ? 'warn' : 'ok')
  } catch (e) {
    say(job.id, e.message, 'bad')
  }
}

async function sendBack(job) {
  say(job.id, 'กำลังหาวิดีโอในหน้า Flow…', 'warn')
  try {
    const v = await toTab({ type: 'video' })
    if (!v.error) {
      const r = await send({ type: 'result', id: job.id, dataUrl: v.dataUrl, url: v.url })
      if (r.ok) {
        say(job.id, `ส่งกลับแล้วเป็น ${r.take.name} ในซีน`, 'ok')
        return load()
      }
    }
  } catch {
    /* fall back to the download */
  }
  // Flow shows clips on a canvas: take the clip from the user's own download instead
  await send({ type: 'arm', id: job.id })
  say(job.id, 'กดปุ่ม "ดาวน์โหลดสื่อ" ของคลิปนั้นใน Flow ภายใน 5 นาที — ส่วนขยายจะส่งไฟล์ที่ดาวน์โหลดกลับเข้าแอปให้เอง (ถ้าไม่ได้ ใช้ "นำเข้าวิดีโอ" ในแอปกับไฟล์ที่ดาวน์โหลด)', 'warn')
}

chrome.runtime.onMessage.addListener((msg) => {
  if (msg.type !== 'captured') return
  if (msg.ok) say(msg.id, `ส่งกลับแล้วเป็น ${msg.take.name} ในซีน`, 'ok')
  else say(msg.id, `จับไฟล์ไม่สำเร็จ: ${msg.error} — ใช้ "นำเข้าวิดีโอ" ในแอปกับไฟล์ที่ดาวน์โหลดแทน`, 'bad')
  load()
})

let jobs = []
function render() {
  const el = $('#jobs')
  if (!jobs.length) {
    el.innerHTML = '<p class="muted">ยังไม่มีงาน — ในแอป เปิดซีนแล้วกด "ส่งไป Google Flow"</p>'
    return
  }
  el.innerHTML = ''
  for (const j of jobs) {
    const card = document.createElement('section')
    card.className = `job ${j.status}`
    const m = state.messages[j.id]
    card.innerHTML = `
      <h3></h3>
      <div class="meta"></div>
      <div class="prompt"></div>
      <div class="refs"></div>
      <div class="row"></div>
      ${m ? `<div class="msg ${m.kind}"></div>` : ''}`
    card.querySelector('h3').textContent = j.title
    card.querySelector('.meta').textContent = `${j.duration ?? '?'} วิ · ${j.aspect} · ภาพอ้างอิง ${j.refs.length} · ${j.status === 'waiting' ? 'รอทำใน Flow' : j.status === 'done' ? 'ได้วิดีโอแล้ว' : 'ยกเลิกแล้ว'}`
    card.querySelector('.prompt').textContent = j.prompt
    if (m) card.querySelector('.msg').textContent = m.text
    const refs = card.querySelector('.refs')
    for (const r of j.refs) {
      const f = document.createElement('figure')
      const img = document.createElement('img')
      img.alt = r.name
      img.title = 'ลากไปวางในช่องของ Flow ได้'
      void base().then((b) => (img.src = b + r.url))
      const cap = document.createElement('figcaption')
      cap.textContent = r.name
      f.append(img, cap)
      refs.append(f)
    }
    const row = card.querySelector('.row')
    const btn = (label, fn, cls = '') => {
      const b = document.createElement('button')
      b.type = 'button'
      b.textContent = label
      b.className = cls
      b.onclick = fn
      row.append(b)
    }
    if (j.status === 'waiting') {
      btn('ใส่ลงใน Flow', () => fill(j), 'primary')
      btn('ส่งวิดีโอกลับ', () => sendBack(j))
      btn('คัดลอก prompt', async () => { await navigator.clipboard.writeText(j.prompt); say(j.id, 'คัดลอกแล้ว') })
      btn('ยกเลิก', async () => { await send({ type: 'cancel', id: j.id }); load() })
    }
    el.append(card)
  }
}

const base = async () => (await chrome.storage.local.get('base')).base || 'http://127.0.0.1:5181'

async function load() {
  const ping = await send({ type: 'ping' }).catch(() => ({ ok: false }))
  const conn = $('#conn')
  conn.textContent = ping.ok ? 'เชื่อมแอปแล้ว' : 'ติดต่อแอปไม่ได้ — เปิด npm run dev'
  conn.className = `pill ${ping.ok ? 'ok' : 'bad'}`
  if (!ping.ok) return
  const r = await send({ type: 'jobs' })
  jobs = r.jobs || []
  render()
}

$('#saveBase').onclick = async () => {
  const v = $('#base').value.trim().replace(/\/$/, '')
  await chrome.storage.local.set({ base: v || 'http://127.0.0.1:5181' })
  load()
}
void base().then((b) => ($('#base').value = b))
load()
setInterval(load, 5000)
