import Dexie, { type EntityTable } from 'dexie'
import {
  createQuestion,
  createUid,
  getOptionLabels,
  getOptionStyleForSubject,
} from '../data/subjects'
import type {
  AnswerValue,
  AppSettings,
  BackupPayload,
  DeletedRecord,
  ExamRecord,
  ManualScoreItem,
  OptionStyle,
  QuestionConfig,
  WrongQuestionRecord,
} from '../types/exam'
import {
  DEFAULT_PLANNER_STATE,
  type PlannerSectionKey,
  type PlannerState,
  type TodoItem,
} from '../types/planner'
import {
  computeExamSummary,
  extractWrongQuestionsFromExam,
  gradeExam,
  inferWorkbookMeta,
  isAnswerFilled,
  parseWorkbookTitle,
} from '../utils/gradingEngine'
import { computeExamElapsedSec, MAX_MANUAL_EXAM_SEC } from '../utils/haptics'
import { normalizePlannerState } from '../utils/plannerUtils'

export { computeExamElapsedSec }

export const DEFAULT_TITLE_PRESETS = [
  '115 學測模擬考',
  '全國模擬考',
  '北區模擬考',
  '歷屆試題',
  '學校模考',
]

export const DEFAULT_SETTINGS: AppSettings = {
  id: 'default',
  themeMode: 'dark',
  fontScale: 'normal',
  defaultMathInputMode: 'keypad',
  mathEquivalentDefault: true,
  multiChoiceScoringDefault: 'all_or_nothing',
  autoAdvanceAnswerKey: true,
  hapticFeedback: true,
  oneHandedLayout: true,
  customTitlePresets: DEFAULT_TITLE_PRESETS,
  targetSubjects: ['chinese', 'english', 'mathA', 'mathB', 'science'],
  updatedAt: 0,
}

let applyingRemoteDepth = 0
let notifyQueued = false
const localChangeListeners = new Set<() => void>()

export function isApplyingRemoteChanges(): boolean {
  return applyingRemoteDepth > 0
}

export async function runApplyingRemoteChanges<T>(fn: () => Promise<T>): Promise<T> {
  applyingRemoteDepth += 1
  try {
    return await fn()
  } finally {
    applyingRemoteDepth = Math.max(0, applyingRemoteDepth - 1)
  }
}

export function onLocalDbChanged(listener: () => void): () => void {
  localChangeListeners.add(listener)
  return () => {
    localChangeListeners.delete(listener)
  }
}

function scheduleLocalChangeNotify(): void {
  if (applyingRemoteDepth > 0 || notifyQueued || localChangeListeners.size === 0) return
  notifyQueued = true
  queueMicrotask(() => {
    notifyQueued = false
    if (applyingRemoteDepth > 0) return
    for (const listener of localChangeListeners) {
      listener()
    }
  })
}

class GsatMateDatabase extends Dexie {
  exams!: EntityTable<ExamRecord, 'id'>
  wrongQuestions!: EntityTable<WrongQuestionRecord, 'id'>
  settings!: EntityTable<AppSettings, 'id'>
  deletedRecords!: EntityTable<DeletedRecord, 'id'>

  constructor() {
    super('gsat_mate_db')
    this.version(1).stores({
      exams: 'id, subject, status, examDate, updatedAt, createdAt',
      wrongQuestions: 'id, examId, subject, examDate, corrected, removed, updatedAt',
      settings: 'id',
    })
    this.version(2).stores({
      exams: 'id, subject, status, examDate, updatedAt, createdAt',
      wrongQuestions: 'id, examId, subject, examDate, corrected, removed, updatedAt',
      settings: 'id',
      deletedRecords: 'id, kind, deletedAt',
    })

    for (const table of [this.exams, this.wrongQuestions, this.settings]) {
      table.hook('creating', () => {
        scheduleLocalChangeNotify()
      })
      table.hook('updating', () => {
        scheduleLocalChangeNotify()
      })
      table.hook('deleting', () => {
        scheduleLocalChangeNotify()
      })
    }
  }
}

export const db = new GsatMateDatabase()

export async function requestPersistentStorage(): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.storage?.persist) {
      const already = await navigator.storage.persisted()
      if (already) return true
      return await navigator.storage.persist()
    }
  } catch {
    // Ignore unsupported environments (e.g. older iOS Safari)
  }
  return false
}

export async function getSettings(): Promise<AppSettings> {
  const existing = await db.settings.get('default')
  if (existing) return { ...DEFAULT_SETTINGS, ...existing, id: 'default' }
  await runApplyingRemoteChanges(() => db.settings.put(DEFAULT_SETTINGS))
  return DEFAULT_SETTINGS
}

export async function updateSettings(patch: Partial<Omit<AppSettings, 'id'>>): Promise<AppSettings> {
  const current = await getSettings()
  const next: AppSettings = { ...current, ...patch, id: 'default', updatedAt: Date.now() }
  await db.settings.put(next)
  return next
}

export function getPlannerState(settings?: AppSettings): PlannerState {
  return normalizePlannerState(settings?.planner)
}

export async function updatePlannerSection(
  section: PlannerSectionKey,
  updater: (current: PlannerState) => Partial<PlannerState>,
): Promise<PlannerState> {
  let nextPlanner: PlannerState = normalizePlannerState(DEFAULT_PLANNER_STATE)
  await db.transaction('rw', db.settings, async () => {
    const existing = await db.settings.get('default')
    const baseSettings: AppSettings = existing
      ? { ...DEFAULT_SETTINGS, ...existing, id: 'default' }
      : { ...DEFAULT_SETTINGS }
    const current = normalizePlannerState(baseSettings.planner)
    const patch = updater(current)
    const now = Date.now()
    nextPlanner = normalizePlannerState({
      ...current,
      ...patch,
      sectionUpdatedAt: {
        ...current.sectionUpdatedAt,
        [section]: now,
      },
    })
    await db.settings.put({
      ...baseSettings,
      planner: nextPlanner,
      id: 'default',
      updatedAt: now,
    })
  })
  return nextPlanner
}

