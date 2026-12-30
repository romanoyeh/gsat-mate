import {
  DEFAULT_GAS_API_URL,
  DEFAULT_PLANNER_STATE,
  DEFAULT_QUICK_LINKS,
  DEFAULT_SUBJECT_COLORS,
  DEFAULT_TIMETABLE_SUBJECTS,
  DEFAULT_TIME_SLOTS,
  DEFAULT_TITLE_PRESETS_PLANNER,
  createEmptyTimetable,
  type PlannerSectionKey,
  type PlannerSectionTimestamps,
  type PlannerState,
  type QuickLinkItem,
  type SwapRecord,
  type TimeSlotPreset,
  type TodoItem,
} from '../types/planner'

const PLANNER_SECTIONS: readonly PlannerSectionKey[] = [
  'timetable',
  'swaps',
  'todos',
  'presets',
  'widgets',
]

const WEEKDAY_LABELS = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'] as const

const CODE39_PATTERNS: Record<string, string> = {
  '0': 'nnnwwnwnn',
  '1': 'wnnwnnnnw',
  '2': 'nnwwnnnnw',
  '3': 'wnwwnnnnn',
  '4': 'nnnwwnnnw',
  '5': 'wnnwwnnnn',
  '6': 'nnwwwnnnn',
  '7': 'nnnwnnwnw',
  '8': 'wnnwnnwnn',
  '9': 'nnwwnnwnn',
  A: 'wnnnnwnnw',
  B: 'nnwnnwnnw',
  C: 'wnwnnwnnn',
  D: 'nnnnwwnnw',
  E: 'wnnnwwnnn',
  F: 'nnwnwwnnn',
  G: 'nnnnnwwnw',
  H: 'wnnnnwwnn',
  I: 'nnwnnwwnn',
  J: 'nnnnwwwnn',
  K: 'wnnnnnnww',
  L: 'nnwnnnnww',
  M: 'wnwnnnnwn',
  N: 'nnnnwnnww',
  O: 'wnnnwnnwn',
  P: 'nnwnwnnwn',
  Q: 'nnnnnnwww',
  R: 'wnnnnnwwn',
  S: 'nnwnnnwwn',
  T: 'nnnnwnwwn',
  U: 'wwnnnnnnw',
  V: 'nwwnnnnnw',
  W: 'wwwnnnnnn',
  X: 'nwnnwnnnw',
  Y: 'wwnnwnnnn',
  Z: 'nwwnwnnnn',
  '-': 'nwnnnnwnw',
  '.': 'wwnnnnwnn',
  ' ': 'nwwnnnwnn',
  $: 'nwnwnwnnn',
  '/': 'nwnwnnnwn',
  '+': 'nwnnnwnwn',
  '%': 'nnnwnwnwn',
  '*': 'nwnnwnwnn',
}

function toSafeTimestamp(value: unknown): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    return 0
  }
  return Math.floor(value)
}

function pad2(n: number): string {
  return String(n).padStart(2, '0')
}

function normalizeTimetableMatrix(raw: unknown): string[][] {
  const matrix = createEmptyTimetable()
  if (!Array.isArray(raw)) return matrix
  for (let r = 0; r < 10; r += 1) {
    const row = raw[r]
    if (!Array.isArray(row)) continue
    for (let c = 0; c < 5; c += 1) {
      matrix[r][c] = typeof row[c] === 'string' ? row[c] : ''
    }
  }
  return matrix
}

function normalizeSwaps(raw: unknown): SwapRecord[] {
  if (!Array.isArray(raw)) return []
  const result: SwapRecord[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<SwapRecord>
    if (
      typeof rec.id !== 'string' ||
      typeof rec.fromDate !== 'string' ||
      typeof rec.toDate !== 'string' ||
      typeof rec.fromPeriod !== 'number' ||
      !Number.isFinite(rec.fromPeriod) ||
      typeof rec.toPeriod !== 'number' ||
      !Number.isFinite(rec.toPeriod)
    ) {
      continue
    }
    result.push({
      id: rec.id,
      fromDate: rec.fromDate,
      fromPeriod: Math.max(1, Math.min(10, Math.round(rec.fromPeriod))),
      toDate: rec.toDate,
      toPeriod: Math.max(1, Math.min(10, Math.round(rec.toPeriod))),
      note: typeof rec.note === 'string' ? rec.note : '',
      chainGroup: typeof rec.chainGroup === 'string' ? rec.chainGroup : '',
    })
  }
  return result
}

