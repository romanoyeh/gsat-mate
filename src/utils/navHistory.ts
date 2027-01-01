import type { AppRoute } from '../pages/HomePage'
import type { SubjectId } from '../types/exam'
import { ALL_SUBJECT_IDS } from './studyRecommendation'

export const NAV_STACK_STORAGE_KEY = 'gsat_nav_stack_v1'
const MAX_NAV_STACK_DEPTH = 24

export function parseHashToRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length === 0) return { page: 'home' }
  const [head, id] = parts
  if (head === 'schedule') {
    return { page: 'schedule', tab: id === 'add' ? 'add' : 'timetable' }
  }
  if (head === 'create') {
    if (id && (ALL_SUBJECT_IDS as readonly string[]).includes(id)) {
      return { page: 'create', initialSubject: id as SubjectId }
    }
    return { page: 'create' }
  }
  if (head === 'records' || head === 'history') return { page: 'history' }
  if (head === 'wrongs') return { page: 'wrongs' }
  if (head === 'stats') return { page: 'stats' }
  if (head === 'settings') return { page: 'settings' }
  if (head === 'take' && id) return { page: 'take', examId: id }
  if (head === 'answer-key' && id) return { page: 'answerKey', examId: id }
  if (head === 'result' && id) return { page: 'result', examId: id }
  return { page: 'home' }
}

export function routeToHash(route: AppRoute): string {
  switch (route.page) {
    case 'home':
      return '#/'
    case 'schedule':
      return route.tab === 'add' ? '#/schedule/add' : '#/schedule'
    case 'create':
      return route.initialSubject ? `#/create/${route.initialSubject}` : '#/create'
    case 'history':
      return '#/history'
    case 'wrongs':
      return '#/wrongs'
    case 'stats':
      return '#/stats'
    case 'settings':
      return '#/settings'
    case 'take':
      return `#/take/${route.examId}`
    case 'answerKey':
      return `#/answer-key/${route.examId}`
    case 'result':
      return `#/result/${route.examId}`
  }
}

export function areRoutesEqual(a: AppRoute, b: AppRoute): boolean {
  return routeToHash(a) === routeToHash(b)
}

function isRecordsTabRoute(route: AppRoute): boolean {
  return route.page === 'history' || route.page === 'stats'
}

function isSameTabFamily(a: AppRoute, b: AppRoute): boolean {
  return (
    (isRecordsTabRoute(a) && isRecordsTabRoute(b)) ||
    (a.page === 'schedule' && b.page === 'schedule') ||
    areRoutesEqual(a, b)
  )
}

function deduplicateAdjacentRoutes(routes: AppRoute[]): AppRoute[] {
  const out: AppRoute[] = []
  for (const r of routes) {
    const last = out[out.length - 1]
    if (!last || !areRoutesEqual(last, r)) {
      out.push(r)
    }
  }
  return out
}

export function createInitialNavStack(initialHash: string, savedJson?: string | null): AppRoute[] {
  const initialRoute = parseHashToRoute(initialHash)
  if (savedJson) {
    try {
      const parsed: unknown = JSON.parse(savedJson)
      if (Array.isArray(parsed) && parsed.length > 0 && parsed.every((item) => typeof item === 'string')) {
        const restored = deduplicateAdjacentRoutes(parsed.map((h) => parseHashToRoute(h)))
        const last = restored[restored.length - 1]
        if (last && areRoutesEqual(last, initialRoute)) {
          if (restored.length > MAX_NAV_STACK_DEPTH) {
            return [restored[0], ...restored.slice(restored.length - (MAX_NAV_STACK_DEPTH - 1))]
          }
          return restored
        }
      }
    } catch {
      // Ignore malformed sessionStorage payload
    }
  }
  return initialRoute.page === 'home' ? [{ page: 'home' }] : [{ page: 'home' }, initialRoute]
}

export function serializeNavStack(stack: AppRoute[]): string {
  return JSON.stringify(stack.map(routeToHash))
}

