import 'fake-indexeddb/auto'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  reconcileSettingsSnapshot,
  serializeSettingsDoc,
  type CloudSettingsDoc,
} from '../cloud/syncMerge'
import {
  clearAllData,
  db,
  DEFAULT_SETTINGS,
  exportAllDataAsJson,
  getPlannerState,
  getSettings,
  importDataFromJson,
  migrateLegacyAllInOneStorage,
  updatePlannerSection,
} from '../db/database'
import type { AppSettings } from '../types/exam'
import {
  DEFAULT_GAS_API_URL,
  DEFAULT_PLANNER_STATE,
  DEFAULT_TIME_SLOTS,
  createEmptyTimetable,
  type AddCalendarEventPayload,
  type PlannerState,
  type SwapRecord,
  type TodoItem,
} from '../types/planner'
import {
  CALENDAR_QUEUE_UPDATED_EVENT,
  UPCOMING_EVENTS_UPDATED_EVENT,
  enqueueCalendarEvent,
  fetchUpcomingEvents,
  fetchUserCalendars,
  flushCalendarOfflineQueue,
  getCachedCalendars,
  getCachedUpcomingEvents,
  getCalendarOfflineQueue,
  submitCalendarEvent,
} from '../utils/calendarApi'
import {
  computeGsatCountdownDays,
  computeNextClassStatus,
  encodeCode39Bars,
  formatLocalDateString,
  getEffectiveSubjectForDate,
  getWeekDates,
  getWeekdayIndex,
  mergePlannerStates,
  normalizePlannerState,
  parseLocalDateString,
  toggleWarningWrap,
  validateCarrierCode,
} from '../utils/plannerUtils'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.has(key) ? (store.get(key) ?? null) : null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, String(value))
    },
  }
}

function makePlanner(overrides?: Partial<PlannerState>): PlannerState {
  return normalizePlannerState({
    ...DEFAULT_PLANNER_STATE,
    timetable: createEmptyTimetable(),
    swaps: [],
    todos: [],
    sectionUpdatedAt: {
      timetable: 0,
      swaps: 0,
      todos: 0,
      presets: 0,
      widgets: 0,
    },
    ...overrides,
  })
}

function makeSampleEventPayload(title = '數學模考'): AddCalendarEventPayload {
  return {
    calendarId: 'cal-study',
    title,
    date: '2027-01-10',
    start: '09:00',
    end: '10:30',
    location: '圖書館',
    description: '複習三角函數',
  }
}

function makeJsonResponse(body: unknown, ok = true, status = 200): Response {
  return {
    ok,
    status,
    json: async () => body,
  } as Response
}

function createWindowEventSpy() {
  const dispatched: string[] = []
  const mockWindow = {
    dispatchEvent: vi.fn((event: Event) => {
      dispatched.push(event.type)
      return true
    }),
  }
  vi.stubGlobal('window', mockWindow)
  return dispatched
}

function parseGasRequestBody(call: unknown[]): { action: string; payload: unknown } {
  const init = call[1] as RequestInit | undefined
  expect(init?.method).toBe('POST')
  expect(init?.headers).toEqual({ 'Content-Type': 'text/plain;charset=utf-8' })
  return JSON.parse(String(init?.body)) as { action: string; payload: unknown }
}

const LEGACY_KEYS = [
  'romano_cache_timetable',
  'romano_cache_swaps',
  'romano_cache_titles',
  'romano_cache_times',
  'romano_cache_subjects',
  'romano_cache_subj_colors',
  'romano_cache_settings',
  'romano_gsat_date',
  'romano_carrier_code',
  'romano_quick_links',
  'romano_visible_cals',
  'cal_selected_calendar',
  'romano_cache_tasks',
] as const