function normalizeStringArray(raw: unknown, fallback: string[]): string[] {
  if (!Array.isArray(raw)) return [...fallback]
  return raw.filter((item): item is string => typeof item === 'string')
}

function normalizeSubjectColors(raw: unknown): Record<string, string> {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ...DEFAULT_SUBJECT_COLORS }
  }
  const result: Record<string, string> = {}
  for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
    if (typeof v === 'string') {
      result[k] = v
    }
  }
  return result
}

function normalizeTimeSlots(raw: unknown): TimeSlotPreset[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_TIME_SLOTS.map((slot) => ({ ...slot }))
  }
  const result: TimeSlotPreset[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const slot = item as Partial<TimeSlotPreset>
    if (
      typeof slot.label === 'string' &&
      typeof slot.start === 'string' &&
      typeof slot.end === 'string'
    ) {
      result.push({ label: slot.label, start: slot.start, end: slot.end })
    }
  }
  return result
}

function normalizeQuickLinks(raw: unknown): QuickLinkItem[] {
  if (!Array.isArray(raw)) {
    return DEFAULT_QUICK_LINKS.map((link) => ({ ...link }))
  }
  const result: QuickLinkItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const link = item as Partial<QuickLinkItem>
    if (typeof link.name === 'string' && typeof link.url === 'string') {
      result.push({ name: link.name, url: link.url })
    }
  }
  return result
}

function normalizeTodos(raw: unknown): TodoItem[] {
  if (!Array.isArray(raw)) return []
  const result: TodoItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const todo = item as Partial<TodoItem>
    if (typeof todo.id !== 'string' || typeof todo.title !== 'string') continue
    result.push({
      id: todo.id,
      title: todo.title,
      done: Boolean(todo.done),
      createdAt: toSafeTimestamp(todo.createdAt),
      updatedAt: toSafeTimestamp(todo.updatedAt),
    })
  }
  return result
}

function normalizeSectionTimestamps(raw: unknown): PlannerSectionTimestamps {
  const src =
    raw && typeof raw === 'object' && !Array.isArray(raw)
      ? (raw as Partial<Record<PlannerSectionKey, unknown>>)
      : {}
  return {
    timetable: toSafeTimestamp(src.timetable),
    swaps: toSafeTimestamp(src.swaps),
    todos: toSafeTimestamp(src.todos),
    presets: toSafeTimestamp(src.presets),
    widgets: toSafeTimestamp(src.widgets),
  }
}

