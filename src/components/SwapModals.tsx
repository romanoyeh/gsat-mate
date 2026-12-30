import {
  AlertCircle,
  ArrowLeftRight,
  ArrowRight,
  ChevronDown,
  Plus,
  Repeat2,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { updatePlannerSection } from '../db/database'
import type { PlannerState, SwapRecord } from '../types/planner'
import { triggerHaptic } from '../utils/haptics'
import {
  formatLocalDateString,
  getEffectiveSubjectForDate,
  getWeekdayIndex,
  parseLocalDateString,
} from '../utils/plannerUtils'

const SHORT_WEEKDAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri'] as const

type SwapMode = 'two' | 'multi'

interface SwapSlotDraft {
  id: string
  date: string
  period: number
}

interface SwapGroup {
  key: string
  chainGroup: string
  kind: 'two' | 'multi' | 'single'
  items: SwapRecord[]
  notes: string[]
}

interface SwapCreateModalProps {
  open: boolean
  planner: PlannerState
  hapticFeedback?: boolean
  defaultDate?: string
  onOpenList?: () => void
  onClose: () => void
}

interface SwapListModalProps {
  open: boolean
  planner: PlannerState
  hapticFeedback?: boolean
  onClose: () => void
}

function getDefaultWeekdayString(preferred?: string): string {
  if (preferred && getWeekdayIndex(preferred) >= 0) {
    return preferred
  }
  const now = new Date()
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const jsDay = base.getDay()
  if (jsDay === 6) {
    base.setDate(base.getDate() + 2)
  } else if (jsDay === 0) {
    base.setDate(base.getDate() + 1)
  }
  return formatLocalDateString(base)
}

function formatShortDate(dateStr: string): string {
  const parsed = parseLocalDateString(dateStr)
  if (!parsed) return dateStr
  const m = String(parsed.getMonth() + 1).padStart(2, '0')
  const d = String(parsed.getDate()).padStart(2, '0')
  return `${m}-${d}`
}

function getWeekdayBadge(dateStr: string): string {
  const idx = getWeekdayIndex(dateStr)
  if (idx >= 0) return SHORT_WEEKDAYS[idx]
  const parsed = parseLocalDateString(dateStr)
  if (!parsed) return ''
  return parsed.getDay() === 6 ? 'Sat' : 'Sun'
}

function isDarkHex(hex: string): boolean {
  const match = /^#([0-9a-fA-F]{6})$/.exec(hex.trim())
  if (!match) return false
  const val = Number.parseInt(match[1], 16)
  const r = (val >> 16) & 255
  const g = (val >> 8) & 255
  const b = val & 255
  return (0.299 * r + 0.587 * g + 0.114 * b) / 255 < 0.14
}

function makeDraftId(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`
}

function SlotPreviewBadge({
  date,
  period,
  planner,
}: {
  date: string
  period: number
  planner: PlannerState
}) {
  const dateObj = parseLocalDateString(date)
  if (!dateObj) {
    return (
      <span className="inline-flex items-center gap-1 text-xs text-zinc-500">
        Select a valid date
      </span>
    )
  }

  const dayIdx = getWeekdayIndex(date)
  if (dayIdx < 0) {
    return (
      <span className="inline-flex items-center gap-1 rounded-lg bg-[#EA4335]/15 px-2 py-0.5 text-xs font-medium text-[#FCA5A5]">
        <AlertCircle className="h-3.5 w-3.5 shrink-0" />
        {getWeekdayBadge(date)} is not a school day (Mon–Fri only)
      </span>
    )
  }

  const effective = getEffectiveSubjectForDate(
    dateObj,
    period - 1,
    planner.timetable,
    planner.swaps,
  )
  const baseSubject = planner.timetable[period - 1]?.[dayIdx] ?? ''
  const slotTime = planner.timeSlots[period - 1]
  const rawColor = effective.subject ? planner.subjectColors[effective.subject] || '#3B96F3' : ''
  const dotColor = rawColor ? (isDarkHex(rawColor) ? '#71717A' : rawColor) : '#52525B'

  return (
    <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
      <span className="text-zinc-400 tabular-nums">
        {SHORT_WEEKDAYS[dayIdx]} P{period}
        {slotTime?.start ? ` ${slotTime.start}` : ''}
      </span>
      <span className="inline-flex items-center gap-1.5 rounded-lg bg-white/[0.06] px-2 py-0.5 font-semibold text-[#F4F4F6]">
        <span
          className="h-2 w-2 rounded-full shrink-0"
          style={{ backgroundColor: dotColor }}
        />
        {effective.subject || 'Empty'}
      </span>
      {effective.swapped && (
        <span className="inline-flex items-center gap-1 rounded-lg bg-[#F5B82E]/[0.14] px-2 py-0.5 font-medium text-[#FBBF24]">
          Swapped{baseSubject && baseSubject !== effective.subject ? ` (was ${baseSubject})` : ''}
        </span>
      )}
    </div>
  )
}

function SwapSlotRow({
  label,
  date,
  period,
  totalPeriods,
  planner,
  onDateChange,
  onPeriodChange,
  onRemove,
}: {
  label: string
  date: string
  period: number
  totalPeriods: number
  planner: PlannerState
  onDateChange: (nextDate: string) => void
  onPeriodChange: (nextPeriod: number) => void
  onRemove?: () => void
}) {
  const periodOptions = useMemo(
    () => Array.from({ length: totalPeriods }, (_, idx) => idx + 1),
    [totalPeriods],
  )

  return (
    <div className="rounded-2xl border border-white/[0.07] bg-[#1C1C21] p-3.5 space-y-2.5">
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-bold tracking-wide text-zinc-400">{label}</span>
        {onRemove && (
          <button
            type="button"
            onClick={onRemove}
            aria-label={`Remove ${label}`}
            className="flex min-h-[36px] min-w-[36px] items-center justify-center rounded-xl bg-white/[0.05] text-zinc-400 hover:bg-[#EA4335]/15 hover:text-[#FCA5A5]"
          >
            <Trash2 className="h-4 w-4" />
          </button>
        )}
      </div>

      <div className="grid grid-cols-[minmax(0,1fr)_96px] gap-2">
        <input
          type="date"
          value={date}
          onChange={(e) => onDateChange(e.target.value)}
          aria-label={`${label} date`}
          className="min-h-[44px] w-full min-w-0 rounded-xl border border-white/[0.1] bg-[#131316] px-3 text-base font-medium text-[#F4F4F6] outline-none focus:border-[#3B96F3] tabular-nums"
        />
        <div className="relative min-w-0">
          <select
            value={period}
            onChange={(e) => onPeriodChange(Number(e.target.value))}
            aria-label={`${label} period`}
            className="min-h-[44px] w-full min-w-0 rounded-xl border border-white/[0.1] bg-[#131316] pl-3 pr-7 text-base font-semibold text-[#F4F4F6] outline-none focus:border-[#3B96F3] tabular-nums"
          >
            {periodOptions.map((p) => (
              <option key={p} value={p} className="bg-[#131316] text-[#F4F4F6]">
                P{p}
              </option>
            ))}
          </select>
          <ChevronDown
            className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-zinc-400"
            aria-hidden="true"
          />
        </div>
      </div>

      <SlotPreviewBadge date={date} period={period} planner={planner} />
    </div>
  )
}

function SwapCreateModalContent({
  planner,
  hapticFeedback = true,
  defaultDate,
  onOpenList,
  onClose,
}: Omit<SwapCreateModalProps, 'open'>) {
  const initialDate = getDefaultWeekdayString(defaultDate)
  const totalPeriods = planner.totalPeriods

  const [mode, setMode] = useState<SwapMode>('two')
  const [fromSlot, setFromSlot] = useState<SwapSlotDraft>(() => ({
    id: 'from',
    date: initialDate,
    period: 1,
  }))
  const [toSlot, setToSlot] = useState<SwapSlotDraft>(() => ({
    id: 'to',
    date: initialDate,
    period: Math.min(2, totalPeriods),
  }))
  const [nodes, setNodes] = useState<SwapSlotDraft[]>(() => [
    { id: makeDraftId('n'), date: initialDate, period: 1 },
    { id: makeDraftId('n'), date: initialDate, period: Math.min(2, totalPeriods) },
    { id: makeDraftId('n'), date: initialDate, period: Math.min(3, totalPeriods) },
  ])
  const [note, setNote] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saving, onClose])

  const handleAddNode = () => {
    setError(null)
    setNodes((prev) => {
      const last = prev[prev.length - 1]
      const nextPeriod = last ? Math.min(totalPeriods, last.period < totalPeriods ? last.period + 1 : 1) : 1
      return [
        ...prev,
        {
          id: makeDraftId('n'),
          date: last?.date || initialDate,
          period: nextPeriod,
        },
      ]
    })
  }

  const handleRemoveNode = (id: string) => {
    setError(null)
    setNodes((prev) => (prev.length > 2 ? prev.filter((item) => item.id !== id) : prev))
  }

  const handleUpdateNode = (id: string, patch: Partial<Pick<SwapSlotDraft, 'date' | 'period'>>) => {
    setError(null)
    setNodes((prev) => prev.map((item) => (item.id === id ? { ...item, ...patch } : item)))
  }

  const validateSlots = (slots: SwapSlotDraft[]): string | null => {
    const seen = new Set<string>()
    for (let i = 0; i < slots.length; i += 1) {
      const slot = slots[i]
      if (!slot.date || !parseLocalDateString(slot.date)) {
        return 'Select a valid date for each slot.'
      }
      if (getWeekdayIndex(slot.date) < 0) {
        return `${formatShortDate(slot.date)} is on a weekend (Mon–Fri only).`
      }
      if (!Number.isInteger(slot.period) || slot.period < 1 || slot.period > totalPeriods) {
        return `Period must be between P1 and P${totalPeriods}.`
      }
      const key = `${slot.date}__${slot.period}`
      if (seen.has(key)) {
        return 'Duplicate date and period in swap.'
      }
      seen.add(key)
    }
    return null
  }

  const handleSubmit = async () => {
    if (saving) return
    const targetSlots = mode === 'two' ? [fromSlot, toSlot] : nodes
    const validationErr = validateSlots(targetSlots)
    if (validationErr) {
      setError(validationErr)
      return
    }

    const nowTs = Date.now()
    const chainGroup = `GRP_${nowTs}`
    const trimmedNote = note.trim()

    const newRecords: SwapRecord[] =
      mode === 'two'
        ? [
            {
              id: `SWP_${nowTs}_0_${Math.random().toString(36).slice(2, 6)}`,
              fromDate: fromSlot.date,
              fromPeriod: fromSlot.period,
              toDate: toSlot.date,
              toPeriod: toSlot.period,
              note: trimmedNote,
              chainGroup,
            },
            {
              id: `SWP_${nowTs}_1_${Math.random().toString(36).slice(2, 6)}`,
              fromDate: toSlot.date,
              fromPeriod: toSlot.period,
              toDate: fromSlot.date,
              toPeriod: fromSlot.period,
              note: trimmedNote,
              chainGroup,
            },
          ]
        : nodes.map((node, idx) => {
            const nextNode = nodes[(idx + 1) % nodes.length]
            return {
              id: `SWP_${nowTs}_${idx}_${Math.random().toString(36).slice(2, 6)}`,
              fromDate: node.date,
              fromPeriod: node.period,
              toDate: nextNode.date,
              toPeriod: nextNode.period,
              note: trimmedNote,
              chainGroup,
            }
          })

    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('swaps', (curr) => ({
        swaps: [...curr.swaps, ...newRecords],
      }))
      triggerHaptic(hapticFeedback)
      onClose()
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to save swap.')
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="swap-create-title"
      onClick={() => {
        if (!saving) onClose()
      }}
    >
      <div
        className="animate-sheet-in flex w-full max-w-md max-h-[90dvh] flex-col overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#131316] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <div className="min-w-0">
            <h2 id="swap-create-title" className="text-lg font-bold tracking-tight text-[#F4F4F6]">
              Swap Class
            </h2>
            {onOpenList && planner.swaps.length > 0 && (
              <button
                type="button"
                onClick={onOpenList}
                className="mt-0.5 text-xs font-semibold text-[#FBBF24] hover:underline"
              >
                View {planner.swaps.length} active swap{planner.swaps.length > 1 ? 's' : ''}
              </button>
            )}
          </div>
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-zinc-400 hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-4">
          <div className="grid grid-cols-2 gap-1 rounded-2xl bg-[#1C1C21] p-1 border border-white/[0.06]">
            <button
              type="button"
              onClick={() => {
                setMode('two')
                setError(null)
              }}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold transition-colors ${
                mode === 'two'
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'text-[#8E9297] hover:text-[#F4F4F6]'
              }`}
            >
              <ArrowLeftRight className="h-4 w-4 shrink-0" />
              2-Way
            </button>
            <button
              type="button"
              onClick={() => {
                setMode('multi')
                setError(null)
              }}
              className={`min-h-[44px] inline-flex items-center justify-center gap-1.5 rounded-xl px-3 text-sm font-bold transition-colors ${
                mode === 'multi'
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'text-[#8E9297] hover:text-[#F4F4F6]'
              }`}
            >
              <Repeat2 className="h-4 w-4 shrink-0" />
              Multi
            </button>
          </div>

          {mode === 'two' ? (
            <div className="space-y-3">
              <SwapSlotRow
                label="FROM"
                date={fromSlot.date}
                period={fromSlot.period}
                totalPeriods={totalPeriods}
                planner={planner}
                onDateChange={(nextDate) => {
                  setError(null)
                  setFromSlot((prev) => ({ ...prev, date: nextDate }))
                }}
                onPeriodChange={(nextPeriod) => {
                  setError(null)
                  setFromSlot((prev) => ({ ...prev, period: nextPeriod }))
                }}
              />

              <div className="flex items-center justify-center text-zinc-500">
                <span className="inline-flex items-center gap-1.5 rounded-full bg-[#1C1C21] border border-white/[0.06] px-3 py-1 text-xs font-medium text-zinc-400">
                  <ArrowLeftRight className="h-3.5 w-3.5 text-[#FBBF24]" />
                  Swap subjects
                </span>
              </div>

              <SwapSlotRow
                label="TO"
                date={toSlot.date}
                period={toSlot.period}
                totalPeriods={totalPeriods}
                planner={planner}
                onDateChange={(nextDate) => {
                  setError(null)
                  setToSlot((prev) => ({ ...prev, date: nextDate }))
                }}
                onPeriodChange={(nextPeriod) => {
                  setError(null)
                  setToSlot((prev) => ({ ...prev, period: nextPeriod }))
                }}
              />
            </div>
          ) : (
            <div className="space-y-3">
              <p className="rounded-xl bg-white/[0.04] px-3 py-2 text-xs leading-relaxed text-zinc-400">
                Rotate in order:{' '}
                {nodes.map((_, idx) => `Node ${idx + 1}`).join(' → ')} → Node 1
              </p>

              {nodes.map((node, idx) => (
                <SwapSlotRow
                  key={node.id}
                  label={`Node ${idx + 1}`}
                  date={node.date}
                  period={node.period}
                  totalPeriods={totalPeriods}
                  planner={planner}
                  onDateChange={(nextDate) => handleUpdateNode(node.id, { date: nextDate })}
                  onPeriodChange={(nextPeriod) => handleUpdateNode(node.id, { period: nextPeriod })}
                  onRemove={nodes.length > 2 ? () => handleRemoveNode(node.id) : undefined}
                />
              ))}

              <button
                type="button"
                onClick={handleAddNode}
                className="flex min-h-[44px] w-full items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/[0.16] bg-white/[0.02] px-4 text-sm font-semibold text-[#F4F4F6] hover:bg-white/[0.05]"
              >
                <Plus className="h-4 w-4" />
                + Node
              </button>
            </div>
          )}

          <div className="space-y-1.5">
            <label htmlFor="swap-note-input" className="block text-xs font-bold text-zinc-400">
              Note (optional)
            </label>
            <input
              id="swap-note-input"
              type="text"
              value={note}
              onChange={(e) => setNote(e.target.value)}
              placeholder="Reason or note..."
              maxLength={80}
              className="min-h-[44px] w-full rounded-xl border border-white/[0.1] bg-[#1C1C21] px-3.5 text-base text-[#F4F4F6] placeholder:text-zinc-500 outline-none focus:border-[#3B96F3]"
            />
          </div>

          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#EA4335]/30 bg-[#EA4335]/15 px-3 py-2.5 text-xs font-medium leading-relaxed text-[#FCA5A5]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] px-5 pt-3 safe-pb">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="min-h-[48px] rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-4 text-base font-semibold text-[#F4F4F6] hover:bg-[#25252C] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSubmit()}
            className="min-h-[48px] rounded-2xl bg-[#F4F4F6] px-4 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Confirm Swap'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function groupSwaps(swaps: SwapRecord[]): SwapGroup[] {
  const groups = new Map<string, SwapRecord[]>()
  for (const rec of swaps) {
    const key = rec.chainGroup ? `grp:${rec.chainGroup}` : `single:${rec.id}`
    const existing = groups.get(key)
    if (existing) {
      existing.push(rec)
    } else {
      groups.set(key, [rec])
    }
  }

  return Array.from(groups.entries())
    .map(([key, items]): SwapGroup => {
      const chainGroup = items[0]?.chainGroup ?? ''
      const isTwoWay =
        items.length === 2 &&
        items[0].fromDate === items[1].toDate &&
        items[0].fromPeriod === items[1].toPeriod &&
        items[0].toDate === items[1].fromDate &&
        items[0].toPeriod === items[1].fromPeriod
      const kind: SwapGroup['kind'] =
        items.length === 1 ? 'single' : isTwoWay ? 'two' : 'multi'
      const notes = Array.from(
        new Set(items.map((item) => item.note.trim()).filter((text) => text.length > 0)),
      )
      return { key, chainGroup, kind, items, notes }
    })
    .reverse()
}

