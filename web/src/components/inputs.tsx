import { useId, useState } from 'react'
import { Button, FormControl, IconButton, Select, Text, TextInput, Textarea, Token } from '@primer/react'
import { CheckIcon, PlusIcon, XIcon, AlertIcon } from '@primer/octicons-react'
import type { FieldDef, FieldGroup } from '../../../shared/fields.ts'
import type { Data } from '../../../shared/types.ts'
import type { SaveState } from '../hooks.ts'

/** Tag-style multi value: pick suggestions or type your own + Enter. */
export function ChipsInput({
  value, onChange, options = [], label = 'รายการ', collapsibleOptions = false,
}: {
  value: string[]
  onChange: (v: string[]) => void
  options?: string[]
  label?: string
  collapsibleOptions?: boolean
}) {
  const [text, setText] = useState('')
  const add = (v: string) => {
    const t = v.trim()
    if (t && !value.includes(t)) onChange([...value, t])
    setText('')
  }
  const rest = options.filter((o) => !value.includes(o))
  const chipsRow = (
    <div className="chips-row">
      {rest.map((o) => (
        <button key={o} type="button" className="chip-suggest" aria-label={`เพิ่ม ${o}`} onClick={() => add(o)}>
          + {o}
        </button>
      ))}
    </div>
  )
  return (
    <div className="chips">
      <div className="chips-row">
        {value.map((v) => (
          <Token key={v} text={v} aria-label={v} onRemove={() => onChange(value.filter((x) => x !== v))} />
        ))}
        <TextInput
          size="small"
          aria-label={`เพิ่ม ${label}`}
          value={text}
          placeholder="พิมพ์แล้วกด Enter"
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add(text)
            }
          }}
        />
      </div>
      {rest.length > 0 && (
        collapsibleOptions ? (
          <details className="chips-more">
            <summary>เลือกแท็กแนะนำ ({rest.length})</summary>
            {chipsRow}
          </details>
        ) : (
          chipsRow
        )
      )}
    </div>
  )
}

/** Ordered list of short text lines (e.g. landmarks). */
export function ListInput({ value, onChange, placeholder, label = 'รายการ' }: { value: string[]; onChange: (v: string[]) => void; placeholder?: string; label?: string }) {
  const [text, setText] = useState('')
  const add = () => {
    const t = text.trim()
    if (t) onChange([...value, t])
    setText('')
  }
  return (
    <div className="list-input">
      {value.map((v, i) => (
        <div key={i} className="list-row">
          <TextInput
            block
            size="small"
            aria-label={`${label} ${i + 1}`}
            value={v}
            onChange={(e) => onChange(value.map((x, j) => (j === i ? e.target.value : x)))}
          />
          <IconButton size="small" variant="invisible" icon={XIcon} aria-label={`ลบ "${v || `${label} ${i + 1}`}"`} onClick={() => onChange(value.filter((_, j) => j !== i))} />
        </div>
      ))}
      <div className="list-row">
        <TextInput
          block
          size="small"
          aria-label={`เพิ่ม ${label} ใหม่`}
          value={text}
          placeholder={placeholder ?? 'เพิ่มรายการ แล้วกด Enter'}
          onChange={(e) => setText(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault()
              add()
            }
          }}
        />
        <IconButton size="small" icon={PlusIcon} aria-label={`เพิ่ม ${label}`} onClick={add} disabled={!text.trim()} />
      </div>
    </div>
  )
}