export function getPreviousRoute(stack: AppRoute[]): AppRoute {
  return stack.length >= 2 ? stack[stack.length - 2] : { page: 'home' }
}

export function popNavStack(stack: AppRoute[]): { stack: AppRoute[]; route: AppRoute } {
  if (stack.length >= 2) {
    const nextStack = stack.slice(0, -1)
    return { stack: nextStack, route: nextStack[nextStack.length - 1] }
  }
  const homeStack: AppRoute[] = [{ page: 'home' }]
  return { stack: homeStack, route: { page: 'home' } }
}

export function pushNavRoute(
  stack: AppRoute[],
  next: AppRoute,
  options?: { replace?: boolean },
): { stack: AppRoute[]; route: AppRoute; usedReplace: boolean } {
  const safeStack: AppRoute[] = stack.length > 0 ? stack : [{ page: 'home' }]
  const cur = safeStack[safeStack.length - 1]

  if (areRoutesEqual(cur, next)) {
    return { stack: safeStack, route: cur, usedReplace: true }
  }

  const shouldReplace =
    Boolean(options?.replace) ||
    (isRecordsTabRoute(cur) && isRecordsTabRoute(next)) ||
    (cur.page === 'schedule' && next.page === 'schedule')

  if (shouldReplace) {
    const base = safeStack.slice(0, -1)
    if (base.length > 0 && areRoutesEqual(base[base.length - 1], next)) {
      return { stack: base, route: base[base.length - 1], usedReplace: true }
    }
    const nextStack = [...base, next]
    return { stack: nextStack, route: next, usedReplace: true }
  }

  if (safeStack.length >= 2 && areRoutesEqual(safeStack[safeStack.length - 2], next)) {
    const nextStack = safeStack.slice(0, -1)
    return { stack: nextStack, route: nextStack[nextStack.length - 1], usedReplace: true }
  }

  let nextStack = [...safeStack, next]
  if (nextStack.length > MAX_NAV_STACK_DEPTH) {
    nextStack = [nextStack[0], ...nextStack.slice(nextStack.length - (MAX_NAV_STACK_DEPTH - 1))]
  }
  return { stack: nextStack, route: next, usedReplace: false }
}

export function settleExamResultOnStack(
  stack: AppRoute[],
  examId: string,
): { stack: AppRoute[]; route: AppRoute; usedReplace: boolean } {
  const nextStack: AppRoute[] = stack.length > 0 ? [...stack] : [{ page: 'home' }]
  while (nextStack.length > 0) {
    const top = nextStack[nextStack.length - 1]
    const belongsToFlow =
      top.page === 'create' ||
      ((top.page === 'take' || top.page === 'answerKey' || top.page === 'result') &&
        top.examId === examId)
    if (belongsToFlow) {
      nextStack.pop()
    } else {
      break
    }
  }
  if (nextStack.length === 0) {
    nextStack.push({ page: 'home' })
  }
  const resultRoute: AppRoute = { page: 'result', examId }
  const top = nextStack[nextStack.length - 1]
  if (!top || !areRoutesEqual(top, resultRoute)) {
    nextStack.push(resultRoute)
  }
  return { stack: nextStack, route: resultRoute, usedReplace: true }
}

export function switchBottomTabOnStack(
  stack: AppRoute[],
  target: AppRoute,
): { stack: AppRoute[]; route: AppRoute; usedReplace: boolean } {
  if (target.page === 'home') {
    const homeStack: AppRoute[] = [{ page: 'home' }]
    return { stack: homeStack, route: { page: 'home' }, usedReplace: true }
  }
  const safeStack: AppRoute[] = stack.length > 0 ? stack : [{ page: 'home' }]
  const cur = safeStack[safeStack.length - 1]
  if (isSameTabFamily(cur, target)) {
    const base = safeStack.slice(0, -1)
    const nextStack = [...base, target]
    return { stack: nextStack, route: target, usedReplace: true }
  }
  const nextStack: AppRoute[] =
    cur.page === 'home' ? [{ page: 'home' }, target] : [{ page: 'home' }, cur, target]
  return { stack: nextStack, route: target, usedReplace: false }
}