afterEach(() => {
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe('1. Timezone-safe date helpers', () => {
  it('formats local dates with zero padding', () => {
    expect(formatLocalDateString(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05')
    expect(formatLocalDateString(new Date(2026, 11, 31, 0, 0))).toBe('2026-12-31')
  })

  it('parses valid YYYY-MM-DD as local midnight and rejects invalid calendar dates', () => {
    const parsed = parseLocalDateString('2026-03-09')
    expect(parsed).not.toBeNull()
    expect(parsed?.getFullYear()).toBe(2026)
    expect(parsed?.getMonth()).toBe(2)
    expect(parsed?.getDate()).toBe(9)
    expect(parsed?.getHours()).toBe(0)
    expect(parsed?.getMinutes()).toBe(0)
    expect(parsed?.getSeconds()).toBe(0)

    expect(parseLocalDateString('2024-02-29')).not.toBeNull()
    expect(parseLocalDateString('2026-02-31')).toBeNull()
    expect(parseLocalDateString('2025-02-29')).toBeNull()
    expect(parseLocalDateString('2026-13-01')).toBeNull()
    expect(parseLocalDateString('2026-00-10')).toBeNull()
    expect(parseLocalDateString('2026-1-5')).toBeNull()
    expect(parseLocalDateString('2026/01/05')).toBeNull()
    expect(parseLocalDateString('')).toBeNull()
  })

  it('maps weekdays to Mon=0..Fri=4 and Sat/Sun/invalid to -1', () => {
    expect(getWeekdayIndex('2026-12-28')).toBe(0) // Mon
    expect(getWeekdayIndex('2026-12-29')).toBe(1) // Tue
    expect(getWeekdayIndex('2026-12-30')).toBe(2) // Wed
    expect(getWeekdayIndex('2026-12-31')).toBe(3) // Thu
    expect(getWeekdayIndex('2027-01-01')).toBe(4) // Fri
    expect(getWeekdayIndex('2027-01-02')).toBe(-1) // Sat
    expect(getWeekdayIndex('2027-01-03')).toBe(-1) // Sun
    expect(getWeekdayIndex('2026-02-31')).toBe(-1)
    expect(getWeekdayIndex('not-a-date')).toBe(-1)
  })

  it('computes 5 Mon-Fri local dates across year/month boundaries and week offsets', () => {
    const thursdayYearEnd = new Date(2026, 11, 31, 22, 30)
    expect(getWeekDates(-1, thursdayYearEnd)).toEqual([
      '2026-12-21',
      '2026-12-22',
      '2026-12-23',
      '2026-12-24',
      '2026-12-25',
    ])
    expect(getWeekDates(0, thursdayYearEnd)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])
    expect(getWeekDates(1, thursdayYearEnd)).toEqual([
      '2027-01-04',
      '2027-01-05',
      '2027-01-06',
      '2027-01-07',
      '2027-01-08',
    ])

    // Sunday belongs to the week whose Monday was 6 days earlier
    const sundayCrossYear = new Date(2027, 0, 3, 8, 0)
    expect(getWeekDates(0, sundayCrossYear)).toEqual([
      '2026-12-28',
      '2026-12-29',
      '2026-12-30',
      '2026-12-31',
      '2027-01-01',
    ])

    // Month boundary from Jan to Feb
    const jan31Sat = new Date(2026, 0, 31, 14, 0)
    expect(getWeekDates(0, jan31Sat)).toEqual([
      '2026-01-26',
      '2026-01-27',
      '2026-01-28',
      '2026-01-29',
      '2026-01-30',
    ])
    expect(getWeekDates(1, jan31Sat)).toEqual([
      '2026-02-02',
      '2026-02-03',
      '2026-02-04',
      '2026-02-05',
      '2026-02-06',
    ])
  })

  it('resolves base slot, 2-way swap, 3-node circular swap, and weekend empty slot', () => {
    const timetable = createEmptyTimetable()
    timetable[0][0] = '國文' // Mon P1
    timetable[0][1] = '英文' // Tue P1
    timetable[0][2] = '數學' // Wed P1
    timetable[1][0] = '物理' // Mon P2

    const mon = new Date(2026, 11, 28)
    const tue = new Date(2026, 11, 29)
    const wed = new Date(2026, 11, 30)
    const sat = new Date(2027, 0, 2)
    const sun = new Date(2027, 0, 3)

    // Base slot & weekend
    expect(getEffectiveSubjectForDate(mon, 0, timetable, [])).toEqual({
      subject: '國文',
      swapped: false,
    })
    expect(getEffectiveSubjectForDate(sat, 0, timetable, [])).toEqual({
      subject: '',
      swapped: false,
    })
    expect(getEffectiveSubjectForDate(sun, 1, timetable, [])).toEqual({
      subject: '',
      swapped: false,
    })

    // 2-way swap (Mon P1 <-> Mon P2)
    const twoWay: SwapRecord[] = [
      {
        id: 's1',
        fromDate: '2026-12-28',
        fromPeriod: 1,
        toDate: '2026-12-28',
        toPeriod: 2,
        note: '段考調整',
        chainGroup: 'G1',
      },
      {
        id: 's2',
        fromDate: '2026-12-28',
        fromPeriod: 2,
        toDate: '2026-12-28',
        toPeriod: 1,
        note: '段考調整',
        chainGroup: 'G1',
      },
    ]
    expect(getEffectiveSubjectForDate(mon, 0, timetable, twoWay)).toEqual({
      subject: '物理',
      swapped: true,
      swapNote: '段考調整',
    })
    expect(getEffectiveSubjectForDate(mon, 1, timetable, twoWay)).toEqual({
      subject: '國文',
      swapped: true,
      swapNote: '段考調整',
    })

    // 3-node circular swap: Mon P1 -> Tue P1 -> Wed P1 -> Mon P1
    const circular: SwapRecord[] = [
      {
        id: 'c1',
        fromDate: '2026-12-28',
        fromPeriod: 1,
        toDate: '2026-12-29',
        toPeriod: 1,
        note: '三方輪調',
        chainGroup: 'C1',
      },
      {
        id: 'c2',
        fromDate: '2026-12-29',
        fromPeriod: 1,
        toDate: '2026-12-30',
        toPeriod: 1,
        note: '三方輪調',
        chainGroup: 'C1',
      },
      {
        id: 'c3',
        fromDate: '2026-12-30',
        fromPeriod: 1,
        toDate: '2026-12-28',
        toPeriod: 1,
        note: '三方輪調',
        chainGroup: 'C1',
      },
    ]
    expect(getEffectiveSubjectForDate(tue, 0, timetable, circular)).toEqual({
      subject: '國文',
      swapped: true,
      swapNote: '三方輪調',
    })
    expect(getEffectiveSubjectForDate(wed, 0, timetable, circular)).toEqual({
      subject: '英文',
      swapped: true,
      swapNote: '三方輪調',
    })
    expect(getEffectiveSubjectForDate(mon, 0, timetable, circular)).toEqual({
      subject: '數學',
      swapped: true,
      swapNote: '三方輪調',
    })

    // Swap from an invalid/weekend source resolves safely to empty subject
    const badFrom: SwapRecord[] = [
      {
        id: 'bad',
        fromDate: '2027-01-02', // Saturday
        fromPeriod: 1,
        toDate: '2026-12-28',
        toPeriod: 1,
        note: '',
        chainGroup: 'B1',
      },
    ]
    expect(getEffectiveSubjectForDate(mon, 0, timetable, badFrom)).toEqual({
      subject: '',
      swapped: true,
    })
  })
})

describe('2. computeNextClassStatus', () => {
  const subjectColors = { 國文: '#EA4335', 英文: '#3B96F3', 數學: '#F28B30', 物理: '#34C77B' }

  function buildWeeklyTimetable(): string[][] {
    const tt = createEmptyTimetable()
    tt[0][0] = '國文' // Mon P1 08:10-09:00
    tt[1][0] = '英文' // Mon P2 09:10-10:00
    tt[0][1] = '數學' // Tue P1 08:10-09:00
    tt[7][4] = '物理' // Fri P8 16:10-17:00
    return tt
  }

  it('reports ongoing class at exact start and mid-period', () => {
    const timetable = buildWeeklyTimetable()
    const res = computeNextClassStatus({
      now: new Date(2026, 11, 28, 8, 10), // Mon 08:10
      timetable,
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(res.mode).toBe('ongoing')
    expect(res.headerLabel).toBe('NOW IN CLASS')
    expect(res.periodLabel).toBe('P1 · 08:10')
    expect(res.subject).toBe('國文')
    expect(res.accentColor).toBe('#EA4335')
    expect(res.followingText).toBe('P2 英文 (09:10)')

    const lastClass = computeNextClassStatus({
      now: new Date(2026, 11, 28, 9, 30), // Mon 09:30
      timetable,
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(lastClass.mode).toBe('ongoing')
    expect(lastClass.subject).toBe('英文')
    expect(lastClass.followingText).toBe('Last class today')
  })

  it('reports next class before first period and between periods', () => {
    const timetable = buildWeeklyTimetable()
    const beforeFirst = computeNextClassStatus({
      now: new Date(2026, 11, 28, 7, 45), // Mon 07:45
      timetable,
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(beforeFirst.mode).toBe('next')
    expect(beforeFirst.headerLabel).toBe('NEXT CLASS')
    expect(beforeFirst.subject).toBe('國文')
    expect(beforeFirst.followingText).toBe('P2 英文 (09:10)')

    const between = computeNextClassStatus({
      now: new Date(2026, 11, 28, 9, 5), // Mon 09:05
      timetable,
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(between.mode).toBe('next')
    expect(between.headerLabel).toBe('NEXT CLASS')
    expect(between.subject).toBe('英文')
    expect(between.followingText).toBe('Last class today')
  })

  it('reports TOMORROW FIRST after weekday last class', () => {
    const timetable = buildWeeklyTimetable()
    const res = computeNextClassStatus({
      now: new Date(2026, 11, 28, 17, 5), // Mon 17:05
      timetable,
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(res.mode).toBe('upcoming_day')
    expect(res.headerLabel).toBe('TOMORROW FIRST')
    expect(res.subject).toBe('數學')
    expect(res.accentColor).toBe('#F28B30')
  })

  it('reports MON FIRST on Friday after last class, Saturday, and Sunday', () => {
    const timetable = buildWeeklyTimetable()
    for (const dt of [
      new Date(2027, 0, 1, 17, 0), // Fri 17:00
      new Date(2027, 0, 2, 12, 0), // Sat 12:00
      new Date(2027, 0, 3, 21, 0), // Sun 21:00
    ]) {
      const res = computeNextClassStatus({
        now: dt,
        timetable,
        swaps: [],
        timeSlots: DEFAULT_TIME_SLOTS,
        totalPeriods: 8,
        subjectColors,
      })
      expect(res.mode).toBe('upcoming_day')
      expect(res.headerLabel).toBe('MON FIRST')
      expect(res.subject).toBe('國文')
      expect(res.followingText).toBe('Then: P2 英文')
    }
  })

  it('returns free time status for completely empty timetable', () => {
    const res = computeNextClassStatus({
      now: new Date(2026, 11, 28, 10, 0),
      timetable: createEmptyTimetable(),
      swaps: [],
      timeSlots: DEFAULT_TIME_SLOTS,
      totalPeriods: 8,
      subjectColors,
    })
    expect(res.mode).toBe('free')
    expect(res.headerLabel).toBe('TIMETABLE')
    expect(res.periodLabel).toBe('NO CLASSES')
    expect(res.subject).toBe('Free')
    expect(res.followingText).toBe('Tap for timetable')
    expect(res.accentColor).toBe('#34C77B')
  })
})

describe('3. computeGsatCountdownDays', () => {
  it('computes positive days for future dates regardless of local time of day', () => {
    expect(computeGsatCountdownDays('2027-01-22', new Date(2027, 0, 12, 0, 1))).toBe(10)
    expect(computeGsatCountdownDays('2027-01-22', new Date(2027, 0, 21, 23, 59))).toBe(1)
  })

  it('returns 0 for same day, past dates, and invalid dates', () => {
    expect(computeGsatCountdownDays('2027-01-22', new Date(2027, 0, 22, 8, 30))).toBe(0)
    expect(computeGsatCountdownDays('2027-01-22', new Date(2027, 0, 22, 23, 59))).toBe(0)
    expect(computeGsatCountdownDays('2027-01-22', new Date(2027, 0, 25, 9, 0))).toBe(0)
    expect(computeGsatCountdownDays('2026-02-31', new Date(2026, 0, 1))).toBe(0)
    expect(computeGsatCountdownDays('invalid', new Date(2026, 0, 1))).toBe(0)
    expect(computeGsatCountdownDays('', new Date(2026, 0, 1))).toBe(0)
  })
})

describe('4. validateCarrierCode & encodeCode39Bars', () => {
  it('validates and normalizes Taiwanese mobile barcode carrier codes', () => {
    expect(validateCarrierCode('/ABC1234')).toEqual({ valid: true, normalized: '/ABC1234' })
    expect(validateCarrierCode('abc1234')).toEqual({ valid: true, normalized: '/ABC1234' })
    expect(validateCarrierCode('  a.b-c+9  ')).toEqual({ valid: true, normalized: '/A.B-C+9' })

    expect(validateCarrierCode('')).toEqual({ valid: false, normalized: '' })
    expect(validateCarrierCode('   ')).toEqual({ valid: false, normalized: '' })
    expect(validateCarrierCode('/ABC123').valid).toBe(false) // 6 body chars
    expect(validateCarrierCode('/ABC12345').valid).toBe(false) // 8 body chars
    expect(validateCarrierCode('/ABC12@4').valid).toBe(false)
    expect(validateCarrierCode('/ABC 123').valid).toBe(false)
    expect(validateCarrierCode('/ABC*123').valid).toBe(false)
    expect(validateCarrierCode('/ABC$123').valid).toBe(false)
    expect(validateCarrierCode('/ABC%123').valid).toBe(false)
  })

  it('produces deterministic, non-overlapping Code 39 bars with positive totalUnits', () => {
    const encoded = encodeCode39Bars('/ABC1234')
    const encodedAgain = encodeCode39Bars('/ABC1234')
    const encodedLower = encodeCode39Bars('/abc1234')

    expect(encoded).toEqual(encodedAgain)
    expect(encoded).toEqual(encodedLower)
    expect(encoded.totalUnits).toBeGreaterThan(0)
    expect(encoded.bars.length).toBeGreaterThan(0)

    // 10 symbols including * start and * stop, 5 bars per Code 39 symbol = 50 bars
    expect(encoded.bars.length).toBe(50)

    for (let i = 0; i < encoded.bars.length; i += 1) {
      const bar = encoded.bars[i]
      expect(bar.width === 1 || bar.width === 3).toBe(true)
      expect(bar.x).toBeGreaterThanOrEqual(0)
      if (i > 0) {
        const prev = encoded.bars[i - 1]
        expect(bar.x).toBeGreaterThan(prev.x + prev.width)
      }
    }

    const last = encoded.bars[encoded.bars.length - 1]
    expect(last.x + last.width).toBe(encoded.totalUnits)
  })
})

describe('5. toggleWarningWrap', () => {
  it('toggles warning emoji wrapping across all expected edge cases', () => {
    expect(toggleWarningWrap('')).toBe('⚠️⚠️')
    expect(toggleWarningWrap('   ')).toBe('⚠️⚠️')
    expect(toggleWarningWrap('數學考試')).toBe('⚠️數學考試⚠️')
    expect(toggleWarningWrap('⚠️數學考試⚠️')).toBe('數學考試')
    expect(toggleWarningWrap('⚠️數學考試')).toBe('⚠️數學考試⚠️')
    expect(toggleWarningWrap('數學考試⚠️')).toBe('⚠️數學考試⚠️')
    expect(toggleWarningWrap('⚠️⚠️')).toBe('')
    expect(toggleWarningWrap('  ⚠️ 英文作業 ⚠️  ')).toBe('英文作業')
  })
})

describe('6. calendarApi', () => {
  let storage: Storage

  beforeEach(() => {
    storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
    vi.stubGlobal('navigator', { onLine: true })
  })

  it('fetches calendars and upcoming events using only allowed actions and caches them', async () => {
    const dispatched = createWindowEventSpy()
    const fetchMock = vi
      .fn()
      .mockResolvedValueOnce(
        makeJsonResponse({
          success: true,
          data: [
            { id: 'primary', name: '主要日曆' },
            { id: 'study', name: '讀書計畫' },
          ],
        }),
      )
      .mockResolvedValueOnce(
        makeJsonResponse({
          success: true,
          data: [{ title: '數甲模考', calendarName: '讀書計畫', timeLabel: '明天 09:00' }],
        }),
      )
    vi.stubGlobal('fetch', fetchMock)

    const cals = await fetchUserCalendars('https://example.invalid/gas')
    expect(cals).toEqual([
      { id: 'primary', name: '主要日曆' },
      { id: 'study', name: '讀書計畫' },
    ])
    expect(getCachedCalendars()).toEqual(cals)
    expect(parseGasRequestBody(fetchMock.mock.calls[0])).toEqual({
      action: 'getUserCalendars',
      payload: null,
    })

    const events = await fetchUpcomingEvents({
      calendarIds: ['primary', 'study'],
      gasApiUrl: 'https://example.invalid/gas',
    })
    expect(events).toEqual([{ title: '數甲模考', calendarName: '讀書計畫', timeLabel: '明天 09:00' }])
    expect(getCachedUpcomingEvents()).toEqual(events)
    expect(parseGasRequestBody(fetchMock.mock.calls[1])).toEqual({
      action: 'getUpcomingEvents',
      payload: { calendarIds: ['primary', 'study'], maxResults: 3 },
    })
    expect(dispatched).toContain(UPCOMING_EVENTS_UPDATED_EVENT)
  })

  it('falls back to legacy romano_cache_* keys when new cache keys are unset', () => {
    storage.setItem('romano_cache_cals', JSON.stringify([{ id: 'legacy', name: '舊日曆' }]))
    storage.setItem('romano_cache_events', JSON.stringify([{ title: '舊行程' }]))
    expect(getCachedCalendars()).toEqual([{ id: 'legacy', name: '舊日曆' }])
    expect(getCachedUpcomingEvents()).toEqual([{ title: '舊行程' }])

    // New key takes precedence once written
    storage.setItem('gsat_cal_cache_cals', JSON.stringify([{ id: 'new', name: '新日曆' }]))
    expect(getCachedCalendars()).toEqual([{ id: 'new', name: '新日曆' }])
  })

  it('submits online, throws on { success: false }, and enqueues when offline or network fails', async () => {
    const dispatched = createWindowEventSpy()
    const payload = makeSampleEventPayload('英文寫作練習')

    // Online success
    const fetchMock = vi.fn().mockResolvedValueOnce(makeJsonResponse({ success: true }))
    vi.stubGlobal('fetch', fetchMock)
    const okRes = await submitCalendarEvent(payload, DEFAULT_GAS_API_URL)
    expect(okRes).toEqual({ queued: false })
    expect(parseGasRequestBody(fetchMock.mock.calls[0])).toEqual({
      action: 'addCalendarEvent',
      payload,
    })
    expect(getCalendarOfflineQueue()).toHaveLength(0)

    // Server logical failure throws and does NOT enqueue
    fetchMock.mockResolvedValueOnce(makeJsonResponse({ success: false, message: '權限不足' }))
    await expect(submitCalendarEvent(payload, 'https://example.invalid/gas')).rejects.toThrow(
      '權限不足',
    )
    expect(getCalendarOfflineQueue()).toHaveLength(0)

    // Network rejection enqueues
    fetchMock.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    const netRes = await submitCalendarEvent(payload, 'https://example.invalid/gas')
    expect(netRes).toEqual({ queued: true })
    expect(getCalendarOfflineQueue()).toHaveLength(1)
    expect(dispatched).toContain(CALENDAR_QUEUE_UPDATED_EVENT)

    // Offline navigator enqueues without calling fetch
    fetchMock.mockClear()
    vi.stubGlobal('navigator', { onLine: false })
    const offRes = await submitCalendarEvent(
      makeSampleEventPayload('離線新增'),
      'https://example.invalid/gas',
    )
    expect(offRes).toEqual({ queued: true })
    expect(fetchMock).not.toHaveBeenCalled()
    expect(getCalendarOfflineQueue().map((q) => q.payload.title)).toEqual([
      '英文寫作練習',
      '離線新增',
    ])
  })

  it('flushes queue in FIFO order, stops on first failure, and keeps remaining items', async () => {
    const dispatched = createWindowEventSpy()
    enqueueCalendarEvent(makeSampleEventPayload('第1筆'))
    enqueueCalendarEvent(makeSampleEventPayload('第2筆'))
    enqueueCalendarEvent(makeSampleEventPayload('第3筆'))

    // Offline flush does nothing
    const fetchMock = vi.fn()
    vi.stubGlobal('fetch', fetchMock)
    vi.stubGlobal('navigator', { onLine: false })
    expect(await flushCalendarOfflineQueue('https://example.invalid/gas')).toEqual({
      flushed: 0,
      remaining: 3,
    })
    expect(fetchMock).not.toHaveBeenCalled()

    // Online flush: #1 succeeds, #2 fails -> stop and keep #2, #3 in order
    vi.stubGlobal('navigator', { onLine: true })
    fetchMock
      .mockResolvedValueOnce(makeJsonResponse({ success: true }))
      .mockResolvedValueOnce(makeJsonResponse({ success: false, message: '暫時錯誤' }))

    const partial = await flushCalendarOfflineQueue('https://example.invalid/gas')
    expect(partial).toEqual({ flushed: 1, remaining: 2 })
    expect(fetchMock).toHaveBeenCalledTimes(2)
    expect((parseGasRequestBody(fetchMock.mock.calls[0]).payload as AddCalendarEventPayload).title).toBe(
      '第1筆',
    )
    expect((parseGasRequestBody(fetchMock.mock.calls[1]).payload as AddCalendarEventPayload).title).toBe(
      '第2筆',
    )
    expect(getCalendarOfflineQueue().map((q) => q.payload.title)).toEqual(['第2筆', '第3筆'])
    expect(dispatched).toContain(CALENDAR_QUEUE_UPDATED_EVENT)

    // Retry flush: #2 and #3 succeed
    fetchMock
      .mockResolvedValueOnce(makeJsonResponse({ success: true }))
      .mockResolvedValueOnce(makeJsonResponse({ success: true }))
    const done = await flushCalendarOfflineQueue('https://example.invalid/gas')
    expect(done).toEqual({ flushed: 2, remaining: 0 })
    expect(getCalendarOfflineQueue()).toHaveLength(0)
  })

  it('selectively drains ONLY addCalendarEvent from legacy romano_offline_queue', async () => {
    const legacyQueue = [
      { id: 't1', action: 'apiRecordTime', payload: { minutes: 30 } },
      {
        id: 'c1',
        action: 'addCalendarEvent',
        payload: makeSampleEventPayload('舊佇列行程1'),
        queuedAt: 1000,
      },
      { id: 'tt1', action: 'saveTimetableData', payload: { timetable: [] } },
      { id: 'gt1', action: 'getGoogleTasks', payload: null },
      {
        id: 'c2',
        action: 'addCalendarEvent',
        payload: makeSampleEventPayload('舊佇列行程2'),
        queuedAt: 2000,
      },
    ]
    storage.setItem('romano_offline_queue', JSON.stringify(legacyQueue))

    const fetchMock = vi.fn().mockResolvedValue(makeJsonResponse({ success: true }))
    vi.stubGlobal('fetch', fetchMock)

    const result = await flushCalendarOfflineQueue('https://example.invalid/gas')
    expect(result).toEqual({ flushed: 2, remaining: 0 })
    expect(fetchMock).toHaveBeenCalledTimes(2)

    const sentActions = fetchMock.mock.calls.map((call) => parseGasRequestBody(call))
    expect(sentActions.map((s) => s.action)).toEqual(['addCalendarEvent', 'addCalendarEvent'])
    expect(sentActions.map((s) => (s.payload as AddCalendarEventPayload).title)).toEqual([
      '舊佇列行程1',
      '舊佇列行程2',
    ])

    // Non-calendar legacy entries stay untouched in romano_offline_queue and are never sent
    const remainingLegacy = JSON.parse(storage.getItem('romano_offline_queue') ?? '[]') as Array<{
      action: string
    }>
    expect(remainingLegacy.map((e) => e.action)).toEqual([
      'apiRecordTime',
      'saveTimetableData',
      'getGoogleTasks',
    ])
  })
})

describe('7. mergePlannerStates, reconcileSettingsSnapshot & serializeSettingsDoc', () => {
  it('keeps concurrent edits to todos (Device A) and timetable (Device B) across merge and reconcile', () => {
    const ttA = createEmptyTimetable()
    ttA[0][0] = '舊國文'
    const ttB = createEmptyTimetable()
    ttB[0][0] = '新物理'

    const todoA: TodoItem = { id: 'td1', title: '完成數甲', done: false, createdAt: 2000, updatedAt: 2000 }
    const todoB: TodoItem = { id: 'td0', title: '舊待辦', done: true, createdAt: 500, updatedAt: 500 }

    const plannerA = makePlanner({
      timetable: ttA,
      todos: [todoA],
      gsatTargetDate: '2027-01-22',
      upcomingEventsLimit: 5,
      legacyAllInOneImported: true,
      sectionUpdatedAt: { timetable: 1000, swaps: 0, todos: 2000, presets: 0, widgets: 3000 },
    })
    const plannerB = makePlanner({
      timetable: ttB,
      todos: [todoB],
      gsatTargetDate: '2027-01-25',
      upcomingEventsLimit: 2,
      sectionUpdatedAt: { timetable: 1500, swaps: 0, todos: 500, presets: 0, widgets: 1000 },
    })

    const merged = mergePlannerStates(plannerA, plannerB)
    expect(merged.todos).toEqual([todoA])
    expect(merged.timetable[0][0]).toBe('新物理')
    expect(merged.gsatTargetDate).toBe('2027-01-22')
    expect(merged.upcomingEventsLimit).toBe(5)
    expect(merged.legacyAllInOneImported).toBe(true)
    expect(merged.sectionUpdatedAt).toEqual({
      timetable: 1500,
      swaps: 0,
      todos: 2000,
      presets: 0,
      widgets: 3000,
    })

    // Reconcile even when remoteUpdated (1500) <= localUpdated (2000) because remote timetable is newer
    const localSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      planner: plannerA,
      updatedAt: 2000,
    }
    const remoteSettings: AppSettings = {
      ...DEFAULT_SETTINGS,
      themeMode: 'light',
      planner: plannerB,
      updatedAt: 1500,
    }
    const remoteDoc: CloudSettingsDoc = {
      ownerId: 'u1',
      updatedAt: 1500,
      payloadJson: JSON.stringify(remoteSettings),
    }

    const reconciled = reconcileSettingsSnapshot(remoteDoc, localSettings)
    expect(reconciled).not.toBeNull()
    expect(reconciled?.themeMode).toBe('dark') // local top-level wins since localUpdated >= remoteUpdated
    expect(reconciled?.updatedAt).toBe(2000)
    expect(reconciled?.planner?.todos).toEqual([todoA])
    expect(reconciled?.planner?.timetable[0][0]).toBe('新物理')
    expect(reconciled?.planner?.sectionUpdatedAt.timetable).toBe(1500)
    expect(reconciled?.planner?.sectionUpdatedAt.todos).toBe(2000)

    // When remote has no newer section and remoteUpdated <= localUpdated, return null
    const staleDoc: CloudSettingsDoc = {
      ownerId: 'u1',
      updatedAt: 1000,
      payloadJson: JSON.stringify({
        ...DEFAULT_SETTINGS,
        planner: makePlanner({
          sectionUpdatedAt: { timetable: 500, swaps: 0, todos: 500, presets: 0, widgets: 500 },
        }),
        updatedAt: 1000,
      }),
    }
    expect(reconcileSettingsSnapshot(staleDoc, localSettings)).toBeNull()
  })

  it('preserves non-planner legacy AppSettings sync behavior', () => {
    const local: AppSettings = { ...DEFAULT_SETTINGS, themeMode: 'dark', updatedAt: 2000 }
    const olderRemote: CloudSettingsDoc = {
      ownerId: 'u1',
      updatedAt: 1500,
      payloadJson: JSON.stringify({ ...DEFAULT_SETTINGS, themeMode: 'light', updatedAt: 1500 }),
    }
    expect(reconcileSettingsSnapshot(olderRemote, local)).toBeNull()

    const newerRemote: CloudSettingsDoc = {
      ownerId: 'u1',
      updatedAt: 2500,
      payloadJson: JSON.stringify({ ...DEFAULT_SETTINGS, themeMode: 'light', updatedAt: 2500 }),
    }
    const merged = reconcileSettingsSnapshot(newerRemote, local)
    expect(merged?.themeMode).toBe('light')
    expect(merged?.updatedAt).toBe(2500)
    expect(merged?.planner).toBeUndefined()

    const legacySerialized = serializeSettingsDoc('u1', local)
    expect(JSON.parse(legacySerialized.payloadJson)).not.toHaveProperty('planner')
  })

  it('normalizes upcomingEventsLimit with default 3 and clamps to 1..10', () => {
    expect(normalizePlannerState(undefined).upcomingEventsLimit).toBe(3)
    expect(normalizePlannerState({ upcomingEventsLimit: 0 }).upcomingEventsLimit).toBe(1)
    expect(normalizePlannerState({ upcomingEventsLimit: 99 }).upcomingEventsLimit).toBe(10)
    expect(normalizePlannerState({ upcomingEventsLimit: 4.6 }).upcomingEventsLimit).toBe(5)
    expect(normalizePlannerState({ upcomingEventsLimit: Number.NaN }).upcomingEventsLimit).toBe(3)
  })

  it('prunes oldest completed todos first, then oldest swaps, keeping payloadJson <= 50000 chars', () => {
    const activeTodo: TodoItem = {
      id: 'active-1',
      title: '未完成重要事項',
      done: false,
      createdAt: 1,
      updatedAt: 1,
    }
    const completedTodos: TodoItem[] = Array.from({ length: 120 }, (_, i) => ({
      id: `done-${i}`,
      title: `已完成-${i}-${'x'.repeat(250)}`,
      done: true,
      createdAt: 1000 + i,
      updatedAt: 1000 + i,
    }))
    const moderateSwaps: SwapRecord[] = Array.from({ length: 40 }, (_, i) => ({
      id: `msw-${i}`,
      fromDate: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      fromPeriod: 1,
      toDate: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
      toPeriod: 2,
      note: 'y'.repeat(250),
      chainGroup: `MG-${i}`,
    }))

    // Case A: Dropping oldest completed todos alone fits under limit -> swaps remain untouched
    const todosOnlyOversized: AppSettings = {
      ...DEFAULT_SETTINGS,
      updatedAt: 9998,
      planner: makePlanner({
        todos: [activeTodo, ...completedTodos],
        swaps: moderateSwaps,
      }),
    }
    expect(JSON.stringify(todosOnlyOversized).length).toBeGreaterThan(50000)

    const todoDoc = serializeSettingsDoc('u1', todosOnlyOversized)
    expect(todoDoc.payloadJson.length).toBeLessThanOrEqual(49000)
    const todoParsed = JSON.parse(todoDoc.payloadJson) as AppSettings
    expect(todoParsed.planner?.todos.some((t) => t.id === 'active-1')).toBe(true)
    expect(todoParsed.planner?.todos.some((t) => t.id === 'done-0')).toBe(false)
    expect(todoParsed.planner?.todos.some((t) => t.id === 'done-119')).toBe(true)
    expect(todoParsed.planner?.swaps).toHaveLength(moderateSwaps.length)

    // Case B: Swaps alone exceed 50000 chars -> completed todos cleared first, then oldest swaps pruned
    const hugeSwaps: SwapRecord[] = Array.from({ length: 200 }, (_, i) => ({
      id: `sw-${i}`,
      fromDate: `2026-${String(Math.floor(i / 28) + 1).padStart(2, '0')}-${String((i % 28) + 1).padStart(2, '0')}`,
      fromPeriod: 1,
      toDate: `2026-10-${String((i % 28) + 1).padStart(2, '0')}`,
      toPeriod: 2,
      note: 'z'.repeat(250),
      chainGroup: `G-${i}`,
    }))
    const swapsOversized: AppSettings = {
      ...DEFAULT_SETTINGS,
      updatedAt: 9999,
      planner: makePlanner({
        todos: [activeTodo, ...completedTodos.slice(0, 20)],
        swaps: hugeSwaps,
      }),
    }
    expect(JSON.stringify(swapsOversized).length).toBeGreaterThan(50000)

    const doc = serializeSettingsDoc('u1', swapsOversized)
    expect(doc.payloadJson.length).toBeLessThanOrEqual(50000)
    expect(doc.payloadJson.length).toBeLessThanOrEqual(49000)

    const parsed = JSON.parse(doc.payloadJson) as AppSettings
    expect(parsed.planner?.todos.some((t) => t.id === 'active-1')).toBe(true)
    expect(parsed.planner?.todos.filter((t) => t.done)).toHaveLength(0)
    expect(parsed.planner?.swaps.length).toBeLessThan(hugeSwaps.length)
    expect(parsed.planner?.swaps.some((s) => s.id === 'sw-0')).toBe(false)
    expect(parsed.planner?.swaps.some((s) => s.id === 'sw-199')).toBe(true)
  })
})

describe('8. IndexedDB persistence & JSON backup round-trip', () => {
  beforeEach(async () => {
    await db.exams.clear()
    await db.wrongQuestions.clear()
    await db.settings.clear()
    await db.deletedRecords.clear()
  })

  it('persists planner sections with updated sectionUpdatedAt and round-trips through backup JSON', async () => {
    expect(getPlannerState(await getSettings()).totalPeriods).toBe(8)

    await updatePlannerSection('timetable', (curr) => {
      const next = curr.timetable.map((r) => [...r])
      next[0][0] = '化學'
      return { timetable: next, totalPeriods: 9, showSwapPulse: false }
    })
    await updatePlannerSection('swaps', () => ({
      swaps: [
        {
          id: 'sw-1',
          fromDate: '2026-12-28',
          fromPeriod: 1,
          toDate: '2026-12-29',
          toPeriod: 2,
          note: '換課',
          chainGroup: 'GRP_1',
        },
      ],
    }))
    await updatePlannerSection('todos', () => ({
      todos: [{ id: 'td-1', title: '寫歷屆', done: false, createdAt: 10, updatedAt: 20 }],
    }))
    await updatePlannerSection('presets', () => ({
      subjects: ['化學', '物理'],
      subjectColors: { 化學: '#7B61FF' },
      titlePresets: ['化學小考'],
      selectedCalendarId: 'cal-1',
    }))
    const saved = await updatePlannerSection('widgets', () => ({
      gsatTargetDate: '2027-01-23',
      carrierCode: '/XY76543',
      quickLinks: [{ name: '大考中心', url: 'https://www.ceec.edu.tw/' }],
      visibleCalendarIds: ['primary', 'cal-1'],
      legacyAllInOneImported: true,
    }))

    expect(saved.sectionUpdatedAt.timetable).toBeGreaterThan(0)
    expect(saved.sectionUpdatedAt.swaps).toBeGreaterThan(0)
    expect(saved.sectionUpdatedAt.todos).toBeGreaterThan(0)
    expect(saved.sectionUpdatedAt.presets).toBeGreaterThan(0)
    expect(saved.sectionUpdatedAt.widgets).toBeGreaterThan(0)

    const exported = await exportAllDataAsJson()
    await clearAllData()

    const afterClear = getPlannerState(await getSettings())
    expect(afterClear.timetable[0][0]).toBe('')
    expect(afterClear.swaps).toEqual([])
    expect(afterClear.todos).toEqual([])

    await importDataFromJson(exported, 'replace')
    const restored = getPlannerState(await getSettings())
    expect(restored).toEqual(saved)
  })
})

describe('9. migrateLegacyAllInOneStorage', () => {
  let storage: Storage

  beforeEach(async () => {
    storage = createMemoryStorage()
    vi.stubGlobal('localStorage', storage)
    await db.exams.clear()
    await db.wrongQuestions.clear()
    await db.settings.clear()
    await db.deletedRecords.clear()
  })

  it('returns false when no legacy keys exist', async () => {
    const migrated = await migrateLegacyAllInOneStorage()
    expect(migrated).toBe(false)
    expect((await getSettings()).planner?.legacyAllInOneImported).toBeUndefined()
  })

  it('imports all legacy romano_* keys idempotently and never deletes legacy localStorage keys', async () => {
    const legacyTimetable = createEmptyTimetable()
    legacyTimetable[0][0] = '生物'
    legacyTimetable[2][4] = '公民'

    const legacySwaps: SwapRecord[] = [
      {
        id: 'ls1',
        fromDate: '2026-12-28',
        fromPeriod: 1,
        toDate: '2026-12-29',
        toPeriod: 1,
        note: '舊調課',
        chainGroup: 'OLD',
      },
    ]

    storage.setItem('romano_cache_timetable', JSON.stringify(legacyTimetable))
    storage.setItem('romano_cache_swaps', JSON.stringify(legacySwaps))
    storage.setItem('romano_cache_titles', JSON.stringify(['生物筆記', '公民複習']))
    storage.setItem(
      'romano_cache_times',
      JSON.stringify([{ label: '第一節', start: '08:00', end: '08:50' }]),
    )
    storage.setItem('romano_cache_subjects', JSON.stringify(['生物', '公民']))
    storage.setItem('romano_cache_subj_colors', JSON.stringify({ 生物: '#2CC597' }))
    storage.setItem(
      'romano_cache_settings',
      JSON.stringify({ totalPeriods: 7, showSwapPulse: false }),
    )
    storage.setItem('romano_gsat_date', '2027-01-24')
    storage.setItem('romano_carrier_code', '/LM98765')
    storage.setItem(
      'romano_quick_links',
      JSON.stringify([{ name: '校網', url: 'https://school.example/' }]),
    )
    storage.setItem('romano_visible_cals', JSON.stringify(['primary', 'exam']))
    storage.setItem('cal_selected_calendar', 'exam')
    storage.setItem(
      'romano_cache_tasks',
      JSON.stringify([
        { id: 't1', title: '舊任務A', done: false, createdAt: 100, updatedAt: 110 },
        { id: 't2', text: '舊任務B', completed: true, createdAt: 200, updatedAt: 210 },
      ]),
    )

    const snapshotBefore = new Map(LEGACY_KEYS.map((k) => [k, storage.getItem(k)]))

    const firstRun = await migrateLegacyAllInOneStorage()
    expect(firstRun).toBe(true)

    const planner = getPlannerState(await getSettings())
    expect(planner.legacyAllInOneImported).toBe(true)
    expect(planner.timetable[0][0]).toBe('生物')
    expect(planner.timetable[2][4]).toBe('公民')
    expect(planner.totalPeriods).toBe(7)
    expect(planner.showSwapPulse).toBe(false)
    expect(planner.swaps).toEqual(legacySwaps)
    expect(planner.titlePresets).toEqual(['生物筆記', '公民複習'])
    expect(planner.timeSlots).toEqual([{ label: '第一節', start: '08:00', end: '08:50' }])
    expect(planner.subjects).toEqual(['生物', '公民'])
    expect(planner.subjectColors).toEqual({ 生物: '#2CC597' })
    expect(planner.gsatTargetDate).toBe('2027-01-24')
    expect(planner.carrierCode).toBe('/LM98765')
    expect(planner.quickLinks).toEqual([{ name: '校網', url: 'https://school.example/' }])
    expect(planner.visibleCalendarIds).toEqual(['primary', 'exam'])
    expect(planner.selectedCalendarId).toBe('exam')
    expect(planner.todos).toEqual([
      { id: 't1', title: '舊任務A', done: false, createdAt: 100, updatedAt: 110 },
      { id: 't2', title: '舊任務B', done: true, createdAt: 200, updatedAt: 210 },
    ])
    for (const key of ['timetable', 'swaps', 'todos', 'presets', 'widgets'] as const) {
      expect(planner.sectionUpdatedAt[key]).toBeGreaterThan(0)
    }

    // Legacy localStorage keys MUST remain completely intact
    for (const key of LEGACY_KEYS) {
      expect(storage.getItem(key)).toBe(snapshotBefore.get(key))
    }

    // Subsequent edit must NOT be overwritten by a second migration call
    await updatePlannerSection('widgets', () => ({ carrierCode: '/ZZ00001' }))
    const secondRun = await migrateLegacyAllInOneStorage()
    expect(secondRun).toBe(false)
    expect(getPlannerState(await getSettings()).carrierCode).toBe('/ZZ00001')

    // Legacy keys are still untouched after second run
    for (const key of LEGACY_KEYS) {
      expect(storage.getItem(key)).toBe(snapshotBefore.get(key))
    }
  })

  it('ignores malformed legacy JSON safely while importing valid keys', async () => {
    storage.setItem('romano_cache_timetable', '{broken-json')
    storage.setItem('romano_carrier_code', '/GOOD123')

    const migrated = await migrateLegacyAllInOneStorage()
    expect(migrated).toBe(true)

    const planner = getPlannerState(await getSettings())
    expect(planner.legacyAllInOneImported).toBe(true)
    expect(planner.carrierCode).toBe('/GOOD123')
    expect(storage.getItem('romano_cache_timetable')).toBe('{broken-json')
  })
})
