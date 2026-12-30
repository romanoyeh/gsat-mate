import type { ExamRecord, SubjectId, WrongQuestionRecord } from '../types/exam'
import { getTodayDateString } from './haptics'

export const ALL_SUBJECT_IDS: readonly SubjectId[] = [
  'chinese',
  'english',
  'mathA',
  'mathB',
  'science',
] as const

export type FreshnessLevel = 'never' | 'overdue' | 'due' | 'recent' | 'today'

export interface SubjectTouchStat {
  subject: SubjectId
  isTarget: boolean
  examCount: number
  inProgressExamId: string | null
  lastTouchDate: string | null
  daysSinceLastTouch: number | null
  uncorrectedWrongCount: number
  freshnessLevel: FreshnessLevel
  shortAgeLabel: string
  detailReason: string
}

export interface DailyRecommendationResult {
  todayStr: string
  targetSubjects: SubjectId[]
  rankedTargets: SubjectTouchStat[]
  allSubjectStats: Record<SubjectId, SubjectTouchStat>
  primary: SubjectTouchStat
  allTargetsTouchedToday: boolean
  touchedTodaySubjects: SubjectId[]
  hasAnyExamHistory: boolean
}

const DATE_PATTERN = /^(\d{4})-(\d{2})-(\d{2})$/
const VALID_SUBJECT_SET = new Set<string>(ALL_SUBJECT_IDS)

export function normalizeTargetSubjects(raw?: SubjectId[]): SubjectId[] {
  if (!Array.isArray(raw) || raw.length === 0) {
    return [...ALL_SUBJECT_IDS]
  }
  const picked = new Set<SubjectId>()
  for (const id of raw) {
    if (VALID_SUBJECT_SET.has(id)) {
      picked.add(id)
    }
  }
  const ordered = ALL_SUBJECT_IDS.filter((id) => picked.has(id))
  return ordered.length > 0 ? ordered : [...ALL_SUBJECT_IDS]
}

export function toggleTargetSubject(
  current: SubjectId[] | undefined,
  target: SubjectId,
): SubjectId[] {
  const normalized = normalizeTargetSubjects(current)
  if (normalized.includes(target)) {
    if (normalized.length <= 1) {
      return normalized
    }
    return normalized.filter((id) => id !== target)
  }
  const nextSet = new Set<SubjectId>([...normalized, target])
  return ALL_SUBJECT_IDS.filter((id) => nextSet.has(id))
}

