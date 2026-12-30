import {
  CalendarDays,
  Check,
  ExternalLink,
  Link2,
  Pencil,
  Plus,
  RefreshCw,
  Trash2,
  X,
} from 'lucide-react'
import {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
  type FormEvent,
  type ReactNode,
} from 'react'
import { createPortal } from 'react-dom'
import { createUid } from '../data/subjects'
import { getPlannerState, updatePlannerSection } from '../db/database'
import type { AppSettings } from '../types/exam'
import {
  UPCOMING_EVENTS_LIMIT_OPTIONS,
  type QuickLinkItem,
  type TodoItem,
  type UpcomingEventItem,
} from '../types/planner'
import {
  UPCOMING_EVENTS_UPDATED_EVENT,
  fetchUpcomingEvents,
  getCachedUpcomingEvents,
} from '../utils/calendarApi'
import { triggerHaptic } from '../utils/haptics'
import {
  computeGsatCountdownDays,
  computeNextClassStatus,
  encodeCode39Bars,
  parseLocalDateString,
  validateCarrierCode,
} from '../utils/plannerUtils'

const MAX_QUICK_LINKS = 6

function formatDisplayDate(dateStr: string): string {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr)
  return match ? `${match[1]}.${match[2]}.${match[3]}` : dateStr
}

function normalizeQuickLinkUrl(raw: string): string | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const hasScheme = /^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(trimmed)
  if (hasScheme && !/^https?:\/\//i.test(trimmed)) {
    return null
  }

  const candidate = hasScheme
    ? trimmed
    : trimmed.startsWith('//')
      ? `https:${trimmed}`
      : `https://${trimmed}`

  try {
    const parsed = new URL(candidate)
    if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') return null
    if (!parsed.hostname) return null
    return parsed.href
  } catch {
    return null
  }
}

function isInteractiveInputTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false
  const tag = target.tagName
  return tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT'
}

/**
 * Strict axis-locked horizontal swipe hook so vertical drags always scroll the
 * page natively while horizontal drags move only this card and lock scrolling.
 */
function useHorizontalSwipe<T extends HTMLElement>(
  slide: 0 | 1,
  onSwipeTo: (next: 0 | 1) => void,
) {
  const containerRef = useRef<T | null>(null)
  const slideRef = useRef<0 | 1>(slide)
  const onSwipeToRef = useRef(onSwipeTo)
  const [dragOffset, setDragOffset] = useState(0)
  const [dragging, setDragging] = useState(false)

  useEffect(() => {
    slideRef.current = slide
  }, [slide])

  useEffect(() => {
    onSwipeToRef.current = onSwipeTo
  }, [onSwipeTo])

  useEffect(() => {
    const el = containerRef.current
    if (!el) return

    let startX = 0
    let startY = 0
    let active = false
    let axis: 'x' | 'y' | null = null
    let lastDx = 0

    const reset = () => {
      active = false
      axis = null
      lastDx = 0
      setDragging(false)
      setDragOffset(0)
    }

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length !== 1 || isInteractiveInputTarget(e.target)) {
        active = false
        axis = null
        return
      }
      const touch = e.touches[0]
      startX = touch.clientX
      startY = touch.clientY
      active = true
      axis = null
      lastDx = 0
    }

    const onTouchMove = (e: TouchEvent) => {
      if (!active || e.touches.length !== 1) return
      const touch = e.touches[0]
      const dx = touch.clientX - startX
      const dy = touch.clientY - startY

      if (axis === null) {
        if (!e.cancelable) {
          axis = 'y'
          return
        }
        if (Math.abs(dx) <= 10 && Math.abs(dy) <= 10) return
        if (Math.abs(dx) > Math.abs(dy) * 1.25) {
          axis = 'x'
          setDragging(true)
        } else {
          axis = 'y'
          return
        }
      }

      if (axis !== 'x') return

      if (!e.cancelable) {
        reset()
        return
      }
      e.preventDefault()
      e.stopPropagation()
      lastDx = dx
      const cur = slideRef.current
      const isOverEdge = (cur === 0 && dx > 0) || (cur === 1 && dx < 0)
      setDragOffset(isOverEdge ? dx * 0.22 : dx)
    }

    const onTouchEnd = () => {
      if (!active) return
      if (axis === 'x') {
        const cur = slideRef.current
        if (lastDx < -36 && cur === 0) {
          onSwipeToRef.current(1)
        } else if (lastDx > 36 && cur === 1) {
          onSwipeToRef.current(0)
        }
      }
      reset()
    }

    const onTouchCancel = () => {
      if (active) reset()
    }

    el.addEventListener('touchstart', onTouchStart, { passive: true })
    el.addEventListener('touchmove', onTouchMove, { passive: false })
    el.addEventListener('touchend', onTouchEnd, { passive: true })
    el.addEventListener('touchcancel', onTouchCancel, { passive: true })

    return () => {
      el.removeEventListener('touchstart', onTouchStart)
      el.removeEventListener('touchmove', onTouchMove)
      el.removeEventListener('touchend', onTouchEnd)
      el.removeEventListener('touchcancel', onTouchCancel)
    }
  }, [])

  return { containerRef, dragOffset, dragging }
}