export function Field({ def, value, onChange, collapsibleChips = false }: { def: FieldDef; value: unknown; onChange: (v: unknown) => void; collapsibleChips?: boolean }) {
  const groupId = useId()
  const short = def.label.replace(/\s*\(.*\)\s*$/, '')
  const wide = def.type === 'textarea' || def.type === 'chips' || def.type === 'list'
  const fieldClass = wide ? 'field field-wide' : 'field'
  let input: React.ReactNode
  switch (def.type) {
    case 'textarea':
      input = <Textarea block rows={def.rows ?? 3} resize="vertical" value={String(value ?? '')} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />
      break
    case 'select':
      input = (
        <Select block value={String(value ?? '')} onChange={(e) => onChange(e.target.value)}>
          <Select.Option value="">— เลือก —</Select.Option>
          {def.options!.map((o) => (
            <Select.Option key={o} value={o}>
              {o}
            </Select.Option>
          ))}
        </Select>
      )
      break
    case 'chips':
      input = <ChipsInput value={(value as string[]) ?? []} onChange={onChange} options={def.options} label={short} collapsibleOptions={collapsibleChips} />
      break
    case 'list':
      input = <ListInput value={(value as string[]) ?? []} onChange={onChange} placeholder={def.placeholder} label={short} />
      break
    case 'number':
      input = <TextInput type="number" value={String(value ?? '')} onChange={(e) => onChange(Number(e.target.value))} />
      break
    default:
      input = <TextInput block value={String(value ?? '')} placeholder={def.placeholder} onChange={(e) => onChange(e.target.value)} />
  }
  // chips/list contain their own inputs; FormControl needs exactly one input child, so label them manually
  if (def.type === 'chips' || def.type === 'list') {
    return (
      <div className={fieldClass} role="group" aria-labelledby={`${groupId}-l`} aria-describedby={def.hint ? `${groupId}-h` : undefined}>
        <Text as="div" weight="semibold" size="small" className="field-label" id={`${groupId}-l`}>
          {def.label}
        </Text>
        {input}
        {def.hint && <Text as="div" size="small" className="muted field-hint" id={`${groupId}-h`}>{def.hint}</Text>}
      </div>
    )
  }
  return (
    <FormControl className={fieldClass}>
      <FormControl.Label>{def.label}</FormControl.Label>
      {input}
      {def.hint && <FormControl.Caption>{def.hint}</FormControl.Caption>}
    </FormControl>
  )
}

/** Renders grouped fields for a `data` object; calls onChange with a partial patch. */
export function FieldForm({
  groups,
  data,
  onChange,
  compact = false,
  firstGroupPrefix,
}: {
  groups: FieldGroup[]
  data: Data
  onChange: (patch: Data) => void
  compact?: boolean
  firstGroupPrefix?: React.ReactNode
}) {
  return (
    <div className="field-form">
      {groups.map((g, gi) => (
        <section key={g.title} className="box">
          <div className="box-header">{g.title}</div>
          <div className={compact ? 'box-body field-grid' : 'box-body'}>
            {gi === 0 && firstGroupPrefix}
            {g.fields.map((f) => (
              <Field key={f.key} def={f} value={data[f.key]} collapsibleChips={compact} onChange={(v) => onChange({ [f.key]: v })} />
            ))}
          </div>
        </section>
      ))}
    </div>
  )
}

export function SaveIndicator({ state }: { state: SaveState }) {
  if (state === 'idle') return null
  if (state === 'saving') return <Text size="small" className="muted" role="status">กำลังบันทึก…</Text>
  if (state === 'error')
    return (
      <Text size="small" className="danger" role="alert">
        <AlertIcon size={12} /> บันทึกไม่สำเร็จ — จะลองใหม่อัตโนมัติ ข้อความที่พิมพ์ยังอยู่
      </Text>
    )
  return (
    <Text size="small" className="success">
      <CheckIcon size={12} /> บันทึกแล้ว
    </Text>
  )
}

/** A disabled action that belongs to a later build phase. */
export function LaterButton({ children, phase, icon }: { children: React.ReactNode; phase: number; icon?: React.ElementType }) {
  return (
    <Button disabled leadingVisual={icon} title={`เปิดใช้ในเฟส ${phase}`}>
      {children} <span className="phase-tag">เฟส {phase}</span>
    </Button>
  )
}