export function formatEpochToLocalDate(epochMs: number): string {
  const d = new Date(epochMs)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function parseDateToUtcDay(dateStr: string): number | null {
  const match = DATE_PATTERN.exec(dateStr.trim())
  if (!match) return null
  const y = Number.parseInt(match[1], 10)
  const m = Number.parseInt(match[2], 10)
  const d = Number.parseInt(match[3], 10)
  if (m < 1 || m > 12 || d < 1 || d > 31) return null
  return Math.floor(Date.UTC(y, m - 1, d) / 86400000)
}

/**
 * Computes the most recent date an exam was actually practiced.
 * Ignores `updatedAt` on already-graded exams so renaming or re-scoring
 * an old exam does not make it look like the subject was practiced today.
 */
export function getEffectiveExamTouchDate(exam: ExamRecord, todayStr: string): string {
  const hasValidExamDate = typeof exam.examDate === 'string' && DATE_PATTERN.test(exam.examDate)
  if (exam.status === 'graded' && hasValidExamDate) {
    return exam.examDate > todayStr ? todayStr : exam.examDate
  }

  const candidates: string[] = []
  if (hasValidExamDate) {
    candidates.push(exam.examDate)
  }
  if (typeof exam.createdAt === 'number' && exam.createdAt > 0) {
    candidates.push(formatEpochToLocalDate(exam.createdAt))
  }
  if (exam.status === 'graded' && typeof exam.gradedAt === 'number' && exam.gradedAt > 0) {
    candidates.push(formatEpochToLocalDate(exam.gradedAt))
  }
  if (exam.status !== 'graded' && typeof exam.updatedAt === 'number' && exam.updatedAt > 0) {
    candidates.push(formatEpochToLocalDate(exam.updatedAt))
  }
  if (candidates.length === 0) {
    return todayStr
  }
  const latest = candidates.reduce((max, cur) => (cur > max ? cur : max))
  return latest > todayStr ? todayStr : latest
}

function getFreshnessLevel(days: number | null): FreshnessLevel {
  if (days === null) return 'never'
  if (days >= 5) return 'overdue'
  if (days >= 2) return 'due'
  if (days === 1) return 'recent'
  return 'today'
}

function getShortAgeLabel(days: number | null): string {
  if (days === null) return '未寫'
  if (days === 0) return '今天'
  if (days === 1) return '昨天'
  return `${days}天`
}

function getDetailReason(params: {
  hasAnyExamHistory: boolean
  allTargetsTouchedToday: boolean
  daysSinceLastTouch: number | null
  freshnessLevel: FreshnessLevel
}): string {
  const { hasAnyExamHistory, allTargetsTouchedToday, daysSinceLastTouch, freshnessLevel } = params
  if (!hasAnyExamHistory) {
    return '還沒有模考紀錄，隨時可從任一科開始'
  }
  if (freshnessLevel === 'never') {
    return '目前還沒寫過這科，今天來開張吧'
  }
  if (freshnessLevel === 'overdue') {
    return `已經 ${daysSinceLastTouch} 天沒碰這科了，今天回溫一下`
  }
  if (freshnessLevel === 'due') {
    return `上次練習是 ${daysSinceLastTouch} 天前，保持手感`
  }
  if (freshnessLevel === 'recent') {
    return '昨天練過，想換口味可點右上換一科'
  }
  return allTargetsTouchedToday
    ? '今天選考科目都碰過了，狀態很棒！'
    : '今天已經練過這科囉'
}

export function computeSubjectRecommendations(params: {
  exams: ExamRecord[]
  wrongQuestions?: WrongQuestionRecord[]
  targetSubjects?: SubjectId[]
  todayStr?: string
}): DailyRecommendationResult {
  const todayStr =
    params.todayStr && DATE_PATTERN.test(params.todayStr)
      ? params.todayStr
      : getTodayDateString()
  const todayDay = parseDateToUtcDay(todayStr) ?? Math.floor(Date.now() / 86400000)
  const targetSubjects = normalizeTargetSubjects(params.targetSubjects)
  const targetSet = new Set<SubjectId>(targetSubjects)
  const hasAnyExamHistory = params.exams.length > 0

  const wrongCounts = new Map<SubjectId, number>()
  for (const w of params.wrongQuestions ?? []) {
    if (w.removed || w.corrected) continue
    wrongCounts.set(w.subject, (wrongCounts.get(w.subject) ?? 0) + 1)
  }

  const rawStats = {} as Record<
    SubjectId,
    {
      examCount: number
      inProgressExamId: string | null
      inProgressUpdatedAt: number
      lastTouchDate: string | null
      daysSinceLastTouch: number | null
      uncorrectedWrongCount: number
    }
  >

  for (const id of ALL_SUBJECT_IDS) {
    rawStats[id] = {
      examCount: 0,
      inProgressExamId: null,
      inProgressUpdatedAt: -1,
      lastTouchDate: null,
      daysSinceLastTouch: null,
      uncorrectedWrongCount: wrongCounts.get(id) ?? 0,
    }
  }

  for (const exam of params.exams) {
    const entry = rawStats[exam.subject]
    if (!entry) continue
    entry.examCount += 1
    if (exam.status !== 'graded' && (exam.updatedAt || 0) >= entry.inProgressUpdatedAt) {
      entry.inProgressExamId = exam.id
      entry.inProgressUpdatedAt = exam.updatedAt || 0
    }
    const touchDate = getEffectiveExamTouchDate(exam, todayStr)
    if (!entry.lastTouchDate || touchDate > entry.lastTouchDate) {
      entry.lastTouchDate = touchDate
    }
  }

  for (const id of ALL_SUBJECT_IDS) {
    const entry = rawStats[id]
    if (entry.lastTouchDate) {
      const lastDay = parseDateToUtcDay(entry.lastTouchDate)
      entry.daysSinceLastTouch = lastDay !== null ? Math.max(0, todayDay - lastDay) : 0
    }
  }

  const touchedTodaySubjects = targetSubjects.filter(
    (id) => rawStats[id].daysSinceLastTouch === 0,
  )
  const allTargetsTouchedToday =
    targetSubjects.length > 0 && touchedTodaySubjects.length === targetSubjects.length

  const allSubjectStats = {} as Record<SubjectId, SubjectTouchStat>
  for (const id of ALL_SUBJECT_IDS) {
    const entry = rawStats[id]
    const freshnessLevel = getFreshnessLevel(entry.daysSinceLastTouch)
    allSubjectStats[id] = {
      subject: id,
      isTarget: targetSet.has(id),
      examCount: entry.examCount,
      inProgressExamId: entry.inProgressExamId,
      lastTouchDate: entry.lastTouchDate,
      daysSinceLastTouch: entry.daysSinceLastTouch,
      uncorrectedWrongCount: entry.uncorrectedWrongCount,
      freshnessLevel,
      shortAgeLabel: getShortAgeLabel(entry.daysSinceLastTouch),
      detailReason: getDetailReason({
        hasAnyExamHistory,
        allTargetsTouchedToday,
        daysSinceLastTouch: entry.daysSinceLastTouch,
        freshnessLevel,
      }),
    }
  }

  const daySeed = ((todayDay % 5) + 5) % 5
  const rankedTargets = targetSubjects.map((id) => allSubjectStats[id])

  if (!hasAnyExamHistory) {
    const rotate = todayDay % rankedTargets.length
    const rotated = [...rankedTargets.slice(rotate), ...rankedTargets.slice(0, rotate)]
    rankedTargets.splice(0, rankedTargets.length, ...rotated)
  } else {
    rankedTargets.sort((a, b) => {
      const ageA = a.daysSinceLastTouch === null ? Number.POSITIVE_INFINITY : a.daysSinceLastTouch
      const ageB = b.daysSinceLastTouch === null ? Number.POSITIVE_INFINITY : b.daysSinceLastTouch
      if (ageA !== ageB) return ageB - ageA

      if (a.examCount !== b.examCount) return a.examCount - b.examCount
      if (a.uncorrectedWrongCount !== b.uncorrectedWrongCount) {
        return b.uncorrectedWrongCount - a.uncorrectedWrongCount
      }

      const tieA = ((ALL_SUBJECT_IDS.indexOf(a.subject) - daySeed) + 5) % 5
      const tieB = ((ALL_SUBJECT_IDS.indexOf(b.subject) - daySeed) + 5) % 5
      return tieA - tieB
    })
  }

  return {
    todayStr,
    targetSubjects,
    rankedTargets,
    allSubjectStats,
    primary: rankedTargets[0],
    allTargetsTouchedToday,
    touchedTodaySubjects,
    hasAnyExamHistory,
  }
}