const LEGACY_PLANNER_KEYS = [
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

function safeReadLocalStorage(key: string): string | null {
  try {
    return localStorage.getItem(key)
  } catch {
    return null
  }
}

function safeParseJsonValue(raw: string | null): unknown {
  if (!raw) return undefined
  try {
    return JSON.parse(raw) as unknown
  } catch {
    return undefined
  }
}

function readPlainOrJsonString(raw: string | null): string | undefined {
  if (raw === null) return undefined
  const trimmed = raw.trim()
  if (!trimmed) return undefined
  const parsed = safeParseJsonValue(trimmed)
  return typeof parsed === 'string' ? parsed : trimmed
}

export async function migrateLegacyAllInOneStorage(): Promise<boolean> {
  if (typeof localStorage === 'undefined') return false

  const currentSettings = await getSettings()
  if (currentSettings.planner?.legacyAllInOneImported) return false

  const values = new Map<string, string>()
  for (const key of LEGACY_PLANNER_KEYS) {
    const val = safeReadLocalStorage(key)
    if (val !== null) {
      values.set(key, val)
    }
  }
  if (values.size === 0) return false

  const now = Date.now()
  const base = normalizePlannerState(currentSettings.planner ?? DEFAULT_PLANNER_STATE)
  const draft: Partial<PlannerState> = { ...base }
  const importedSections = new Set<PlannerSectionKey>()

  const timetable = safeParseJsonValue(values.get('romano_cache_timetable') ?? null)
  if (Array.isArray(timetable)) {
    draft.timetable = timetable as string[][]
    importedSections.add('timetable')
  }

  const legacySettings = safeParseJsonValue(values.get('romano_cache_settings') ?? null)
  if (legacySettings && typeof legacySettings === 'object' && !Array.isArray(legacySettings)) {
    const rec = legacySettings as { totalPeriods?: unknown; showSwapPulse?: unknown }
    if (typeof rec.totalPeriods === 'number' && Number.isFinite(rec.totalPeriods)) {
      draft.totalPeriods = rec.totalPeriods
      importedSections.add('timetable')
    }
    if (typeof rec.showSwapPulse === 'boolean') {
      draft.showSwapPulse = rec.showSwapPulse
      importedSections.add('timetable')
    }
  }

  const swaps = safeParseJsonValue(values.get('romano_cache_swaps') ?? null)
  if (Array.isArray(swaps)) {
    draft.swaps = swaps as PlannerState['swaps']
    importedSections.add('swaps')
  }

  const titles = safeParseJsonValue(values.get('romano_cache_titles') ?? null)
  if (Array.isArray(titles)) {
    draft.titlePresets = titles.filter((item): item is string => typeof item === 'string')
    importedSections.add('presets')
  }

  const times = safeParseJsonValue(values.get('romano_cache_times') ?? null)
  if (Array.isArray(times)) {
    draft.timeSlots = times as PlannerState['timeSlots']
    importedSections.add('presets')
  }

  const subjects = safeParseJsonValue(values.get('romano_cache_subjects') ?? null)
  if (Array.isArray(subjects)) {
    draft.subjects = subjects.filter((item): item is string => typeof item === 'string')
    importedSections.add('presets')
  }

  const subjectColors = safeParseJsonValue(values.get('romano_cache_subj_colors') ?? null)
  if (subjectColors && typeof subjectColors === 'object' && !Array.isArray(subjectColors)) {
    draft.subjectColors = subjectColors as Record<string, string>
    importedSections.add('presets')
  }

  const selectedCal = readPlainOrJsonString(values.get('cal_selected_calendar') ?? null)
  if (selectedCal) {
    draft.selectedCalendarId = selectedCal
    importedSections.add('presets')
  }

  const gsatDate = readPlainOrJsonString(values.get('romano_gsat_date') ?? null)
  if (gsatDate) {
    draft.gsatTargetDate = gsatDate
    importedSections.add('widgets')
  }

  const carrierCode = readPlainOrJsonString(values.get('romano_carrier_code') ?? null)
  if (carrierCode !== undefined) {
    draft.carrierCode = carrierCode
    importedSections.add('widgets')
  }

  const quickLinks = safeParseJsonValue(values.get('romano_quick_links') ?? null)
  if (Array.isArray(quickLinks)) {
    draft.quickLinks = quickLinks as PlannerState['quickLinks']
    importedSections.add('widgets')
  }

  const visibleCals = safeParseJsonValue(values.get('romano_visible_cals') ?? null)
  if (Array.isArray(visibleCals)) {
    draft.visibleCalendarIds = visibleCals.filter((id): id is string => typeof id === 'string')
    importedSections.add('widgets')
  }

  const rawTasks = safeParseJsonValue(values.get('romano_cache_tasks') ?? null)
  if (Array.isArray(rawTasks)) {
    const mappedTodos: TodoItem[] = []
    for (const item of rawTasks) {
      if (!item || typeof item !== 'object') continue
      const t = item as {
        id?: unknown
        title?: unknown
        text?: unknown
        done?: unknown
        completed?: unknown
        createdAt?: unknown
        updatedAt?: unknown
      }
      const title =
        typeof t.title === 'string'
          ? t.title
          : typeof t.text === 'string'
            ? t.text
            : ''
      if (!title.trim()) continue
      mappedTodos.push({
        id: typeof t.id === 'string' && t.id ? t.id : createUid('todo'),
        title,
        done: Boolean(t.done ?? t.completed),
        createdAt:
          typeof t.createdAt === 'number' && Number.isFinite(t.createdAt) ? t.createdAt : now,
        updatedAt:
          typeof t.updatedAt === 'number' && Number.isFinite(t.updatedAt) ? t.updatedAt : now,
      })
    }
    draft.todos = mappedTodos
    importedSections.add('todos')
  }

  const nextTimestamps = { ...base.sectionUpdatedAt }
  for (const section of importedSections) {
    nextTimestamps[section] = now
  }

  const next = normalizePlannerState({
    ...draft,
    legacyAllInOneImported: true,
    sectionUpdatedAt: nextTimestamps,
  })

  await updateSettings({ planner: next })
  return true
}

export async function createExam(exam: ExamRecord): Promise<ExamRecord> {
  await db.transaction('rw', db.exams, db.deletedRecords, async () => {
    if (!isApplyingRemoteChanges()) {
      await db.deletedRecords.delete(exam.id)
    }
    await db.exams.put(exam)
  })
  return exam
}

export async function saveExam(exam: ExamRecord): Promise<void> {
  await db.transaction('rw', db.exams, db.deletedRecords, async () => {
    if (!isApplyingRemoteChanges()) {
      await db.deletedRecords.delete(exam.id)
    }
    await db.exams.put({ ...exam, updatedAt: Date.now() })
  })
}

export async function deleteExam(examId: string): Promise<void> {
  await db.transaction('rw', db.exams, db.wrongQuestions, db.deletedRecords, async () => {
    const existingExam = await db.exams.get(examId)
    const existingWrongs = await db.wrongQuestions.where('examId').equals(examId).toArray()
    const now = Date.now()

    if (!isApplyingRemoteChanges()) {
      const tombstones: DeletedRecord[] = []
      if (existingExam) {
        tombstones.push({
          id: existingExam.id,
          kind: 'exam',
          subject: existingExam.subject,
          createdAt: existingExam.createdAt || now,
          deletedAt: now,
        })
      }
      for (const w of existingWrongs) {
        tombstones.push({
          id: w.id,
          kind: 'wrong',
          examId: w.examId,
          subject: w.subject,
          createdAt: w.createdAt || now,
          deletedAt: now,
        })
      }
      if (tombstones.length > 0) {
        await db.deletedRecords.bulkPut(tombstones)
      }
    }

    await db.exams.delete(examId)
    await db.wrongQuestions.where('examId').equals(examId).delete()
  })
}

export async function renameExam(
  examId: string,
  newTitleRaw: string,
): Promise<ExamRecord | undefined> {
  const newTitle = newTitleRaw.trim()
  if (!newTitle) return undefined
  const exam = await db.exams.get(examId)
  if (!exam) return undefined

  const inferred = inferWorkbookMeta(newTitle)
  const updated: ExamRecord = {
    ...exam,
    title: newTitle,
    bookName: inferred.bookName,
    roundNumber: inferred.roundNumber,
    updatedAt: Date.now(),
  }

  await db.transaction('rw', db.exams, db.wrongQuestions, async () => {
    await db.exams.put(updated)
    const wrongs = await db.wrongQuestions.where('examId').equals(examId).toArray()
    if (wrongs.length > 0) {
      await db.wrongQuestions.bulkPut(
        wrongs.map((w) => ({
          ...w,
          examTitle: newTitle,
          bookName: inferred.bookName,
          roundNumber: inferred.roundNumber,
          updatedAt: Date.now(),
        })),
      )
    }
  })

  return updated
}

export async function renameWorkbook(
  subject: ExamRecord['subject'],
  oldBookName: string,
  newBookNameRaw: string,
): Promise<number> {
  const newBookName = newBookNameRaw.trim()
  if (!newBookName || newBookName === oldBookName) return 0

  let count = 0
  await db.transaction('rw', db.exams, db.wrongQuestions, async () => {
    const allExams = await db.exams.where('subject').equals(subject).toArray()
    const matchingExams = allExams.filter((e) => {
      const meta = inferWorkbookMeta(e.title, e.bookName, e.roundNumber)
      return meta.bookName === oldBookName
    })

    const allWrongs = await db.wrongQuestions.where('subject').equals(subject).toArray()
    const matchingWrongs = allWrongs.filter((w) => {
      const meta = inferWorkbookMeta(w.examTitle, w.bookName, w.roundNumber)
      return meta.bookName === oldBookName
    })

    const isSingleUnrounded =
      matchingExams.length <= 1 &&
      matchingExams.every(
        (e) => inferWorkbookMeta(e.title, e.bookName, e.roundNumber).roundNumber === undefined,
      ) &&
      matchingWrongs.every(
        (w) => inferWorkbookMeta(w.examTitle, w.bookName, w.roundNumber).roundNumber === undefined,
      )

    const parsedNew = parseWorkbookTitle(newBookName)
    const now = Date.now()

    if (isSingleUnrounded && parsedNew.roundNumber !== undefined) {
      for (const exam of matchingExams) {
        await db.exams.put({
          ...exam,
          title: newBookName,
          bookName: parsedNew.bookName,
          roundNumber: parsedNew.roundNumber,
          updatedAt: now,
        })
        count += 1
      }
      if (matchingWrongs.length > 0) {
        await db.wrongQuestions.bulkPut(
          matchingWrongs.map((w) => ({
            ...w,
            bookName: parsedNew.bookName,
            roundNumber: parsedNew.roundNumber,
            examTitle: newBookName,
            updatedAt: now,
          })),
        )
      }
      return
    }

    const nextExamTitles = new Map<string, string>()
    for (const exam of matchingExams) {
      const meta = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)
      const nextTitle = exam.title.startsWith(oldBookName)
        ? `${newBookName}${exam.title.slice(oldBookName.length)}`
        : meta.roundNumber !== undefined
          ? `${newBookName} 第 ${meta.roundNumber} 回`
          : newBookName
      nextExamTitles.set(exam.id, nextTitle)
      await db.exams.put({
        ...exam,
        title: nextTitle,
        bookName: newBookName,
        roundNumber: meta.roundNumber,
        updatedAt: now,
      })
      count += 1
    }

    if (matchingWrongs.length > 0) {
      await db.wrongQuestions.bulkPut(
        matchingWrongs.map((w) => {
          const wMeta = inferWorkbookMeta(w.examTitle, w.bookName, w.roundNumber)
          return {
            ...w,
            bookName: newBookName,
            roundNumber: w.roundNumber ?? wMeta.roundNumber,
            examTitle:
              nextExamTitles.get(w.examId) ??
              (w.examTitle.startsWith(oldBookName)
                ? `${newBookName}${w.examTitle.slice(oldBookName.length)}`
                : wMeta.roundNumber !== undefined
                  ? `${newBookName} 第 ${wMeta.roundNumber} 回`
                  : newBookName),
            updatedAt: now,
          }
        }),
      )
    }
  })

  return count
}

