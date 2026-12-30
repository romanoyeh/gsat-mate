import {
  DEFAULT_GAS_API_URL,
  type AddCalendarEventPayload,
  type CalendarInfo,
  type QueuedCalendarEvent,
  type UpcomingEventItem,
} from '../types/planner'

export const UPCOMING_EVENTS_UPDATED_EVENT = 'gsat-upcoming-events-updated'
export const CALENDAR_QUEUE_UPDATED_EVENT = 'gsat-calendar-queue-updated'

const CACHE_CALS_KEY = 'gsat_cal_cache_cals'
const LEGACY_CACHE_CALS_KEY = 'romano_cache_cals'
const CACHE_EVENTS_KEY = 'gsat_cal_cache_events'
const LEGACY_CACHE_EVENTS_KEY = 'romano_cache_events'
const QUEUE_KEY = 'gsat_cal_offline_queue'
const LEGACY_QUEUE_KEY = 'romano_offline_queue'

type CalendarGasAction = 'getUserCalendars' | 'getUpcomingEvents' | 'addCalendarEvent'

interface GasResponse<T> {
  success?: boolean
  data?: T
  message?: string
}

let isFlushingQueue = false

function readStorage(key: string): string | null {
  try {
    if (typeof localStorage === 'undefined') return null
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function writeStorage(key: string, value: string): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.setItem(key, value)
  } catch {
    // Ignore quota or storage restriction errors
  }
}

function removeStorage(key: string): void {
  try {
    if (typeof localStorage === 'undefined') return
    localStorage.removeItem(key)
  } catch {
    // Ignore storage errors
  }
}

function dispatchWindowEvent(name: string): void {
  try {
    if (typeof window !== 'undefined' && typeof window.dispatchEvent === 'function') {
      window.dispatchEvent(new CustomEvent(name))
    }
  } catch {
    // Ignore non-browser environments
  }
}

function isOnline(): boolean {
  if (typeof navigator === 'undefined') return true
  return navigator.onLine !== false
}

function makeQueueId(): string {
  const rand = Math.random().toString(36).slice(2, 8)
  return `cal_q_${Date.now()}_${rand}`
}

function parseJsonArray(raw: string | null): unknown[] | null {
  if (!raw) return null
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed) ? parsed : null
  } catch {
    return null
  }
}

function normalizeCalendarList(raw: unknown): CalendarInfo[] {
  if (!Array.isArray(raw)) return []
  const result: CalendarInfo[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<CalendarInfo>
    if (typeof rec.id === 'string' && typeof rec.name === 'string') {
      result.push({ id: rec.id, name: rec.name })
    }
  }
  return result
}

function normalizeUpcomingEvents(raw: unknown): UpcomingEventItem[] {
  if (!Array.isArray(raw)) return []
  const result: UpcomingEventItem[] = []
  for (const item of raw) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<UpcomingEventItem>
    if (typeof rec.title !== 'string') continue
    result.push({
      title: rec.title,
      ...(typeof rec.calendarName === 'string' ? { calendarName: rec.calendarName } : {}),
      ...(typeof rec.timeLabel === 'string' ? { timeLabel: rec.timeLabel } : {}),
    })
  }
  return result
}

function normalizeQueuedPayload(raw: unknown): AddCalendarEventPayload | null {
  if (!raw || typeof raw !== 'object') return null
  const p = raw as Partial<AddCalendarEventPayload>
  if (typeof p.title !== 'string' || typeof p.date !== 'string') return null
  return {
    calendarId: typeof p.calendarId === 'string' && p.calendarId ? p.calendarId : 'primary',
    title: p.title,
    date: p.date,
    start: typeof p.start === 'string' ? p.start : '',
    end: typeof p.end === 'string' ? p.end : '',
    location: typeof p.location === 'string' ? p.location : '',
    description: typeof p.description === 'string' ? p.description : '',
  }
}

