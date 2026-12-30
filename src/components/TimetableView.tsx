import {
  ArrowLeftRight,
  Check,
  ChevronLeft,
  ChevronRight,
  Pencil,
  Plus,
  Settings,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState, type FormEvent } from 'react'
import { createPortal } from 'react-dom'
import { getPlannerState, updatePlannerSection } from '../db/database'
import type { AppSettings } from '../types/exam'
import type { PlannerState } from '../types/planner'
import { triggerHaptic } from '../utils/haptics'
import {
  formatLocalDateString,
  getEffectiveSubjectForDate,
  getWeekDates,
  parseLocalDateString,
  parseTimeToMins,
} from '../utils/plannerUtils'
import { SwapCreateModal, SwapListModal } from './SwapModals'

const WEEKDAY_SHORT = ['M', 'T', 'W', 'T', 'F'] as const
const WEEKDAY_NAMES = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

interface CellVisualStyle {
  backgroundColor: string
  borderColor: string
  textColor: string
  dotColor: string
}

interface EditingCell {
  periodIdx: number
  dayIdx: number
}

function normalizeHex(raw: string): string {
  const trimmed = raw.trim()
  if (/^#[0-9a-fA-F]{6}$/.test(trimmed)) {
    return trimmed
  }
  const shortMatch = /^#([0-9a-fA-F]{3})$/.exec(trimmed)
  if (shortMatch) {
    const [r, g, b] = shortMatch[1]
    return `#${r}${r}${g}${g}${b}${b}`
  }
  return '#3B96F3'
}

function getCellVisualStyle(rawColor: string): CellVisualStyle {
  const hex = normalizeHex(rawColor)
  const value = Number.parseInt(hex.slice(1), 16)
  const r = (value >> 16) & 255
  const g = (value >> 8) & 255
  const b = value & 255
  const luminance = (0.299 * r + 0.587 * g + 0.114 * b) / 255

  // Keep dark swatches such as #111111 visible and crisp on pure-black OLED cards.
  if (luminance < 0.14) {
    return {
      backgroundColor: 'rgba(255, 255, 255, 0.08)',
      borderColor: 'rgba(255, 255, 255, 0.22)',
      textColor: '#F4F4F6',
      dotColor: '#71717A',
    }
  }

  // Match original all-in-one timetable styling:
  // background: ${hex}1F; color: ${hex}; border: 1.5px solid ${hex}4D;
  return {
    backgroundColor: `${hex}1F`,
    borderColor: `${hex}4D`,
    textColor: hex,
    dotColor: hex,
  }
}