export async function updateQuestionUserAnswer(
  examId: string,
  questionId: string,
  answer: AnswerValue | null,
  currentQuestionIndex?: number,
): Promise<ExamRecord | undefined> {
  let isGraded = false
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return

    isGraded = exam.status === 'graded'
    const questions = exam.questions.map((q) => {
      if (q.id !== questionId) return q
      const filled = isAnswerFilled(answer)
      const clearedGradeResult =
        isGraded && q.gradeResult && q.gradeResult.manualOverride !== 'excluded'
          ? {
              ...q.gradeResult,
              manualOverride: undefined,
              manualDeduction: undefined,
            }
          : q.gradeResult
      return {
        ...q,
        userAnswer: filled ? answer : null,
        status: isGraded
          ? 'graded'
          : q.flagged
            ? 'flagged'
            : filled
              ? 'answered'
              : 'unanswered',
        gradeResult: clearedGradeResult,
      } as QuestionConfig
    })

    updated = {
      ...exam,
      questions,
      currentQuestionIndex:
        currentQuestionIndex !== undefined ? currentQuestionIndex : exam.currentQuestionIndex,
      updatedAt: Date.now(),
    }
    await db.exams.put(updated)
  })

  if (!updated) return undefined
  if (isGraded) {
    return gradeAndPersistExam(examId)
  }
  return updated
}

export async function toggleQuestionFlag(
  examId: string,
  questionId: string,
): Promise<ExamRecord | undefined> {
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, db.wrongQuestions, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return

    let nextFlagged = false
    const questions = exam.questions.map((q) => {
      if (q.id !== questionId) return q
      const nextFlag = !q.flagged
      nextFlagged = nextFlag
      const filled = isAnswerFilled(q.userAnswer)
      return {
        ...q,
        flagged: nextFlag,
        status:
          q.status === 'graded'
            ? 'graded'
            : nextFlag
              ? 'flagged'
              : filled
                ? 'answered'
                : 'unanswered',
      } as QuestionConfig
    })

    updated = { ...exam, questions, updatedAt: Date.now() }
    await db.exams.put(updated)

    const wrongId = `${examId}_${questionId}`
    const existingWrong = await db.wrongQuestions.get(wrongId)
    if (existingWrong) {
      await db.wrongQuestions.put({
        ...existingWrong,
        flagged: nextFlagged,
        updatedAt: Date.now(),
      })
    }
  })

  return updated
}

export async function updateQuestionCorrectAnswer(
  examId: string,
  questionId: string,
  correctAnswer: AnswerValue | null,
): Promise<ExamRecord | undefined> {
  let isGraded = false
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return

    isGraded = exam.status === 'graded'
    const questions = exam.questions.map((q) => {
      if (q.id !== questionId) return q
      const filled = isAnswerFilled(correctAnswer)
      const clearedGradeResult =
        q.gradeResult && q.gradeResult.manualOverride !== 'excluded'
          ? {
              ...q.gradeResult,
              manualOverride: undefined,
              manualDeduction: undefined,
            }
          : q.gradeResult
      return {
        ...q,
        correctAnswer: filled ? correctAnswer : null,
        gradeResult: clearedGradeResult,
      }
    })

    updated = {
      ...exam,
      status: isGraded ? 'graded' : 'answer_key_input',
      questions,
      updatedAt: Date.now(),
    }
    await db.exams.put(updated)
  })

  if (!updated) return undefined
  if (isGraded) {
    return gradeAndPersistExam(examId)
  }
  return updated
}

