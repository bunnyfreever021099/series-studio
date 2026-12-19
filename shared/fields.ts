// Form field definitions shared by server (validation of keys) and web (form rendering).
// Every entity stores its form values in a JSON `data` column, so adding a field here
// needs no database migration.

export type FieldType = 'text' | 'textarea' | 'select' | 'chips' | 'list' | 'number'

export interface FieldDef {
  key: string
  label: string
  type: FieldType
  options?: string[] // select: fixed choices; chips: suggestions (free text also allowed)
  placeholder?: string
  hint?: string
  rows?: number
}

export interface FieldGroup {
  title: string
  fields: FieldDef[]
}

export const MOOD_OPTIONS = [
  'อบอุ่น (Warm)',
  'โรแมนติก (Romantic)',
  'ตึงเครียด (Tense)',
  'ดราม่า (Dramatic)',
  'เศร้า/หม่น (Melancholic)',
  'คอมเมดี้ (Comedic)',
  'ลึกลับ (Mysterious)',
  'ระทึกขวัญ (Suspenseful)',
  'ความหวัง (Hopeful)',
  'กดดัน (Oppressive)',
]

export const PROJECT_TYPES = ['ซีรีส์ / หนังสั้น (Series)', 'มิวสิกวิดีโอ (MV)'] as const
export const MV_PROJECT_TYPE = 'มิวสิกวิดีโอ (MV)'
export const SONG_AUDIO_CATEGORY = 'เพลงมาสเตอร์ / เสียงร้อง (Song / Vocals)'

export const isMvProject = (seriesData?: Record<string, unknown>): boolean =>
  seriesData?.projectType === MV_PROJECT_TYPE

export const isSongAudio = (audioData?: Record<string, unknown>): boolean =>
  audioData?.category === SONG_AUDIO_CATEGORY

export const sceneHasSongAudio = (
  audioIds: string[] | undefined,
  audioById: Record<string, { data: Record<string, unknown> }>,
): boolean => (audioIds ?? []).some((id) => isSongAudio(audioById[id]?.data))

export interface ResolvedMood {
  tags: string[]
  note: string
  acting: Record<string, string>
  inherited: boolean
}

const cleanTags = (v: unknown): string[] =>
  Array.isArray(v) ? v.map((x) => String(x).trim()).filter(Boolean) : []

const cleanNote = (v: unknown): string => (typeof v === 'string' ? v.trim() : '')

/** Resolve a scene's effective mood/tone and acting cues, falling back to series defaults when both scene mood fields are empty. */
export function sceneMood(
  sceneData?: Record<string, unknown>,
  seriesData?: Record<string, unknown>,
): ResolvedMood {
  const ownTags = cleanTags(sceneData?.moodTags)
  const ownNote = cleanNote(sceneData?.moodNote)
  const hasOwn = ownTags.length > 0 || ownNote.length > 0

  const seriesTags = cleanTags(seriesData?.moodTags)
  const seriesNote = cleanNote(seriesData?.moodNote)
  const inherited = !hasOwn && (seriesTags.length > 0 || seriesNote.length > 0)

  const acting: Record<string, string> = {}
  const rawActing = sceneData?.acting
  if (rawActing && typeof rawActing === 'object' && !Array.isArray(rawActing)) {
    for (const [k, v] of Object.entries(rawActing as Record<string, unknown>)) {
      const s = typeof v === 'string' ? v.trim() : String(v ?? '').trim()
      if (s) acting[k] = s
    }
  }

  return {
    tags: hasOwn ? ownTags : seriesTags,
    note: hasOwn ? ownNote : seriesNote,
    acting,
    inherited,
  }
}

