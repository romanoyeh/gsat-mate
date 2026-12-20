import { X } from 'lucide-react'
import { useState } from 'react'
import { createPortal } from 'react-dom'

interface RenameDialogProps {
  open: boolean
  title: string
  label?: string
  initialValue: string
  placeholder?: string
  helperText?: string
  onConfirm: (nextValue: string) => void | Promise<void>
  onCancel: () => void
}

function RenameDialogForm({
  title,
  label = '新名稱',
  initialValue,
  placeholder = '請輸入名稱',
  helperText,
  onConfirm,
  onCancel,
}: Omit<RenameDialogProps, 'open'>) {
  const [value, setValue] = useState(initialValue)
  const [saving, setSaving] = useState(false)

  const trimmed = value.trim()

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!trimmed || saving) return
    setSaving(true)
    try {
      await onConfirm(trimmed)
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="fixed inset-0 z-[100] flex items-center justify-center bg-black/55 px-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      <form
        onSubmit={handleSubmit}
        className="w-full max-w-sm rounded-3xl bg-white dark:bg-[#1C1C1E] border border-black/10 dark:border-white/10 p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-black dark:text-white">{title}</h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="關閉"
            className="tap-target flex h-9 w-9 items-center justify-center rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-500 dark:text-[#AEAEB2]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">{label}</label>
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            autoFocus
            className="w-full rounded-2xl border border-black/12 dark:border-white/15 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-base font-bold text-black dark:text-white outline-none focus:border-[#007AFF] dark:focus:border-[#0A84FF]"
          />
          {helperText && (
            <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">{helperText}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="tap-target rounded-2xl bg-[#E5E5EA] dark:bg-[#2C2C2E] py-3 text-sm font-bold text-black dark:text-white"
          >
            取消
          </button>
          <button
            type="submit"
            disabled={!trimmed || saving}
            className="tap-target rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] py-3 text-sm font-bold text-white disabled:opacity-40"
          >
            {saving ? '儲存中…' : '儲存'}
          </button>
        </div>
      </form>
    </div>,
    document.body,
  )
}

export function RenameDialog({ open, ...props }: RenameDialogProps) {
  if (!open) return null
  return <RenameDialogForm key={props.initialValue} {...props} />
}