function convertAnswerForType(
  answer: AnswerValue | null,
  nextType: QuestionConfig['type'],
  optionCount: number,
  optionStyle: OptionStyle = 'alpha',
): AnswerValue | null {
  if (!answer) return null
  if (nextType === 'handwritten_skip') return null

  const validOptions = new Set(getOptionLabels(optionCount, optionStyle))

  if (nextType === 'single') {
    if (answer.kind === 'single') {
      return validOptions.has(answer.choice) ? answer : null
    }
    if (answer.kind === 'multi') {
      const firstValid = answer.choices.find((c) => validOptions.has(c))
      return firstValid ? { kind: 'single', choice: firstValid } : null
    }
    return null
  }

  if (nextType === 'multi') {
    if (answer.kind === 'multi') {
      const kept = answer.choices.filter((c) => validOptions.has(c))
      return kept.length > 0 ? { kind: 'multi', choices: kept } : null
    }
    if (answer.kind === 'single') {
      return validOptions.has(answer.choice) ? { kind: 'multi', choices: [answer.choice] } : null
    }
    return null
  }

  if (nextType === 'math_fill') {
    return answer.kind === 'math_fill' ? answer : null
  }

  return null
}

export async function updateExamTimerState(
  examId: string,
  patch: {
    elapsedSec?: number
    timerRunningSince?: number | null
    overtimeUnlocked?: boolean
    currentQuestionIndex?: number
  },
): Promise<void> {
  await db.transaction('rw', db.exams, async () => {
    const existing = await db.exams.get(examId)
    if (!existing) return
    await db.exams.put({
      ...existing,
      ...(patch.elapsedSec !== undefined ? { elapsedSec: patch.elapsedSec } : {}),
      ...(patch.timerRunningSince !== undefined
        ? { timerRunningSince: patch.timerRunningSince }
        : {}),
      ...(patch.overtimeUnlocked !== undefined
        ? { overtimeUnlocked: patch.overtimeUnlocked }
        : {}),
      ...(patch.currentQuestionIndex !== undefined
        ? { currentQuestionIndex: patch.currentQuestionIndex }
        : {}),
      updatedAt: Date.now(),
    })
  })
}

export async function updateExamTimeSpent(
  examId: string,
  input: { untimed: true } | { untimed?: false; elapsedSec: number },
): Promise<ExamRecord | undefined> {
  let updated: ExamRecord | undefined
  await db.transaction('rw', db.exams, async () => {
    const existing = await db.exams.get(examId)
    if (!existing) return
    const now = Date.now()
    if (input.untimed) {
      updated = {
        ...existing,
        timerEnabled: false,
        elapsedSec: 0,
        timerRunningSince: null,
        overtimeUnlocked: false,
        updatedAt: now,
      }
    } else {
      const clampedSec = Math.max(
        0,
        Math.min(MAX_MANUAL_EXAM_SEC, Math.floor(Number.isFinite(input.elapsedSec) ? input.elapsedSec : 0)),
      )
      const hasLimit = existing.timerEnabled && existing.timerDurationSec > 0
      updated = {
        ...existing,
        elapsedSec: clampedSec,
        timerRunningSince: null,
        overtimeUnlocked: hasLimit ? clampedSec > existing.timerDurationSec : false,
        updatedAt: now,
      }
    }
    await db.exams.put(updated)
  })
  return updated
}

export async function updateQuestionConfigInExam(
  examId: string,
  questionId: string,
  patch: Partial<
    Pick<QuestionConfig, 'type' | 'optionCount' | 'points' | 'includeInScore' | 'subFields'>
  >,
): Promise<ExamRecord | undefined> {
  let isGraded = false
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return

    isGraded = exam.status === 'graded'
    const isMath = exam.subject === 'mathA' || exam.subject === 'mathB'
    const optionStyle = getOptionStyleForSubject(exam.subject)
    const defaultPoints = isMath ? 5 : exam.subject === 'english' ? 1 : 2
    const defaultOptionCount = isMath || exam.subject === 'science' ? 5 : 4

    const pruneMathFillAnswer = (
      ans: AnswerValue | null,
      fields: NonNullable<QuestionConfig['subFields']>,
    ): AnswerValue | null => {
      if (!ans || ans.kind !== 'math_fill') return ans
      const nextFields: Record<string, string> = {}
      for (let i = 0; i < fields.length; i += 1) {
        const f = fields[i]
        const val =
          ans.fields[f.id] ?? (i === 0 && ans.fields.main !== undefined ? ans.fields.main : undefined)
        if (val !== undefined && val.trim().length > 0) {
          nextFields[f.id] = val
        }
      }
      return Object.keys(nextFields).length > 0 ? { kind: 'math_fill', fields: nextFields } : null
    }

    const questions = exam.questions.map((q) => {
      if (q.id !== questionId) return q
      const nextType = patch.type ?? q.type
      const isHandwritten = nextType === 'handwritten_skip'
      const isMathFill = nextType === 'math_fill'
      const nextOptionCount =
        isHandwritten || isMathFill
          ? 0
          : (patch.optionCount ?? (q.optionCount >= 2 ? q.optionCount : defaultOptionCount))

      const nextSubFields = isMathFill
        ? patch.subFields && patch.subFields.length > 0
          ? patch.subFields
          : q.subFields && q.subFields.length > 0
            ? q.subFields
            : [{ id: `${q.number}-1`, label: q.number }]
        : q.subFields

      let nextUserAnswer = convertAnswerForType(
        q.userAnswer,
        nextType,
        nextOptionCount,
        optionStyle,
      )
      let nextCorrectAnswer = convertAnswerForType(
        q.correctAnswer,
        nextType,
        nextOptionCount,
        optionStyle,
      )
      if (isMathFill && nextSubFields) {
        nextUserAnswer = pruneMathFillAnswer(nextUserAnswer, nextSubFields)
        nextCorrectAnswer = pruneMathFillAnswer(nextCorrectAnswer, nextSubFields)
      }
      const filled = isAnswerFilled(nextUserAnswer)
      const clearedGradeResult =
        isGraded && q.gradeResult
          ? {
              ...q.gradeResult,
              manualDeduction: undefined,
              manualOverride:
                q.gradeResult.manualOverride === 'excluded' && !isHandwritten
                  ? 'excluded'
                  : undefined,
            }
          : q.gradeResult

      return {
        ...q,
        type: nextType,
        optionCount: nextOptionCount,
        isMulti: nextType === 'multi',
        isNumericFill: isMathFill,
        subFields: nextSubFields,
        points:
          patch.points !== undefined
            ? patch.points
            : isHandwritten
              ? 0
              : q.points > 0
                ? q.points
                : defaultPoints,
        includeInScore:
          patch.includeInScore !== undefined ? patch.includeInScore : !isHandwritten,
        userAnswer: nextUserAnswer,
        correctAnswer: nextCorrectAnswer,
        gradeResult: clearedGradeResult,
        status: isHandwritten
          ? 'unanswered'
          : isGraded
            ? 'graded'
            : q.flagged
              ? 'flagged'
              : filled
                ? 'answered'
                : 'unanswered',
      } as QuestionConfig
    })

    updated = {
      ...exam,
      questions,
      updatedAt: Date.now(),
    }
    await db.exams.put(updated)
  })

  if (!updated) return undefined
  if (isGraded) {
    return gradeAndPersistExam(examId)
  }
  return updated
}