export const SERIES_FIELDS: FieldGroup[] = [
  {
    title: 'เรื่องโดยรวม',
    fields: [
      {
        key: 'projectType',
        label: 'ประเภทโปรเจกต์',
        type: 'select',
        options: [...PROJECT_TYPES],
        hint: 'เลือก "มิวสิกวิดีโอ (MV)" เพื่อให้ AI เขียน prompt เน้นร้องตามเพลงต้นฉบับ/ลิปซิงก์ และเปลี่ยนช่องบทพูดเป็นเนื้อร้อง',
      },
      { key: 'logline', label: 'Logline (เรื่องย่อ 1–2 ประโยค)', type: 'textarea', rows: 2 },
      { key: 'synopsis', label: 'เนื้อเรื่องโดยรวม', type: 'textarea', rows: 8 },
      {
        key: 'genres',
        label: 'แนวเรื่อง',
        type: 'chips',
        options: ['GL', 'BL', 'Drama', 'Romance', 'Comedy', 'Fantasy', 'Mystery', 'Thriller', 'Horror', 'Slice of life', 'Action', 'Sci-fi'],
        hint: 'เลือกได้หลายแนว หรือพิมพ์เพิ่มเองแล้วกด Enter',
      },
      { key: 'audience', label: 'กลุ่มผู้ชม / เรต', type: 'text', placeholder: 'เช่น 15+, วัยรุ่น–วัยทำงาน' },
      { key: 'dialogueLang', label: 'ภาษาบทพูด', type: 'select', options: ['ไทย', 'อังกฤษ', 'เกาหลี', 'ญี่ปุ่น', 'จีน', 'ไม่มีบทพูด'] },
    ],
  },
  {
    title: 'โลกและ Lore',
    fields: [
      { key: 'lore', label: 'Lore / กฎของโลก / ประวัติ', type: 'textarea', rows: 8 },
      { key: 'era', label: 'ยุคสมัย / ช่วงเวลา', type: 'text', placeholder: 'เช่น ปัจจุบัน กรุงเทพฯ' },
    ],
  },
  {
    title: 'ภาพ',
    fields: [
      { key: 'visualStyle', label: 'สไตล์ภาพ', type: 'select', options: ['Realistic', 'Anime', '3D animation', 'Semi-realistic', 'อื่นๆ'] },
      {
        key: 'visualStyleLine',
        label: 'Visual Style line (ใส่ทุก prompt)',
        type: 'textarea',
        rows: 3,
        hint: 'ภาษาอังกฤษ เช่น "Photorealistic live-action drama, 35mm lens feel, soft natural light, gentle film grain."',
      },
      { key: 'aspect', label: 'สัดส่วนภาพ', type: 'select', options: ['16:9', '9:16', '1:1', '4:3', '3:4', '21:9'] },
      {
        key: 'moodTags',
        label: 'อารมณ์ / โทนเรื่องพื้นฐาน (Mood & Tone)',
        type: 'chips',
        options: MOOD_OPTIONS,
        hint: 'เลือกได้หลายแท็ก หรือพิมพ์เพิ่มเองแล้วกด Enter — ซีนที่ไม่ได้ตั้งค่า Mood เองจะใช้ค่านี้โดยอัตโนมัติ',
      },
      {
        key: 'moodNote',
        label: 'บรรยากาศ แสง สี และเสียงพื้นฐานของซีรีส์',
        type: 'textarea',
        rows: 3,
        placeholder: 'เช่น แสงอบอุ่นยามบ่าย คอนทราสต์นุ่มนวล เสียงเมืองเบาๆ จังหวะเล่าเรื่องละมุน ไม่เร่งรีบ',
        hint: 'กำหนดบรรยากาศ แสง โทนสี จังหวะอารมณ์ และซาวด์เริ่มต้น สำหรับซีนที่ไม่ได้ระบุเอง',
      },
    ],
  },
  { title: 'อื่นๆ', fields: [{ key: 'notes', label: 'หมายเหตุ', type: 'textarea', rows: 4 }] },
]

export const CHARACTER_FIELDS: FieldGroup[] = [
  {
    title: 'ข้อมูลทั่วไป',
    fields: [
      { key: 'role', label: 'บทบาทในเรื่อง', type: 'text', placeholder: 'เช่น นางเอก, เพื่อนสนิท' },
      { key: 'age', label: 'อายุ (ที่ดูเหมือน)', type: 'text' },
      { key: 'gender', label: 'เพศ', type: 'text' },
      { key: 'personality', label: 'บุคลิก / นิสัย', type: 'textarea', rows: 3 },
    ],
  },
  {
    title: 'ใบหน้า',
    fields: [
      { key: 'faceShape', label: 'โครงหน้า', type: 'text' },
      { key: 'eyes', label: 'ตา', type: 'text' },
      { key: 'brows', label: 'คิ้ว', type: 'text' },
      { key: 'nose', label: 'จมูก', type: 'text' },
      { key: 'lips', label: 'ปาก', type: 'text' },
      { key: 'skin', label: 'ผิว', type: 'text' },
      { key: 'hair', label: 'ผม (ทรง สี ความยาว)', type: 'text' },
    ],
  },
  {
    title: 'รูปร่างและการแต่งกาย',
    fields: [
      { key: 'body', label: 'รูปร่าง / ส่วนสูง', type: 'text' },
      { key: 'accessories', label: 'เครื่องประดับ', type: 'text' },
      { key: 'outfit', label: 'ชุดหลัก', type: 'textarea', rows: 3 },
      { key: 'uniqueMarks', label: 'เอกลักษณ์ (ไฝ แผลเป็น รอยสัก ท่าทางประจำตัว)', type: 'textarea', rows: 2 },
    ],
  },
  { title: 'อื่นๆ', fields: [{ key: 'notes', label: 'หมายเหตุ', type: 'textarea', rows: 3 }] },
]