function HorizontalPagerDots({
  activeSlide,
  onSelect,
  labels,
}: {
  activeSlide: 0 | 1
  onSelect: (slide: 0 | 1) => void
  labels: readonly [string, string]
}) {
  return (
    <div
      className="flex items-center justify-center gap-1 pb-2 pt-1"
      role="tablist"
      aria-label="Switch card page"
    >
      {([0, 1] as const).map((idx) => {
        const active = activeSlide === idx
        return (
          <button
            key={idx}
            type="button"
            role="tab"
            aria-selected={active}
            aria-label={labels[idx]}
            onClick={(e) => {
              e.stopPropagation()
              onSelect(idx)
            }}
            className="flex h-6 min-w-[28px] items-center justify-center rounded-full focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
          >
            <span
              className={`block h-1.5 rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${
                active ? 'w-5 bg-[#F4F4F6]' : 'w-1.5 bg-white/25'
              }`}
            />
          </button>
        )
      })}
    </div>
  )
}

function PlannerModal({
  title,
  onClose,
  children,
}: {
  title: string
  onClose: () => void
  children: ReactNode
}) {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose()
      }
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [onClose])

  return createPortal(
    <div
      className="animate-backdrop-in fixed inset-0 z-[100] flex items-end justify-center bg-black/75 p-4 backdrop-blur-[2px] sm:items-center"
      role="dialog"
      aria-modal="true"
      aria-label={title}
      onClick={onClose}
    >
      <div
        className="animate-sheet-in w-full max-w-md rounded-[22px] border border-white/[0.08] bg-[#131316] p-5 shadow-2xl safe-pb"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="mb-4 flex items-center justify-between gap-3">
          <h2 className="text-lg font-extrabold tracking-tight text-[#F4F4F6]">{title}</h2>
          <button
            type="button"
            aria-label="Close modal"
            onClick={onClose}
            className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-[#A1A1AA] hover:bg-[#27272F] hover:text-[#F4F4F6]"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
        {children}
      </div>
    </div>,
    document.body,
  )
}

function GsatDateModal({
  initialDate,
  hapticEnabled,
  onClose,
}: {
  initialDate: string
  hapticEnabled: boolean
  onClose: () => void
}) {
  const [draftDate, setDraftDate] = useState(initialDate)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const previewDays = useMemo(() => {
    return parseLocalDateString(draftDate) ? computeGsatCountdownDays(draftDate) : null
  }, [draftDate])

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    if (!parseLocalDateString(draftDate)) {
      setError('Please select a valid date')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('widgets', () => ({ gsatTargetDate: draftDate }))
      triggerHaptic(hapticEnabled)
      onClose()
    } catch {
      setError('Failed to save. Please try again.')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="GSAT Target Date" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <label
            htmlFor="planner-gsat-date-input"
            className="block text-xs font-bold tracking-wider text-[#8E9297]"
          >
            TARGET DATE
          </label>
          <input
            id="planner-gsat-date-input"
            type="date"
            value={draftDate}
            onChange={(e) => {
              setDraftDate(e.target.value)
              if (error) setError(null)
            }}
            className="w-full rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-4 py-3 text-base font-semibold tabular-nums text-[#F4F4F6] outline-none focus:border-[#3B96F3]"
          />
          {previewDays !== null && (
            <p className="text-xs font-semibold tabular-nums text-[#8E9297]">
              <span className="text-[#F4F4F6]">{previewDays}</span> days remaining
            </p>
          )}
          {error && (
            <p role="alert" aria-live="polite" className="text-xs font-bold text-[#F87171]">
              {error}
            </p>
          )}
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="tap-target flex-1 rounded-2xl bg-[#1C1C21] px-4 py-3 text-base font-bold text-[#D4D4D8] hover:bg-[#27272F] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </PlannerModal>
  )
}