export async function appendQuestionToExam(
  examId: string,
  customNumber?: string,
): Promise<ExamRecord | undefined> {
  let isGraded = false
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return

    isGraded = exam.status === 'graded'
    const numericNumbers = exam.questions
      .map((q) => Number.parseInt(q.number, 10))
      .filter((n) => !Number.isNaN(n))
    const maxNumeric = numericNumbers.length > 0 ? Math.max(...numericNumbers) : 0
    const defaultNext = Math.max(exam.questions.length + 1, maxNumeric + 1)
    const finalNumber = customNumber?.trim() || String(defaultNext)
    const last = exam.questions[exam.questions.length - 1]
    const isMath = exam.subject === 'mathA' || exam.subject === 'mathB'
    const defaultPoints = isMath ? 5 : exam.subject === 'english' ? 1 : 2
    const defaultOptionCount = isMath || exam.subject === 'science' ? 5 : 4

    const newQ = createQuestion({
      number: finalNumber,
      type: last && last.type !== 'handwritten_skip' ? last.type : 'single',
      optionCount: last && last.optionCount >= 2 ? last.optionCount : defaultOptionCount,
      points: last && last.points > 0 ? last.points : defaultPoints,
      section: last?.section || '新增題目',
    })

    const nextQuestions = [...exam.questions, newQ]
    if (customNumber?.trim()) {
      nextQuestions.sort((a, b) =>
        a.number.localeCompare(b.number, undefined, { numeric: true }),
      )
    }

    updated = {
      ...exam,
      questions: nextQuestions,
      updatedAt: Date.now(),
    }
    await db.exams.put(updated)
  })

  if (!updated) return undefined
  if (isGraded) {
    return gradeAndPersistExam(examId)
  }
  return updated
}

export function canDeleteQuestionFromExam(exam: ExamRecord, questionId: string): boolean {
  if (exam.questions.length <= 1) return false
  const target = exam.questions.find((q) => q.id === questionId)
  if (!target) return false
  const isTargetGradable = target.includeInScore && target.type !== 'handwritten_skip'
  if (isTargetGradable) {
    const gradableCount = exam.questions.filter(
      (q) => q.includeInScore && q.type !== 'handwritten_skip',
    ).length
    if (gradableCount <= 1) return false
  }
  return true
}

export async function deleteQuestionFromExam(
  examId: string,
  questionId: string,
): Promise<ExamRecord | undefined> {
  let updated: ExamRecord | undefined

  await db.transaction('rw', db.exams, db.wrongQuestions, db.deletedRecords, async () => {
    const exam = await db.exams.get(examId)
    if (!exam) return
    if (!canDeleteQuestionFromExam(exam, questionId)) {
      updated = exam
      return
    }

    const wrongId = `${examId}_${questionId}`
    const existingWrong = await db.wrongQuestions.get(wrongId)
    if (existingWrong && !isApplyingRemoteChanges()) {
      await db.deletedRecords.put({
        id: existingWrong.id,
        kind: 'wrong',
        examId: existingWrong.examId,
        subject: existingWrong.subject,
        createdAt: existingWrong.createdAt || Date.now(),
        deletedAt: Date.now(),
      })
    }

    const nextQuestions = exam.questions.filter((q) => q.id !== questionId)
    const nextIndex = Math.min(exam.currentQuestionIndex || 0, Math.max(0, nextQuestions.length - 1))
    const nextSummary =
      exam.status === 'graded'
        ? computeExamSummary(nextQuestions, exam.subject, exam.manualScores)
        : exam.summary

    updated = {
      ...exam,
      questions: nextQuestions,
      currentQuestionIndex: nextIndex,
      summary: nextSummary,
      updatedAt: Date.now(),
    }

    await db.exams.put(updated)
    await db.wrongQuestions.delete(wrongId)
  })

  return updated
}

export async function gradeAndPersistExam(examId: string): Promise<ExamRecord | undefined> {
  const exam = await db.exams.get(examId)
  if (!exam) return undefined

  const settledElapsed = computeExamElapsedSec(exam)
  const graded = gradeExam({
    ...exam,
    elapsedSec: settledElapsed,
    timerRunningSince: null,
  })
  await db.transaction('rw', db.exams, db.wrongQuestions, db.deletedRecords, async () => {
    await db.exams.put(graded)
    const existingList = await db.wrongQuestions.where('examId').equals(examId).toArray()
    const existingMap = new Map(existingList.map((w) => [w.id, w]))
    const nextWrongs = extractWrongQuestionsFromExam(graded, existingMap)
    const nextIds = new Set(nextWrongs.map((w) => w.id))
    const now = Date.now()

    // Remove records that became correct after re-grading or manual override
    const removedTombstones: DeletedRecord[] = []
    for (const old of existingList) {
      if (!nextIds.has(old.id)) {
        await db.wrongQuestions.delete(old.id)
        if (!isApplyingRemoteChanges()) {
          removedTombstones.push({
            id: old.id,
            kind: 'wrong',
            examId: old.examId,
            subject: old.subject,
            createdAt: old.createdAt || now,
            deletedAt: now,
          })
        }
      }
    }
    if (removedTombstones.length > 0) {
      await db.deletedRecords.bulkPut(removedTombstones)
    }
    if (nextWrongs.length > 0) {
      if (!isApplyingRemoteChanges()) {
        await db.deletedRecords.bulkDelete(nextWrongs.map((w) => w.id))
      }
      await db.wrongQuestions.bulkPut(nextWrongs)
    }
  })

  return graded
}

export async function setManualGradeOverride(
  examId: string,
  questionId: string,
  override: 'correct' | 'wrong' | 'excluded',
): Promise<ExamRecord | undefined> {
  const exam = await db.exams.get(examId)
  if (!exam) return undefined

  const patched: ExamRecord = {
    ...exam,
    questions: exam.questions.map((q) => {
      if (q.id !== questionId) return q
      return {
        ...q,
        gradeResult: {
          verdict: override,
          earnedPoints: override === 'correct' ? q.points : 0,
          maxPoints: override === 'excluded' ? 0 : q.points,
          manualOverride: override,
          manualDeduction: undefined,
          note:
            override === 'excluded'
              ? '人工標記：不計分（超綱／略過）'
              : override === 'correct'
                ? '人工確認：判定正確'
                : '人工確認：判定錯誤',
          fieldResults: q.gradeResult?.fieldResults,
        },
      }
    }),
  }

  await db.exams.put(patched)
  return gradeAndPersistExam(examId)
}

