import { useState } from 'react'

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

  return (
    <div
      className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-dialog-title"
    >
      <div className="w-full max-w-md rounded-[24px] bg-white p-6 shadow-2xl border border-slate-200/80 safe-pb">
        <h2 id="confirm-dialog-title" className="text-xl font-bold text-slate-900">
          {step === 2 ? '最後一次確認' : title}
        </h2>
        <p className="mt-2 text-base leading-relaxed text-slate-600">
          {step === 2 ? secondConfirmPrompt : description}
        </p>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row-reverse">
          <button
            type="button"
            onClick={handlePrimary}
            className={`tap-target w-full rounded-2xl px-5 py-3.5 text-base font-semibold text-white transition-colors ${
              danger
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-[#007AFF] hover:bg-[#005FCC]'
            }`}
          >
            {step === 2 ? `確定執行：${confirmLabel}` : confirmLabel}
          </button>
          <button
            type="button"
            onClick={handleCancel}
            className="tap-target w-full rounded-2xl bg-slate-100 px-5 py-3.5 text-base font-semibold text-slate-700 hover:bg-slate-200 transition-colors"
          >
            {cancelLabel}
          </button>
        </div>
      </div>
    </div>
  )
}