function CarrierCodeModal({
  initialCode,
  hapticEnabled,
  onClose,
}: {
  initialCode: string
  hapticEnabled: boolean
  onClose: () => void
}) {
  const [draftCode, setDraftCode] = useState(initialCode)
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault()
    if (saving) return
    const result = validateCarrierCode(draftCode)
    if (!result.valid) {
      setError('Must start with / followed by 7 characters')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('widgets', () => ({ carrierCode: result.normalized }))
      triggerHaptic(hapticEnabled)
      onClose()
    } catch {
      setError('Failed to save. Please try again.')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="Edit E-Invoice Carrier" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <label
            htmlFor="planner-carrier-code-input"
            className="block text-xs font-bold tracking-wider text-[#8E9297]"
          >
            CARRIER CODE
          </label>
          <input
            id="planner-carrier-code-input"
            type="text"
            value={draftCode}
            onChange={(e) => {
              setDraftCode(e.target.value.toUpperCase())
              if (error) setError(null)
            }}
            placeholder="/ABC1234"
            maxLength={8}
            autoCapitalize="characters"
            autoCorrect="off"
            spellCheck={false}
            className="w-full rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-4 py-3 text-base font-bold tracking-wider text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]"
          />
          <p className="text-xs text-[#8E9297]">8 chars starting with / (0-9, A-Z, ., -, +)</p>
          {error && (
            <p role="alert" aria-live="polite" className="text-xs font-bold text-[#F87171]">
              {error}
            </p>
          )}
        </div>

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="tap-target flex-1 rounded-2xl bg-[#1C1C21] px-4 py-3 text-base font-bold text-[#D4D4D8] hover:bg-[#27272F] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </form>
    </PlannerModal>
  )
}