export async function updateQuestionScoring(
  examId: string,
  questionId: string,
  patch: {
    points?: number
    manualDeduction?: number | null // null = reset to automatic grading
  },
): Promise<ExamRecord | undefined> {
  const exam = await db.exams.get(examId)
  if (!exam) return undefined

  const patched: ExamRecord = {
    ...exam,
    questions: exam.questions.map((q) => {
      if (q.id !== questionId) return q
      const nextPoints =
        patch.points !== undefined && Number.isFinite(patch.points)
          ? Math.max(0.5, Math.min(100, Math.round(patch.points * 100) / 100))
          : q.points

      if (patch.manualDeduction === null) {
        return {
          ...q,
          points: nextPoints,
          gradeResult: q.gradeResult
            ? {
                ...q.gradeResult,
                manualOverride:
                  q.gradeResult.manualOverride === 'excluded' ? 'excluded' : undefined,
                manualDeduction: undefined,
              }
            : undefined,
        }
      }

      if (patch.manualDeduction !== undefined && Number.isFinite(patch.manualDeduction)) {
        const clampedDeduction = Math.max(
          0,
          Math.min(nextPoints, Math.round(patch.manualDeduction * 100) / 100),
        )
        const earned = Math.round((nextPoints - clampedDeduction) * 100) / 100
        const verdict =
          clampedDeduction === 0 ? 'correct' : earned > 0 ? 'partial' : 'wrong'
        return {
          ...q,
          points: nextPoints,
          gradeResult: {
            verdict,
            earnedPoints: earned,
            maxPoints: nextPoints,
            manualDeduction: clampedDeduction,
            fieldResults: q.gradeResult?.fieldResults,
          },
        }
      }

      // Only points changed
      return {
        ...q,
        points: nextPoints,
      }
    }),
  }

  await db.exams.put(patched)
  return gradeAndPersistExam(examId)
}

export async function updateExamManualScores(
  examId: string,
  manualScores: ManualScoreItem[],
): Promise<ExamRecord | undefined> {
  const exam = await db.exams.get(examId)
  if (!exam) return undefined

  const summary =
    exam.status === 'graded'
      ? computeExamSummary(exam.questions, exam.subject, manualScores)
      : exam.summary

  const updated: ExamRecord = {
    ...exam,
    manualScores,
    summary,
    updatedAt: Date.now(),
  }
  await db.exams.put(updated)
  return updated
}

/**
 * Automatically upgrades existing/legacy exams in IndexedDB to the latest grading & workbook rules:
 * - Infers and backfills bookName & roundNumber (e.g. "刷霸 8" -> bookName "刷霸", round 8)
 * - Re-grades already-graded exams so questions with no standard answer key are excluded,
 *   ghost wrong questions are removed, Science exams get proportional 128-point scaledScore,
 *   and all existing user answers, manual overrides, and corrected flags are preserved.
 */
export async function syncAndRegradeExistingExams(forceAll = false): Promise<number> {
  const exams = await db.exams.toArray()
  let updatedCount = 0

  for (const exam of exams) {
    const inferred = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)
    const needsBookMeta =
      exam.bookName !== inferred.bookName ||
      (inferred.roundNumber !== undefined && exam.roundNumber !== inferred.roundNumber)

    const baseExam: ExamRecord = needsBookMeta
      ? { ...exam, bookName: inferred.bookName, roundNumber: inferred.roundNumber }
      : exam

    if (baseExam.status === 'graded') {
      const hasLegacyBlankKey = baseExam.questions.some(
        (q) =>
          q.includeInScore &&
          q.type !== 'handwritten_skip' &&
          !q.gradeResult?.manualOverride &&
          !isAnswerFilled(q.correctAnswer) &&
          q.gradeResult?.verdict !== 'excluded',
      )
      const needsScienceScale =
        baseExam.subject === 'science' &&
        (baseExam.summary?.maxPoints ?? 0) > 0 &&
        (baseExam.summary?.scaledMaxPoints !== 128 || baseExam.summary?.scaledScore === undefined)

      const existingWrongs = await db.wrongQuestions.where('examId').equals(baseExam.id).toArray()
      const wrongsNeedBookMeta = existingWrongs.some(
        (w) => w.bookName !== inferred.bookName || w.roundNumber !== inferred.roundNumber,
      )
      const flaggedQIds = new Set(baseExam.questions.filter((q) => q.flagged).map((q) => q.id))
      const wrongsNeedFlagSync = existingWrongs.some(
        (w) => Boolean(w.flagged) !== flaggedQIds.has(w.questionId),
      )

      if (
        forceAll ||
        needsBookMeta ||
        hasLegacyBlankKey ||
        needsScienceScale ||
        wrongsNeedBookMeta ||
        wrongsNeedFlagSync
      ) {
        const regraded = gradeExam(baseExam)
        // Preserve original updatedAt so home/history sort order stays unchanged
        const finalExam: ExamRecord = {
          ...regraded,
          updatedAt: exam.updatedAt,
          gradedAt: exam.gradedAt ?? regraded.gradedAt,
        }

        await db.transaction('rw', db.exams, db.wrongQuestions, db.deletedRecords, async () => {
          await db.exams.put(finalExam)
          const existingMap = new Map(existingWrongs.map((w) => [w.id, w]))
          const nextWrongs = extractWrongQuestionsFromExam(finalExam, existingMap)
          const nextIds = new Set(nextWrongs.map((w) => w.id))
          const now = Date.now()
          const removedTombstones: DeletedRecord[] = []
          for (const old of existingWrongs) {
            if (!nextIds.has(old.id)) {
              await db.wrongQuestions.delete(old.id)
              if (!isApplyingRemoteChanges()) {
                removedTombstones.push({
                  id: old.id,
                  kind: 'wrong',
                  examId: old.examId,
                  subject: old.subject,
                  createdAt: old.createdAt || now,
                  deletedAt: now,
                })
              }
            }
          }
          if (removedTombstones.length > 0) {
            await db.deletedRecords.bulkPut(removedTombstones)
          }
          if (nextWrongs.length > 0) {
            if (!isApplyingRemoteChanges()) {
              await db.deletedRecords.bulkDelete(nextWrongs.map((w) => w.id))
            }
            await db.wrongQuestions.bulkPut(nextWrongs)
          }
        })
        updatedCount += 1
      }
    } else if (needsBookMeta) {
      await db.exams.put(baseExam)
      updatedCount += 1
    }
  }

  return updatedCount
}

export async function updateWrongQuestion(
  id: string,
  patch: Partial<WrongQuestionRecord>,
): Promise<void> {
  const existing = await db.wrongQuestions.get(id)
  if (!existing) return
  await db.wrongQuestions.put({
    ...existing,
    ...patch,
    updatedAt: Date.now(),
  })
}

export async function exportAllDataAsJson(): Promise<string> {
  const [exams, wrongQuestions, settings] = await Promise.all([
    db.exams.toArray(),
    db.wrongQuestions.toArray(),
    getSettings(),
  ])

  const payload: BackupPayload = {
    version: 1,
    app: 'gsat-mate',
    exportedAt: new Date().toISOString(),
    exams,
    wrongQuestions,
    settings,
  }
  return JSON.stringify(payload, null, 2)
}