function formatShortMonthDay(dateStr: string): string {
  const parsed = parseLocalDateString(dateStr)
  if (!parsed) return dateStr
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${m}-${d}`
}

function CellEditModalContent({
  periodIdx,
  dayIdx,
  planner,
  currentBaseSubject,
  weekCellSwapped,
  onApply,
  onClose,
}: {
  periodIdx: number
  dayIdx: number
  planner: PlannerState
  currentBaseSubject: string
  weekCellSwapped: boolean
  onApply: (subject: string) => void
  onClose: () => void
}) {
  const [customSubject, setCustomSubject] = useState('')

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  const slot = planner.timeSlots[periodIdx]
  const timeRange = slot?.start && slot?.end ? ` (${slot.start}–${slot.end})` : ''
  const titleText = `${WEEKDAY_NAMES[dayIdx]} · P${periodIdx + 1}${timeRange}`

  const handleCustomSubmit = (e: FormEvent) => {
    e.preventDefault()
    const trimmed = customSubject.trim()
    if (!trimmed) return
    onApply(trimmed)
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="cell-edit-title"
      onClick={onClose}
    >
      <div
        className="animate-sheet-in flex w-full max-w-md max-h-[85dvh] flex-col overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#131316] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <div className="min-w-0">
            <h2
              id="cell-edit-title"
              className="text-lg font-bold tracking-tight text-[#F4F4F6] tabular-nums"
            >
              {titleText}
            </h2>
            <p className="mt-0.5 text-xs text-zinc-400">
              Default: {currentBaseSubject || 'Empty'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-zinc-400 hover:text-white"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          {weekCellSwapped && (
            <div className="rounded-xl border border-[#F5B82E]/30 bg-[#F5B82E]/[0.14] px-3 py-2 text-xs leading-relaxed text-[#FBBF24]">
              This slot has a swap this week. Editing updates the default weekly timetable.
            </div>
          )}

          <div className="space-y-2">
            <p className="text-xs font-bold text-zinc-400">Subjects</p>
            <div className="grid grid-cols-3 gap-2">
              {planner.subjects.map((subj) => {
                const isSelected = currentBaseSubject === subj
                const style = getCellVisualStyle(planner.subjectColors[subj] || '#3B96F3')
                return (
                  <button
                    key={subj}
                    type="button"
                    onClick={() => onApply(subj)}
                    className={`flex min-h-[44px] items-center justify-center gap-1.5 rounded-xl border px-2.5 text-sm font-semibold transition-colors ${
                      isSelected
                        ? 'border-[#F4F4F6] bg-[#F4F4F6]/[0.14] text-[#F4F4F6]'
                        : 'border-white/[0.08] bg-[#1C1C21] text-[#F4F4F6] hover:bg-[#25252C]'
                    }`}
                  >
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: style.dotColor }}
                    />
                    <span className="truncate">{subj}</span>
                    {isSelected && <Check className="h-3.5 w-3.5 shrink-0 text-[#F4F4F6]" />}
                  </button>
                )
              })}
            </div>
          </div>

          <form onSubmit={handleCustomSubmit} className="space-y-2">
            <label htmlFor="custom-subject-input" className="block text-xs font-bold text-zinc-400">
              Custom Subject
            </label>
            <div className="flex gap-2">
              <input
                id="custom-subject-input"
                type="text"
                value={customSubject}
                onChange={(e) => setCustomSubject(e.target.value)}
                placeholder="Enter subject name"
                maxLength={12}
                className="min-h-[44px] min-w-0 flex-1 rounded-xl border border-white/[0.1] bg-[#1C1C21] px-3.5 text-base text-[#F4F4F6] placeholder:text-zinc-500 outline-none focus:border-[#3B96F3]"
              />
              <button
                type="submit"
                disabled={!customSubject.trim()}
                className="min-h-[44px] shrink-0 rounded-xl bg-[#F4F4F6] px-4 text-sm font-bold text-[#09090B] hover:opacity-90 disabled:opacity-40"
              >
                Apply
              </button>
            </div>
          </form>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] px-5 pt-3 safe-pb">
          <button
            type="button"
            onClick={() => onApply('')}
            className="inline-flex min-h-[48px] items-center justify-center gap-1.5 rounded-2xl border border-[#EA4335]/30 bg-[#EA4335]/15 px-4 text-sm font-bold text-[#FCA5A5] hover:bg-[#EA4335]/25"
          >
            <Trash2 className="h-4 w-4" />
            Clear
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[48px] rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-4 text-sm font-semibold text-[#F4F4F6] hover:bg-[#25252C]"
          >
            Cancel
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function TimetableView({
  settings,
  onOpenSettings,
}: {
  settings: AppSettings
  onOpenSettings?: () => void
}) {
  const planner = getPlannerState(settings)
  const [now, setNow] = useState(() => new Date())
  const [weekOffset, setWeekOffset] = useState(0)
  const [isEditing, setIsEditing] = useState(false)
  const [editingCell, setEditingCell] = useState<EditingCell | null>(null)
  const [showSwapCreate, setShowSwapCreate] = useState(false)
  const [showSwapList, setShowSwapList] = useState(false)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const todayStr = formatLocalDateString(now)
  const currentMins = now.getHours() * 60 + now.getMinutes()

  const weekDates = useMemo(() => getWeekDates(weekOffset, now), [weekOffset, now])
  const weekDateObjects = useMemo(
    () => weekDates.map((d) => parseLocalDateString(d)),
    [weekDates],
  )
  const weekRangeLabel = `${formatShortMonthDay(weekDates[0])} — ${formatShortMonthDay(weekDates[4])}`
  const offsetBadge =
    weekOffset === 0 ? 'Current' : weekOffset > 0 ? `+${weekOffset}w` : `${weekOffset}w`

  const activeWeekSwaps = useMemo(() => {
    const set = new Set(weekDates)
    return planner.swaps.filter((s) => set.has(s.fromDate) || set.has(s.toDate))
  }, [planner.swaps, weekDates])

  const periodIndices = useMemo(
    () => Array.from({ length: planner.totalPeriods }, (_, idx) => idx),
    [planner.totalPeriods],
  )

  const ongoingPeriodIdx = useMemo(() => {
    for (let p = 0; p < planner.totalPeriods; p += 1) {
      const slot = planner.timeSlots[p]
      if (!slot) continue
      const startMins = parseTimeToMins(slot.start)
      const endMins = parseTimeToMins(slot.end)
      if (startMins >= 0 && endMins > startMins && startMins <= currentMins && currentMins < endMins) {
        return p
      }
    }
    return -1
  }, [planner.timeSlots, planner.totalPeriods, currentMins])

  const handleApplyCellSubject = (periodIdx: number, dayIdx: number, subject: string) => {
    void updatePlannerSection('timetable', (curr) => {
      const next = curr.timetable.map((r) => [...r])
      while (next.length <= periodIdx) {
        next.push(['', '', '', '', ''])
      }
      next[periodIdx][dayIdx] = subject
      return { timetable: next }
    })
    triggerHaptic(settings.hapticFeedback)
    setEditingCell(null)
  }

  const editingCellDateObj = editingCell ? weekDateObjects[editingCell.dayIdx] : null
  const editingCellSwapped =
    editingCell && editingCellDateObj
      ? getEffectiveSubjectForDate(
          editingCellDateObj,
          editingCell.periodIdx,
          planner.timetable,
          planner.swaps,
        ).swapped
      : false

  return (
    <div className="space-y-3">
      {/* Week Navigation Card */}
      <div className="card-apple flex items-center justify-between gap-1 px-2 py-2">
        <button
          type="button"
          onClick={() => setWeekOffset((prev) => prev - 1)}
          aria-label="Previous week"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl bg-[#1C1C21] text-[#F4F4F6] hover:bg-[#25252C]"
        >
          <ChevronLeft className="h-5 w-5" />
        </button>

        <button
          type="button"
          onClick={() => {
            setWeekOffset(0)
            triggerHaptic(settings.hapticFeedback)
          }}
          className="flex min-h-[44px] min-w-0 flex-1 flex-col items-center justify-center rounded-2xl px-2 hover:bg-white/[0.04]"
          aria-label="Jump to current week"
        >
          <span className="text-sm font-bold tracking-tight text-[#F4F4F6] tabular-nums">
            {weekRangeLabel}
          </span>
          <span
            className={`mt-0.5 text-[11px] font-bold tabular-nums ${
              weekOffset === 0 ? 'text-[#3B96F3]' : 'text-[#FBBF24]'
            }`}
          >
            {offsetBadge}
          </span>
        </button>

        <button
          type="button"
          onClick={() => setWeekOffset((prev) => prev + 1)}
          aria-label="Next week"
          className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl bg-[#1C1C21] text-[#F4F4F6] hover:bg-[#25252C]"
        >
          <ChevronRight className="h-5 w-5" />
        </button>
      </div>

      {/* Action Row */}
      <div className="flex items-center gap-2">
        <button
          type="button"
          onClick={() => {
            setIsEditing((prev) => !prev)
            triggerHaptic(settings.hapticFeedback)
          }}
          aria-pressed={isEditing}
          className={`inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl px-3.5 text-sm font-bold transition-colors ${
            isEditing
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'border border-white/[0.08] bg-[#1C1C21] text-[#F4F4F6] hover:bg-[#25252C]'
          }`}
        >
          {isEditing ? <Check className="h-4 w-4 shrink-0" /> : <Pencil className="h-4 w-4 shrink-0" />}
          {isEditing ? 'Done' : 'Edit'}
        </button>

        <button
          type="button"
          onClick={() => setShowSwapCreate(true)}
          className="inline-flex min-h-[44px] flex-1 items-center justify-center gap-1.5 rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-3.5 text-sm font-bold text-[#F4F4F6] hover:bg-[#25252C]"
        >
          <ArrowLeftRight className="h-4 w-4 shrink-0 text-[#FBBF24]" />
          Swap
        </button>

        {onOpenSettings && (
          <button
            type="button"
            onClick={onOpenSettings}
            aria-label="Timetable settings"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-2xl border border-white/[0.08] bg-[#1C1C21] text-zinc-300 hover:bg-[#25252C] hover:text-white"
          >
            <Settings className="h-5 w-5" />
          </button>
        )}
      </div>

      {isEditing && (
        <p className="px-1 text-center text-xs font-medium text-zinc-400">
          Tap any cell to edit subject
        </p>
      )}

      {/* Active Swaps Banner */}
      {activeWeekSwaps.length > 0 && (
        <div className="flex items-center justify-between gap-2 rounded-2xl border border-[#F5B82E]/25 bg-[#F5B82E]/[0.14] px-3.5 py-2 text-[#FBBF24]">
          <div className="flex items-center gap-2 min-w-0 text-xs font-bold tabular-nums">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5B82E]" />
            <span className="truncate">
              {activeWeekSwaps.length} active swap{activeWeekSwaps.length > 1 ? 's' : ''}
            </span>
          </div>
          <button
            type="button"
            onClick={() => setShowSwapList(true)}
            className="min-h-[36px] shrink-0 rounded-xl bg-[#F5B82E]/20 px-3 text-xs font-bold text-[#FDE68A] hover:bg-[#F5B82E]/30"
          >
            View
          </button>
        </div>
      )}

      {/* Timetable Grid */}
      <div className="card-apple overflow-hidden p-1.5">
        <table className="w-full table-fixed border-collapse">
          <thead>
            <tr>
              <th className="w-[42px] pb-1.5 pt-1 text-center text-[10px] font-bold text-zinc-500">
                #
              </th>
              {weekDates.map((dateStr, dayIdx) => {
                const isToday = dateStr === todayStr
                const dayNum = weekDateObjects[dayIdx]?.getDate()
                return (
                  <th
                    key={dateStr}
                    className="pb-1.5 pt-1 text-center align-middle font-normal"
                  >
                    <div className="flex flex-col items-center justify-center gap-0.5">
                      <span
                        className={`text-xs font-bold ${
                          isToday ? 'text-[#3B96F3]' : 'text-zinc-400'
                        }`}
                      >
                        {WEEKDAY_SHORT[dayIdx]}
                      </span>
                      <span
                        className={`inline-flex h-5 min-w-[20px] items-center justify-center rounded-full px-1 text-[11px] font-bold tabular-nums ${
                          isToday
                            ? 'bg-[#3B96F3] text-white'
                            : 'text-zinc-500'
                        }`}
                      >
                        {dayNum ?? ''}
                      </span>
                    </div>
                  </th>
                )
              })}
            </tr>
          </thead>
          <tbody>
            {periodIndices.map((periodIdx) => {
              const slot = planner.timeSlots[periodIdx]
              return (
                <tr key={periodIdx}>
                  <td className="w-[42px] px-0.5 py-1 text-center align-middle">
                    <div className="flex flex-col items-center justify-center leading-tight">
                      <span className="text-[11px] font-bold text-zinc-300 tabular-nums">
                        P{periodIdx + 1}
                      </span>
                      {slot?.start && (
                        <span className="mt-0.5 text-[9px] font-medium text-zinc-500 tabular-nums">
                          {slot.start}
                        </span>
                      )}
                    </div>
                  </td>
                  {weekDates.map((dateStr, dayIdx) => {
                    const dateObj = weekDateObjects[dayIdx]
                    const isTodayCol = dateStr === todayStr
                    const isOngoing = isTodayCol && ongoingPeriodIdx === periodIdx
                    const effective = dateObj
                      ? getEffectiveSubjectForDate(
                          dateObj,
                          periodIdx,
                          planner.timetable,
                          planner.swaps,
                        )
                      : { subject: planner.timetable[periodIdx]?.[dayIdx] ?? '', swapped: false }
                    const subject = effective.subject.trim()
                    const hasSubject = subject.length > 0
                    const visual = hasSubject
                      ? getCellVisualStyle(planner.subjectColors[subject] || '#3B96F3')
                      : null

                    const ringClass = isOngoing
                      ? 'ring-2 ring-inset ring-[#3B96F3] shadow-[inset_0_0_0_1px_rgba(244,244,246,0.35)]'
                      : ''

                    const interactive = isEditing || effective.swapped
                    const labelParts = [WEEKDAY_NAMES[dayIdx], `P${periodIdx + 1}`, subject || 'Empty']
                    if (effective.swapped) {
                      labelParts.push('Swapped')
                      if (effective.swapNote) labelParts.push(effective.swapNote)
                    }

                    const content = (
                      <>
                        {hasSubject ? (
                          <span
                            className="line-clamp-2 w-full text-center text-[12px] font-bold leading-[1.15] tracking-tight break-all"
                            style={{ color: visual?.textColor }}
                          >
                            {subject}
                          </span>
                        ) : isEditing ? (
                          <Plus className="h-3.5 w-3.5 text-zinc-500" />
                        ) : (
                          <span className="text-sm font-bold text-zinc-600">·</span>
                        )}

                        {effective.swapped && planner.showSwapPulse && (
                          <span
                            className="absolute right-1 top-1 h-2 w-2 rounded-full bg-[#F5B82E] shadow-[0_0_0_1.5px_#131316]"
                            aria-hidden="true"
                          />
                        )}
                      </>
                    )

                    const cellStyle = hasSubject
                      ? {
                          backgroundColor: visual?.backgroundColor,
                          borderColor: visual?.borderColor,
                          borderWidth: '1.5px',
                        }
                      : isOngoing
                        ? { backgroundColor: 'rgba(59, 150, 243, 0.10)' }
                        : undefined

                    const cellClass = `relative flex min-h-[54px] w-full items-center justify-center rounded-xl px-0.5 py-1 transition-colors ${
                      hasSubject
                        ? 'border-[1.5px]'
                        : isEditing
                          ? 'border border-dashed border-white/[0.12] bg-white/[0.02] hover:bg-white/[0.05]'
                          : 'border border-transparent bg-white/[0.025]'
                    } ${ringClass}`

                    return (
                      <td key={`${periodIdx}-${dateStr}`} className="p-[2px] align-middle">
                        {interactive ? (
                          <button
                            type="button"
                            onClick={() => {
                              if (isEditing) {
                                setEditingCell({ periodIdx, dayIdx })
                              } else if (effective.swapped) {
                                setShowSwapList(true)
                              }
                            }}
                            title={effective.swapNote ? `Swapped: ${effective.swapNote}` : undefined}
                            aria-label={
                              isEditing
                                ? `Edit ${labelParts.join(' ')}`
                                : `View swap ${labelParts.join(' ')}`
                            }
                            style={cellStyle}
                            className={cellClass}
                          >
                            {content}
                          </button>
                        ) : (
                          <div style={cellStyle} className={cellClass}>
                            {content}
                          </div>
                        )}
                      </td>
                    )
                  })}
                </tr>
              )
            })}
          </tbody>
        </table>
      </div>

      {/* Edit Cell Bottom-Sheet Modal */}
      {editingCell && (
        <CellEditModalContent
          key={`${editingCell.periodIdx}-${editingCell.dayIdx}`}
          periodIdx={editingCell.periodIdx}
          dayIdx={editingCell.dayIdx}
          planner={planner}
          currentBaseSubject={planner.timetable[editingCell.periodIdx]?.[editingCell.dayIdx] ?? ''}
          weekCellSwapped={editingCellSwapped}
          onApply={(subj) => handleApplyCellSubject(editingCell.periodIdx, editingCell.dayIdx, subj)}
          onClose={() => setEditingCell(null)}
        />
      )}

      {/* Swap Modals */}
      <SwapCreateModal
        open={showSwapCreate}
        planner={planner}
        hapticFeedback={settings.hapticFeedback}
        defaultDate={weekOffset === 0 ? todayStr : weekDates[0]}
        onOpenList={() => {
          setShowSwapCreate(false)
          setShowSwapList(true)
        }}
        onClose={() => setShowSwapCreate(false)}
      />

      <SwapListModal
        open={showSwapList}
        planner={planner}
        hapticFeedback={settings.hapticFeedback}
        onClose={() => setShowSwapList(false)}
      />
    </div>
  )
}