function QuickLinksModal({
  initialLinks,
  hapticEnabled,
  onClose,
}: {
  initialLinks: QuickLinkItem[]
  hapticEnabled: boolean
  onClose: () => void
}) {
  const [draftLinks, setDraftLinks] = useState<QuickLinkItem[]>(() =>
    initialLinks.slice(0, MAX_QUICK_LINKS).map((link) => ({ ...link })),
  )
  const [nameInput, setNameInput] = useState('')
  const [urlInput, setUrlInput] = useState('')
  const [error, setError] = useState<string | null>(null)
  const [saving, setSaving] = useState(false)

  const tryAddDraft = (): QuickLinkItem | null => {
    const trimmedName = nameInput.trim()
    const trimmedUrl = urlInput.trim()
    if (!trimmedName) {
      setError('Enter a site name')
      return null
    }
    const normalizedUrl = normalizeQuickLinkUrl(trimmedUrl)
    if (!normalizedUrl) {
      setError('Invalid URL (http/https only)')
      return null
    }
    if (draftLinks.length >= MAX_QUICK_LINKS) {
      setError(`Maximum ${MAX_QUICK_LINKS} quick links`)
      return null
    }
    return { name: trimmedName, url: normalizedUrl }
  }

  const handleAddLink = () => {
    const added = tryAddDraft()
    if (!added) return
    setDraftLinks((prev) => [...prev, added])
    setNameInput('')
    setUrlInput('')
    setError(null)
    triggerHaptic(hapticEnabled)
  }

  const handleRemoveLink = (idx: number) => {
    setDraftLinks((prev) => prev.filter((_, i) => i !== idx))
    setError(null)
    triggerHaptic(hapticEnabled)
  }

  const handleSave = async () => {
    if (saving) return
    let linksToSave = draftLinks
    if (nameInput.trim() || urlInput.trim()) {
      const pending = tryAddDraft()
      if (!pending) return
      linksToSave = [...draftLinks, pending]
    }
    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('widgets', () => ({ quickLinks: linksToSave }))
      triggerHaptic(hapticEnabled)
      onClose()
    } catch {
      setError('Failed to save. Please try again.')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="Edit Quick Links" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs font-bold text-[#8E9297]">
          <span>Saved links</span>
          <span className="tabular-nums">
            {draftLinks.length} / {MAX_QUICK_LINKS}
          </span>
        </div>

        {draftLinks.length > 0 ? (
          <ul className="max-h-[200px] space-y-2 overflow-y-auto no-scrollbar">
            {draftLinks.map((link, idx) => (
              <li
                key={`${link.url}-${idx}`}
                className="flex items-center justify-between gap-2 rounded-2xl bg-[#1C1C21] px-3.5 py-2.5"
              >
                <div className="min-w-0 flex-1">
                  <p className="truncate text-sm font-bold text-[#F4F4F6]">{link.name}</p>
                  <p className="truncate text-xs text-[#8E9297]">{link.url}</p>
                </div>
                <button
                  type="button"
                  aria-label={`Remove ${link.name}`}
                  onClick={() => handleRemoveLink(idx)}
                  className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl text-[#8E9297] hover:bg-white/[0.06] hover:text-[#F87171]"
                >
                  <Trash2 className="h-4 w-4" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="rounded-2xl bg-[#1C1C21]/60 py-5 text-center text-xs font-semibold text-[#8E9297]">
            No links added yet
          </div>
        )}

        {draftLinks.length < MAX_QUICK_LINKS ? (
          <div className="space-y-2.5 border-t border-white/[0.06] pt-3.5">
            <p className="text-xs font-bold tracking-wider text-[#8E9297]">ADD LINK</p>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value)
                if (error) setError(null)
              }}
              placeholder="Name (e.g. 大考中心)"
              aria-label="Link name"
              maxLength={24}
              className="w-full rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]"
            />
            <div className="flex gap-2">
              <input
                type="text"
                inputMode="url"
                value={urlInput}
                onChange={(e) => {
                  setUrlInput(e.target.value)
                  if (error) setError(null)
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    handleAddLink()
                  }
                }}
                placeholder="URL (e.g. ceec.edu.tw)"
                aria-label="Link URL"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                className="min-w-0 flex-1 rounded-2xl border border-white/[0.08] bg-[#1C1C21] px-3.5 py-2.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-[#3B96F3]"
              />
              <button
                type="button"
                onClick={handleAddLink}
                className="shrink-0 rounded-2xl bg-[#3B96F3] px-4 py-2.5 text-sm font-bold text-white hover:opacity-90"
              >
                Add
              </button>
            </div>
          </div>
        ) : (
          <p className="border-t border-white/[0.06] pt-3 text-center text-xs font-semibold text-[#8E9297]">
            Maximum {MAX_QUICK_LINKS} links reached
          </p>
        )}

        {error && (
          <p role="alert" aria-live="polite" className="text-xs font-bold text-[#F87171]">
            {error}
          </p>
        )}

        <div className="flex gap-2.5 pt-1">
          <button
            type="button"
            disabled={saving}
            onClick={onClose}
            className="tap-target flex-1 rounded-2xl bg-[#1C1C21] px-4 py-3 text-base font-bold text-[#D4D4D8] hover:bg-[#27272F] disabled:opacity-50"
          >
            Cancel
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
    </PlannerModal>
  )
}

export function TopSwipeCard({ settings }: { settings: AppSettings }) {
  const planner = getPlannerState(settings)
  const [slide, setSlide] = useState<0 | 1>(0)
  const [editModal, setEditModal] = useState<'gsat' | 'carrier' | null>(null)
  const [now, setNow] = useState(() => new Date())

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, 60_000)
    return () => window.clearInterval(timer)
  }, [])

  const handleSelectSlide = useCallback(
    (next: 0 | 1) => {
      if (slide !== next) {
        triggerHaptic(settings.hapticFeedback, 8)
        setSlide(next)
      }
    },
    [slide, settings.hapticFeedback],
  )

  const { containerRef, dragOffset, dragging } = useHorizontalSwipe<HTMLElement>(
    slide,
    handleSelectSlide,
  )
  const countdownDays = useMemo(
    () => computeGsatCountdownDays(planner.gsatTargetDate, now),
    [planner.gsatTargetDate, now],
  )
  const barcodeData = useMemo(
    () => encodeCode39Bars(planner.carrierCode),
    [planner.carrierCode],
  )

  return (
    <>
      <section
        ref={containerRef}
        className="card-apple relative touch-pan-y overflow-hidden"
        aria-label="GSAT Countdown and E-Invoice Carrier"
      >
        <div
          className={`flex w-full items-stretch ${
            dragging ? '' : 'transition-transform duration-300 ease-out motion-reduce:transition-none'
          }`}
          style={{ transform: `translate3d(calc(-${slide * 100}% + ${dragOffset}px), 0, 0)` }}
        >
          {/* Slide 0: GSAT Countdown */}
          <div className="flex min-h-[112px] w-full shrink-0 flex-col justify-between px-4 pt-3.5 pb-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-widest text-[#8E9297]">
                GSAT COUNTDOWN
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setEditModal('gsat')
                }}
                className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-full bg-[#1C1C21] px-2.5 py-1 text-xs font-bold tabular-nums text-[#D4D4D8] hover:bg-[#24242C]"
                aria-label={`Set GSAT target date, currently ${formatDisplayDate(planner.gsatTargetDate)}`}
              >
                <CalendarDays className="h-3 w-3 shrink-0 text-[#8E9297]" />
                <span>{formatDisplayDate(planner.gsatTargetDate)}</span>
              </button>
            </div>

            <div className="mt-1 flex min-w-0 items-baseline gap-2">
              <span className="text-[52px] font-extrabold leading-none tracking-tight tabular-nums text-[#F4F4F6]">
                {countdownDays}
              </span>
              <span className="text-base font-bold text-[#8E9297]">days</span>
            </div>
          </div>

          {/* Slide 1: Carrier Barcode */}
          <div className="flex min-h-[112px] w-full shrink-0 flex-col justify-between gap-2 px-4 pt-3 pb-1.5">
            <div className="flex items-center justify-between gap-2">
              <span className="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-widest text-[#8E9297]">
                E-INVOICE CARRIER
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setEditModal('carrier')
                }}
                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full bg-[#1C1C21] px-2.5 py-0.5 text-xs font-bold tabular-nums tracking-wider text-[#F4F4F6] hover:bg-[#24242C]"
                aria-label={`Edit carrier barcode, currently ${planner.carrierCode || 'unset'}`}
              >
                <span>{planner.carrierCode || 'Set code'}</span>
                <Pencil className="h-3 w-3 shrink-0 text-[#8E9297]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setEditModal('carrier')
              }}
              aria-label="Edit carrier barcode"
              className="flex w-full items-center justify-center rounded-xl bg-white px-4 py-2 transition-opacity hover:opacity-95"
            >
              {planner.carrierCode && barcodeData.totalUnits > 0 ? (
                <svg
                  viewBox={`0 0 ${barcodeData.totalUnits} 40`}
                  preserveAspectRatio="none"
                  className="block h-[54px] w-full"
                  role="img"
                  aria-label={`Carrier barcode ${planner.carrierCode}`}
                >
                  <rect x={0} y={0} width={barcodeData.totalUnits} height={40} fill="#FFFFFF" />
                  {barcodeData.bars.map((bar, idx) => (
                    <rect
                      key={`${bar.x}-${idx}`}
                      x={bar.x}
                      y={0}
                      width={bar.width}
                      height={40}
                      fill="#000000"
                    />
                  ))}
                </svg>
              ) : (
                <span className="flex h-[54px] items-center justify-center text-sm font-bold text-[#18181B]">
                  Tap to set carrier code
                </span>
              )}
            </button>
          </div>
        </div>

        <HorizontalPagerDots
          activeSlide={slide}
          onSelect={handleSelectSlide}
          labels={['Show GSAT Countdown', 'Show Carrier Barcode']}
        />
      </section>

      {editModal === 'gsat' && (
        <GsatDateModal
          initialDate={planner.gsatTargetDate}
          hapticEnabled={settings.hapticFeedback}
          onClose={() => setEditModal(null)}
        />
      )}

      {editModal === 'carrier' && (
        <CarrierCodeModal
          initialCode={planner.carrierCode}
          hapticEnabled={settings.hapticFeedback}
          onClose={() => setEditModal(null)}
        />
      )}
    </>
  )
}

