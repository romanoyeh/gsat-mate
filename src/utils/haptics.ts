import type { ExamRecord } from '../types/exam'

export function triggerHaptic(enabled = true, duration = 12): void {
  if (!enabled) return
  try {
    if (typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function') {
      navigator.vibrate(duration)
    }
  } catch {
    // Ignore on devices without vibration support (e.g. iOS Safari)
  }
}

export function formatSeconds(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  const hours = Math.floor(safe / 3600)
  const mins = Math.floor((safe % 3600) / 60)
  const secs = safe % 60
  const pad = (n: number) => String(n).padStart(2, '0')
  if (hours > 0) {
    return `${hours}:${pad(mins)}:${pad(secs)}`
  }
  return `${pad(mins)}:${pad(secs)}`
}

export function formatDurationCompact(totalSeconds: number): string {
  const safe = Math.max(0, Math.floor(totalSeconds))
  if (safe < 60) {
    return `${safe}s`
  }
  const totalMins = Math.floor(safe / 60)
  const secs = safe % 60
  if (totalMins < 240) {
    return secs === 0 ? `${totalMins}m` : `${totalMins}m ${String(secs).padStart(2, '0')}s`
  }
  const hours = Math.floor(totalMins / 60)
  const remMins = totalMins % 60
  return remMins === 0 ? `${hours}h` : `${hours}h ${remMins}m`
}

export function computeExamElapsedSec(
  exam: Pick<ExamRecord, 'elapsedSec' | 'timerEnabled' | 'timerRunningSince'> &
    Partial<Pick<ExamRecord, 'timerDurationSec' | 'overtimeUnlocked' | 'status'>>,
  nowMs = Date.now(),
): number {
  const base = Math.max(0, Math.floor(exam.elapsedSec || 0))
  if (exam.status === 'graded' || !exam.timerEnabled || !exam.timerRunningSince) {
    return base
  }
  const delta = Math.max(0, Math.floor((nowMs - exam.timerRunningSince) / 1000))
  const raw = base + delta
  const limit =
    typeof exam.timerDurationSec === 'number' && exam.timerDurationSec > 0
      ? Math.floor(exam.timerDurationSec)
      : null
  const unlocked = Boolean(exam.overtimeUnlocked) || (limit !== null && base > limit)
  if (limit !== null && !unlocked) {
    return Math.min(limit, raw)
  }
  return raw
}

export interface ExamTimeSpentInfo {
  hasTime: boolean
  elapsedSec: number
  limitSec: number | null
  overtimeSec: number
  isOvertime: boolean
  isTimeUpStop: boolean
  durationLabel: string
  overtimeLabel: string | null
  compactBadgeLabel: string
  limitLabel: string | null
}

export function describeExamTimeSpent(
  exam: Pick<
    ExamRecord,
    'elapsedSec' | 'timerEnabled' | 'timerDurationSec' | 'timerRunningSince'
  > &
    Partial<Pick<ExamRecord, 'overtimeUnlocked' | 'status'>>,
  nowMs = Date.now(),
): ExamTimeSpentInfo {
  const elapsedSec = computeExamElapsedSec(exam, nowMs)
  const hasTime = Boolean(exam.timerEnabled) || elapsedSec > 0
  if (!hasTime) {
    return {
      hasTime: false,
      elapsedSec: 0,
      limitSec: null,
      overtimeSec: 0,
      isOvertime: false,
      isTimeUpStop: false,
      durationLabel: 'Untimed',
      overtimeLabel: null,
      compactBadgeLabel: 'Untimed',
      limitLabel: null,
    }
  }
  const limitSec =
    exam.timerEnabled && exam.timerDurationSec > 0 ? Math.floor(exam.timerDurationSec) : null
  const overtimeSec = limitSec !== null && elapsedSec > limitSec ? elapsedSec - limitSec : 0
  const isOvertime = overtimeSec > 0
  const unlocked =
    Boolean(exam.overtimeUnlocked) ||
    (limitSec !== null && Math.floor(exam.elapsedSec || 0) > limitSec)
  const isTimeUpStop =
    exam.status !== 'graded' && limitSec !== null && !unlocked && elapsedSec >= limitSec
  const durationLabel = formatDurationCompact(elapsedSec)
  const overtimeLabel = isOvertime ? `+${formatDurationCompact(overtimeSec)} OT` : null
  const limitLabel = limitSec !== null ? formatDurationCompact(limitSec) : null
  const compactBadgeLabel = isOvertime ? `${durationLabel} (${overtimeLabel})` : durationLabel

  return {
    hasTime: true,
    elapsedSec,
    limitSec,
    overtimeSec,
    isOvertime,
    isTimeUpStop,
    durationLabel,
    overtimeLabel,
    compactBadgeLabel,
    limitLabel,
  }
}

export function getTodayDateString(): string {
  const now = new Date()
  const y = now.getFullYear()
  const m = String(now.getMonth() + 1).padStart(2, '0')
  const d = String(now.getDate()).padStart(2, '0')
  return `${y}-${m}-${d}`
}
