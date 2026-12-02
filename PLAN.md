# Series Studio — แผนสร้างแอป (ร่าง v1, 2026-11-29)

เว็บแอปในเครื่อง (localhost) สำหรับสร้างซีรีส์ AI ตั้งแต่ชื่อเรื่อง → ตัวละคร/สถานที่/พร็อพ → ตอน → ซีน → storyboard → วิดีโอ
ตัดสินใจแล้ว: **สร้างแอปใหม่** (ไม่แตะ director-ai-planner), **UI ภาษาไทย**, **GitHub dark อย่างเดียว**

---

## 1. สิ่งที่ตรวจแล้ว (มีหลักฐาน)

| เรื่อง | ผล | ที่มา |
|---|---|---|
| โมเดลภาพ 3 ตัวบน OpenRouter | มีครบ: `recraft/recraft-v4.1-flash-v2`, `bytedance-seed/seedream-5-5`, `openai/gpt-image-2.6-sunburst` | `GET /api/v1/models?output_modalities=image` (29 พ.ย.) |
| โมเดลวิดีโอ 3 ตัวบน OpenRouter | มีครบ: `bytedance/seedance-2.5` (4–30 วิ, 480p/720p/1080p), `google/gemini-omni-1.2-flash` (3–15 วิ, 360p–4K, 16:9/9:16 เท่านั้น), `alibaba/wan-3.0` (2–30 วิ, 480p–1080p) | `GET /api/v1/videos/models` |
| ใส่ภาพอ้างอิงหลายภาพให้วิดีโอได้ไหม | **ได้** — `input_references` (ภาพ/เสียง) + `frame_images` (first/last frame) | หน้า llms.txt ของ seedance-2.5 |
| วิธีเจนวิดีโอ | `POST /api/v1/videos` → ได้ job → poll `GET /videos/{id}` → โหลด `GET /videos/{id}/content`; คืน `usage.cost` เป็น USD | เดียวกัน |
| ราคา Seedance 2.5 | "from $0.1028/second" (ราคาจริงขึ้นกับความละเอียด/มีเสียง — แอปจะอ่านราคาสดจาก API) | เดียวกัน |
| ล็อกอิน ChatGPT แบบ OAuth | library `@earendil-works/pi-ai` (ตัวเดียวกับ pi agent) มี provider **OpenAI Codex** = ChatGPT Plus/Pro ผ่าน OAuth, ทำงานฝั่ง server (Node) เท่านั้น | README ของ pi-ai 1.7.0 |

**ข้อควรรู้ OAuth:** ใช้โควต้าแพ็กเกจ ChatGPT Plus/Pro ผ่าน backend ของ Codex — เอกสาร pi รุ่นเก่าเขียนว่า "personal use only" ควรใช้ส่วนตัวเท่านั้น

---

## 2. เทคโนโลยี

- **หน้าเว็บ:** Vite + React + TypeScript + `@primer/react` / `@primer/primitives` (ชุด component ของ GitHub เอง → สีและหน้าตาตรง GitHub dark)
- **Server:** Node 24 + Hono — เก็บ API key, คุย OpenRouter, OAuth ChatGPT (callback ต้องใช้ server)
- **ข้อมูล:** SQLite ไฟล์เดียว + โฟลเดอร์ไฟล์ภาพ/วิดีโอ `series-studio/data/<series-id>/...` (เปิดดูไฟล์เองได้)
- **คีย์/โทเค็น:** เก็บในไฟล์ฝั่ง server (`~/.series-studio/credentials.json`, สิทธิ์ 600) ไม่ส่งเข้า browser
- เปิดใช้: `npm run dev` → http://localhost:5180

---

## 3. หน้าจอ (layout)

```
┌──────────────────────────────────────────────────────────────────┐
│ หน้าแรก: grid การ์ดชื่อเรื่องทุกเรื่อง  [+ เรื่องใหม่]  [⚙ ตั้งค่า] │
└──────────────────────────────────────────────────────────────────┘
กดเรื่อง →
┌────────────┬───────────────────────────────────┬────────────────┐
│ Sidebar    │ เนื้อหาหลัก                        │ AI Agent chat  │
│ รายละเอียด │ (ฟอร์มของเมนูที่เลือก)              │ (ย่อ/ขยายได้)   │
│ ตัวละคร    │                                   │                │
│ สถานที่    │                                   │                │
│ พร็อพ      │                                   │                │
│ ── ตอน ──  │                                   │                │
│ EP1 ...    │ กดตอน → หน้ารายการซีนของตอนนั้น    │                │
│ EP2 ...    │                                   │                │
│ [+ ตอน]    │                                   │                │
└────────────┴───────────────────────────────────┴────────────────┘
```

---

## 4. ข้อมูลแต่ละส่วน (ตามข้อ 1–7)