export async function importDataFromJson(
  jsonText: string,
  mode: 'merge' | 'replace' = 'merge',
): Promise<{ examsImported: number; wrongsImported: number }> {
  let parsed: unknown
  try {
    parsed = JSON.parse(jsonText)
  } catch {
    throw new Error('JSON 格式錯誤，無法解析備份檔案。')
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as BackupPayload).app !== 'gsat-mate' ||
    !Array.isArray((parsed as BackupPayload).exams)
  ) {
    throw new Error('這不是有效的 GSAT Mate 備份檔案。')
  }

  const payload = parsed as BackupPayload
  const exams = payload.exams
  const wrongs = Array.isArray(payload.wrongQuestions) ? payload.wrongQuestions : []
  const now = Date.now()
  const settings = payload.settings
    ? {
        ...DEFAULT_SETTINGS,
        ...payload.settings,
        id: 'default' as const,
        updatedAt:
          payload.settings.updatedAt && payload.settings.updatedAt > 0
            ? payload.settings.updatedAt
            : now,
      }
    : null

  await db.transaction(
    'rw',
    db.exams,
    db.wrongQuestions,
    db.settings,
    db.deletedRecords,
    async () => {
      const importedExamIds = new Set(exams.map((e) => e.id))
      const importedWrongIds = new Set(wrongs.map((w) => w.id))

      if (mode === 'replace') {
        if (!isApplyingRemoteChanges()) {
          const [prevExams, prevWrongs] = await Promise.all([
            db.exams.toArray(),
            db.wrongQuestions.toArray(),
          ])
          const tombstones: DeletedRecord[] = []
          for (const e of prevExams) {
            if (!importedExamIds.has(e.id)) {
              tombstones.push({
                id: e.id,
                kind: 'exam',
                subject: e.subject,
                createdAt: e.createdAt || now,
                deletedAt: now,
              })
            }
          }
          for (const w of prevWrongs) {
            if (!importedWrongIds.has(w.id)) {
              tombstones.push({
                id: w.id,
                kind: 'wrong',
                examId: w.examId,
                subject: w.subject,
                createdAt: w.createdAt || now,
                deletedAt: now,
              })
            }
          }
          if (tombstones.length > 0) {
            await db.deletedRecords.bulkPut(tombstones)
          }
        }
        await db.exams.clear()
        await db.wrongQuestions.clear()
      }

      if (!isApplyingRemoteChanges()) {
        const idsToClear = [...importedExamIds, ...importedWrongIds]
        if (idsToClear.length > 0) {
          await db.deletedRecords.bulkDelete(idsToClear)
        }
      }
      if (exams.length > 0) {
        await db.exams.bulkPut(exams)
      }
      if (wrongs.length > 0) {
        await db.wrongQuestions.bulkPut(wrongs)
      }
      if (settings) {
        await db.settings.put(settings)
      }
    },
  )

  await syncAndRegradeExistingExams()

  return { examsImported: exams.length, wrongsImported: wrongs.length }
}

export async function clearAllData(): Promise<void> {
  await db.transaction(
    'rw',
    db.exams,
    db.wrongQuestions,
    db.settings,
    db.deletedRecords,
    async () => {
      const now = Date.now()
      if (!isApplyingRemoteChanges()) {
        const [prevExams, prevWrongs] = await Promise.all([
          db.exams.toArray(),
          db.wrongQuestions.toArray(),
        ])
        const tombstones: DeletedRecord[] = [
          ...prevExams.map((e) => ({
            id: e.id,
            kind: 'exam' as const,
            subject: e.subject,
            createdAt: e.createdAt || now,
            deletedAt: now,
          })),
          ...prevWrongs.map((w) => ({
            id: w.id,
            kind: 'wrong' as const,
            examId: w.examId,
            subject: w.subject,
            createdAt: w.createdAt || now,
            deletedAt: now,
          })),
        ]
        if (tombstones.length > 0) {
          await db.deletedRecords.bulkPut(tombstones)
        }
      }
      await db.exams.clear()
      await db.wrongQuestions.clear()
      await db.settings.put({ ...DEFAULT_SETTINGS, updatedAt: now })
    },
  )
}

/**
 * Seed realistic 115 GSAT demo/verification records covering all 5 subjects
 * (Chinese A-D/A-E, English A-D/A-L, Math A/B multi + numeric fill + fractions + radicals, Science A-F + handwritten skip).
 */
