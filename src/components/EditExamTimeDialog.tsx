import { Clock, X } from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { SUBJECTS } from '../data/subjects'
import type { ExamRecord } from '../types/exam'
import {
  buildQuickTimePresetMinutes,
  computeExamElapsedSec,
  computeManualElapsedSec,
  describeExamTimeSpent,
  MAX_MANUAL_EXAM_MINUTES,
  MAX_MANUAL_EXAM_SEC,
  normalizeDigitsInput,
  triggerHaptic,
} from '../utils/haptics'

interface EditExamTimeDialogProps {
  open: boolean
  exam: ExamRecord | null
  hapticEnabled?: boolean
  onSave: (
    result: { untimed: true } | { untimed?: false; elapsedSec: number },
  ) => void | Promise<void>
  onCancel: () => void
}

function EditExamTimeDialogForm({
  exam,
  hapticEnabled = true,
  onSave,
  onCancel,
}: {
  exam: ExamRecord
  hapticEnabled: boolean
  onSave: EditExamTimeDialogProps['onSave']
  onCancel: () => void
}) {
  const initSec = computeExamElapsedSec(exam)
  const [minutesText, setMinutesText] = useState<string>(() =>
    initSec > 0 ? String(Math.floor(initSec / 60)) : '',
  )
  const [secondsText, setSecondsText] = useState<string>(() =>
    initSec > 0 && initSec % 60 > 0 ? String(initSec % 60).padStart(2, '0') : '',
  )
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

  const totalSec = computeManualElapsedSec(minutesText, secondsText)
  const hasLimit = exam.timerEnabled && exam.timerDurationSec > 0
  const previewInfo = describeExamTimeSpent({
    ...exam,
    elapsedSec: totalSec,
    timerRunningSince: null,
    overtimeUnlocked: hasLimit && totalSec > exam.timerDurationSec,
    status: 'graded',
  })

  const presetMinutes = buildQuickTimePresetMinutes(
    exam.timerDurationSec > 0
      ? exam.timerDurationSec
      : SUBJECTS[exam.subject].defaultDurationMin * 60,
  )

  const applyTotalSeconds = (nextSec: number) => {
    const clamped = Math.max(0, Math.min(MAX_MANUAL_EXAM_SEC, Math.floor(nextSec)))
    if (clamped === 0) {
      setMinutesText('')
      setSecondsText('')
      return
    }
    setMinutesText(String(Math.floor(clamped / 60)))
    const rem = clamped % 60
    setSecondsText(rem > 0 ? String(rem).padStart(2, '0') : '')
  }

  const handleStepMinutes = (deltaMin: number) => {
    triggerHaptic(hapticEnabled)
    applyTotalSeconds(totalSec + deltaMin * 60)
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (totalSec <= 0 || saving) return
    setSaving(true)
    try {
      await onSave({ elapsedSec: totalSec })
    } finally {
      setSaving(false)
    }
  }

  const handleMarkUntimed = async () => {
    if (saving) return
    triggerHaptic(hapticEnabled)
    setSaving(true)
    try {
      await onSave({ untimed: true })
    } finally {
      setSaving(false)
    }
  }

  const showUntimedOption = exam.timerEnabled || exam.elapsedSec > 0

  return createPortal(
    <div
      data-testid="edit-exam-time-dialog"
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
      role="dialog"
      aria-modal="true"
      aria-label="Set Time Spent"
      onClick={() => {
        if (!saving) onCancel()
      }}
    >
      <form
        onSubmit={handleSubmit}
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-in w-full max-w-sm rounded-[28px] bg-[#141418] border border-white/12 p-5 space-y-4 shadow-2xl safe-pb"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0 flex items-center gap-2.5">
            <div className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#3B96F3]/[0.16] text-[#60A5FA]">
              <Clock className="h-4 w-4 shrink-0" />
            </div>
            <div className="min-w-0">
              <h2 className="text-lg font-extrabold text-white leading-tight">
                Set Time Spent
              </h2>
              <p className="truncate text-xs font-semibold text-[#8E9297]">
                {exam.title}
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            aria-label="Close"
            className="tap-target flex h-9 w-9 shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-zinc-400"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Live Preview */}
        <div
          data-testid="edit-time-preview"
          className="rounded-2xl bg-[#1C1C21] px-4 py-2.5 flex items-center justify-between gap-2 text-xs tabular-nums"
        >
          <span className="font-semibold text-[#A1A1AA]">Preview</span>
          <span className="flex items-center gap-1.5 flex-wrap justify-end">
            <strong className="text-base font-extrabold text-[#F4F4F6]">
              {totalSec > 0 ? previewInfo.durationLabel : 'Untimed'}
            </strong>
            {hasLimit && previewInfo.limitLabel && (
              <span className="font-semibold text-[#8E9297]">/ {previewInfo.limitLabel}</span>
            )}
            {totalSec > 0 && previewInfo.overtimeLabel && (
              <span className="rounded-full bg-[#EA4335]/[0.16] px-2 py-0.5 text-[11px] font-bold text-[#F87171]">
                {previewInfo.overtimeLabel}
              </span>
            )}
          </span>
        </div>

        {/* Minutes & Seconds Inputs */}
        <div className="grid grid-cols-2 gap-2.5">
          <div className="space-y-1">
            <label
              htmlFor="edit-time-minutes-input"
              className="text-xs font-bold text-[#8E9297]"
            >
              Minutes
            </label>
            <input
              id="edit-time-minutes-input"
              type="text"
              inputMode="numeric"
              aria-label="Minutes"
              placeholder="0"
              autoFocus
              value={minutesText}
              onChange={(e) => {
                const digits = normalizeDigitsInput(e.target.value)
                if (digits === '') {
                  setMinutesText('')
                  return
                }
                const parsed = Number.parseInt(digits, 10)
                setMinutesText(
                  Number.isFinite(parsed)
                    ? String(Math.min(MAX_MANUAL_EXAM_MINUTES, parsed))
                    : '',
                )
              }}
              className="w-full rounded-2xl border border-white/14 bg-[#1C1C21] px-3.5 py-2.5 text-center text-base font-extrabold tabular-nums text-white outline-none focus:border-white"
            />
          </div>

          <div className="space-y-1">
            <label
              htmlFor="edit-time-seconds-input"
              className="text-xs font-bold text-[#8E9297]"
            >
              Seconds
            </label>
            <input
              id="edit-time-seconds-input"
              type="text"
              inputMode="numeric"
              aria-label="Seconds"
              placeholder="00"
              value={secondsText}
              onChange={(e) => {
                const digits = normalizeDigitsInput(e.target.value)
                if (digits === '') {
                  setSecondsText('')
                  return
                }
                const parsed = Number.parseInt(digits, 10)
                setSecondsText(
                  Number.isFinite(parsed) ? String(Math.min(59, parsed)) : '',
                )
              }}
              className="w-full rounded-2xl border border-white/14 bg-[#1C1C21] px-3.5 py-2.5 text-center text-base font-extrabold tabular-nums text-white outline-none focus:border-white"
            />
          </div>
        </div>

        {/* Quick Stepper Row */}
        <div className="grid grid-cols-4 gap-1.5">
          {([-10, -5, 5, 10] as const).map((delta) => (
            <button
              key={delta}
              type="button"
              onClick={() => handleStepMinutes(delta)}
              className="tap-target rounded-xl bg-[#1C1C21] hover:bg-[#24242B] py-2 text-xs font-extrabold text-[#D4D4D8] tabular-nums"
            >
              {delta > 0 ? `+${delta}m` : `${delta}m`}
            </button>
          ))}
        </div>

        {/* Quick Preset Pills */}
        <div className="flex flex-wrap gap-1.5">
          {presetMinutes.map((min) => {
            const active = totalSec === min * 60
            return (
              <button
                key={min}
                type="button"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setMinutesText(String(min))
                  setSecondsText('')
                }}
                className={`tap-target flex-1 min-w-[54px] rounded-xl px-2 py-2 text-xs font-bold tabular-nums transition-colors ${
                  active
                    ? 'bg-[#F4F4F6] text-[#09090B]'
                    : 'bg-[#1C1C21] text-[#D4D4D8] hover:bg-[#24242B]'
                }`}
              >
                {min}m
              </button>
            )
          })}
        </div>

        {showUntimedOption && (
          <button
            type="button"
            id="edit-time-untimed-btn"
            disabled={saving}
            onClick={() => void handleMarkUntimed()}
            className="tap-target w-full rounded-2xl bg-[#1C1C21] hover:bg-[#24242B] py-2.5 text-xs font-bold text-[#A1A1AA] disabled:opacity-40"
          >
            Mark as Untimed
          </button>
        )}

        <div className="grid grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onCancel}
            className="tap-target rounded-2xl bg-[#1C1C21] border border-white/10 py-3 text-sm font-bold text-white disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="submit"
            id="edit-time-save-btn"
            disabled={totalSec <= 0 || saving}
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

export function EditExamTimeDialog({
  open,
  exam,
  hapticEnabled = true,
  onSave,
  onCancel,
}: EditExamTimeDialogProps) {
  if (!open || !exam) return null
  return (
    <EditExamTimeDialogForm
      key={`${exam.id}-${exam.elapsedSec}-${exam.timerEnabled}`}
      exam={exam}
      hapticEnabled={hapticEnabled}
      onSave={onSave}
      onCancel={onCancel}
    />
  )
}