1. **เรื่อง** — ชื่อเรื่อง, ภาพปก (ไม่บังคับ)
2. **รายละเอียดเรื่อง** — logline, เนื้อเรื่องโดยรวม, แนว (GL / BL / Drama / Romance / Fantasy / อื่นๆ พิมพ์เองได้ เลือกได้หลายแนว), lore/โลก, สไตล์ภาพ (Realistic / Anime / 3D / อื่นๆ) + **Visual Style line** ที่ใช้ซ้ำทุก prompt (แบบ TONE_LOCKED), สัดส่วนภาพ (16:9 / 9:16), ภาษาบทพูด, กลุ่มผู้ชม/เรต, หมายเหตุ
3. **ตัวละคร** — ชื่อ, บทบาท, อายุ(ที่ดูเหมือน), เพศ, บุคลิก, ใบหน้า: โครงหน้า / ตา / คิ้ว / จมูก / ปาก / ผิว / ผม, รูปร่าง, ชุดหลัก, เครื่องประดับ, เอกลักษณ์ (ไฝ แผลเป็น ฯลฯ), ภาพอ้างอิงที่อัปโหลดเอง
   - ปุ่ม **[สร้าง prompt แนะนำ]** → AI เติมช่องที่ว่างและเขียน prompt sheet
   - ปุ่ม **[สร้าง sheet]** → เจนภาพตามแม่แบบที่เราใช้จริง (`sheets_v2/GPT_SHEET_PROMPT.txt`): 16:9, ซ้าย 2/3 เต็มตัว หน้า/ข้าง/หลัง, ขวา 1/3 หน้าใหญ่, พื้นเทาเรียบ, ไม่มีตัวอักษร, คนเดียวต่อภาพ
4. **สถานที่** — ชื่อ, คำบรรยาย, สไตล์/วัสดุ/โทนสี, รูปจริงที่อัปโหลด (ไม่บังคับ), **รายการ landmark**
   - **[สร้าง prompt แนะนำ]** ตามคลิป hotfreshmilk: ถอดสไตล์จากรูป + ออกแบบส่วนที่มองไม่เห็น → prompt ภาพ isometric cutaway + รายการ landmark
   - **[สร้าง location sheet]** → ภาพ iso ไม่มีคน
5. **พร็อพ** — ชื่อ, คำบรรยาย, วัสดุ, ขนาด, ใครใช้ → **[สร้าง prompt]** / **[สร้าง sheet]** (หลายมุมบนพื้นเทา ไม่มีตัวอักษร)
6. **ตอน** — เลขตอน, ชื่อตอน, เรื่องย่อตอน — เพิ่มได้เรื่อยๆ ใน sidebar
7. **ซีน** — ลำดับ, ชื่อ, รายละเอียด, บทพูด (ไทย + คำอ่าน), **ระยะเวลาเป็นวินาทีเต็ม** (เช็กช่วงที่โมเดลวิดีโอที่เลือกรองรับ), เลือกตัวละคร/สถานที่/พร็อพที่สร้างไว้ + เลือก landmark ของสถานที่
   - **[สร้าง storyboard]** → ภาพลายเส้นขาวดำ (line art) หลายช่อง ≤ 15 ช่อง ไม่มีตัวอักษร/ตัวเลข (ตามที่ล็อกไว้ 22 พ.ย.)
   - **[สร้าง prompt วิดีโอ]** → รูปแบบ sd25-pe: 【Generation Goal】【Visual Style】【Reference Asset Roles】(1 asset ต่อบรรทัด)【Subjects and Relationships】【Event Script】(1 ช่วงเวลาต่อบรรทัด, วินาทีเต็ม)【Emotion】【Sound】【Maintain Consistency】【Final Tone】 — ไม่ใส่ duration/aspect/resolution ใน prompt, สถานที่ใช้คำว่า "layout reference only, not a background"
   - **[สร้างวิดีโอ]** → ส่ง prompt + storyboard + sheet ตัวละคร + location sheet + prop sheet เป็น `input_references` ตามลำดับเดียวกับ @img1…N ใน prompt
   - เก็บทุกเวอร์ชัน (take 1, 2, …) เลือก take ที่ใช้ได้

---

## 5. กติกาเรื่องเงิน (สำคัญ)

- ทุกปุ่มที่ใช้เงิน (ภาพ/วิดีโอ) **เปิดหน้ายืนยันก่อนเสมอ**: โมเดล, ความละเอียด, ความยาว, ไฟล์อ้างอิงที่จะส่ง, prompt เต็ม, **ราคาประมาณ (USD)** → กด "ยืนยันเจน" เท่านั้นจึงเริ่ม
- วิดีโอเจน **ทีละ 1 งาน** ไม่มี batch
- AI agent **สั่งเจนภาพ/วิดีโอเองไม่ได้** — ทำได้แค่เตรียม prompt แล้วให้คุณกด
- บันทึกค่าใช้จ่ายจริง (`usage.cost`) ทุกงาน + ยอดรวมต่อเรื่อง

---

## 6. หน้าตั้งค่า

