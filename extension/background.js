// Talks to the Series Studio server on this computer (host permission, so no CORS) for the side panel.
chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true }).catch(() => {})

const base = async () => (await chrome.storage.local.get('base')).base || 'http://127.0.0.1:5181'

const toDataUrl = async (res) => {
  const buf = new Uint8Array(await res.arrayBuffer())
  let bin = ''
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000))
  return `data:${res.headers.get('content-type') || 'application/octet-stream'};base64,${btoa(bin)}`
}

// "send video back": Flow draws clips on a canvas, so the clip is taken from the user's own download instead.
// After the side panel arms a job, the next video download (the user presses Flow's download button) is fetched
// and sent to Series Studio; the download itself carries on normally.
let armed = null // { id, until }
const isVideo = (d) => /^video\//.test(d.mime || '') || /\.(mp4|webm|mov)(\?|$)/i.test(d.finalUrl || d.url || '') || /\.(mp4|webm|mov)$/i.test(d.filename || '')
chrome.downloads.onCreated.addListener(async (d) => {
  if (!armed || Date.now() > armed.until) return (armed = null)
  const url = d.finalUrl || d.url
  if (!/^https?:/.test(url || '')) return // blob:/data: downloads cannot be re-read here
  // the mime is not always known yet; accept googleusercontent/storage links from Flow too
  if (!isVideo(d) && !/googleusercontent\.com|storage\.googleapis\.com|flow\.google\.com/.test(url)) return
  const job = armed
  armed = null
  let result
  try {
    const blob = await (await fetch(url, { credentials: 'include' })).blob()
    const r = await fetch(`${await base()}/api/flow/jobs/${job.id}/result`, { method: 'POST', headers: { 'Content-Type': blob.type || 'video/mp4' }, body: blob })
    const data = await r.json().catch(() => ({}))
    result = r.ok ? { ok: true, take: data } : { ok: false, error: data.error || `HTTP ${r.status}` }
  } catch (e) {
    result = { ok: false, error: String(e && e.message ? e.message : e) }
  }
  chrome.runtime.sendMessage({ type: 'captured', id: job.id, ...result }).catch(() => {})
})

chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
  ;(async () => {
    try {
      const b = await base()
      if (msg.type === 'ping') {
        const r = await fetch(`${b}/api/flow/ping`)
        return reply({ ok: r.ok })
      }
      if (msg.type === 'jobs') {
        const r = await fetch(`${b}/api/flow/jobs`)
        return reply({ ok: r.ok, jobs: r.ok ? await r.json() : [] })
      }
      if (msg.type === 'refs') {
        // reference images as data URLs, to hand to the Flow page
        const out = []
        for (const ref of msg.refs) out.push({ name: ref.name, dataUrl: await toDataUrl(await fetch(`${b}${ref.url}`)) })
        return reply({ ok: true, images: out })
      }
      if (msg.type === 'arm') {
        armed = { id: msg.id, until: Date.now() + 5 * 60_000 }
        return reply({ ok: true })
      }
      if (msg.type === 'cancel') {
        await fetch(`${b}/api/flow/jobs/${msg.id}/cancel`, { method: 'POST' })
        return reply({ ok: true })
      }
      if (msg.type === 'result') {
        // the clip arrives as a data URL (from the Flow page) or as a URL the extension may fetch
        const blob = msg.dataUrl ? await (await fetch(msg.dataUrl)).blob() : await (await fetch(msg.url, { credentials: 'include' })).blob()
        const r = await fetch(`${b}/api/flow/jobs/${msg.id}/result`, { method: 'POST', headers: { 'Content-Type': blob.type || 'video/mp4' }, body: blob })
        const data = await r.json().catch(() => ({}))
        return reply(r.ok ? { ok: true, take: data } : { ok: false, error: data.error || `HTTP ${r.status}` })
      }
      reply({ ok: false, error: 'unknown message' })
    } catch (e) {
      reply({ ok: false, error: String(e && e.message ? e.message : e) })
    }
  })()
  return true
})