export function normalizePlannerState(raw?: Partial<PlannerState> | null): PlannerState {
  const src = raw && typeof raw === 'object' ? raw : {}
  const totalPeriodsRaw =
    typeof src.totalPeriods === 'number' && Number.isFinite(src.totalPeriods)
      ? Math.round(src.totalPeriods)
      : DEFAULT_PLANNER_STATE.totalPeriods
  const totalPeriods = Math.max(6, Math.min(10, totalPeriodsRaw))

  const gasApiUrl =
    typeof src.gasApiUrl === 'string' && src.gasApiUrl.trim().length > 0
      ? src.gasApiUrl.trim()
      : DEFAULT_GAS_API_URL

  const gsatTargetDate =
    typeof src.gsatTargetDate === 'string' && parseLocalDateString(src.gsatTargetDate) !== null
      ? src.gsatTargetDate
      : DEFAULT_PLANNER_STATE.gsatTargetDate

  const selectedCalendarId =
    typeof src.selectedCalendarId === 'string' && src.selectedCalendarId.trim().length > 0
      ? src.selectedCalendarId.trim()
      : DEFAULT_PLANNER_STATE.selectedCalendarId

  const upcomingEventsLimitRaw =
    typeof src.upcomingEventsLimit === 'number' && Number.isFinite(src.upcomingEventsLimit)
      ? Math.round(src.upcomingEventsLimit)
      : DEFAULT_PLANNER_STATE.upcomingEventsLimit
  const upcomingEventsLimit = Math.max(1, Math.min(10, upcomingEventsLimitRaw))

  const normalized: PlannerState = {
    timetable: normalizeTimetableMatrix(src.timetable),
    swaps: normalizeSwaps(src.swaps),
    totalPeriods,
    showSwapPulse:
      typeof src.showSwapPulse === 'boolean'
        ? src.showSwapPulse
        : DEFAULT_PLANNER_STATE.showSwapPulse,
    subjects: normalizeStringArray(src.subjects, DEFAULT_TIMETABLE_SUBJECTS),
    subjectColors: normalizeSubjectColors(src.subjectColors),
    timeSlots: normalizeTimeSlots(src.timeSlots),
    titlePresets: normalizeStringArray(src.titlePresets, DEFAULT_TITLE_PRESETS_PLANNER),
    gsatTargetDate,
    carrierCode:
      typeof src.carrierCode === 'string' ? src.carrierCode : DEFAULT_PLANNER_STATE.carrierCode,
    quickLinks: normalizeQuickLinks(src.quickLinks),
    todos: normalizeTodos(src.todos),
    visibleCalendarIds: normalizeStringArray(src.visibleCalendarIds, ['primary']).filter(
      (id) => id.trim().length > 0,
    ),
    selectedCalendarId,
    upcomingEventsLimit,
    gasApiUrl,
    sectionUpdatedAt: normalizeSectionTimestamps(src.sectionUpdatedAt),
  }

  if (src.legacyAllInOneImported) {
    normalized.legacyAllInOneImported = true
  }

  return normalized
}

export function parseTimeToMins(timeStr: string): number {
  const match = /^\s*(\d{1,2}):(\d{2})\s*$/.exec(timeStr)
  if (!match) return -1
  const hours = Number.parseInt(match[1], 10)
  const mins = Number.parseInt(match[2], 10)
  if (hours < 0 || hours > 23 || mins < 0 || mins > 59) return -1
  return hours * 60 + mins
}