- Provider: **OpenRouter** (ช่องใส่ API key + ปุ่มทดสอบ — ทดสอบด้วยการอ่านรายชื่อโมเดล ไม่เสียเงิน)
- โมเดลภาพ: 3 ตัวข้างบน (dropdown)
- โมเดลวิดีโอ: 3 ตัวข้างบน (dropdown) + ค่าเริ่มต้น ความละเอียด (แนะนำ 480p draft ตามวิธีที่ล็อกไว้) / มีเสียงหรือไม่
- **AI agent:** ปุ่ม "เข้าสู่ระบบด้วย ChatGPT" (OAuth, เปิด browser → callback กลับมาที่แอป) + เลือกโมเดล + สถานะ/ออกจากระบบ
- แก้ไขแม่แบบ prompt (character / location / prop / storyboard / video) ได้

---

## 7. AI Agent (แชตขวา)

- ใช้ pi-ai + ChatGPT OAuth, รู้บริบท: ชื่อเรื่อง + รายละเอียดข้อ 2 + รายการตัวละคร/สถานที่/พร็อพ/ตอน/ซีน + หน้าที่กำลังเปิดอยู่
- ช่วยคิด: ชื่อตอน, ตัวละคร, สถานที่, พร็อพ, พล็อต, ซีน, บทพูด
- **สร้างของในระบบได้** (tools: สร้าง/แก้ ตัวละคร สถานที่ พร็อพ ตอน ซีน, เขียน prompt) — ทุกการเขียนขึ้นเป็น **การ์ดข้อเสนอ** ให้กด "อนุมัติ / ไม่เอา" ก่อนบันทึก (แบบ Confirm mode)
- ประวัติแชตเก็บแยกต่อเรื่อง

---

## 7.5 คลังความรู้ (knowledge) — อนุมัติ 2026-11-29

เนื้อหา skill ที่ใช้จริง copy เข้ามาเป็นไฟล์ใน `series-studio/knowledge/` (ไม่ผูกกับไฟล์ skill ตัวจริง) แก้ได้ในหน้าตั้งค่า มีประวัติเวอร์ชัน และปุ่ม "ดึงจาก skill ล่าสุด" (แสดง diff ก่อนรับ)

| ไฟล์ในคลัง | มาจาก | ใช้กับ |
|---|---|---|
| `video_prompt_rules.md` | sd25-pe (สรุปกฎที่ใช้จริง, ฉบับเต็มเก็บอ้างอิง) + series-seedance-pipeline "Prompt style MUST" | [สร้าง prompt วิดีโอ] |
| `video_prompt_examples.md` | series-seedance-pipeline/references | ตัวอย่างให้ AI |
| `storyboard.md` | series-seedance-pipeline (line art ≤15 ช่อง ไม่มีตัวอักษร) | [สร้าง storyboard] |
| `character_sheet.md` | sheets_v2/GPT_SHEET_PROMPT.txt + skill characters | [สร้าง prompt / sheet] ตัวละคร |
| `location_sheet.md` | คลิป hotfreshmilk + skill locations | [สร้าง prompt / sheet] สถานที่ |
| `prop_sheet.md` | skill objects | [สร้าง prompt / sheet] พร็อพ |
| `story_craft.md` | screenwriting, story | AI agent ช่วยคิดเรื่อง/ตอน/ซีน |
| `shot_direction.md` | cinematic-video-prompt-engineer, video-director-prompt | Event Script มุมกล้อง/การแสดง |
| `pipeline_rules.md` | series-seedance-pipeline (เจนทีละคลิป, 480p draft, content filter, คำอ่านบทพูด) | agent + หน้ายืนยัน |

**ตัวตรวจ prompt ด้วยโค้ด** ก่อนเจน: หัวข้อ 【】 อยู่บรรทัดเดียว, 1 asset ต่อบรรทัด, 1 ช่วงเวลาต่อบรรทัด, วินาทีเต็ม, จำนวน @img ตรงกับไฟล์ที่แนบ, ไม่มี duration/aspect/resolution — ผิดแล้วเตือนก่อนใช้เงิน

สรุปกฎจาก sd25-pe (ยาว ~92 KB) ให้ผู้ใช้ตรวจก่อนใช้ — ทำในเฟส 2

---

## 8. ลำดับการสร้าง (ทำทีละเฟส ทดสอบทุกเฟส)

| เฟส | งาน | เสียเงินไหม |
|---|---|---|
| 1 | โครงแอป, GitHub dark, หน้าแรก grid, sidebar, ฟอร์มข้อ 1–7 บันทึก/แก้/ลบได้ | ไม่ |
| 2 | หน้าตั้งค่า + ล็อกอิน ChatGPT OAuth + ปุ่ม "สร้าง prompt แนะนำ" ทุกจุด | ไม่ (ใช้โควต้า ChatGPT) |
| 3 | เจนภาพ (sheet ตัวละคร/สถานที่/พร็อพ, storyboard) ผ่าน OpenRouter + หน้ายืนยันราคา | ทดสอบจริง 1 ภาพ **หลังคุณอนุมัติ** |
| 4 | เจนวิดีโอ + poll + โหลดไฟล์ + เก็บ take | ทดสอบจริง 1 คลิป 480p **หลังคุณอนุมัติ** |
| 5 | AI agent แชตขวา + tools + การ์ดอนุมัติ | ไม่ |

ทดสอบเฟส 3–4 ก่อนใช้เงินจริงด้วยโหมดจำลอง (mock) ที่ไม่เรียก API

