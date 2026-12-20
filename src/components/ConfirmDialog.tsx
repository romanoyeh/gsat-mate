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
      className="fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/55 p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-[28px] bg-white dark:bg-[#1C1C1E] p-6 shadow-2xl border border-black/5 dark:border-white/10 safe-pb">
        <h2
          id="confirm-dialog-title"
          className="text-xl font-bold tracking-tight text-black dark:text-white"
        >
          {step === 2 ? '最後一次確認' : title}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-neutral-600 dark:text-[#EBEBF5]/75">
          {step === 2 ? secondConfirmPrompt : description}
        </p>

        <div className="mt-6 flex flex-col gap-2.5 sm:flex-row-reverse">
          <button
            type="button"
            onClick={handlePrimary}
            className={`tap-target w-full rounded-2xl px-5 py-3.5 text-base font-bold text-white transition-colors ${
              danger
                ? 'bg-[#FF3B30] dark:bg-[#FF453A] hover:opacity-90'
                : 'bg-[#007AFF] dark:bg-[#0A84FF] hover:opacity-90'
            }`}
          >
            {step === 2 ? `確定執行：${confirmLabel}` : confirmLabel}
          </button>
          <button
            type="button"
            onClick={handleCancel}
            className="tap-target w-full rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E] px-5 py-3.5 text-base font-semibold text-neutral-800 dark:text-white hover:bg-neutral-200 dark:hover:bg-[#3A3A3C] transition-colors"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}