function readOwnQueue(): QueuedCalendarEvent[] {
  const arr = parseJsonArray(readStorage(QUEUE_KEY))
  if (!arr) return []
  const result: QueuedCalendarEvent[] = []
  for (const item of arr) {
    if (!item || typeof item !== 'object') continue
    const rec = item as Partial<QueuedCalendarEvent>
    if (rec.action !== 'addCalendarEvent') continue
    const payload = normalizeQueuedPayload(rec.payload)
    if (!payload) continue
    result.push({
      id: typeof rec.id === 'string' && rec.id ? rec.id : makeQueueId(),
      action: 'addCalendarEvent',
      payload,
      queuedAt:
        typeof rec.queuedAt === 'number' && Number.isFinite(rec.queuedAt)
          ? Math.floor(rec.queuedAt)
          : Date.now(),
    })
  }
  return result
}

function writeOwnQueue(queue: QueuedCalendarEvent[]): void {
  writeStorage(QUEUE_KEY, JSON.stringify(queue))
}

function absorbLegacyCalendarQueue(): QueuedCalendarEvent[] {
  const queue = readOwnQueue()
  const legacyRaw = readStorage(LEGACY_QUEUE_KEY)
  if (!legacyRaw) return queue

  const legacyArr = parseJsonArray(legacyRaw)
  if (!legacyArr) return queue

  const existingIds = new Set(queue.map((item) => item.id))
  const remainingLegacy: unknown[] = []
  let migratedCount = 0

  for (const entry of legacyArr) {
    if (
      entry &&
      typeof entry === 'object' &&
      (entry as { action?: unknown }).action === 'addCalendarEvent'
    ) {
      const rec = entry as { id?: unknown; payload?: unknown; queuedAt?: unknown }
      const payload = normalizeQueuedPayload(rec.payload)
      if (payload) {
        const id = typeof rec.id === 'string' && rec.id ? rec.id : makeQueueId()
        if (!existingIds.has(id)) {
          existingIds.add(id)
          queue.push({
            id,
            action: 'addCalendarEvent',
            payload,
            queuedAt:
              typeof rec.queuedAt === 'number' && Number.isFinite(rec.queuedAt)
                ? Math.floor(rec.queuedAt)
                : Date.now(),
          })
          migratedCount += 1
        }
      }
    } else {
      // Leave non-calendar entries untouched in legacy storage; never import them.
      remainingLegacy.push(entry)
    }
  }

  if (migratedCount > 0) {
    writeOwnQueue(queue)
    dispatchWindowEvent(CALENDAR_QUEUE_UPDATED_EVENT)
  }

  if (remainingLegacy.length !== legacyArr.length) {
    if (remainingLegacy.length === 0) {
      removeStorage(LEGACY_QUEUE_KEY)
    } else {
      writeStorage(LEGACY_QUEUE_KEY, JSON.stringify(remainingLegacy))
    }
  }

  return queue
}

async function postCalendarGas<T>(
  gasApiUrl: string | undefined,
  action: CalendarGasAction,
  payload: unknown,
): Promise<T> {
  const url = gasApiUrl?.trim() || DEFAULT_GAS_API_URL
  const response = await fetch(url, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify({ action, payload }),
  })
  if (!response.ok) {
    throw new Error(`Calendar service error (${response.status})`)
  }
  const data = (await response.json()) as GasResponse<T>
  if (!data || !data.success) {
    throw new Error(data?.message || 'Calendar request failed')
  }
  return data.data as T
}

export function getCachedCalendars(): CalendarInfo[] {
  const raw = readStorage(CACHE_CALS_KEY) ?? readStorage(LEGACY_CACHE_CALS_KEY)
  return normalizeCalendarList(parseJsonArray(raw))
}

export function setCachedCalendars(cals: CalendarInfo[]): void {
  writeStorage(CACHE_CALS_KEY, JSON.stringify(cals))
}

