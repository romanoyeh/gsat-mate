import { useState } from 'react'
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
  onConfirm: () => void
  onCancel: () => void
}

export function ConfirmDialog({
  open,
  title,
  description,
  confirmLabel = '確認',
  cancelLabel = '取消',
  danger = false,
  requireDoubleConfirm = false,
  secondConfirmPrompt = '請再次點擊下方按鈕以確認此不可復原的操作',
  onConfirm,
  onCancel,
}: ConfirmDialogProps) {
  const [step, setStep] = useState<1 | 2>(1)

  if (!open) return null

  const handlePrimary = () => {
    if (requireDoubleConfirm && step === 1) {
      setStep(2)
      return
    }
    setStep(1)
    onConfirm()
  }

  const handleCancel = () => {
    setStep(1)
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
        className="animate-sheet-in w-full max-w-md rounded-[28px] bg-[#111111] p-6 shadow-2xl border border-white/14 safe-pb"
        onClick={(e) => e.stopPropagation()}
      >
        <h2
          id="confirm-dialog-title"
          className="text-xl font-bold tracking-tight text-white"
        >
          {step === 2 ? '最後一次確認' : title}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-zinc-400">
          {step === 2 ? secondConfirmPrompt : description}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            onClick={handlePrimary}
            className={`tap-target w-full rounded-2xl px-5 py-3.5 text-base font-bold transition-colors ${
              danger
                ? 'bg-[#FF453A] text-white hover:opacity-90'
                : 'bg-white text-black hover:opacity-90'
            }`}
          >
            {step === 2 ? `確定執行：${confirmLabel}` : confirmLabel}
          </button>
          <button
            type="button"
            onClick={handleCancel}
            className="tap-target w-full rounded-2xl bg-[#1C1C1E] border border-white/10 px-5 py-3.5 text-base font-semibold text-white hover:bg-[#2C2C2E] transition-colors"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