export const LOCATION_FIELDS: FieldGroup[] = [
  {
    title: 'สถานที่',
    fields: [
      { key: 'description', label: 'คำบรรยาย', type: 'textarea', rows: 4 },
      { key: 'style', label: 'สไตล์ / ยุค', type: 'text' },
      { key: 'materials', label: 'วัสดุ', type: 'text' },
      { key: 'palette', label: 'โทนสี / แสง', type: 'text' },
      {
        key: 'landmarks',
        label: 'Landmark (จุดที่ตัวละครจะไปอยู่) — ไม่บังคับ',
        type: 'list',
        hint: 'หนึ่งรายการต่อจุด เช่น "โซฟาติดหน้าต่าง", "เคาน์เตอร์บาร์" — ใช้ชี้ตำแหน่งใน prompt · ถ้าใช้ภาพสถานที่ตรงๆ ไม่ต้องใส่ก็ได้',
      },
    ],
  },
  { title: 'อื่นๆ', fields: [{ key: 'notes', label: 'หมายเหตุ', type: 'textarea', rows: 3 }] },
]

export const PROP_FIELDS: FieldGroup[] = [
  {
    title: 'พร็อพ',
    fields: [
      { key: 'description', label: 'คำบรรยาย', type: 'textarea', rows: 4 },
      { key: 'material', label: 'วัสดุ / สี', type: 'text' },
      { key: 'size', label: 'ขนาด', type: 'text' },
      { key: 'usedBy', label: 'ใครใช้ / ความสำคัญในเรื่อง', type: 'text' },
    ],
  },
  { title: 'อื่นๆ', fields: [{ key: 'notes', label: 'หมายเหตุ', type: 'textarea', rows: 3 }] },
]

export const AUDIO_FIELDS: FieldGroup[] = [
  {
    title: 'เสียง',
    fields: [
      {
        key: 'category',
        label: 'ประเภทเสียง',
        type: 'select',
        options: [SONG_AUDIO_CATEGORY, 'เสียงพูดตัวละคร (Voice)', 'เสียงประกอบ (SFX)', 'เสียงบรรยากาศ (Ambient)', 'ดนตรีประกอบ (BGM)', 'อื่นๆ'],
      },
      { key: 'description', label: 'คำบรรยายเสียง', type: 'textarea', rows: 4, placeholder: 'เช่น เสียงฝีเท้าบนพื้นไม้, เสียงพูดนุ่มลึกของผู้ชาย, เสียงฝนตกกระทบกระจก' },
      { key: 'mood', label: 'อารมณ์ / จังหวะ', type: 'text', placeholder: 'เช่น อบอุ่น, ตึงเครียด, เงียบสงบ' },
      { key: 'usedBy', label: 'ใช้กับตัวละคร / ซีนไหน', type: 'text' },
    ],
  },
  { title: 'อื่นๆ', fields: [{ key: 'notes', label: 'หมายเหตุ', type: 'textarea', rows: 3 }] },
]

export const EPISODE_FIELDS: FieldGroup[] = [
  { title: 'ตอน', fields: [{ key: 'synopsis', label: 'เรื่องย่อตอน', type: 'textarea', rows: 6 }] },
]

export type AssetKind = 'characters' | 'locations' | 'props' | 'audios'
export const ASSET_KINDS: AssetKind[] = ['characters', 'locations', 'props', 'audios']

export const ASSET_META: Record<AssetKind, { label: string; single: string; fields: FieldGroup[] }> = {
  characters: { label: 'ตัวละคร', single: 'ตัวละคร', fields: CHARACTER_FIELDS },
  locations: { label: 'สถานที่', single: 'สถานที่', fields: LOCATION_FIELDS },
  props: { label: 'พร็อพ', single: 'พร็อพ', fields: PROP_FIELDS },
  audios: { label: 'เสียง', single: 'เสียง', fields: AUDIO_FIELDS },
}
