// Runs inside Google Flow. Only does what the side panel asks, in the user's own tab:
//   fill  → put the prompt into Flow's prompt box and try to attach the reference images
//   video → hand back the newest video on the page
// It never presses Generate and never touches the reCAPTCHA: the user generates in Flow themselves.
;(() => {
  if (window.__seriesStudioFlow) return
  window.__seriesStudioFlow = true

  const sleep = (ms) => new Promise((r) => setTimeout(r, ms))
  const promptBox = () => document.querySelector('.ProseMirror[contenteditable="true"]') || document.querySelector('[contenteditable="true"][role="textbox"]')

  function dataUrlToFile(dataUrl, name) {
    const [head, b64] = dataUrl.split(',')
    const type = (head.match(/data:([^;]+)/) || [])[1] || 'image/png'
    const bin = atob(b64)
    const bytes = new Uint8Array(bin.length)
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i)
    const ext = type.split('/')[1] || 'png'
    return new File([bytes], `${name.replace(/[^\w฀-๿.-]+/g, '_')}.${ext}`, { type })
  }

  function fillPrompt(text) {
    const box = promptBox()
    if (!box) return 'ไม่พบช่องพิมพ์ prompt ของ Flow — เปิดหน้าโปรเจ็กต์ใน Flow ก่อน'
    box.focus()
    // replace whatever is there: select all, then paste as plain text (ProseMirror handles paste events)
    document.execCommand('selectAll')
    const dt = new DataTransfer()
    dt.setData('text/plain', text)
    const pasted = box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
    if (pasted && !box.innerText.includes(text.slice(0, 20))) document.execCommand('insertText', false, text)
    return box.innerText.includes(text.slice(0, 20)) ? null : 'ใส่ prompt ไม่สำเร็จ — คัดลอกจากแผงแล้ววางเอง'
  }

  async function attachImages(images) {
    if (!images.length) return { attached: 0 }
    const files = images.map((im) => dataUrlToFile(im.dataUrl, im.name))
    const dt = new DataTransfer()
    files.forEach((f) => dt.items.add(f))
    // 1) a file input that is already on the page
    let input = document.querySelector('input[type="file"]')
    // 2) open Flow's "add media" menu, which creates one (UI navigation only)
    if (!input) {
      const addBtn = [...document.querySelectorAll('button')].find((b) => /เพิ่มสื่อ|add media/i.test(b.getAttribute('aria-label') || ''))
      if (addBtn) {
        addBtn.click()
        for (let i = 0; i < 20 && !input; i++) {
          await sleep(100)
          input = document.querySelector('input[type="file"]')
        }
        // no input appeared: close the menu rather than open the computer's file picker
        if (!input) document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
      }
    }
    if (input) {
      try {
        input.files = dt.files
        input.dispatchEvent(new Event('change', { bubbles: true }))
        document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
        return { attached: files.length, via: 'upload' }
      } catch {
        /* fall through to paste */
      }
    }
    // 3) paste the images into the prompt box
    const box = promptBox()
    if (box) {
      box.focus()
      box.dispatchEvent(new ClipboardEvent('paste', { clipboardData: dt, bubbles: true, cancelable: true }))
      return { attached: files.length, via: 'paste', unsure: true }
    }
    return { attached: 0 }
  }

  async function newestVideo() {
    const vids = [...document.querySelectorAll('video')].filter((v) => v.currentSrc || v.src)
    if (!vids.length) return { error: 'ยังไม่เห็นวิดีโอบนหน้า — เปิดคลิปที่สร้างเสร็จใน Flow ให้เล่นได้ก่อน แล้วกดใหม่' }
    // prefer the clip that is open (largest on screen), else the last one in the page
    const v = vids.slice().sort((a, b) => b.clientWidth * b.clientHeight - a.clientWidth * a.clientHeight)[0]
    const src = v.currentSrc || v.src
    if (src.startsWith('blob:')) {
      const blob = await (await fetch(src)).blob()
      const dataUrl = await new Promise((res) => { const fr = new FileReader(); fr.onload = () => res(fr.result); fr.readAsDataURL(blob) })
      return { dataUrl }
    }
    return { url: src }
  }

  chrome.runtime.onMessage.addListener((msg, _sender, reply) => {
    ;(async () => {
      try {
        if (msg.type === 'fill') {
          const promptError = fillPrompt(msg.prompt)
          const img = await attachImages(msg.images || [])
          reply({ ok: !promptError, promptError, ...img })
        } else if (msg.type === 'video') {
          reply({ ok: true, ...(await newestVideo()) })
        } else if (msg.type === 'here') {
          reply({ ok: true, hasPromptBox: !!promptBox() })
        }
      } catch (e) {
        reply({ ok: false, error: String(e && e.message ? e.message : e) })
      }
    })()
    return true
  })
})()
