import {
  AlertTriangle,
  Calendar,
  CheckCircle2,
  ChevronDown,
  Clock,
  Loader2,
  MapPin,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  WifiOff,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useRef, useState } from 'react'
import { createPortal } from 'react-dom'
import { getPlannerState, updatePlannerSection } from '../db/database'
import type { AppSettings } from '../types/exam'
import type {
  AddCalendarEventPayload,
  CalendarInfo,
  TimeSlotPreset,
} from '../types/planner'
import {
  CALENDAR_QUEUE_UPDATED_EVENT,
  fetchUpcomingEvents,
  fetchUserCalendars,
  flushCalendarOfflineQueue,
  getCachedCalendars,
  getCalendarOfflineQueue,
  submitCalendarEvent,
} from '../utils/calendarApi'
import { triggerHaptic } from '../utils/haptics'
import {
  formatLocalDateString,
  parseTimeToMins,
  toggleWarningWrap,
} from '../utils/plannerUtils'

const FALLBACK_CALENDARS: CalendarInfo[] = [
  { id: 'primary', name: 'Primary' },
]

function getOffsetDateString(offsetDays: number): string {
  const now = new Date()
  return formatLocalDateString(
    new Date(now.getFullYear(), now.getMonth(), now.getDate() + offsetDays),
  )
}

function isWarningWrapped(text: string): boolean {
  const trimmed = text.trim()
  return (
    trimmed.startsWith('⚠️') &&
    trimmed.endsWith('⚠️') &&
    trimmed.length >= 4
  )
}

function isNetworkOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine !== false
}

