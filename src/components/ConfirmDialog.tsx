import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'

interface ConfirmDialogProps {
  open: boolean
  title: string
  description: string
  confirmLabel?: string
  cancelLabel?: string
  danger?: boolean
  requireDoubleConfirm?: boolean
  secondConfirmPrompt?: string
  onConfirm: () => void | Promise<void>
  onCancel: () => void
}

function ConfirmDialogContent({
  title,
  description,
  confirmLabel = 'Confirm',
  cancelLabel = 'Cancel',
  danger = false,
  requireDoubleConfirm = false,
  secondConfirmPrompt = 'Tap below again to confirm this irreversible action.',
  onConfirm,
  onCancel,
}: Omit<ConfirmDialogProps, 'open'>) {
  const [step, setStep] = useState<1 | 2>(1)
  const [busy, setBusy] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) {
        onCancel()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [busy, onCancel])

  const handlePrimary = async () => {
    if (busy) return
    if (requireDoubleConfirm && step === 1) {
      setStep(2)
      return
    }
    setBusy(true)
    try {
      await onConfirm()
    } finally {
      setBusy(false)
    }
  }

  const handleCancel = () => {
    if (busy) return
    onCancel()
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
      onClick={handleCancel}
    >
      <div
        className="animate-sheet-in w-full max-w-md rounded-[28px] bg-[#141418] p-6 shadow-2xl border border-white/[0.08] safe-pb"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="confirm-dialog-title"
          className="text-xl font-bold tracking-tight text-white"
        >
          {step === 2 ? 'Final confirmation' : title}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-zinc-400">
          {step === 2 ? secondConfirmPrompt : description}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            disabled={busy}
            onClick={() => void handlePrimary()}
            className={`tap-target w-full rounded-2xl px-5 py-3.5 text-base font-bold transition-colors disabled:opacity-50 ${
              danger
                ? 'bg-[#EA4335] text-white hover:opacity-90'
                : 'bg-white text-black hover:opacity-90'
            }`}
          >
            {busy ? 'Working...' : step === 2 ? `Confirm: ${confirmLabel}` : confirmLabel}
          </button>
          <button
            type="button"
            disabled={busy}
            onClick={handleCancel}
            className="tap-target w-full rounded-2xl bg-[#1E1E24] px-5 py-3.5 text-base font-semibold text-[#F4F4F6] hover:bg-[#27272F] transition-colors disabled:opacity-50"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function ConfirmDialog({ open, ...props }: ConfirmDialogProps) {
  if (!open) return null
  return <ConfirmDialogContent {...props} />
}