export function syncStackOnExternalHashChange(
  stack: AppRoute[],
  nextRoute: AppRoute,
): { stack: AppRoute[]; isBack: boolean } {
  const safeStack: AppRoute[] = stack.length > 0 ? stack : [{ page: 'home' }]
  const top = safeStack[safeStack.length - 1]
  if (areRoutesEqual(top, nextRoute)) {
    return { stack: safeStack, isBack: false }
  }
  for (let i = safeStack.length - 2; i >= 0; i -= 1) {
    if (areRoutesEqual(safeStack[i], nextRoute)) {
      return { stack: safeStack.slice(0, i + 1), isBack: true }
    }
  }
  const pushed = pushNavRoute(safeStack, nextRoute)
  return { stack: pushed.stack, isBack: false }
}

export type HistorySortMode = 'recent' | 'date_desc' | 'book_asc' | 'score_desc' | 'score_asc'

export interface HistoryViewState {
  subjectFilter: 'all' | SubjectId
  bookFilter: string | null
  searchQuery: string
  sortMode: HistorySortMode
}

export interface StatsViewState {
  selectedSubject: 'all' | SubjectId
}

export interface WrongsViewState {
  subjectFilter: 'all' | SubjectId
  showCorrected: boolean
  selectedBookKey: string | null
  selectedExamId: string
  flaggedOnly: boolean
  bookViewMode: 'list' | 'sheet'
}

const DEFAULT_HISTORY_VIEW_STATE: HistoryViewState = {
  subjectFilter: 'all',
  bookFilter: null,
  searchQuery: '',
  sortMode: 'recent',
}

const DEFAULT_STATS_VIEW_STATE: StatsViewState = {
  selectedSubject: 'all',
}

const DEFAULT_WRONGS_VIEW_STATE: WrongsViewState = {
  subjectFilter: 'all',
  showCorrected: false,
  selectedBookKey: null,
  selectedExamId: 'all',
  flaggedOnly: false,
  bookViewMode: 'list',
}

let historyViewState: HistoryViewState = { ...DEFAULT_HISTORY_VIEW_STATE }
let statsViewState: StatsViewState = { ...DEFAULT_STATS_VIEW_STATE }
let wrongsViewState: WrongsViewState = { ...DEFAULT_WRONGS_VIEW_STATE }
const routeScrollTops = new Map<string, number>()

export function getHistoryViewState(): HistoryViewState {
  return { ...historyViewState }
}

export function patchHistoryViewState(patch: Partial<HistoryViewState>): void {
  historyViewState = { ...historyViewState, ...patch }
}

export function getStatsViewState(): StatsViewState {
  return { ...statsViewState }
}

export function patchStatsViewState(patch: Partial<StatsViewState>): void {
  statsViewState = { ...statsViewState, ...patch }
}

export function getWrongsViewState(): WrongsViewState {
  return { ...wrongsViewState }
}

export function patchWrongsViewState(patch: Partial<WrongsViewState>): void {
  wrongsViewState = { ...wrongsViewState, ...patch }
}

export function saveRouteScrollTop(hash: string, top: number): void {
  routeScrollTops.set(hash, Math.max(0, Math.floor(top)))
}

export function getRouteScrollTop(hash: string): number {
  return routeScrollTops.get(hash) ?? 0
}

export function resetNavSessionState(): void {
  historyViewState = { ...DEFAULT_HISTORY_VIEW_STATE }
  statsViewState = { ...DEFAULT_STATS_VIEW_STATE }
  wrongsViewState = { ...DEFAULT_WRONGS_VIEW_STATE }
  routeScrollTops.clear()
}