---

## 9. ยังไม่ทำในรอบนี้

ตัดต่อ, upscale, lip-sync, หลาย provider, หลายผู้ใช้/ออนไลน์, Blender previz, import ข้อมูลจากโปรเจกต์เดิมอัตโนมัติ (ทำทีหลังได้)


## 10. แผนปรับระบบ
- ACP-first: รองรับ Claude Code, Codex, Antigravity, OpenCode และ Pi Agent ให้ผู้ใช้เลือกได้
- MCP: ให้ทุก Agent เข้าถึงข้อมูลโปรเจกต์และเครื่องมือร่วมกัน
- ChatGPT Image: ใช้ Codex OAuth ตามแนวทาง Hermes Agent (**https://github.com/NousResearch/hermes-agent**)
- Google Flow: เชื่อมผ่าน Chrome Extension
- OpenRouter: คงระบบเดิม รองรับภาพและวิดีโอ
- Architecture: คง UI, Hono, SQLite และ Local-first



### 10.1 ภาพรวม

```
            ┌──────────── Series Studio (Hono + SQLite, 127.0.0.1) ────────────┐
 UI (React) │  ACP client ──stdio──▶ agent ที่ผู้ใช้เลือก (Claude Code / Codex /  │
   แชตขวา ◀─┤                         OpenCode / Antigravity / Pi / ในตัว)       │
            │        ▲  session/new ส่ง mcpServers = Series Studio MCP          │
            │  MCP server (/mcp, Streamable HTTP) ◀── agent เรียก tool          │
            │  Providers: OpenRouter (ภาพ+วิดีโอ) · ChatGPT Image (Codex OAuth)  │
            │             · Google Flow (ผ่าน Chrome extension)                  │
            └───────────────────────────────────────────────────────────────────┘
```

หลักที่คงไว้: ทุกการเขียนข้อมูลยังเป็น **การ์ดให้ผู้ใช้อนุมัติ** และทุกการใช้เงินหรือโควตายังต้อง **กดยืนยันในหน้าเว็บ** ไม่ว่าจะมาจาก agent ตัวไหน

### 10.2 เฟส A — MCP server (ฐานของทุกอย่าง) ✅ เสร็จ 30 พ.ย. 2026

ทำแล้ว: `/mcp` แบบ session (Streamable HTTP, ตอบ JSON), `npm run mcp` (stdio bridge), tools 19 ตัว + knowledge เป็น resources, การ์ดจาก agent ขึ้นในแชตทันทีพร้อมป้ายชื่อ agent และตัวเลขบนปุ่ม ✨, กล่องคำสั่งเชื่อมต่อในหน้าตั้งค่า, ปฏิเสธคำขอที่ไม่ได้มาจากเครื่องนี้ ทดสอบกับ MCP SDK client, stdio และ Claude Code จริง

- endpoint `POST /mcp` (Streamable HTTP, เปิดเฉพาะ 127.0.0.1) + คำสั่ง stdio `npm run mcp` สำหรับ agent ที่รับแค่ stdio
- tools อ่าน: overview ของเรื่อง, ตัวละคร/สถานที่/พร็อพ (รวมภาพหลัก), ตอน, ซีน, คลังความรู้, ประเมินราคาเจน (plan_image / plan_video)
- tools เขียน: `propose_*` เดิมทั้งหมด → ขึ้นการ์ดในแชตเหมือนเดิม (agent ไม่มีสิทธิ์บันทึกเอง ไม่มีสิทธิ์สั่งเจน)
- resources: ไฟล์กฎใน `knowledge/` ให้ agent อ่านได้
- ย้าย tool logic จาก `server/agent.ts` มาไว้ที่เดียว ให้ chat ในตัวกับ MCP ใช้ร่วมกัน
- ทดสอบด้วย MCP Inspector และ Claude Code (`claude mcp add --transport http series-studio http://127.0.0.1:5181/mcp`)

### 10.3 เฟส B — ACP client (เลือก agent ได้) ✅ โค้ดเสร็จ 30 พ.ย. 2026

ทำแล้ว: `server/acp.ts` (ACP client ด้วย `@agentclientprotocol/sdk` 2.12), ตัวเลือก agent ในตั้งค่าพร้อมสถานะติดตั้ง, ส่ง MCP ที่ pin เรื่องให้ agent (HTTP ถ้ารองรับ ไม่งั้น stdio), สตรีมข้อความและชื่อ tool เข้าแชต, กล่องขอสิทธิ์ในแชต (ผู้ใช้ตอบเอง), หยุด/ล้างแชต, ปิด agent เมื่อเปลี่ยนตัวเลือกหรือปิด server
ทดสอบด้วย ACP agent จำลองจาก SDK ทั้งเส้นทาง (รวมกดปฏิเสธในหน้าเว็บ) และผู้ใช้ทดสอบกับ Claude Code จริงในแชตแล้ว ใช้งานได้ (30 พ.ย. 2026)

- server เป็น ACP client (JSON-RPC 2.0 ผ่าน stdio): spawn agent → `initialize` → `session/new` (cwd = โฟลเดอร์ข้อมูลของเรื่อง, mcpServers = Series Studio MCP) → `session/prompt` → stream `session/update` ไปที่แชตผ่าน SSE เดิม
- agent ที่รองรับ (คำสั่งเริ่มต้น แก้ได้ในตั้งค่า):
  | Agent | คำสั่ง | หมายเหตุ |
  |---|---|---|
  | ในตัว (ChatGPT OAuth) | — | ระบบปัจจุบัน ใช้เป็นค่าเริ่มต้น |
  | Claude Code | `npx @zed-industries/claude-code-acp` (adapter) | ต้องล็อกอิน Claude ในเครื่อง |
  | Codex | `npx @agentclientprotocol/codex-acp` (adapter) | ใช้ล็อกอิน Codex/ChatGPT ในเครื่อง |
  | OpenCode | `opencode acp` | รองรับ ACP ในตัว |
  | Antigravity | `agy acp` | ACP ทางการของ Antigravity CLI |
  | Pi | `pi-acp` (community) | adapter บางตัว **ไม่ส่ง mcpServers ต่อ** → ต้องตั้ง MCP ใน config ของ pi เอง |
- ตรวจหา agent ที่ติดตั้งในเครื่องและแสดงสถานะในหน้าตั้งค่า
- `session/request_permission` → ขึ้นกล่องถามในแชต (อนุญาตครั้งเดียว / ปฏิเสธ)
- ปิด fs/terminal delegation จากฝั่ง client (ไม่ให้ agent แก้ไฟล์ในเครื่องผ่านแอป) — agent ทำงานกับข้อมูลผ่าน MCP เท่านั้น
- agent ที่ไม่ต่อ MCP ที่ส่งไป: แสดงคำเตือนพร้อมคำสั่งตั้ง MCP ด้วยมือ
- เวอร์ชันและชื่อแพ็กเกจ adapter ต้องเช็กจาก ACP registry ตอนลงมือ (เปลี่ยนบ่อย)

### 10.4 เฟส C — ChatGPT Image ผ่าน Codex OAuth ✅ โค้ดเสร็จ 30 พ.ย. 2026

ทำแล้ว: `server/chatgpt-image.ts` เรียก `chatgpt.com/backend-api/codex/images/generations` และ `images/edits` แบบเดียวกับ plugin ของ Hermes (ไม่ผ่าน chat model) ใช้ token จากการเข้าสู่ระบบ "ChatGPT Codex" ของ pi-ai (ต้องมี `chatgpt_account_id` — token ของ "Sign in with ChatGPT" แบบ openai ไม่มี) แอประบุตัวเป็น `series-studio` ตามที่ OpenAI ขอจาก client ภายนอก, แนบภาพอ้างอิงได้ 16, ขนาด 1536×1024 / 1024×1536 / 1024×1024, หน้ายืนยันแสดง "ใช้โควตา ChatGPT" แทนราคา
แก้การเข้าสู่ระบบ ChatGPT Codex ที่ติดขั้นเลือกวิธี (select) · ผู้ใช้ทดสอบเจน sheet จริงแล้ว (30 พ.ย. 2026): สำเร็จใน 36 วิ แนบภาพหลัก 1 ภาพ ได้ภาพ 1672×941 (backend เลือกขนาดเองแม้ส่ง 1536×1024 ไป)

- provider ภาพตัวที่ 2 ข้าง OpenRouter: เรียก Codex Responses API พร้อม tool `image_generation` ด้วย token OAuth ที่แอปมีอยู่แล้ว (แนวทาง plugin `image_gen/openai-codex` ของ Hermes Agent)
- รองรับภาพอ้างอิงเป็น `input_image` (สูงสุด 16) → ใช้กับ sheet และ storyboard ได้
- ข้อจำกัดที่ทราบ: คุณภาพราว medium ไม่ว่าขอระดับไหน, ใช้โควตา ChatGPT ของผู้ใช้ (หน้าเว็บแสดง "$0 · ใช้โควตา ChatGPT"), ไม่มีราคาต่อภาพ
- ความเสี่ยง: เป็น endpoint สำหรับ Codex ไม่ใช่ API สาธารณะ อาจเปลี่ยนหรือถูกจำกัดได้ — ทำเป็นตัวเลือก เปิดเองในตั้งค่า

### 10.5 เฟส D — Google Flow ผ่าน Chrome extension ✅ โค้ดเสร็จ 30 พ.ย. 2026

ทำแล้ว: ตาราง `flow_jobs` + API (`server/flow.ts`), ปุ่ม "ส่งไป Google Flow" และ "นำเข้าวิดีโอ" ในซีน, ส่วนขยาย MV3 ใน `extension/` (แผงข้าง, ใส่ prompt + พยายามแนบภาพ, ส่งคลิปกลับจากการดาวน์โหลดของผู้ใช้), วิธีติดตั้งในหน้าตั้งค่า
สิ่งที่พบ: Flow ย้ายไป flow.google.com, ช่อง prompt เป็น ProseMirror (ใส่ด้วย paste ได้ ทดสอบบนหน้าจริงแล้ว), หน้ามี reCAPTCHA (ผู้ใช้กด Generate เอง), ตัวเล่นคลิปวาดบน canvas ไม่มี `<video>` จึงส่งคลิปกลับจากการดาวน์โหลดแทน
ทดสอบแล้ว: API ทั้งเส้นทางกับซีนชั่วคราว (ลบแล้ว), การใส่ prompt ในหน้า Flow จริง (ลบข้อความออกแล้ว) · ยังไม่ได้ทดสอบ: ติดตั้งส่วนขยายใน Chrome, แนบภาพอัตโนมัติ (จะอัปโหลดเข้าโปรเจ็กต์ของผู้ใช้), การจับไฟล์ดาวน์โหลด

- extension (MV3) ฝั่งผู้ใช้: รับงานจากแอปที่ 127.0.0.1 (prompt + ภาพอ้างอิง + ความยาว), เปิดแท็บ Flow ที่ผู้ใช้ล็อกอินไว้, กรอกฟอร์มให้ แล้ว **ผู้ใช้กดสร้างเอง** (ไม่กดแทน), ดาวน์โหลดผลแล้วส่งกลับเข้าแอปเป็น take
- ข้อควรระวัง: Flow ไม่มี API ทางการ, หน้าเว็บเปลี่ยนบ่อย extension จะพังได้, การสั่งงานอัตโนมัติอาจขัดเงื่อนไขของ Google — จึงไม่ทำ batch อัตโนมัติ และทำเป็นเฟสสุดท้าย
- ราคา: ใช้เครดิต Flow ของผู้ใช้ แอปบันทึกแค่ว่าใช้ไปกี่ครั้ง

### 10.6 ลำดับ
A (MCP) → B (ACP) → C (ChatGPT Image) → D (Flow)
B ต้องรอ A · C และ D ไม่ขึ้นกับ A/B ทำแยกได้

แหล่งที่ใช้วางแผน (30 พ.ย. 2026): zed.dev/acp, agentclientprotocol.com (session setup, mcpServers), เอกสาร Hermes Agent (image generation, openai-codex), antigravity.google/docs/cli/acp, github.com/DxTa/pi-acp, Chrome Web Store (ส่วนขยาย Flow ของบุคคลที่สาม)

## 11. ฟีเจอร์อำนวยความสะดวก (ธ.ค. 2026)

ทำแล้ว:
1. บอร์ดความคืบหน้าของตอน: ตารางสถานะทุกขั้นของทุกซีน กดไปขั้นนั้นได้ ✅
2. สร้างทีละหลายซีน: ยืนยันราคารวมครั้งเดียว ระบบสร้างทีละซีนตามคิว ตรวจ prompt และราคาซ้ำก่อนเริ่มแต่ละซีน ✅
3. ดูทั้งตอนต่อกัน และ export เป็น MP4 ไฟล์เดียว (ffmpeg, ตัดชน ไม่มี fade) ✅
4. ตรวจ take เทียบ storyboard: ดึงเฟรมจากคลิปให้ AI ให้คะแนนและบอกจุดที่ควรแก้ใน prompt ✅
5. ต่อจากซีนก่อนหน้า: แนบเฟรมสุดท้ายของ take ที่ใช้ในซีนก่อน และเลข @img ใน prompt ปรับตามภาพที่แนบเอง ✅
6. งบของตอน: ใช้ไปแล้ว, กำลังสร้างหรือรอคิว, ประมาณที่ต้องใช้อีกถึงจบตอน และเตือนในหน้ายืนยันเมื่อใกล้เต็มหรือเกินงบ ✅

7. เทียบ take และจดโน้ต: เล่น 2–3 take พร้อมกันข้าง storyboard ให้ดาวและจดโน้ตแต่ละ take และ AI ใช้โน้ตตอนเขียน prompt ใหม่ ✅

8. ประวัติ prompt: เก็บทุกเวอร์ชันของ prompt storyboard และวิดีโอ ดูคำที่เปลี่ยน ย้อนกลับได้ และรู้ว่า storyboard/take ไหนสร้างจากเวอร์ชันไหน ✅

9. แจ้งเตือนเมื่อสร้างเสร็จ: กล่องแจ้งในแอป แจ้งเตือนของเบราว์เซอร์ตอนไม่ได้ดูแอป และจำนวนงานบนชื่อแท็บ ✅

10. ชุดตัวละครแยกตามซีน: ตัวละครมีหลายชุด แต่ละชุดมีภาพของตัวเอง และซีนเลือกได้ว่าใส่ชุดไหน ✅

11. แบ็กอัปและย้ายเรื่อง: ดาวน์โหลดทั้งเรื่องพร้อมภาพและวิดีโอเป็น .zip และนำเข้าเป็นเรื่องใหม่ ✅

12. โมเดลวิดีโอ Wan 3.0 (`alibaba/wan-3.0`): คลังความรู้ `video_prompt_wan.md`, ตัวตรวจ prompt, ปรับเลข `Image N` อัตโนมัติ และแปลง PNG ที่มีพื้นโปร่งใสเป็น JPEG ก่อนส่ง ✅

13. ตาราง storyboard 6 แบบ (`2×1`–`5×3`): เลือกอัตโนมัติตามความยาวคลิปและขีดจำกัดของโมเดล (Seedance ≤15 ช่อง, Wan/Gemini ≤9 ช่อง) พร้อมคำเตือนเมื่อจำนวนช่องใน prompt ไม่ตรง ✅

14. สไตล์ storyboard ตามแต่ละโมเดลและตัดแถบข้อความก่อนส่งวิดีโอ: Seedance ลายเส้นพร้อมแถบช็อตใต้ช่อง, Wan ดินสอแรเงาอ่อนไม่มีข้อความ, Gemini สเก็ตช์ดินสอพร้อมคำบรรยายเรื่องใต้ช่อง · แอปตัดแถบข้อความเป็นสำเนา `_clean.png` ส่งให้โมเดลวิดีโออัตโนมัติและเตือนเมื่อตัดไม่สำเร็จ ✅

15. ให้ AI ผู้ช่วยอ่านตัวเลขงบของตอนได้: เพิ่ม tool `get_episode_budget` (ใช้ได้ทั้งแชตในตัวและ MCP/ACP) พร้อมแนบงบใน `get_item` ของตอน ✅

16. แนบภาพ storyboard เอง: อัปโหลด ลากวาง หรือวางภาพจากคลิปบอร์ดเข้าซีนได้โดยตรง เลือกสลับกับเวอร์ชันที่สร้างได้ และกดตัดแถบข้อความใต้ช่องหรือกลับไปใช้ต้นฉบับได้ ✅

17. Mood & Tone และอารมณ์ตัวละครในซีน: เพิ่มค่า Mood & Tone พื้นฐานของซีรีส์ + ช่องกำหนดต่อซีน (`moodTags`, `moodNote`) และอารมณ์/การแสดงแยกตามตัวละคร (`acting`) พร้อมส่งเข้า prompt storyboard, prompt วิดีโอ (Seedance / Gemini Omni / Wan 3.0 / MAGI-2), AI ผู้ช่วย/MCP และตรวจ take ✅

18. อัปเกรดคลังความรู้การกำกับซีน/ช็อต/การแสดง: ปรับปรุง `shot_direction.md` (กฎท่ากล้อง 6 ส่วน, คู่ท่ากล้องที่ห้ามปน, ตาราง Mood→กล้อง, active listening, scale/geography, pacing, Frame 0), เพิ่มคู่มือเชิงลึกแบบเรียกอ่านเมื่อต้องการ `camera_and_lighting.md` (22 ท่ากล้อง, สูตรแสง, โทนสี, จังหวะ, เช็กลิสต์ตัดต่อ; ดัดแปลงส่วนท่ากล้องจาก MIT `cinematic-skills` `shot-director`) และ `acting_and_staging.md` (แผนการแสดง, การแก้บทแข็ง, spatial blocking และกัน style bleed) พร้อมเพิ่ม tool `read_knowledge` ให้แชตในตัว, แนบใน `promptGuide.extraGuides`, และเปิดเรียกด้วย `/` ในแชต ✅

19. Production Workflow 5 ขั้น และคำแนะนำ Draft-first: อัปเกรด `pipeline_rules.md` เป็น workflow 5 ขั้น (ล็อก Canon & โทน → แตกซีน + Mood/การแสดง → Look Test 1 ซีน + Storyboard → Draft-first `480p`/`360p` + ตรวจ take + แก้เฉพาะจุด → ต่อซีนด้วยเฟรมสุดท้าย + Export MP4), เพิ่มทางลัด Workflow 4 ปุ่มในแชต (`WORKFLOW_SHORTCUTS`) พร้อมส่ง `page` ของหน้าซีนให้ AI และเพิ่มคำเตือนแบบไม่บล็อกใน `planVideo` / `GenerateVideoDialog` เมื่อจะเจน take แรกด้วยความละเอียดสูงกว่า Draft ✅

20. ปุ่ม "ให้ AI ช่วย" รองรับ ACP และแนะนำ Mood/การแสดงลงซีน: ให้ `suggestScene` / `SuggestSceneDialog` แนะนำ `moodTags`, `moodNote` และ `acting` ลงช่องที่ว่าง (หรือแนะนำใหม่ทั้งหมดพร้อมช่องติ๊กเลือก) และให้ `complete` / `completeJson` / `completeJsonWithImages` ใช้ ACP agent ที่เลือกในหน้าตั้งค่า (เชื่อม worker แบบ warm reuse, ตัด tool/permission และเช็กความสามารถรับภาพของ agent) รวมถึงบันทึกชื่อโมเดลในผลตรวจ take ด้วย `currentAiModelLabel()` ✅

21. ปรับ UX หน้าซีนใหม่แบบ 4 แท็บ (`SceneCard` / `ScenePage`): แบ่งพื้นที่ทำงานเป็น 4 แท็บตาม Workflow (`1. บทและองค์ประกอบ`, `2. Storyboard`, `3. วิดีโอ & Take`, `4. ตรวจ Take` แบบ 2 คอลัมน์แยกเฉพาะ) ย้ายปุ่ม `✨ ให้ AI ช่วย` และแถบสถานะขึ้นด้านบน, รวมแถวเลือกชุดและการแสดงต่อตัวละคร, พับตัวเลือกแท็ก Mood แนะนำและหมายเหตุไว้ใน `<details>` และใช้ `@container` แบ่ง 2 คอลัมน์ในแท็บ Storyboard/วิดีโอ/ตรวจ Take อัตโนมัติบนหน้าจอกว้าง ✅

22. แยก Provider ภาพ/วิดีโอ และเพิ่มโมเดลวิดีโอ **WaveSpeed MAGI-2** (`server/wavespeed.ts`, `video_prompt_magi2.md`, แยก OpenRouter/ChatGPT Image สำหรับภาพ และ OpenRouter/WaveSpeed สำหรับวิดีโอ) ✅

23. **3D Viz Studio (ไม่บังคับ)** สำหรับสถานที่ (`server/viz3d.ts`, `shared/viz3d.ts`, `Scene3DViewport`, `Location3DPage`): สร้าง/จัดฉาก 3D ด้วย Three.js และจับมุมกล้องอ้างอิงลงอัลบั้มสำหรับ landmark พร้อมกู้คืนงานสร้างภาพที่ค้างเมื่อรีสตาร์ตเซิร์ฟเวอร์ (`recoverStuckImageJobs`) ✅

24. ปรับ UX หน้า Asset (ตัวละคร/สถานที่/พร็อพ) แบบ 3 แท็บ (`1. รายละเอียด`, `2. ภาพหลัก & Sheet`, `3. ชุดตัวละคร / มุม Landmark`) และอัปเกรดกฎ **พร็อพ sheet 4 มุม (2×2)** เพิ่มมุมด้านหลัง (`knowledge/prop_sheet.md`) ✅

25. **คิวงาน AI แบบกลุ่ม (Batch):** ปุ่มให้ AI ช่วยคิด prompt แบบทุกซีนในแท็บความคืบหน้า (`server/queue.ts`, `BatchPromptDialog`), ปุ่มเลือกด่วนใน `BatchDialog` (`เลือกที่ยังขาด` / `เลือกทั้งหมดที่พร้อม` / `ล้าง`), และระบบคิวคิด prompt + สร้าง sheet หลายรายการสำหรับตัวละคร สถานที่ และพร็อพ (`server/assetQueue.ts`, `AssetBatchQueue`) ✅

26. **ปรับ UX หน้าตั้งค่า 5 แท็บ + Audit UX/Accessibility:** แยกแท็บตั้งค่าเป็น 5 หมวด (`โมเดล`, `Provider & API Keys`, `AI ผู้ช่วย & Agent`, `ทั่วไป & เชื่อมต่อ`, `คลังความรู้`) พร้อมแถบสรุปสถานะและ Dialog เตือนก่อนทิ้งการแก้ไขคลังความรู้ (แทน `window.confirm` ด้วย Primer Dialog), แก้ไอคอนแท็บ `UnderlineNav` หาย + ระยะห่างในคลังความรู้, ปรับความกว้างหน้ารวมเป็น `1180px`, หน้า **รายละเอียดเรื่อง** แบบกระชับ, พับทางลัดแชตหลังเริ่มคุย, ลบปุ่มซ่อนแชตซ้ำ, และเพิ่ม `:focus-visible` ครบทุกปุ่ม custom ✅

27. **รูปปกเรื่อง (แสดงผลเท่านั้น · ไม่มีผลต่อ AI):** เพิ่มอัปโหลด/ลากวาง/วางภาพ `Ctrl+V`, เปลี่ยน และลบรูปปกเรื่องในหน้า **รายละเอียดเรื่อง** (`POST`/`DELETE /api/series/:id/cover`) เพื่อแสดงบนการ์ดหน้าแรกและรวมในแบ็กอัป `.zip` โดยไม่ส่งเข้า AI ✅

28. **Scene Canvas Mode (`1 Canvas = 1 ซีน`):** กระดานต่อ Node อิสระต่อซีนด้วย `@xyflow/react` (`shared/canvas.ts`, `SceneCanvasPage`, `CanvasNodes`, `CanvasSuggestDialog`, `PUT /api/scenes/:id/canvas`, `POST /api/scenes/:id/canvas/images`, `POST /api/scenes/:id/canvas/suggest`) รองรับ Node รูปภาพ (ตัวละคร+ชุด/สถานที่+landmark+มุม 3D/พร็อพ/เฟรมก่อนหน้า/storyboard/อัปโหลด-ลากวาง), Node Storyboard และ Node วิดีโอ, ต่อสายอิสระทั้ง `Image → Storyboard → Video` และ `Image → Video` ตรงๆ, จัดลำดับ `@img`, AI ช่วยคิด prompt ราย Node, และสร้าง Storyboard/Take เข้าคลังซีนเดียวกันพร้อม `canvasReview` snapshot สำหรับตรวจ Take ✅

จะทำต่อ:

เรื่องค้าง: — (ครบตามแผนแล้ว)