export function formatLocalDateString(date: Date): string {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`
}

export function parseLocalDateString(dateStr: string): Date | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateStr)
  if (!match) return null
  const year = Number.parseInt(match[1], 10)
  const month = Number.parseInt(match[2], 10)
  const day = Number.parseInt(match[3], 10)
  const date = new Date(year, month - 1, day)
  if (
    date.getFullYear() !== year ||
    date.getMonth() !== month - 1 ||
    date.getDate() !== day
  ) {
    return null
  }
  return date
}

export function getWeekdayIndex(dateStr: string): number {
  const date = parseLocalDateString(dateStr)
  if (!date) return -1
  const jsDay = date.getDay()
  return jsDay >= 1 && jsDay <= 5 ? jsDay - 1 : -1
}

export function getWeekDates(weekOffset: number, now: Date = new Date()): string[] {
  const base = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const jsDay = base.getDay()
  const diffToMonday = jsDay === 0 ? -6 : 1 - jsDay
  const monday = new Date(
    base.getFullYear(),
    base.getMonth(),
    base.getDate() + diffToMonday + weekOffset * 7,
  )
  const dates: string[] = []
  for (let i = 0; i < 5; i += 1) {
    dates.push(
      formatLocalDateString(
        new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i),
      ),
    )
  }
  return dates
}

export function getEffectiveSubjectForDate(
  dateObj: Date,
  periodIdx: number,
  timetable: string[][],
  swaps: SwapRecord[],
): { subject: string; swapped: boolean; swapNote?: string } {
  const dateStr = formatLocalDateString(dateObj)
  const targetPeriod = periodIdx + 1

  let swapIn: SwapRecord | undefined
  for (let i = swaps.length - 1; i >= 0; i -= 1) {
    const rec = swaps[i]
    if (rec.toDate === dateStr && rec.toPeriod === targetPeriod) {
      swapIn = rec
      break
    }
  }

  if (swapIn) {
    const origIdx = getWeekdayIndex(swapIn.fromDate)
    const subject = origIdx >= 0 ? (timetable[swapIn.fromPeriod - 1]?.[origIdx] ?? '') : ''
    return {
      subject,
      swapped: true,
      ...(swapIn.note ? { swapNote: swapIn.note } : {}),
    }
  }

  const jsDay = dateObj.getDay()
  const dayIdx = jsDay >= 1 && jsDay <= 5 ? jsDay - 1 : -1
  const subject = dayIdx >= 0 ? (timetable[periodIdx]?.[dayIdx] ?? '') : ''
  return { subject, swapped: false }
}

interface ResolvedPeriodEntry {
  periodIdx: number
  label: string
  start: string
  end: string
  startMins: number
  endMins: number
  subject: string
}

function getScheduledClassesForDate(
  dateObj: Date,
  timetable: string[][],
  swaps: SwapRecord[],
  timeSlots: TimeSlotPreset[],
  totalPeriods: number,
): ResolvedPeriodEntry[] {
  const entries: ResolvedPeriodEntry[] = []
  for (let p = 0; p < totalPeriods; p += 1) {
    const slot = timeSlots[p]
    if (!slot) continue
    const startMins = parseTimeToMins(slot.start)
    const endMins = parseTimeToMins(slot.end)
    if (startMins < 0 || endMins < 0 || endMins <= startMins) continue
    const { subject } = getEffectiveSubjectForDate(dateObj, p, timetable, swaps)
    const trimmed = subject.trim()
    if (!trimmed) continue
    entries.push({
      periodIdx: p,
      label: slot.label || `第${p + 1}節`,
      start: slot.start,
      end: slot.end,
      startMins,
      endMins,
      subject: trimmed,
    })
  }
  return entries
}

export function computeNextClassStatus(params: {
  now?: Date
  timetable: string[][]
  swaps: SwapRecord[]
  timeSlots: TimeSlotPreset[]
  totalPeriods: number
  subjectColors: Record<string, string>
}): {
  mode: 'ongoing' | 'next' | 'upcoming_day' | 'free'
  headerLabel: string
  periodLabel: string
  subject: string
  followingText: string
  accentColor: string
} {
  const now = params.now ?? new Date()
  const currentMins = now.getHours() * 60 + now.getMinutes()
  const { timetable, swaps, timeSlots, totalPeriods, subjectColors } = params

  const todayClasses = getScheduledClassesForDate(now, timetable, swaps, timeSlots, totalPeriods)
  for (let i = 0; i < todayClasses.length; i += 1) {
    const entry = todayClasses[i]
    if (entry.startMins <= currentMins && currentMins < entry.endMins) {
      const next = todayClasses[i + 1]
      return {
        mode: 'ongoing',
        headerLabel: 'NOW IN CLASS',
        periodLabel: `P${entry.periodIdx + 1} · ${entry.start}`,
        subject: entry.subject,
        followingText: next
          ? `P${next.periodIdx + 1} ${next.subject} (${next.start})`
          : 'Last class today',
        accentColor: subjectColors[entry.subject] || '#3B96F3',
      }
    }
  }

  for (let i = 0; i < todayClasses.length; i += 1) {
    const entry = todayClasses[i]
    if (entry.startMins > currentMins) {
      const after = todayClasses[i + 1]
      return {
        mode: 'next',
        headerLabel: 'NEXT CLASS',
        periodLabel: `P${entry.periodIdx + 1} · ${entry.start}`,
        subject: entry.subject,
        followingText: after
          ? `P${after.periodIdx + 1} ${after.subject} (${after.start})`
          : 'Last class today',
        accentColor: subjectColors[entry.subject] || '#3B96F3',
      }
    }
  }

  const todayDay = now.getDay()
  for (let offset = 1; offset <= 7; offset += 1) {
    const targetDate = new Date(now.getFullYear(), now.getMonth(), now.getDate() + offset)
    const dayClasses = getScheduledClassesForDate(
      targetDate,
      timetable,
      swaps,
      timeSlots,
      totalPeriods,
    )
    if (dayClasses.length === 0) continue

    const first = dayClasses[0]
    const targetDay = targetDate.getDay()
    let headerLabel: string
    if ((todayDay === 5 || todayDay === 6 || todayDay === 0) && targetDay === 1) {
      headerLabel = 'MON FIRST'
    } else if (offset === 1) {
      headerLabel = 'TOMORROW FIRST'
    } else {
      headerLabel = `${WEEKDAY_LABELS[targetDay]} FIRST`
    }

    return {
      mode: 'upcoming_day',
      headerLabel,
      periodLabel: `P${first.periodIdx + 1} · ${first.start}`,
      subject: first.subject,
      followingText:
        dayClasses.length > 1
          ? `Then: P${dayClasses[1].periodIdx + 1} ${dayClasses[1].subject}`
          : `${dayClasses.length} class${dayClasses.length > 1 ? 'es' : ''}`,
      accentColor: subjectColors[first.subject] || '#3B96F3',
    }
  }

  return {
    mode: 'free',
    headerLabel: 'TIMETABLE',
    periodLabel: 'NO CLASSES',
    subject: 'Free',
    followingText: 'Tap for timetable',
    accentColor: '#34C77B',
  }
}

export function computeGsatCountdownDays(targetDateStr: string, now: Date = new Date()): number {
  const target = parseLocalDateString(targetDateStr)
  if (!target) return 0
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const diffDays = Math.round((target.getTime() - today.getTime()) / 86400000)
  return Math.max(0, diffDays)
}

export function validateCarrierCode(raw: string): { valid: boolean; normalized: string } {
  const trimmed = raw.trim().toUpperCase()
  if (!trimmed) return { valid: false, normalized: '' }
  const normalized = trimmed.startsWith('/') ? trimmed : `/${trimmed}`
  return {
    valid: /^\/[0-9A-Z.\-+]{7}$/.test(normalized),
    normalized,
  }
}

export function encodeCode39Bars(code: string): {
  totalUnits: number
  bars: Array<{ x: number; width: number }>
} {
  const wrapped = `*${code.toUpperCase()}*`
  const chars = Array.from(wrapped).filter((ch) => CODE39_PATTERNS[ch] !== undefined)
  const bars: Array<{ x: number; width: number }> = []
  let x = 0

  for (let c = 0; c < chars.length; c += 1) {
    const pattern = CODE39_PATTERNS[chars[c]]
    for (let i = 0; i < pattern.length; i += 1) {
      const width = pattern[i] === 'w' ? 3 : 1
      if (i % 2 === 0) {
        bars.push({ x, width })
      }
      x += width
    }
    if (c < chars.length - 1) {
      x += 1
    }
  }

  return { totalUnits: x, bars }
}

export function toggleWarningWrap(title: string): string {
  const trimmed = title.trim()
  if (!trimmed) return '⚠️⚠️'
  if (trimmed.startsWith('⚠️') && trimmed.endsWith('⚠️') && trimmed.length >= 4) {
    return trimmed.slice(2, -2).trim()
  }
  const clean = trimmed.replace(/^(?:⚠️|\s)+/, '').replace(/(?:⚠️|\s)+$/, '').trim()
  return `⚠️${clean}⚠️`
}

export function mergePlannerStates(local: PlannerState, remote: PlannerState): PlannerState {
  const l = normalizePlannerState(local)
  const r = normalizePlannerState(remote)

  const useRemoteTimetable = r.sectionUpdatedAt.timetable > l.sectionUpdatedAt.timetable
  const useRemoteSwaps = r.sectionUpdatedAt.swaps > l.sectionUpdatedAt.swaps
  const useRemoteTodos = r.sectionUpdatedAt.todos > l.sectionUpdatedAt.todos
  const useRemotePresets = r.sectionUpdatedAt.presets > l.sectionUpdatedAt.presets
  const useRemoteWidgets = r.sectionUpdatedAt.widgets > l.sectionUpdatedAt.widgets

  const sectionUpdatedAt: PlannerSectionTimestamps = {
    timetable: Math.max(l.sectionUpdatedAt.timetable, r.sectionUpdatedAt.timetable),
    swaps: Math.max(l.sectionUpdatedAt.swaps, r.sectionUpdatedAt.swaps),
    todos: Math.max(l.sectionUpdatedAt.todos, r.sectionUpdatedAt.todos),
    presets: Math.max(l.sectionUpdatedAt.presets, r.sectionUpdatedAt.presets),
    widgets: Math.max(l.sectionUpdatedAt.widgets, r.sectionUpdatedAt.widgets),
  }

  const timetableSrc = useRemoteTimetable ? r : l
  const swapsSrc = useRemoteSwaps ? r : l
  const todosSrc = useRemoteTodos ? r : l
  const presetsSrc = useRemotePresets ? r : l
  const widgetsSrc = useRemoteWidgets ? r : l

  return {
    timetable: timetableSrc.timetable.map((row) => [...row]),
    totalPeriods: timetableSrc.totalPeriods,
    showSwapPulse: timetableSrc.showSwapPulse,
    swaps: swapsSrc.swaps.map((s) => ({ ...s })),
    todos: todosSrc.todos.map((t) => ({ ...t })),
    subjects: [...presetsSrc.subjects],
    subjectColors: { ...presetsSrc.subjectColors },
    timeSlots: presetsSrc.timeSlots.map((slot) => ({ ...slot })),
    titlePresets: [...presetsSrc.titlePresets],
    selectedCalendarId: presetsSrc.selectedCalendarId,
    gsatTargetDate: widgetsSrc.gsatTargetDate,
    carrierCode: widgetsSrc.carrierCode,
    quickLinks: widgetsSrc.quickLinks.map((link) => ({ ...link })),
    visibleCalendarIds: [...widgetsSrc.visibleCalendarIds],
    upcomingEventsLimit: widgetsSrc.upcomingEventsLimit,
    gasApiUrl: widgetsSrc.gasApiUrl,
    legacyAllInOneImported: Boolean(l.legacyAllInOneImported || r.legacyAllInOneImported),
    sectionUpdatedAt,
  }
}

export function getPlannerSectionKeys(): readonly PlannerSectionKey[] {
  return PLANNER_SECTIONS
}

export function prunePlannerForCloudLimit(
  planner: PlannerState,
  maxJsonBytes = 49000,
): PlannerState {
  const next = normalizePlannerState(planner)
  if (JSON.stringify(next).length <= maxJsonBytes) {
    return next
  }

  // Drop oldest completed todos first.
  const doneIndices = next.todos
    .map((todo, idx) => ({ todo, idx }))
    .filter((entry) => entry.todo.done)
    .sort((a, b) => {
      const aTime = a.todo.updatedAt || a.todo.createdAt
      const bTime = b.todo.updatedAt || b.todo.createdAt
      if (aTime !== bTime) return aTime - bTime
      return a.idx - b.idx
    })
    .map((entry) => entry.idx)

  if (doneIndices.length > 0) {
    const removed = new Set<number>()
    const originalTodos = next.todos
    for (const idx of doneIndices) {
      removed.add(idx)
      next.todos = originalTodos.filter((_, i) => !removed.has(i))
      if (JSON.stringify(next).length <= maxJsonBytes) {
        return next
      }
    }
  }

  // Drop oldest swaps next.
  if (next.swaps.length > 0) {
    const swapOrder = next.swaps
      .map((swap, idx) => ({ swap, idx }))
      .sort((a, b) => {
        if (a.swap.fromDate !== b.swap.fromDate) {
          return a.swap.fromDate.localeCompare(b.swap.fromDate)
        }
        return a.idx - b.idx
      })
      .map((entry) => entry.idx)

    const removed = new Set<number>()
    const originalSwaps = next.swaps
    for (const idx of swapOrder) {
      removed.add(idx)
      next.swaps = originalSwaps.filter((_, i) => !removed.has(i))
      if (JSON.stringify(next).length <= maxJsonBytes) {
        return next
      }
    }
  }

  return next
}