function SwapListModalContent({
  planner,
  hapticFeedback = true,
  onClose,
}: Omit<SwapListModalProps, 'open'>) {
  const [deletingKey, setDeletingKey] = useState<string | null>(null)
  const [error, setError] = useState<string | null>(null)

  const groups = useMemo(() => groupSwaps(planner.swaps), [planner.swaps])

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !deletingKey) {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [deletingKey, onClose])

  const handleDeleteGroup = async (group: SwapGroup) => {
    if (deletingKey) return
    setDeletingKey(group.key)
    setError(null)
    try {
      await updatePlannerSection('swaps', (curr) => ({
        swaps: curr.swaps.filter((rec) =>
          group.chainGroup
            ? rec.chainGroup !== group.chainGroup
            : rec.id !== group.items[0]?.id,
        ),
      }))
      triggerHaptic(hapticFeedback)
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to delete swap.')
    } finally {
      setDeletingKey(null)
    }
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="swap-list-title"
      onClick={() => {
        if (!deletingKey) onClose()
      }}
    >
      <div
        className="animate-sheet-in flex w-full max-w-md max-h-[85dvh] flex-col overflow-hidden rounded-[22px] border border-white/[0.08] bg-[#131316] shadow-2xl"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <div className="flex items-center gap-2 min-w-0">
            <h2 id="swap-list-title" className="text-lg font-bold tracking-tight text-[#F4F4F6]">
              Active Swaps
            </h2>
            {planner.swaps.length > 0 && (
              <span className="rounded-full bg-[#F5B82E]/[0.14] px-2 py-0.5 text-xs font-bold text-[#FBBF24] tabular-nums">
                {planner.swaps.length}
              </span>
            )}
          </div>
          <button
            type="button"
            disabled={Boolean(deletingKey)}
            onClick={onClose}
            aria-label="Close"
            className="flex min-h-[44px] min-w-[44px] shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-zinc-400 hover:text-white disabled:opacity-40"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3">
          {error && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl border border-[#EA4335]/30 bg-[#EA4335]/15 px-3 py-2.5 text-xs font-medium text-[#FCA5A5]"
            >
              <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
              <span>{error}</span>
            </div>
          )}

          {groups.length === 0 ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-white/[0.06] bg-[#1C1C21] px-6 py-10 text-center">
              <ArrowLeftRight className="h-8 w-8 text-zinc-600" />
              <p className="mt-3 text-base font-semibold text-zinc-300">No active swaps</p>
              <p className="mt-1 text-xs text-zinc-500">
                Tap &ldquo;Swap&rdquo; on the timetable to create a 2-way or multi-node swap.
              </p>
            </div>
          ) : (
            groups.map((group) => (
              <div
                key={group.key}
                className="rounded-2xl border border-white/[0.07] bg-[#1C1C21] p-3.5 space-y-2.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-1.5 rounded-lg bg-[#F5B82E]/[0.14] px-2.5 py-1 text-xs font-bold text-[#FBBF24]">
                    {group.kind === 'multi' ? (
                      <Repeat2 className="h-3.5 w-3.5 shrink-0" />
                    ) : (
                      <ArrowLeftRight className="h-3.5 w-3.5 shrink-0" />
                    )}
                    {group.kind === 'two'
                      ? '2-Way Swap'
                      : group.kind === 'multi'
                        ? `Multi (${group.items.length})`
                        : 'Single Swap'}
                  </span>
                  <button
                    type="button"
                    disabled={deletingKey !== null}
                    onClick={() => void handleDeleteGroup(group)}
                    className="inline-flex min-h-[40px] items-center gap-1 rounded-xl bg-[#EA4335]/15 px-3 text-xs font-bold text-[#FCA5A5] hover:bg-[#EA4335]/25 disabled:opacity-40"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    {deletingKey === group.key ? 'Deleting...' : 'Delete'}
                  </button>
                </div>

                <div className="space-y-1.5">
                  {group.items.map((item) => (
                    <div
                      key={item.id}
                      className="flex flex-wrap items-center gap-x-2 gap-y-1 rounded-xl bg-[#131316] px-3 py-2 text-sm font-semibold text-[#F4F4F6] tabular-nums"
                    >
                      <span>
                        {formatShortDate(item.fromDate)} P{item.fromPeriod}
                      </span>
                      <ArrowRight className="h-3.5 w-3.5 shrink-0 text-zinc-500" />
                      <span>
                        {formatShortDate(item.toDate)} P{item.toPeriod}
                      </span>
                    </div>
                  ))}
                </div>

                {group.notes.length > 0 && (
                  <p className="text-xs leading-relaxed text-zinc-400">
                    Note: {group.notes.join(' / ')}
                  </p>
                )}
              </div>
            ))
          )}
        </div>

        <div className="border-t border-white/[0.06] px-5 pt-3 safe-pb">
          <button
            type="button"
            disabled={Boolean(deletingKey)}
            onClick={onClose}
            className="min-h-[48px] w-full rounded-2xl bg-[#1C1C21] border border-white/[0.08] px-4 text-base font-semibold text-[#F4F4F6] hover:bg-[#25252C] disabled:opacity-40"
          >
            Close
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function SwapCreateModal({ open, ...props }: SwapCreateModalProps) {
  if (!open) return null
  return <SwapCreateModalContent {...props} />
}

export function SwapListModal({ open, ...props }: SwapListModalProps) {
  if (!open) return null
  return <SwapListModalContent {...props} />
}