export function NextClassAndTodoSplit({
  settings,
  onOpenTimetable,
}: {
  settings: AppSettings
  onOpenTimetable: () => void
}) {
  const planner = getPlannerState(settings)
  const [now, setNow] = useState(() => new Date())
  const [newTodoText, setNewTodoText] = useState('')
  const [adding, setAdding] = useState(false)

  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(new Date())
    }, 30_000)
    return () => window.clearInterval(timer)
  }, [])

  const nextClass = useMemo(
    () =>
      computeNextClassStatus({
        now,
        timetable: planner.timetable,
        swaps: planner.swaps,
        timeSlots: planner.timeSlots,
        totalPeriods: planner.totalPeriods,
        subjectColors: planner.subjectColors,
      }),
    [
      now,
      planner.timetable,
      planner.swaps,
      planner.timeSlots,
      planner.totalPeriods,
      planner.subjectColors,
    ],
  )

  const pendingCount = useMemo(
    () => planner.todos.filter((item) => !item.done).length,
    [planner.todos],
  )
  const hasDone = planner.todos.length > pendingCount

  const handleAddTodo = async (e: FormEvent) => {
    e.preventDefault()
    const title = newTodoText.trim()
    if (!title || adding) return
    setAdding(true)
    const nowMs = Date.now()
    const item: TodoItem = {
      id: createUid('todo'),
      title,
      done: false,
      createdAt: nowMs,
      updatedAt: nowMs,
    }
    try {
      await updatePlannerSection('todos', (cur) => ({
        todos: [item, ...cur.todos],
      }))
      setNewTodoText('')
      triggerHaptic(settings.hapticFeedback)
    } catch {
      // Keep input text intact if persistence fails
    } finally {
      setAdding(false)
    }
  }

  const handleToggleTodo = async (todoId: string) => {
    triggerHaptic(settings.hapticFeedback, 8)
    const nowMs = Date.now()
    await updatePlannerSection('todos', (cur) => ({
      todos: cur.todos.map((item) =>
        item.id === todoId ? { ...item, done: !item.done, updatedAt: nowMs } : item,
      ),
    }))
  }

  const handleDeleteTodo = async (todoId: string) => {
    triggerHaptic(settings.hapticFeedback, 8)
    await updatePlannerSection('todos', (cur) => ({
      todos: cur.todos.filter((item) => item.id !== todoId),
    }))
  }

  const handleClearDone = async () => {
    triggerHaptic(settings.hapticFeedback)
    await updatePlannerSection('todos', (cur) => ({
      todos: cur.todos.filter((item) => !item.done),
    }))
  }

  return (
    <section className="grid grid-cols-12 items-stretch gap-2.5" aria-label="Next Class and To-Do">
      {/* Left: Next Class */}
      <button
        type="button"
        onClick={() => {
          triggerHaptic(settings.hapticFeedback)
          onOpenTimetable()
        }}
        className="card-apple col-span-5 flex min-h-[198px] min-w-0 flex-col justify-between p-3.5 text-left transition-colors hover:bg-[#19191E]"
      >
        <div className="w-full min-w-0">
          <div className="flex min-w-0 items-center justify-between gap-1.5">
            <span className="truncate text-[10px] font-extrabold uppercase tracking-wider text-[#8E9297]">
              {nextClass.headerLabel}
            </span>
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: nextClass.accentColor }}
            />
          </div>

          <p
            className="mt-1.5 break-words text-[11px] font-extrabold leading-tight tabular-nums"
            style={{ color: nextClass.accentColor }}
          >
            {nextClass.periodLabel}
          </p>

          <p className="mt-1.5 truncate text-2xl font-extrabold tracking-tight text-[#F4F4F6]">
            {nextClass.subject}
          </p>
        </div>

        <div className="mt-3 w-full min-w-0 border-t border-white/[0.06] pt-2">
          <span className="block text-[10px] font-extrabold uppercase tracking-wider text-[#8E9297]">
            FOLLOWING
          </span>
          <span
            className="mt-0.5 block truncate text-xs font-semibold text-[#D4D4D8]"
            title={nextClass.followingText}
          >
            {nextClass.followingText}
          </span>
        </div>
      </button>

      {/* Right: Local To-Do */}
      <div className="card-apple col-span-7 flex min-h-[198px] min-w-0 flex-col p-3.5">
        <div className="mb-2 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="shrink-0 text-[11px] font-extrabold uppercase tracking-widest text-[#F4F4F6]">
              TO-DO
            </h2>
            <span
              className={`rounded-full px-1.5 py-0.5 text-[10px] font-bold tabular-nums ${
                pendingCount > 0
                  ? 'bg-[#3B96F3]/[0.18] text-[#60A5FA]'
                  : 'bg-[#1C1C21] text-[#8E9297]'
              }`}
            >
              {pendingCount}
            </span>
          </div>
          {hasDone && (
            <button
              type="button"
              onClick={() => void handleClearDone()}
              className="shrink-0 whitespace-nowrap rounded-lg px-1.5 py-0.5 text-[10px] font-bold text-[#8E9297] hover:bg-white/[0.04] hover:text-[#F87171]"
            >
              Clear done
            </button>
          )}
        </div>

        {planner.todos.length > 0 ? (
          <ul className="max-h-[128px] flex-1 space-y-1.5 overflow-y-auto overscroll-contain no-scrollbar">
            {planner.todos.map((todo) => (
              <li
                key={todo.id}
                className="flex min-w-0 items-center gap-1 rounded-xl bg-[#18181D] px-2 py-1.5"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={todo.done}
                  aria-label={`${todo.done ? 'Mark incomplete' : 'Mark complete'}: ${todo.title}`}
                  onClick={() => void handleToggleTodo(todo.id)}
                  className="flex min-w-0 flex-1 items-center gap-2 py-0.5 text-left"
                >
                  <span
                    className={`flex h-4 w-4 shrink-0 items-center justify-center rounded-[5px] border transition-colors ${
                      todo.done
                        ? 'border-[#34C77B] bg-[#34C77B] text-[#09090B]'
                        : 'border-white/25 bg-transparent'
                    }`}
                  >
                    {todo.done && <Check className="h-3 w-3 stroke-[3]" />}
                  </span>
                  <span
                    className={`truncate text-xs font-semibold leading-snug ${
                      todo.done ? 'text-[#8E9297] line-through' : 'text-[#F4F4F6]'
                    }`}
                  >
                    {todo.title}
                  </span>
                </button>
                <button
                  type="button"
                  aria-label={`Delete task: ${todo.title}`}
                  onClick={() => void handleDeleteTodo(todo.id)}
                  className="flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-[#8E9297] hover:bg-white/[0.06] hover:text-[#F87171]"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </li>
            ))}
          </ul>
        ) : (
          <div className="flex flex-1 items-center justify-center py-6 text-xs font-semibold text-[#8E9297]">
            All clear
          </div>
        )}

        <form
          onSubmit={(e) => void handleAddTodo(e)}
          className="mt-2 flex w-full min-w-0 items-center gap-1.5 border-t border-white/[0.06] pt-2"
        >
          <input
            type="text"
            value={newTodoText}
            onChange={(e) => setNewTodoText(e.target.value)}
            placeholder="New task..."
            aria-label="New task"
            className="min-w-0 flex-1 rounded-xl border border-white/[0.06] bg-[#18181D] px-2.5 py-1.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#8E9297] outline-none focus:border-[#3B96F3]"
          />
          <button
            type="submit"
            aria-label="Add task"
            disabled={!newTodoText.trim() || adding}
            className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-[#F4F4F6] text-[#09090B] hover:opacity-90 disabled:opacity-35"
          >
            <Plus className="h-4 w-4 stroke-[2.5]" />
          </button>
        </form>
      </div>
    </section>
  )
}

