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
  type TouchEvent,
} from 'react'
import { createPortal } from 'react-dom'
import { createUid } from '../data/subjects'
import { getPlannerState, updatePlannerSection } from '../db/database'
import type { AppSettings } from '../types/exam'
import type { QuickLinkItem, TodoItem, UpcomingEventItem } from '../types/planner'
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

function formatFollowingSummary(text: string): string {
  return text.replace(/^(?:下一節|接著)：/, '')
}

function useVerticalSwipe(onSwipeTo: (slide: 0 | 1) => void) {
  const startRef = useRef<{ x: number; y: number } | null>(null)

  const onTouchStart = useCallback((e: TouchEvent<HTMLElement>) => {
    const touch = e.touches[0]
    if (!touch) return
    startRef.current = { x: touch.clientX, y: touch.clientY }
  }, [])

  const onTouchEnd = useCallback(
    (e: TouchEvent<HTMLElement>) => {
      const start = startRef.current
      startRef.current = null
      if (!start) return
      const touch = e.changedTouches[0]
      if (!touch) return
      const dx = touch.clientX - start.x
      const dy = touch.clientY - start.y
      if (Math.abs(dy) > 30 && Math.abs(dy) > Math.abs(dx)) {
        onSwipeTo(dy < 0 ? 1 : 0)
      }
    },
    [onSwipeTo],
  )

  const onTouchCancel = useCallback(() => {
    startRef.current = null
  }, [])

  return { onTouchStart, onTouchEnd, onTouchCancel }
}