function TitlePresetsModal({
  initialPresets,
  hapticEnabled,
  onSave,
  onClose,
}: {
  initialPresets: string[]
  hapticEnabled: boolean
  onSave: (nextPresets: string[]) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<string[]>(() => [...initialPresets])
  const [newPreset, setNewPreset] = useState('')
  const [errorMsg, setErrorMsg] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saving, onClose])

  const handleAdd = () => {
    const trimmed = newPreset.trim()
    if (!trimmed) {
      setErrorMsg('Enter a title preset')
      return
    }
    if (draft.includes(trimmed)) {
      setErrorMsg('Preset already exists')
      return
    }
    triggerHaptic(hapticEnabled)
    setDraft((prev) => [...prev, trimmed])
    setNewPreset('')
    setErrorMsg('')
  }

  const handleRemove = (index: number) => {
    triggerHaptic(hapticEnabled)
    setDraft((prev) => prev.filter((_, i) => i !== index))
    setErrorMsg('')
  }

  const handleSave = async () => {
    if (saving) return
    setSaving(true)
    setErrorMsg('')
    try {
      const pending = newPreset.trim()
      const next =
        pending && !draft.includes(pending) ? [...draft, pending] : draft
      await onSave(next)
      triggerHaptic(hapticEnabled)
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Title Presets"
      onClick={() => {
        if (!saving) onClose()
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-in flex max-h-[85dvh] w-full max-w-md flex-col rounded-[22px] border border-white/[0.08] bg-[#131316] shadow-2xl safe-pb"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <h2 className="text-lg font-extrabold text-[#F4F4F6]">Title Presets</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1C1C21] border border-white/[0.08] text-[#A1A1AA] hover:text-[#F4F4F6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3.5 min-h-0">
          <div className="flex items-center gap-2">
            <input
              type="text"
              value={newPreset}
              onChange={(e) => {
                setNewPreset(e.target.value)
                if (errorMsg) setErrorMsg('')
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter') {
                  e.preventDefault()
                  handleAdd()
                }
              }}
              placeholder="New preset (e.g. 英文單字)"
              className="min-w-0 flex-1 min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]/60"
            />
            <button
              type="button"
              onClick={handleAdd}
              className="shrink-0 min-h-[48px] inline-flex items-center gap-1 rounded-xl bg-[#1C1C21] border border-white/[0.08] px-3.5 text-sm font-bold text-[#F4F4F6] hover:bg-[#25252B]"
            >
              <Plus className="h-4 w-4" />
              <span>Add</span>
            </button>
          </div>

          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl bg-[#EA4335]/[0.16] border border-[#EA4335]/30 px-3 py-2 text-xs font-bold text-[#F87171]"
            >
              {errorMsg}
            </p>
          )}

          {draft.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#1C1C21]/60 py-8 text-center text-sm font-medium text-[#8E9297]">
              No title presets yet
            </div>
          ) : (
            <div className="space-y-2">
              {draft.map((item, idx) => (
                <div
                  key={`${item}-${idx}`}
                  className="flex items-center justify-between gap-2 rounded-xl border border-white/[0.06] bg-[#1C1C21] pl-3.5 pr-1.5 py-1"
                >
                  <span className="min-w-0 flex-1 break-words text-[15px] font-semibold text-[#F4F4F6]">
                    {item}
                  </span>
                  <button
                    type="button"
                    onClick={() => handleRemove(idx)}
                    aria-label={`Delete ${item}`}
                    className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8E9297] hover:bg-[#EA4335]/[0.14] hover:text-[#F87171]"
                  >
                    <Trash2 className="h-4 w-4" />
                  </button>
                </div>
              ))}
            </div>
          )}
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] px-5 pt-3.5 pb-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-[48px] rounded-2xl border border-white/[0.08] bg-[#1C1C21] text-sm font-bold text-[#F4F4F6] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="min-h-[48px] rounded-2xl bg-[#F4F4F6] text-sm font-bold text-[#09090B] disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

function TimeSlotsModal({
  initialSlots,
  hapticEnabled,
  onSave,
  onClose,
}: {
  initialSlots: TimeSlotPreset[]
  hapticEnabled: boolean
  onSave: (nextSlots: TimeSlotPreset[]) => Promise<void>
  onClose: () => void
}) {
  const [draft, setDraft] = useState<Array<TimeSlotPreset & { _key: number }>>(() =>
    initialSlots.map((slot, idx) => ({ ...slot, _key: idx })),
  )
  const nextKeyRef = useRef(initialSlots.length)
  const [errorMsg, setErrorMsg] = useState('')
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !saving) onClose()
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [saving, onClose])

  const handleUpdate = (
    idx: number,
    patch: Partial<Pick<TimeSlotPreset, 'label' | 'start' | 'end'>>,
  ) => {
    setDraft((prev) =>
      prev.map((slot, i) => (i === idx ? { ...slot, ...patch } : slot)),
    )
    if (errorMsg) setErrorMsg('')
  }

  const handleAdd = () => {
    triggerHaptic(hapticEnabled)
    const key = nextKeyRef.current
    nextKeyRef.current += 1
    setDraft((prev) => [
      ...prev,
      { label: `Slot ${prev.length + 1}`, start: '19:00', end: '20:00', _key: key },
    ])
    setErrorMsg('')
  }

  const handleRemove = (idx: number) => {
    triggerHaptic(hapticEnabled)
    setDraft((prev) => prev.filter((_, i) => i !== idx))
    setErrorMsg('')
  }

  const handleSave = async () => {
    if (saving) return
    const cleaned: TimeSlotPreset[] = []
    for (let i = 0; i < draft.length; i += 1) {
      const slot = draft[i]
      const label = slot.label.trim()
      const start = slot.start.trim()
      const end = slot.end.trim()
      if (!label || !start || !end) {
        setErrorMsg(`Slot #${i + 1} requires label, start, and end time`)
        return
      }
      cleaned.push({ label, start, end })
    }

    setSaving(true)
    setErrorMsg('')
    try {
      await onSave(cleaned)
      triggerHaptic(hapticEnabled)
      onClose()
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Failed to save')
    } finally {
      setSaving(false)
    }
  }

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-[2px] p-3 sm:p-4"
      role="dialog"
      aria-modal="true"
      aria-label="Edit Time Slots"
      onClick={() => {
        if (!saving) onClose()
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="animate-sheet-in flex max-h-[85dvh] w-full max-w-md flex-col rounded-[22px] border border-white/[0.08] bg-[#131316] shadow-2xl safe-pb"
      >
        <div className="flex items-center justify-between gap-2 border-b border-white/[0.06] px-5 py-4">
          <h2 className="text-lg font-extrabold text-[#F4F4F6]">Time Slots</h2>
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            aria-label="Close"
            className="flex h-11 w-11 items-center justify-center rounded-full bg-[#1C1C21] border border-white/[0.08] text-[#A1A1AA] hover:text-[#F4F4F6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 overflow-y-auto px-5 py-4 space-y-3 min-h-0">
          {errorMsg && (
            <p
              role="alert"
              className="rounded-xl bg-[#EA4335]/[0.16] border border-[#EA4335]/30 px-3 py-2 text-xs font-bold text-[#F87171]"
            >
              {errorMsg}
            </p>
          )}

          {draft.length === 0 ? (
            <div className="rounded-2xl border border-white/[0.06] bg-[#1C1C21]/60 py-8 text-center text-sm font-medium text-[#8E9297]">
              No time slots yet
            </div>
          ) : (
            <div className="space-y-2.5">
              {draft.map((slot, idx) => (
                <div
                  key={slot._key}
                  className="rounded-2xl border border-white/[0.08] bg-[#1C1C21] p-3 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <input
                      type="text"
                      value={slot.label}
                      onChange={(e) =>
                        handleUpdate(idx, { label: e.target.value })
                      }
                      placeholder="Label (e.g. P1)"
                      className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-white/[0.08] bg-[#131316] px-3 py-2 text-base font-semibold text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]/60"
                    />
                    <button
                      type="button"
                      onClick={() => handleRemove(idx)}
                      aria-label={`Delete slot ${slot.label || idx + 1}`}
                      className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8E9297] hover:bg-[#EA4335]/[0.14] hover:text-[#F87171]"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <label className="min-w-0 space-y-1">
                      <span className="block text-[11px] font-bold text-[#8E9297]">
                        START
                      </span>
                      <input
                        type="time"
                        value={slot.start}
                        onChange={(e) =>
                          handleUpdate(idx, { start: e.target.value })
                        }
                        className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl border border-white/[0.08] bg-[#131316] px-2.5 py-2 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60 [color-scheme:dark]"
                      />
                    </label>
                    <label className="min-w-0 space-y-1">
                      <span className="block text-[11px] font-bold text-[#8E9297]">
                        END
                      </span>
                      <input
                        type="time"
                        value={slot.end}
                        onChange={(e) =>
                          handleUpdate(idx, { end: e.target.value })
                        }
                        className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl border border-white/[0.08] bg-[#131316] px-2.5 py-2 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60 [color-scheme:dark]"
                      />
                    </label>
                  </div>
                </div>
              ))}
            </div>
          )}

          <button
            type="button"
            onClick={handleAdd}
            className="flex w-full min-h-[46px] items-center justify-center gap-1.5 rounded-2xl border border-dashed border-white/15 bg-transparent text-sm font-bold text-[#F4F4F6] hover:bg-white/[0.04]"
          >
            <Plus className="h-4 w-4" />
            <span>Add Slot</span>
          </button>
        </div>

        <div className="grid grid-cols-2 gap-2.5 border-t border-white/[0.06] px-5 pt-3.5 pb-4">
          <button
            type="button"
            onClick={onClose}
            disabled={saving}
            className="min-h-[48px] rounded-2xl border border-white/[0.08] bg-[#1C1C21] text-sm font-bold text-[#F4F4F6] disabled:opacity-40"
          >
            Cancel
          </button>
          <button
            type="button"
            onClick={() => void handleSave()}
            disabled={saving}
            className="min-h-[48px] rounded-2xl bg-[#F4F4F6] text-sm font-bold text-[#09090B] disabled:opacity-40"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </div>,
    document.body,
  )
}

export function AddEventView({ settings }: { settings: AppSettings }) {
  const planner = getPlannerState(settings)
  const initialSlot = planner.timeSlots[0]

  const [calendars, setCalendars] = useState<CalendarInfo[]>(() => {
    const cached = getCachedCalendars()
    return cached.length > 0 ? cached : FALLBACK_CALENDARS
  })
  const plannerSelectedCalId = planner.selectedCalendarId || 'primary'
  const [calOverride, setCalOverride] = useState<{
    syncedProp: string
    value: string
  }>({ syncedProp: plannerSelectedCalId, value: plannerSelectedCalId })
  const selectedCalendarId =
    calOverride.syncedProp === plannerSelectedCalId
      ? calOverride.value
      : plannerSelectedCalId

  const [refreshingCalendars, setRefreshingCalendars] = useState(false)
  const [calendarHint, setCalendarHint] = useState('')

  const [isOnline, setIsOnline] = useState<boolean>(isNetworkOnline)
  const [queuedCount, setQueuedCount] = useState<number>(
    () => getCalendarOfflineQueue().length,
  )
  const [isFlushing, setIsFlushing] = useState(false)

  const [title, setTitle] = useState('')
  const [date, setDate] = useState(() => getOffsetDateString(0))
  const [startTime, setStartTime] = useState(initialSlot?.start ?? '08:10')
  const [endTime, setEndTime] = useState(initialSlot?.end ?? '09:00')
  const [location, setLocation] = useState('')
  const [description, setDescription] = useState('')

  const [submitting, setSubmitting] = useState(false)
  const [feedback, setFeedback] = useState<{
    tone: 'success' | 'warning' | 'error'
    text: string
  } | null>(null)

  const [showTitleModal, setShowTitleModal] = useState(false)
  const [showTimeModal, setShowTimeModal] = useState(false)

  useEffect(() => {
    const handleOnline = () => setIsOnline(true)
    const handleOffline = () => setIsOnline(false)
    const handleQueueUpdated = () => {
      setQueuedCount(getCalendarOfflineQueue().length)
    }

    window.addEventListener('online', handleOnline)
    window.addEventListener('offline', handleOffline)
    window.addEventListener(CALENDAR_QUEUE_UPDATED_EVENT, handleQueueUpdated)

    return () => {
      window.removeEventListener('online', handleOnline)
      window.removeEventListener('offline', handleOffline)
      window.removeEventListener(CALENDAR_QUEUE_UPDATED_EVENT, handleQueueUpdated)
    }
  }, [])

  useEffect(() => {
    if (!isNetworkOnline()) return
    let active = true
    queueMicrotask(() => {
      if (!active) return
      setRefreshingCalendars(true)
      fetchUserCalendars(planner.gasApiUrl)
        .then((list) => {
          if (!active) return
          if (list.length > 0) {
            setCalendars(list)
            setCalendarHint('')
          }
        })
        .catch(() => {
          if (!active) return
          setCalendarHint('Showing cached calendars')
        })
        .finally(() => {
          if (active) setRefreshingCalendars(false)
        })
    })
    return () => {
      active = false
    }
  }, [planner.gasApiUrl])

  const dropdownCalendars = useMemo(() => {
    const base = calendars.length > 0 ? calendars : FALLBACK_CALENDARS
    if (
      selectedCalendarId &&
      !base.some((cal) => cal.id === selectedCalendarId)
    ) {
      return [
        ...base,
        {
          id: selectedCalendarId,
          name:
            selectedCalendarId === 'primary'
              ? 'Primary'
              : selectedCalendarId,
        },
      ]
    }
    return base
  }, [calendars, selectedCalendarId])

  const quickDateOptions = [
    { label: 'Today', value: getOffsetDateString(0) },
    { label: '+1 Day', value: getOffsetDateString(1) },
    { label: '+2 Days', value: getOffsetDateString(2) },
  ]

  const isTimeReversed = useMemo(() => {
    const s = parseTimeToMins(startTime)
    const e = parseTimeToMins(endTime)
    return s >= 0 && e >= 0 && e <= s
  }, [startTime, endTime])

  const handleCalendarChange = (nextId: string) => {
    setCalOverride({ syncedProp: plannerSelectedCalId, value: nextId })
    triggerHaptic(settings.hapticFeedback)
    void updatePlannerSection('presets', () => ({
      selectedCalendarId: nextId,
    }))
  }

  const handleRefreshCalendars = async () => {
    if (refreshingCalendars) return
    if (!isNetworkOnline()) {
      setCalendarHint('Offline — cannot refresh calendars')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setRefreshingCalendars(true)
    setCalendarHint('')
    try {
      const list = await fetchUserCalendars(planner.gasApiUrl)
      if (list.length > 0) {
        setCalendars(list)
        setCalendarHint(`Loaded ${list.length} calendar${list.length > 1 ? 's' : ''}`)
      } else {
        setCalendars(FALLBACK_CALENDARS)
        setCalendarHint('No extra calendars found')
      }
    } catch {
      setCalendarHint('Unable to refresh calendars')
    } finally {
      setRefreshingCalendars(false)
    }
  }

  const handleFlushQueue = async () => {
    if (isFlushing || !isOnline) return
    triggerHaptic(settings.hapticFeedback)
    setIsFlushing(true)
    setFeedback(null)
    try {
      const result = await flushCalendarOfflineQueue(planner.gasApiUrl)
      setQueuedCount(result.remaining)
      if (result.flushed > 0 && result.remaining === 0) {
        setFeedback({
          tone: 'success',
          text: `Synced ${result.flushed} queued event${result.flushed > 1 ? 's' : ''}`,
        })
        void fetchUpcomingEvents({
          calendarIds: planner.visibleCalendarIds,
          maxResults: planner.upcomingEventsLimit,
          gasApiUrl: planner.gasApiUrl,
        }).catch(() => {})
      } else if (result.flushed > 0) {
        setFeedback({
          tone: 'warning',
          text: `Synced ${result.flushed}, ${result.remaining} remaining`,
        })
        void fetchUpcomingEvents({
          calendarIds: planner.visibleCalendarIds,
          maxResults: planner.upcomingEventsLimit,
          gasApiUrl: planner.gasApiUrl,
        }).catch(() => {})
      } else if (result.remaining > 0) {
        setFeedback({
          tone: 'warning',
          text: `Unable to sync — ${result.remaining} queued`,
        })
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Sync failed',
      })
    } finally {
      setIsFlushing(false)
    }
  }

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault()
    if (submitting) return

    const trimmedTitle = title.trim()
    if (!trimmedTitle) {
      setFeedback({ tone: 'error', text: 'Enter an event title' })
      return
    }
    if (!date.trim()) {
      setFeedback({ tone: 'error', text: 'Select a date' })
      return
    }
    if (!startTime.trim() || !endTime.trim()) {
      setFeedback({ tone: 'error', text: 'Set start and end times' })
      return
    }

    const payload: AddCalendarEventPayload = {
      calendarId: selectedCalendarId || 'primary',
      title: trimmedTitle,
      date: date.trim(),
      start: startTime.trim(),
      end: endTime.trim(),
      location: location.trim(),
      description: description.trim(),
    }

    triggerHaptic(settings.hapticFeedback)
    setSubmitting(true)
    setFeedback(null)

    try {
      const result = await submitCalendarEvent(payload, planner.gasApiUrl)
      if (result.queued) {
        setQueuedCount(getCalendarOfflineQueue().length)
        setTitle('')
        setDescription('')
        setFeedback({
          tone: 'warning',
          text: 'Saved offline (will auto-sync)',
        })
      } else {
        setTitle('')
        setDescription('')
        setFeedback({
          tone: 'success',
          text: 'Event added',
        })
        void fetchUpcomingEvents({
          calendarIds: planner.visibleCalendarIds,
          maxResults: planner.upcomingEventsLimit,
          gasApiUrl: planner.gasApiUrl,
        }).catch(() => {})
      }
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to add event',
      })
    } finally {
      setSubmitting(false)
    }
  }

  const warningActive = isWarningWrapped(title)

  return (
    <div className="space-y-3.5 min-w-0">
      {(!isOnline || queuedCount > 0) && (
        <div
          role="status"
          className="flex items-center justify-between gap-2.5 rounded-2xl border border-[#F5B82E]/25 bg-[#F5B82E]/[0.14] px-3.5 py-2.5"
        >
          <div className="flex min-w-0 items-center gap-2 text-xs font-bold text-[#FBBF24]">
            <WifiOff className="h-4 w-4 shrink-0" />
            <span className="min-w-0 break-words">
              {!isOnline && queuedCount > 0
                ? `Offline · ${queuedCount} queued`
                : !isOnline
                  ? 'Offline · Events will auto-sync'
                  : `${queuedCount} queued`}
            </span>
          </div>
          {queuedCount > 0 && (
            <button
              type="button"
              onClick={() => void handleFlushQueue()}
              disabled={!isOnline || isFlushing}
              className="shrink-0 min-h-[44px] inline-flex items-center gap-1.5 rounded-xl bg-[#F5B82E]/20 px-3 text-xs font-extrabold text-[#FDE68A] hover:bg-[#F5B82E]/30 disabled:opacity-45"
            >
              {isFlushing ? (
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
              ) : (
                <RefreshCw className="h-3.5 w-3.5" />
              )}
              <span>Sync Now</span>
            </button>
          )}
        </div>
      )}

      <form onSubmit={(e) => void handleSubmit(e)} className="card-apple p-4 space-y-4">
        {/* Calendar selector */}
        <div className="space-y-2">
          <label
            htmlFor="schedule-event-calendar"
            className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]"
          >
            <Calendar className="h-3.5 w-3.5" />
            <span>CALENDAR</span>
          </label>
          <div className="flex items-center gap-2">
            <div className="relative min-w-0 flex-1">
              <select
                id="schedule-event-calendar"
                value={selectedCalendarId}
                onChange={(e) => handleCalendarChange(e.target.value)}
                className="w-full min-w-0 max-w-full min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] pl-3.5 pr-9 py-2.5 text-base font-semibold text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60"
              >
                {dropdownCalendars.map((cal) => (
                  <option key={cal.id} value={cal.id} className="bg-[#1C1C21] text-[#F4F4F6]">
                    {cal.name}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9297]" />
            </div>
            <button
              type="button"
              onClick={() => void handleRefreshCalendars()}
              disabled={refreshingCalendars}
              className="shrink-0 min-h-[48px] inline-flex items-center gap-1.5 rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3 text-sm font-bold text-[#F4F4F6] hover:bg-[#25252B] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-4 w-4 ${refreshingCalendars ? 'animate-spin' : ''}`}
              />
              <span>Reload</span>
            </button>
          </div>
          {calendarHint && (
            <p className="text-xs font-medium text-[#8E9297]">{calendarHint}</p>
          )}
        </div>

        {/* Title & quick presets */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <label
              htmlFor="schedule-event-title"
              className="text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]"
            >
              TITLE
            </label>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setShowTitleModal(true)
              }}
              className="min-h-[44px] -my-2 inline-flex items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
          </div>

          {planner.titlePresets.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {planner.titlePresets.map((preset) => {
                const active = title === preset
                return (
                  <button
                    key={preset}
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setTitle(preset)
                      if (feedback?.tone === 'error') setFeedback(null)
                    }}
                    className={`min-h-[44px] max-w-full rounded-xl px-3 text-sm font-bold transition-colors ${
                      active
                        ? 'bg-[#F4F4F6] text-[#09090B]'
                        : 'border border-white/[0.08] bg-[#1C1C21] text-[#D4D4D8] hover:text-[#F4F4F6]'
                    }`}
                  >
                    <span className="break-words">{preset}</span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="flex items-center gap-2">
            <input
              id="schedule-event-title"
              type="text"
              value={title}
              onChange={(e) => {
                setTitle(e.target.value)
                if (feedback?.tone === 'error') setFeedback(null)
              }}
              placeholder="Event title..."
              className="min-w-0 flex-1 min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]/60"
            />
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setTitle((prev) => toggleWarningWrap(prev))
              }}
              aria-label={warningActive ? 'Remove warning mark' : 'Wrap with warning mark'}
              aria-pressed={warningActive}
              className={`flex h-12 w-12 shrink-0 items-center justify-center rounded-xl border text-lg transition-colors ${
                warningActive
                  ? 'border-[#F5B82E]/50 bg-[#F5B82E]/[0.18]'
                  : 'border-white/[0.08] bg-[#1C1C21] hover:bg-[#25252B]'
              }`}
            >
              <span aria-hidden="true">⚠️</span>
            </button>
          </div>
        </div>

        {/* Date & quick date buttons */}
        <div className="space-y-2">
          <label
            htmlFor="schedule-event-date"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]"
          >
            DATE
          </label>
          <input
            id="schedule-event-date"
            type="date"
            value={date}
            onChange={(e) => {
              setDate(e.target.value)
              if (feedback?.tone === 'error') setFeedback(null)
            }}
            className="w-full min-w-0 max-w-full min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60 [color-scheme:dark]"
          />
          <div className="grid grid-cols-3 gap-2">
            {quickDateOptions.map((opt) => {
              const active = date === opt.value
              return (
                <button
                  key={opt.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setDate(opt.value)
                    if (feedback?.tone === 'error') setFeedback(null)
                  }}
                  className={`min-h-[44px] rounded-xl text-sm font-bold transition-colors ${
                    active
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'border border-white/[0.08] bg-[#1C1C21] text-[#D4D4D8] hover:text-[#F4F4F6]'
                  }`}
                >
                  {opt.label}
                </button>
              )
            })}
          </div>
        </div>

        {/* Time slot presets & time inputs */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="inline-flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]">
              <Clock className="h-3.5 w-3.5" />
              <span>TIME</span>
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setShowTimeModal(true)
              }}
              className="min-h-[44px] -my-2 inline-flex items-center gap-1 rounded-xl px-2.5 text-xs font-bold text-[#A1A1AA] hover:text-[#F4F4F6]"
            >
              <Pencil className="h-3.5 w-3.5" />
              <span>Edit</span>
            </button>
          </div>

          {planner.timeSlots.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {planner.timeSlots.map((slot, idx) => {
                const active =
                  startTime === slot.start && endTime === slot.end
                return (
                  <button
                    key={`${slot.label}-${slot.start}-${idx}`}
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setStartTime(slot.start)
                      setEndTime(slot.end)
                      if (feedback?.tone === 'error') setFeedback(null)
                    }}
                    className={`min-h-[44px] max-w-full rounded-xl px-3 text-sm font-bold tabular-nums transition-colors ${
                      active
                        ? 'bg-[#F4F4F6] text-[#09090B]'
                        : 'border border-white/[0.08] bg-[#1C1C21] text-[#D4D4D8] hover:text-[#F4F4F6]'
                    }`}
                  >
                    <span className="break-words">
                      {slot.label} {slot.start}
                    </span>
                  </button>
                )
              })}
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-0.5">
            <label className="min-w-0 space-y-1">
              <span className="block text-[11px] font-bold text-[#8E9297]">
                START
              </span>
              <input
                type="time"
                value={startTime}
                onChange={(e) => {
                  setStartTime(e.target.value)
                  if (feedback?.tone === 'error') setFeedback(null)
                }}
                className="w-full min-w-0 max-w-full min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3 py-2.5 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60 [color-scheme:dark]"
              />
            </label>
            <label className="min-w-0 space-y-1">
              <span className="block text-[11px] font-bold text-[#8E9297]">
                END
              </span>
              <input
                type="time"
                value={endTime}
                onChange={(e) => {
                  setEndTime(e.target.value)
                  if (feedback?.tone === 'error') setFeedback(null)
                }}
                className="w-full min-w-0 max-w-full min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3 py-2.5 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]/60 [color-scheme:dark]"
              />
            </label>
          </div>
          {isTimeReversed && (
            <p className="text-xs font-medium text-[#FBBF24]">
              Note: End time is at or before start time.
            </p>
          )}
        </div>

        {/* Location */}
        <div className="space-y-1.5">
          <label
            htmlFor="schedule-event-location"
            className="flex items-center gap-1.5 text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]"
          >
            <MapPin className="h-3.5 w-3.5" />
            <span>LOCATION</span>
          </label>
          <input
            id="schedule-event-location"
            type="text"
            value={location}
            onChange={(e) => setLocation(e.target.value)}
            placeholder="Location (optional)"
            className="w-full min-w-0 min-h-[48px] rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]/60"
          />
        </div>

        {/* Notes */}
        <div className="space-y-1.5">
          <label
            htmlFor="schedule-event-description"
            className="block text-[11px] font-extrabold uppercase tracking-wider text-[#8E9297]"
          >
            NOTES
          </label>
          <textarea
            id="schedule-event-description"
            rows={2}
            value={description}
            onChange={(e) => setDescription(e.target.value)}
            placeholder="Notes..."
            className="w-full min-w-0 resize-y rounded-xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]/60"
          />
        </div>

        {feedback && (
          <div
            role={feedback.tone === 'error' ? 'alert' : 'status'}
            className={`flex items-start gap-2 rounded-2xl border px-3.5 py-3 text-sm font-bold ${
              feedback.tone === 'success'
                ? 'border-[#34C77B]/30 bg-[#34C77B]/[0.15] text-[#4ADE80]'
                : feedback.tone === 'warning'
                  ? 'border-[#F5B82E]/30 bg-[#F5B82E]/[0.14] text-[#FBBF24]'
                  : 'border-[#EA4335]/30 bg-[#EA4335]/[0.16] text-[#F87171]'
            }`}
          >
            {feedback.tone === 'success' ? (
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            ) : (
              <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
            )}
            <span className="min-w-0 break-words">{feedback.text}</span>
          </div>
        )}

        <button
          type="submit"
          disabled={submitting}
          className="flex w-full min-h-[52px] items-center justify-center gap-2 rounded-2xl bg-[#F4F4F6] text-base font-extrabold text-[#09090B] disabled:opacity-50"
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Saving...</span>
            </>
          ) : (
            <span>Add Event</span>
          )}
        </button>
      </form>

      {showTitleModal && (
        <TitlePresetsModal
          initialPresets={planner.titlePresets}
          hapticEnabled={settings.hapticFeedback}
          onSave={async (nextPresets) => {
            await updatePlannerSection('presets', () => ({
              titlePresets: nextPresets,
            }))
          }}
          onClose={() => setShowTitleModal(false)}
        />
      )}

      {showTimeModal && (
        <TimeSlotsModal
          initialSlots={planner.timeSlots}
          hapticEnabled={settings.hapticFeedback}
          onSave={async (nextSlots) => {
            await updatePlannerSection('presets', () => ({
              timeSlots: nextSlots,
            }))
          }}
          onClose={() => setShowTimeModal(false)}
        />
      )}
    </div>
  )
}
