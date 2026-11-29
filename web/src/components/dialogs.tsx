import { useRef, useState } from 'react'
import { Button, Dialog, Flash, FormControl, TextInput, Text } from '@primer/react'
import { SyncIcon } from '@primer/octicons-react'

const MAX_NAME = 120

/** Ask for one line of text (a name/title). */
export function NameDialog({
  title, label, initial = '', submitLabel = 'สร้าง', note, onSubmit, onClose,
}: {
  /** extra explanation under the field */
  note?: string
  title: string
  label: string
  initial?: string
  submitLabel?: string
  onSubmit: (value: string) => Promise<void> | void
  onClose: () => void
}) {
  const [value, setValue] = useState(initial)
  const inputRef = useRef<HTMLInputElement>(null)
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState<string | null>(null)
  const submit = async () => {
    if (!value.trim()) return setError('กรุณากรอกข้อมูล')
    setBusy(true)
    try {
      await onSubmit(value.trim())
      onClose()
    } catch (e) {
      setError((e as Error).message)
      setBusy(false)
    }
  }
  return (
    <Dialog
      title={title}
      onClose={onClose}
      initialFocusRef={inputRef}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose },
        { content: submitLabel, buttonType: 'primary', onClick: submit, disabled: busy },
      ]}
    >
      <FormControl>
        <FormControl.Label>{label}</FormControl.Label>
        <TextInput
          block
          ref={inputRef}
          maxLength={MAX_NAME}
          value={value}
          onChange={(e) => setValue(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) void submit()
          }}
        />
        {note && !error && <FormControl.Caption>{note}</FormControl.Caption>}
        {error && <FormControl.Validation variant="error">{error}</FormControl.Validation>}
      </FormControl>
    </Dialog>
  )
}

/** Confirm a destructive action by typing nothing — just a clear sentence. */
export function ConfirmDelete({ what, detail, onConfirm, onClose }: { what: string; detail?: string; onConfirm: () => Promise<void> | void; onClose: () => void }) {
  return (
    <Dialog
      title={`ลบ${what}?`}
      onClose={onClose}
      footerButtons={[
        { content: 'ยกเลิก', onClick: onClose },
        {
          content: 'ลบ',
          buttonType: 'danger',
          onClick: async () => {
            await onConfirm()
            onClose()
          },
        },
      ]}
    >
      <Text as="p">{detail ?? 'ลบแล้วกู้คืนไม่ได้'}</Text>
    </Dialog>
  )
}

/** A load failure with the reason and a way to try again (never an endless spinner). */
export function LoadError({ message, onRetry }: { message: string; onRetry?: () => void }) {
  return (
    <Flash variant="danger" className="load-error">
      <span>โหลดข้อมูลไม่สำเร็จ: {message}</span>
      {onRetry && (
        <Button size="small" leadingVisual={SyncIcon} onClick={onRetry}>
          ลองใหม่
        </Button>
      )}
    </Flash>
  )
}