function VerticalPagerDots({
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
      className="absolute right-1.5 top-1/2 z-10 flex -translate-y-1/2 flex-col items-center gap-0.5"
      role="tablist"
      aria-label="切換卡片頁面"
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
            className="flex h-7 w-7 items-center justify-center rounded-full focus:outline-none focus-visible:ring-1 focus-visible:ring-white/40"
          >
            <span
              className={`block w-1.5 rounded-full transition-all duration-300 ease-out motion-reduce:transition-none ${
                active ? 'h-4 bg-[#F4F4F6]' : 'h-1.5 bg-white/25'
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
            aria-label="關閉視窗"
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
      setError('請選擇有效的日期')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('widgets', () => ({ gsatTargetDate: draftDate }))
      triggerHaptic(hapticEnabled)
      onClose()
    } catch {
      setError('儲存失敗，請稍後再試')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="設定學測日期" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <label
            htmlFor="planner-gsat-date-input"
            className="block text-xs font-bold tracking-wider text-[#8E9297]"
          >
            目標日期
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
              距離此日期還有 <span className="text-[#F4F4F6]">{previewDays}</span> 天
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
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? '儲存中…' : '儲存'}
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
      setError('格式需為 / 開頭共 8 碼')
      return
    }
    setSaving(true)
    setError(null)
    try {
      await updatePlannerSection('widgets', () => ({ carrierCode: result.normalized }))
      triggerHaptic(hapticEnabled)
      onClose()
    } catch {
      setError('儲存失敗，請稍後再試')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="編輯手機載具" onClose={onClose}>
      <form onSubmit={(e) => void handleSubmit(e)} className="space-y-4">
        <div className="space-y-2">
          <label
            htmlFor="planner-carrier-code-input"
            className="block text-xs font-bold tracking-wider text-[#8E9297]"
          >
            載具條碼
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
          <p className="text-xs text-[#8E9297]">格式為 / 開頭共 8 碼（0-9、A-Z、.、-、+）</p>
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
            取消
          </button>
          <button
            type="submit"
            disabled={saving}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? '儲存中…' : '儲存'}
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
      setError('請輸入網站名稱')
      return null
    }
    const normalizedUrl = normalizeQuickLinkUrl(trimmedUrl)
    if (!normalizedUrl) {
      setError('網址無效，僅支援 http/https 連結')
      return null
    }
    if (draftLinks.length >= MAX_QUICK_LINKS) {
      setError(`最多只能設定 ${MAX_QUICK_LINKS} 個常用網站`)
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
      setError('儲存失敗，請稍後再試')
      setSaving(false)
    }
  }

  return (
    <PlannerModal title="編輯常用網站" onClose={onClose}>
      <div className="space-y-4">
        <div className="flex items-center justify-between text-xs font-bold text-[#8E9297]">
          <span>已加入網站</span>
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
                  aria-label={`移除 ${link.name}`}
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
            尚未加入任何網站
          </div>
        )}

        {draftLinks.length < MAX_QUICK_LINKS ? (
          <div className="space-y-2.5 border-t border-white/[0.06] pt-3.5">
            <p className="text-xs font-bold tracking-wider text-[#8E9297]">新增網站</p>
            <input
              type="text"
              value={nameInput}
              onChange={(e) => {
                setNameInput(e.target.value)
                if (error) setError(null)
              }}
              placeholder="網站名稱（例：大考中心）"
              aria-label="網站名稱"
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
                placeholder="網址（例：ceec.edu.tw）"
                aria-label="網站網址"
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
                新增
              </button>
            </div>
          </div>
        ) : (
          <p className="border-t border-white/[0.06] pt-3 text-center text-xs font-semibold text-[#8E9297]">
            已達上限 {MAX_QUICK_LINKS} 個常用網站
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
            取消
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => void handleSave()}
            className="tap-target flex-1 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B] hover:opacity-90 disabled:opacity-50"
          >
            {saving ? '儲存中…' : '儲存'}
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

  const swipeHandlers = useVerticalSwipe(handleSelectSlide)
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
        className="card-apple relative h-[138px] overflow-hidden"
        aria-label="學測倒數與手機載具"
        onTouchStart={swipeHandlers.onTouchStart}
        onTouchEnd={swipeHandlers.onTouchEnd}
        onTouchCancel={swipeHandlers.onTouchCancel}
      >
        <div
          className="h-full w-full transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateY(-${slide * 100}%)` }}
        >
          {/* Slide 0: GSAT Countdown */}
          <div className="flex h-full w-full flex-col justify-between px-4 py-3.5 pr-10">
            <div className="flex items-center justify-between gap-2">
              <span className="whitespace-nowrap text-xs font-bold tracking-wider text-[#8E9297]">
                學測倒數
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setEditModal('gsat')
                }}
                className="inline-flex min-h-[30px] shrink-0 items-center gap-1 rounded-full bg-[#1C1C21] px-2.5 py-1 text-xs font-bold tabular-nums text-[#D4D4D8] hover:bg-[#24242C]"
                aria-label={`設定學測目標日期，目前為 ${formatDisplayDate(planner.gsatTargetDate)}`}
              >
                <CalendarDays className="h-3 w-3 shrink-0 text-[#8E9297]" />
                <span>{formatDisplayDate(planner.gsatTargetDate)}</span>
              </button>
            </div>

            <div className="flex items-baseline gap-2 min-w-0">
              <span className="text-[52px] font-extrabold leading-none tracking-tight tabular-nums text-[#F4F4F6]">
                {countdownDays}
              </span>
              <span className="text-base font-bold text-[#8E9297]">天</span>
            </div>
          </div>

          {/* Slide 1: Carrier Barcode */}
          <div className="flex h-full w-full flex-col justify-between gap-2 px-4 py-2.5 pr-10">
            <div className="flex items-center justify-between gap-2">
              <span className="whitespace-nowrap text-xs font-bold tracking-wider text-[#8E9297]">
                手機載具
              </span>
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setEditModal('carrier')
                }}
                className="inline-flex min-h-[28px] shrink-0 items-center gap-1 rounded-full bg-[#1C1C21] px-2.5 py-0.5 text-xs font-bold tabular-nums tracking-wider text-[#F4F4F6] hover:bg-[#24242C]"
                aria-label={`編輯手機載具條碼，目前為 ${planner.carrierCode || '未設定'}`}
              >
                <span>{planner.carrierCode || '設定條碼'}</span>
                <Pencil className="h-3 w-3 shrink-0 text-[#8E9297]" />
              </button>
            </div>

            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setEditModal('carrier')
              }}
              aria-label="點擊編輯手機載具條碼"
              className="flex w-full items-center justify-center rounded-xl bg-white px-4 py-2 transition-opacity hover:opacity-95"
            >
              {planner.carrierCode && barcodeData.totalUnits > 0 ? (
                <svg
                  viewBox={`0 0 ${barcodeData.totalUnits} 40`}
                  preserveAspectRatio="none"
                  className="block h-[54px] w-full"
                  role="img"
                  aria-label={`手機條碼 ${planner.carrierCode}`}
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
                  點擊設定手機載具條碼
                </span>
              )}
            </button>
          </div>
        </div>

        <VerticalPagerDots
          activeSlide={slide}
          onSelect={handleSelectSlide}
          labels={['顯示學測倒數', '顯示手機載具']}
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

  const followingSummary = formatFollowingSummary(nextClass.followingText)

  return (
    <section className="grid grid-cols-12 items-stretch gap-2.5" aria-label="下堂課與待辦">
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
          <div className="flex items-center gap-1.5 min-w-0">
            <span
              className="h-2 w-2 shrink-0 rounded-full"
              style={{ backgroundColor: nextClass.accentColor }}
            />
            <span className="truncate text-xs font-bold text-[#8E9297]">
              {nextClass.headerLabel}
            </span>
          </div>

          <p
            className="mt-1.5 break-words text-[11px] font-bold leading-tight tabular-nums"
            style={{ color: nextClass.accentColor }}
          >
            {nextClass.periodLabel}
          </p>

          <p className="mt-1.5 truncate text-2xl font-extrabold tracking-tight text-[#F4F4F6]">
            {nextClass.subject}
          </p>
        </div>

        <div className="mt-3 w-full min-w-0 border-t border-white/[0.06] pt-2">
          <span className="block text-[10px] font-bold tracking-wider text-[#8E9297]">下節</span>
          <span
            className="mt-0.5 block truncate text-xs font-semibold text-[#D4D4D8]"
            title={nextClass.followingText}
          >
            {followingSummary}
          </span>
        </div>
      </button>

      {/* Right: Local To-Do */}
      <div className="card-apple col-span-7 flex min-h-[198px] min-w-0 flex-col p-3.5">
        <div className="mb-2 flex items-center justify-between gap-1.5">
          <div className="flex min-w-0 items-center gap-1.5">
            <h2 className="shrink-0 text-xs font-bold tracking-wider text-[#F4F4F6]">待辦</h2>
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
              清已完成
            </button>
          )}
        </div>

        {planner.todos.length > 0 ? (
          <ul className="max-h-[128px] flex-1 space-y-1.5 overflow-y-auto no-scrollbar">
            {planner.todos.map((todo) => (
              <li
                key={todo.id}
                className="flex min-w-0 items-center gap-1 rounded-xl bg-[#18181D] px-2 py-1.5"
              >
                <button
                  type="button"
                  role="checkbox"
                  aria-checked={todo.done}
                  aria-label={`${todo.done ? '取消完成' : '標記完成'}：${todo.title}`}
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
                  aria-label={`刪除待辦：${todo.title}`}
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
            目前無待辦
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
            placeholder="新增待辦…"
            aria-label="新增待辦事項"
            className="min-w-0 flex-1 rounded-xl border border-white/[0.06] bg-[#18181D] px-2.5 py-1.5 text-base font-medium text-[#F4F4F6] placeholder:text-[#8E9297] outline-none focus:border-[#3B96F3]"
          />
          <button
            type="submit"
            aria-label="新增待辦"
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
  const [slide, setSlide] = useState<0 | 1>(0)
  const [events, setEvents] = useState<UpcomingEventItem[]>(() => getCachedUpcomingEvents())
  const [loadingEvents, setLoadingEvents] = useState(false)
  const [showLinksModal, setShowLinksModal] = useState(false)

  const calendarIdsKey = planner.visibleCalendarIds.join('\u0000')
  const calendarIds = useMemo(
    () => (calendarIdsKey ? calendarIdsKey.split('\u0000') : []),
    [calendarIdsKey],
  )
  const refreshInFlightRef = useRef(false)

  const refreshEvents = async () => {
    if (refreshInFlightRef.current) return
    if (typeof navigator !== 'undefined' && !navigator.onLine) return
    refreshInFlightRef.current = true
    setLoadingEvents(true)
    try {
      const next = await fetchUpcomingEvents({
        calendarIds,
        maxResults: 3,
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
      maxResults: 3,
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
  }, [calendarIds, planner.gasApiUrl])

  const handleSelectSlide = (next: 0 | 1) => {
    if (slide !== next) {
      triggerHaptic(settings.hapticFeedback, 8)
      setSlide(next)
    }
  }

  const swipeHandlers = useVerticalSwipe(handleSelectSlide)
  const visibleEvents = events.slice(0, 3)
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
        className="card-apple relative h-[214px] overflow-hidden"
        aria-label="近期行程與常用網站"
        onTouchStart={swipeHandlers.onTouchStart}
        onTouchEnd={swipeHandlers.onTouchEnd}
        onTouchCancel={swipeHandlers.onTouchCancel}
      >
        <div
          className="h-full w-full transition-transform duration-300 ease-out motion-reduce:transition-none"
          style={{ transform: `translateY(-${slide * 100}%)` }}
        >
          {/* Slide 0: Upcoming Events */}
          <div className="flex h-full w-full flex-col px-4 py-3 pr-10">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <CalendarDays className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
                <h2 className="whitespace-nowrap text-xs font-bold tracking-wider text-[#F4F4F6]">
                  近期行程
                </h2>
              </div>
              <div className="flex shrink-0 items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    onQuickAddEvent()
                  }}
                  className="inline-flex min-h-[30px] items-center gap-1 whitespace-nowrap rounded-full bg-[#F4F4F6] px-2.5 py-1 text-xs font-bold text-[#09090B] hover:opacity-90"
                >
                  <Plus className="h-3 w-3 shrink-0 stroke-[2.5]" />
                  <span>行程</span>
                </button>
                <button
                  type="button"
                  disabled={loadingEvents}
                  aria-label="重新整理近期行程"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback, 8)
                    void refreshEvents()
                  }}
                  className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#1C1C21] text-[#A1A1AA] hover:bg-[#24242C] hover:text-[#F4F4F6] disabled:opacity-60"
                >
                  <RefreshCw className={`h-3.5 w-3.5 ${loadingEvents ? 'animate-spin' : ''}`} />
                </button>
              </div>
            </div>

            {visibleEvents.length > 0 ? (
              <div className="flex min-h-0 flex-1 flex-col gap-1.5 overflow-hidden">
                {visibleEvents.map((ev, idx) => (
                  <div
                    key={`${ev.title}-${ev.timeLabel ?? ''}-${idx}`}
                    className="flex min-w-0 flex-1 items-center justify-between gap-2.5 rounded-xl bg-[#18181D] px-3 py-1.5"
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
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl bg-[#18181D]/60 px-3 text-center">
                <p className="text-sm font-bold text-[#D4D4D8]">近期沒有行程</p>
                <p className="text-xs text-[#8E9297]">點擊右上角「+ 行程」快速新增</p>
              </div>
            )}
          </div>

          {/* Slide 1: Quick Links */}
          <div className="flex h-full w-full flex-col px-4 py-3 pr-10">
            <div className="mb-2 flex shrink-0 items-center justify-between gap-2">
              <div className="flex min-w-0 items-center gap-1.5">
                <Link2 className="h-3.5 w-3.5 shrink-0 text-[#34C77B]" />
                <h2 className="whitespace-nowrap text-xs font-bold tracking-wider text-[#F4F4F6]">
                  常用網站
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
                編輯
              </button>
            </div>

            {visibleLinks.length > 0 ? (
              <div className="grid min-h-0 flex-1 grid-cols-2 content-start gap-2">
                {visibleLinks.map((link, idx) => (
                  <a
                    key={`${link.url}-${idx}`}
                    href={link.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex min-h-[42px] min-w-0 items-center justify-between gap-1.5 rounded-xl bg-[#18181D] px-3 py-2 transition-colors hover:bg-[#22222B]"
                  >
                    <span className="truncate text-xs font-bold text-[#F4F4F6]">{link.name}</span>
                    <ExternalLink className="h-3.5 w-3.5 shrink-0 text-[#8E9297]" />
                  </a>
                ))}
              </div>
            ) : (
              <div className="flex flex-1 flex-col items-center justify-center gap-1 rounded-2xl bg-[#18181D]/60 px-3 text-center">
                <p className="text-sm font-bold text-[#D4D4D8]">尚未設定常用網站</p>
                <p className="text-xs text-[#8E9297]">點擊右上角「編輯」新增連結</p>
              </div>
            )}
          </div>
        </div>

        <VerticalPagerDots
          activeSlide={slide}
          onSelect={handleSelectSlide}
          labels={['顯示近期行程', '顯示常用網站']}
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