export async function seedSampleVerificationData(): Promise<number> {
  const now = Date.now()
  const dayMs = 86400000

  // 1. 國文（國綜）— A~D 單選 + A~E 多選
  const chineseQuestions: QuestionConfig[] = [
    createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2, section: '一、單選題' }),
    createQuestion({ number: '2', type: 'single', optionCount: 4, points: 2, section: '一、單選題' }),
    createQuestion({ number: '3', type: 'single', optionCount: 5, points: 2, section: '一、單選題 (A–E)' }),
    createQuestion({ number: '4', type: 'multi', optionCount: 5, points: 4, section: '二、多選題 (A–E)' }),
    createQuestion({ number: '5', type: 'handwritten_skip', section: '混合題（紙本手寫）' }),
  ]
  chineseQuestions[0].userAnswer = { kind: 'single', choice: 'B' }
  chineseQuestions[0].correctAnswer = { kind: 'single', choice: 'B' }
  chineseQuestions[1].userAnswer = { kind: 'single', choice: 'A' }
  chineseQuestions[1].correctAnswer = { kind: 'single', choice: 'C' }
  chineseQuestions[2].userAnswer = { kind: 'single', choice: 'E' }
  chineseQuestions[2].correctAnswer = { kind: 'single', choice: 'E' }
  chineseQuestions[3].userAnswer = { kind: 'multi', choices: ['A', 'C', 'E'] }
  chineseQuestions[3].correctAnswer = { kind: 'multi', choices: ['A', 'C', 'E'] }

  const chineseExam: ExamRecord = {
    id: createUid('demo_zh'),
    subject: 'chinese',
    title: '115 國綜示範模考（第一回）',
    examDate: new Date(now - 6 * dayMs).toISOString().slice(0, 10),
    status: 'in_progress',
    timerEnabled: true,
    timerDurationSec: 90 * 60,
    elapsedSec: 2100,
    currentQuestionIndex: 0,
    multiChoiceScoringMode: 'all_or_nothing',
    mathEquivalentMode: true,
    questions: chineseQuestions,
    createdAt: now - 6 * dayMs,
    updatedAt: now - 6 * dayMs,
  }

  // 2. 英文 — A~D 單選 + A~L 配對
  const englishQuestions: QuestionConfig[] = [
    createQuestion({ number: '1', type: 'single', optionCount: 4, points: 1, section: '詞彙題 (A–D)' }),
    createQuestion({ number: '2', type: 'single', optionCount: 4, points: 1, section: '詞彙題 (A–D)' }),
    createQuestion({ number: '21', type: 'single', optionCount: 12, points: 1, section: '文意選填 (A–L)' }),
    createQuestion({ number: '22', type: 'single', optionCount: 12, points: 1, section: '文意選填 (A–L)' }),
    createQuestion({ number: '31', type: 'single', optionCount: 5, points: 2, section: '115 篇章結構 (A–E)' }),
  ]
  englishQuestions[0].userAnswer = { kind: 'single', choice: 'C' }
  englishQuestions[0].correctAnswer = { kind: 'single', choice: 'C' }
  englishQuestions[1].userAnswer = { kind: 'single', choice: 'D' }
  englishQuestions[1].correctAnswer = { kind: 'single', choice: 'D' }
  englishQuestions[2].userAnswer = { kind: 'single', choice: 'K' }
  englishQuestions[2].correctAnswer = { kind: 'single', choice: 'K' }
  englishQuestions[3].userAnswer = { kind: 'single', choice: 'J' }
  englishQuestions[3].correctAnswer = { kind: 'single', choice: 'L' }
  englishQuestions[4].userAnswer = { kind: 'single', choice: 'E' }
  englishQuestions[4].correctAnswer = { kind: 'single', choice: 'E' }

  const englishExam: ExamRecord = {
    id: createUid('demo_en'),
    subject: 'english',
    title: '115 英文示範模考（含 A–L 配對）',
    examDate: new Date(now - 4 * dayMs).toISOString().slice(0, 10),
    status: 'in_progress',
    timerEnabled: true,
    timerDurationSec: 100 * 60,
    elapsedSec: 3200,
    currentQuestionIndex: 0,
    multiChoiceScoringMode: 'all_or_nothing',
    mathEquivalentMode: true,
    questions: englishQuestions,
    createdAt: now - 4 * dayMs,
    updatedAt: now - 4 * dayMs,
  }

  // 3. 數學 A — 單選、多選、選填（負數、等值分數、根號、多欄位）
  const mathAQuestions: QuestionConfig[] = [
    createQuestion({ number: '1', type: 'single', optionCount: 5, points: 5, section: '一、單選題' }),
    createQuestion({ number: '7', type: 'multi', optionCount: 5, points: 5, section: '二、多選題' }),
    createQuestion({
      number: '13',
      type: 'math_fill',
      points: 5,
      section: '三、選填題（多欄位）',
      subFields: [
        { id: '13-1', label: '13-1' },
        { id: '13-2', label: '13-2' },
        { id: '13-3', label: '13-3' },
      ],
    }),
    createQuestion({
      number: '14',
      type: 'math_fill',
      points: 5,
      section: '三、選填題（分數與負數）',
      subFields: [{ id: '14-1', label: '14' }],
    }),
    createQuestion({
      number: '15',
      type: 'math_fill',
      points: 5,
      section: '三、選填題（根號）',
      subFields: [{ id: '15-1', label: '15' }],
    }),
    createQuestion({ number: '19', type: 'handwritten_skip', section: '非選擇題（紙本計算）' }),
  ]
  mathAQuestions[0].userAnswer = { kind: 'single', choice: '2' }
  mathAQuestions[0].correctAnswer = { kind: 'single', choice: '2' }
  mathAQuestions[1].userAnswer = { kind: 'multi', choices: ['1', '3', '5'] }
  mathAQuestions[1].correctAnswer = { kind: 'multi', choices: ['1', '3', '4'] }
  mathAQuestions[2].userAnswer = {
    kind: 'math_fill',
    fields: { '13-1': '-3', '13-2': '2/4', '13-3': '±5' },
  }
  mathAQuestions[2].correctAnswer = {
    kind: 'math_fill',
    fields: { '13-1': '-3', '13-2': '1/2', '13-3': '±5' },
  }
  mathAQuestions[3].userAnswer = { kind: 'math_fill', fields: { '14-1': '-3/4' } }
  mathAQuestions[3].correctAnswer = { kind: 'math_fill', fields: { '14-1': '-0.75' } }
  mathAQuestions[4].userAnswer = { kind: 'math_fill', fields: { '15-1': '-2√5' } }
  mathAQuestions[4].correctAnswer = { kind: 'math_fill', fields: { '15-1': '-√20' } }

  const mathAExam: ExamRecord = {
    id: createUid('demo_ma'),
    subject: 'mathA',
    title: '115 數學 A 示範模考（含選填與等值分數）',
    examDate: new Date(now - 2 * dayMs).toISOString().slice(0, 10),
    status: 'in_progress',
    timerEnabled: true,
    timerDurationSec: 100 * 60,
    elapsedSec: 4500,
    currentQuestionIndex: 0,
    multiChoiceScoringMode: 'ceec_partial',
    mathEquivalentMode: true,
    questions: mathAQuestions,
    createdAt: now - 2 * dayMs,
    updatedAt: now - 2 * dayMs,
  }

  // 4. 自然 — 單選、多選 A~F、混合題組略過手寫
  const scienceQuestions: QuestionConfig[] = [
    createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2, section: '第壹部分、單選題' }),
    createQuestion({ number: '21', type: 'multi', optionCount: 5, points: 2, section: '第壹部分、多選題' }),
    createQuestion({ number: '39', type: 'multi', optionCount: 6, points: 2, section: '混合題組（A–F 多選）', isSubQuestion: true }),
    createQuestion({ number: '40', type: 'handwritten_skip', section: '混合題組（紙本繪圖）', isSubQuestion: true }),
    createQuestion({ number: '41', type: 'single', optionCount: 4, points: 2, section: '混合題組（選擇）', isSubQuestion: true }),
  ]
  scienceQuestions[0].userAnswer = { kind: 'single', choice: 'D' }
  scienceQuestions[0].correctAnswer = { kind: 'single', choice: 'D' }
  scienceQuestions[1].userAnswer = { kind: 'multi', choices: ['B', 'E'] }
  scienceQuestions[1].correctAnswer = { kind: 'multi', choices: ['B', 'D', 'E'] }
  scienceQuestions[2].userAnswer = { kind: 'multi', choices: ['A', 'D', 'F'] }
  scienceQuestions[2].correctAnswer = { kind: 'multi', choices: ['A', 'D', 'F'] }
  scienceQuestions[4].userAnswer = { kind: 'single', choice: 'A' }
  scienceQuestions[4].correctAnswer = { kind: 'single', choice: 'A' }

  const scienceExam: ExamRecord = {
    id: createUid('demo_sc'),
    subject: 'science',
    title: '115 自然科示範模考（含 A–F 與混合題）',
    examDate: new Date(now - 1 * dayMs).toISOString().slice(0, 10),
    status: 'in_progress',
    timerEnabled: true,
    timerDurationSec: 110 * 60,
    elapsedSec: 3900,
    currentQuestionIndex: 0,
    multiChoiceScoringMode: 'all_or_nothing',
    mathEquivalentMode: true,
    questions: scienceQuestions,
    createdAt: now - 1 * dayMs,
    updatedAt: now - 1 * dayMs,
  }

  for (const exam of [chineseExam, englishExam, mathAExam, scienceExam]) {
    await db.exams.put(exam)
    await gradeAndPersistExam(exam.id)
  }

  return 4
}
