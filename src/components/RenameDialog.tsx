import { X } from 'lucide-react'
import { useEffect, useState } from 'react'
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
  label = 'New name',
  initialValue,
  placeholder = 'Enter name',
  helperText,
  onConfirm,
  onCancel,
}: Omit<RenameDialogProps, 'open'>) {
  const [value, setValue] = useState(initialValue)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saving, onCancel])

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
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-center justify-center bg-black/70 backdrop-blur-[2px] px-4"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onCancel}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-in w-full max-w-sm rounded-3xl bg-[#111111] border border-white/14 p-5 space-y-4 shadow-2xl"
      >
        <div className="flex items-center justify-between gap-2">
          <h2 className="text-lg font-extrabold text-white">{title}</h2>
          <button
            type="button"
            onClick={onCancel}
            aria-label="Close"
            className="tap-target flex h-9 w-9 items-center justify-center rounded-full bg-[#1C1C1E] text-zinc-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="space-y-1.5">
          <label className="text-xs font-bold text-[#71717A]">{label}</label>
          <input
            type="text"
            value={value}
            onChange={(e) => setValue(e.target.value)}
            placeholder={placeholder}
            autoFocus
            className="w-full rounded-2xl border border-white/15 bg-[#1C1C1E] px-4 py-3 text-base font-bold text-white outline-none focus:border-white"
          />
          {helperText && (
            <p className="text-xs text-[#71717A]">{helperText}</p>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={onCancel}
            className="tap-target rounded-2xl bg-[#1C1C1E] border border-white/10 py-3 text-sm font-bold text-white"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={!trimmed || saving}
            className="tap-target rounded-2xl bg-white py-3 text-sm font-bold text-black disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Save'}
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