export function MidSwipeCard({
  settings,
  onQuickAddEvent,
}: {
  settings: AppSettings
  onQuickAddEvent: () => void
}) {
  const planner = getPlannerState(settings)
  const eventsLimit = planner.upcomingEventsLimit
  const [slide, setSlide] = useState<0 | 1>(0)
  const [events, setEvents] = useState<UpcomingEventItem[]>(() => getCachedUpcomingEvents())
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [showLimitPicker, setShowLimitPicker] = useState(false)
  const [showLinksModal, setShowLinksModal] = useState(false)

  const calendarIdsKey = planner.visibleCalendarIds.join('\u0000')
  const calendarIds = useMemo(
    () => (calendarIdsKey ? calendarIdsKey.split('\u0000') : []),
    [calendarIdsKey],
  )
  const refreshInFlightRef = useRef(false)

  const refreshEvents = async (limitOverride?: number) => {
    if (refreshInFlightRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    refreshInFlightRef.current = true
    setLoadingEvents(true)
    try {
      const next = await fetchUpcomingEvents({
        calendarIds,
        maxResults: limitOverride ?? eventsLimit,
        gasApiUrl: planner.gasApiUrl,
      })
      setEvents(next)
    } catch {
      // Keep cached events silently if GAS endpoint is unreachable
    } finally {
      refreshInFlightRef.current = false
      setLoadingEvents(false)
    }
  }

  useEffect(() => {
    const onUpdated = () => {
      setEvents(getCachedUpcomingEvents())
    }
    window.addEventListener(UPCOMING_EVENTS_UPDATED_EVENT, onUpdated)
    return () => window.removeEventListener(UPCOMING_EVENTS_UPDATED_EVENT, onUpdated)
  }, [])

  useEffect(() => {
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    let cancelled = false
    refreshInFlightRef.current = true
    void fetchUpcomingEvents({
      calendarIds,
      maxResults: eventsLimit,
      gasApiUrl: planner.gasApiUrl,
    })
      .then((next) => {
        if (!cancelled) {
          setEvents(next)
        }
      })
      .catch(() => {
        // Silent fallback to cached events
      })
      .finally(() => {
        refreshInFlightRef.current = false
      })
    return () => {
      cancelled = true
    }
  }, [calendarIds, eventsLimit, planner.gasApiUrl])

  const handleSelectSlide = (next: 0 | 1) => {
    if (slide !== next) {
      triggerHaptic(settings.hapticFeedback, 8)
      setSlide(next)
    }
  }

  const handleSelectLimit = (count: number) => {
    triggerHaptic(settings.hapticFeedback, 8)
    setShowLimitPicker(false)
    if (count !== eventsLimit) {
      void updatePlannerSection('widgets', () => ({ upcomingEventsLimit: count }))
    }
  }

  const { containerRef, dragOffset, dragging } = useHorizontalSwipe<HTMLElement>(
    slide,
    handleSelectSlide,
  )
  const visibleEvents = events.slice(0, eventsLimit)
  const visibleLinks = useMemo(
    () =>
      planner.quickLinks
        .slice(0, MAX_QUICK_LINKS)
        .map((link) => ({ name: link.name, url: normalizeQuickLinkUrl(link.url) }))
        .filter((link): link is QuickLinkItem => link.url !== null),
    [planner.quickLinks],
  )

  return (
    <>
      <section
        ref={containerRef}
        className="card-apple relative touch-pan-y overflow-hidden"
        aria-label="Upcoming Events and Quick Links"
      >
        <div
          className={`flex w-full items-start ${
            dragging ? '' : 'transition-transform duration-300 ease-out motion-reduce:transition-none'
          }`}
          style={{ transform: `translate3d(calc(-${slide * 100}% + ${dragOffset}px), 0, 0)` }}
        >
          {/* Slide 0: Upcoming Events */}
          <div
            className={`flex w-full shrink-0 flex-col px-4 pt-3 pb-1.5 ${
              slide !== 0 && !dragging ? 'max-h-0 overflow-hidden py-0' : ''
            }`}
          >
            <div className="mb-2 flex shrink-0 flex-wrap items-center justify-between gap-x-2 gap-y-1.5">
              <div className="flex min-w-0 items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                <h2 className="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-wider text-[#F4F4F6]">
                  UPCOMING EVENTS
                </h2>
              </div>
              <div className="flex shrink-0 items-center gap-1">
                <button
                  type="button"
                  id="home-events-limit-btn"
                  aria-expanded={showLimitPicker}
                  aria-label="Choose number of upcoming events to show"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback, 8)
                    setShowLimitPicker((v) => !v)
                  }}
                  className={`inline-flex min-h-[28px] items-center whitespace-nowrap rounded-full px-2 py-0.5 text-[11px] font-bold tabular-nums transition-colors ${
                    showLimitPicker
                      ? 'bg-[#3B96F3] text-white'
                      : 'bg-[#1C1C21] text-[#D4D4D8] hover:bg-[#24242C]'
                  }`}
                >
                  Show {eventsLimit}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    onQuickAddEvent()
                  }}
                  className="inline-flex min-h-[28px] items-center gap-0.5 whitespace-nowrap rounded-full bg-[#F4F4F6] px-2.5 py-0.5 text-[11px] font-bold text-[#09090B] hover:opacity-90"
                >
                  <Plus className="h-3 w-3 shrink-0 stroke-[2.5]" />
                  <span>Event</span>
                </button>
                <button
                  type="button"
                  disabled={loadingEvents}
                  aria-label="Refresh upcoming events"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback, 8)
                    void refreshEvents()
                  }}
                  className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-[#A1A1AA] hover:bg-[#24242C] hover:text-[#F4F4F6] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {showLimitPicker && (
              <div
                className="mb-2 flex items-center justify-between gap-2 rounded-xl bg-[#18181D] p-1.5"
                role="group"
                aria-label="Upcoming events count"
              >
                <span className="pl-1.5 text-[11px] font-bold text-[#8E9297]">Show</span>
                <div className="grid flex-1 grid-cols-5 gap-1">
                  {UPCOMING_EVENTS_LIMIT_OPTIONS.map((count) => {
                    const active = eventsLimit === count
                    return (
                      <button
                        key={count}
                        type="button"
                        aria-pressed={active}
                        onClick={() => handleSelectLimit(count)}
                        className={`min-h-[32px] rounded-lg text-xs font-bold tabular-nums transition-colors ${
                          active
                            ? 'bg-[#F4F4F6] text-[#09090B]'
                            : 'bg-[#121216] text-[#A1A1AA] hover:text-[#F4F4F6]'
                        }`}
                      >
                        {count}
                      </button>
                    )
                  })}
                </div>
              </div>
            )}

            {visibleEvents.length > 0 ? (
              <div className="flex flex-col gap-1.5">
                {visibleEvents.map((ev, idx) => (
                  <div
                    key={`${ev.title}-${ev.timeLabel ?? ''}-${idx}`}
                    className="flex min-h-[48px] min-w-0 items-center justify-between gap-2.5 rounded-xl bg-[#18181D] px-3 py-2"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-bold leading-snug text-[#F4F4F6]">
                        {ev.title}
                      </p>
                      {ev.calendarName && (
                        <p className="truncate text-[11px] font-semibold leading-tight text-[#8E9297]">
                          {ev.calendarName}
                        </p>
                      )}
                    </div>
                    {ev.timeLabel && (
                      <span className="shrink-0 whitespace-nowrap text-xs font-bold tabular-nums text-[#60A5FA]">
                        {ev.timeLabel}
                      </span>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="flex min-h-[128px] flex-col items-center justify-center gap-1 rounded-2xl bg-[#18181D]/60 px-3 text-center">
                <p className="text-sm font-bold text-[#D4D4D8]">No upcoming events</p>
                <p className="text-xs text-[#8E9297]">Tap &ldquo;+ Event&rdquo; to add one</p>
              </div>
            )}
          </div>

          {/* Slide 1: Quick Links */}
          <div
            className={`flex w-full shrink-0 flex-col px-4 pt-3 pb-1.5 ${
              slide !== 1 && !dragging ? 'max-h-0 overflow-hidden py-0' : ''
            }`}
          >
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#34C77B]" />
                <h2 className="whitespace-nowrap text-[11px] font-extrabold uppercase tracking-widest text-[#F4F4F6]">
                  QUICK LINKS
                </h2>
              </div>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setShowLinksModal(true)
                }}
                className="min-h-[30px] shrink-0 whitespace-nowrap rounded-full bg-[#1C1C21] px-3 py-1 text-xs font-bold text-[#D4D4D8] hover:bg-[#24242C]"
              >
                Edit
              </button>
            </div>

            {visibleLinks.length > 0 ? (
              <div className="grid grid-cols-2 content-start gap-2">
                {visibleLinks.map((link, idx) => (
                  <a
                    key={`${link.url}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[44px] min-w-0 items-center justify-between gap-1.5 rounded-xl bg-[#18181D] px-3 py-2 transition-colors hover:bg-[#22222B]"
                  >
                    <span className="truncate text-xs font-bold text-[#F4F4F6]">{link.name}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8E9297]" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="flex min-h-[128px] flex-col items-center justify-center gap-1 rounded-2xl bg-[#18181D]/60 px-3 text-center">
                <p className="text-sm font-bold text-[#D4D4D8]">No quick links yet</p>
                <p className="text-xs text-[#8E9297]">Tap &ldquo;Edit&rdquo; to add links</p>
              </div>
            )}
          </div>
        </div>

        <HorizontalPagerDots
          activeSlide={slide}
          onSelect={handleSelectSlide}
          labels={['Show Upcoming Events', 'Show Quick Links']}
        />
      </section>

      {showLinksModal && (
        <QuickLinksModal
          initialLinks={planner.quickLinks}
          hapticEnabled={settings.hapticFeedback}
          onClose={() => setShowLinksModal(false)}
        />
      )}
    </>
  )
}