export function getCachedUpcomingEvents(): UpcomingEventItem[] {
  const raw = readStorage(CACHE_EVENTS_KEY) ?? readStorage(LEGACY_CACHE_EVENTS_KEY)
  return normalizeUpcomingEvents(parseJsonArray(raw))
}

export function setCachedUpcomingEvents(events: UpcomingEventItem[]): void {
  writeStorage(CACHE_EVENTS_KEY, JSON.stringify(events))
}

export function getCalendarOfflineQueue(): QueuedCalendarEvent[] {
  return absorbLegacyCalendarQueue()
}

export function enqueueCalendarEvent(payload: AddCalendarEventPayload): QueuedCalendarEvent {
  const queue = absorbLegacyCalendarQueue()
  const item: QueuedCalendarEvent = {
    id: makeQueueId(),
    action: 'addCalendarEvent',
    payload: { ...payload },
    queuedAt: Date.now(),
  }
  queue.push(item)
  writeOwnQueue(queue)
  dispatchWindowEvent(CALENDAR_QUEUE_UPDATED_EVENT)
  return item
}

export async function fetchUserCalendars(gasApiUrl?: string): Promise<CalendarInfo[]> {
  const data = await postCalendarGas<unknown>(gasApiUrl, 'getUserCalendars', null)
  const calendars = normalizeCalendarList(data)
  setCachedCalendars(calendars)
  return calendars
}

export async function fetchUpcomingEvents(params: {
  calendarIds: string[]
  maxResults?: number
  gasApiUrl?: string
}): Promise<UpcomingEventItem[]> {
  const data = await postCalendarGas<unknown>(params.gasApiUrl, 'getUpcomingEvents', {
    calendarIds: params.calendarIds,
    maxResults: params.maxResults ?? 3,
  })
  const events = normalizeUpcomingEvents(data)
  setCachedUpcomingEvents(events)
  dispatchWindowEvent(UPCOMING_EVENTS_UPDATED_EVENT)
  return events
}

export async function submitCalendarEvent(
  payload: AddCalendarEventPayload,
  gasApiUrl?: string,
): Promise<{ queued: boolean }> {
  if (!isOnline()) {
    enqueueCalendarEvent(payload)
    return { queued: true }
  }

  const url = gasApiUrl?.trim() || DEFAULT_GAS_API_URL
  let response: Response
  try {
    response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify({ action: 'addCalendarEvent', payload }),
    })
  } catch {
    enqueueCalendarEvent(payload)
    return { queued: true }
  }

  if (!response.ok) {
    throw new Error(`Calendar service error (${response.status})`)
  }
  const data = (await response.json()) as GasResponse<unknown>
  if (!data || !data.success) {
    throw new Error(data?.message || 'Failed to add event')
  }
  return { queued: false }
}

export async function flushCalendarOfflineQueue(
  gasApiUrl?: string,
): Promise<{ flushed: number; remaining: number }> {
  const initialQueue = absorbLegacyCalendarQueue()
  if (isFlushingQueue || !isOnline() || initialQueue.length === 0) {
    return { flushed: 0, remaining: initialQueue.length }
  }

  isFlushingQueue = true
  let flushed = 0
  try {
    for (let i = 0; i < initialQueue.length; i += 1) {
      const item = initialQueue[i]
      try {
        await postCalendarGas<unknown>(gasApiUrl, 'addCalendarEvent', item.payload)
        flushed += 1
      } catch {
        break
      }
    }

    if (flushed > 0) {
      const flushedIds = new Set(initialQueue.slice(0, flushed).map((item) => item.id))
      const remaining = readOwnQueue().filter((item) => !flushedIds.has(item.id))
      writeOwnQueue(remaining)
      dispatchWindowEvent(CALENDAR_QUEUE_UPDATED_EVENT)
      return { flushed, remaining: remaining.length }
    }
    return { flushed: 0, remaining: readOwnQueue().length }
  } finally {
    isFlushingQueue = false
  }
}
