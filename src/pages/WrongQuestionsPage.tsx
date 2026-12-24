import {
  ArrowLeft,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Flag,
  Pencil,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { MathKeypad } from '../components/MathKeypad'
import { RenameDialog } from '../components/RenameDialog'
import { getOptionStyleForSubject, SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { renameWorkbook, updateWrongQuestion } from '../db/database'
import type {
  AnswerValue,
  AppSettings,
  QuestionConfig,
  SubjectId,
  WrongQuestionRecord,
} from '../types/exam'
import {
  formatAnswerDisplay,
  gradeQuestion,
  inferWorkbookMeta,
  isAnswerFilled,
} from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'

interface WrongQuestionsPageProps {
  wrongQuestions: WrongQuestionRecord[]
  settings: AppSettings
  onBack: () => void
}

type SubjectFilter = 'all' | SubjectId

interface WorkbookGroup {
  key: string // `${subject}::${bookName}`
  subject: SubjectId
  bookName: string
  items: WrongQuestionRecord[]
  uncorrectedCount: number
  totalCount: number
  examCount: number
  latestDate: string
  latestUpdatedAt: number
}

interface RoundOption {
  examId: string
  label: string
  roundNumber?: number
  count: number
}

export function WrongQuestionsPage({
  wrongQuestions,
  settings,
  onBack,
}: WrongQuestionsPageProps) {
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all')
  const [showCorrected, setShowCorrected] = useState<boolean>(false)
  const [selectedBookKey, setSelectedBookKey] = useState<string | null>(null)
  const [selectedExamId, setSelectedExamId] = useState<string>('all')
  const [flaggedOnly, setFlaggedOnly] = useState<boolean>(false)
  const [renameBookTarget, setRenameBookTarget] = useState<{
    subject: SubjectId
    bookName: string
  } | null>(null)
  const [practiceItemId, setPracticeItemId] = useState<string | null>(null)
  const [practiceAnswer, setPracticeAnswer] = useState<AnswerValue | null>(null)
  const [practiceFeedback, setPracticeFeedback] = useState<'correct' | 'wrong' | null>(null)

  useEffect(() => {
    if (!practiceItemId) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setPracticeItemId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [practiceItemId])

  const activeRecords = useMemo(
    () => wrongQuestions.filter((w) => !w.removed),
    [wrongQuestions],
  )

  const practiceItem = useMemo(
    () => (practiceItemId ? activeRecords.find((w) => w.id === practiceItemId) ?? null : null),
    [practiceItemId, activeRecords],
  )

  const visibleRecords = useMemo(
    () => activeRecords.filter((w) => showCorrected || !w.corrected),
    [activeRecords, showCorrected],
  )

  // Group all visible wrong questions into workbooks keyed by (subject, bookName)
  const workbookGroups = useMemo<WorkbookGroup[]>(() => {
    const map = new Map<
      string,
      {
        subject: SubjectId
        bookName: string
        items: WrongQuestionRecord[]
        examIds: Set<string>
        latestDate: string
        latestUpdatedAt: number
      }
    >()

    for (const item of visibleRecords) {
      const meta = inferWorkbookMeta(item.examTitle, item.bookName, item.roundNumber)
      const key = `${item.subject}::${meta.bookName}`
      let entry = map.get(key)
      if (!entry) {
        entry = {
          subject: item.subject,
          bookName: meta.bookName,
          items: [],
          examIds: new Set(),
          latestDate: item.examDate,
          latestUpdatedAt: item.updatedAt,
        }
        map.set(key, entry)
      }
      entry.items.push(item)
      entry.examIds.add(item.examId)
      if (item.examDate > entry.latestDate) entry.latestDate = item.examDate
      if (item.updatedAt > entry.latestUpdatedAt) entry.latestUpdatedAt = item.updatedAt
    }

    const result: WorkbookGroup[] = []
    for (const [key, entry] of map.entries()) {
      // Sort questions inside workbook: by roundNumber ascending (or examDate desc), then question number ascending
      const sortedItems = [...entry.items].sort((a, b) => {
        const ma = inferWorkbookMeta(a.examTitle, a.bookName, a.roundNumber)
        const mb = inferWorkbookMeta(b.examTitle, b.bookName, b.roundNumber)
        if (ma.roundNumber !== undefined && mb.roundNumber !== undefined && ma.roundNumber !== mb.roundNumber) {
          return ma.roundNumber - mb.roundNumber
        }
        if (a.examDate !== b.examDate) return b.examDate.localeCompare(a.examDate)
        return a.questionNumber.localeCompare(b.questionNumber, undefined, { numeric: true })
      })

      result.push({
        key,
        subject: entry.subject,
        bookName: entry.bookName,
        items: sortedItems,
        uncorrectedCount: sortedItems.filter((i) => !i.corrected).length,
        totalCount: sortedItems.length,
        examCount: entry.examIds.size,
        latestDate: entry.latestDate,
        latestUpdatedAt: entry.latestUpdatedAt,
      })
    }

    return result.sort((a, b) => b.latestUpdatedAt - a.latestUpdatedAt)
  }, [visibleRecords])

  const filteredBooks = useMemo(
    () =>
      workbookGroups.filter((g) => subjectFilter === 'all' || g.subject === subjectFilter),
    [workbookGroups, subjectFilter],
  )

  // Group filtered workbooks by Subject section for crisp visual categorization
  const booksBySubject = useMemo(() => {
    return SUBJECT_LIST.map((subjectMeta) => ({
      subjectMeta,
      books: filteredBooks.filter((b) => b.subject === subjectMeta.id),
    })).filter((sec) => sec.books.length > 0)
  }, [filteredBooks])

  const selectedBook = useMemo(
    () => (selectedBookKey ? workbookGroups.find((b) => b.key === selectedBookKey) ?? null : null),
    [selectedBookKey, workbookGroups],
  )

  // Build round filter pills when inside a multi-round workbook
  const roundOptions = useMemo<RoundOption[]>(() => {
    if (!selectedBook) return []
    const byExam = new Map<string, RoundOption>()
    for (const item of selectedBook.items) {
      const existing = byExam.get(item.examId)
      if (existing) {
        existing.count += 1
      } else {
        const meta = inferWorkbookMeta(item.examTitle, item.bookName, item.roundNumber)
        byExam.set(item.examId, {
          examId: item.examId,
          label: meta.roundLabel ?? item.examTitle,
          roundNumber: meta.roundNumber,
          count: 1,
        })
      }
    }
    return [...byExam.values()].sort((a, b) => {
      if (a.roundNumber !== undefined && b.roundNumber !== undefined) {
        return a.roundNumber - b.roundNumber
      }
      return a.label.localeCompare(b.label, undefined, { numeric: true })
    })
  }, [selectedBook])

  const flaggedInBookCount = useMemo(
    () => (selectedBook ? selectedBook.items.filter((i) => i.flagged).length : 0),
    [selectedBook],
  )

  const detailItems = useMemo(() => {
    if (!selectedBook) return []
    let items =
      selectedExamId === 'all'
        ? selectedBook.items
        : selectedBook.items.filter((i) => i.examId === selectedExamId)
    if (flaggedOnly) {
      items = items.filter((i) => i.flagged)
    }
    return items
  }, [selectedBook, selectedExamId, flaggedOnly])

  const openPractice = (item: WrongQuestionRecord) => {
    triggerHaptic(settings.hapticFeedback)
    setPracticeItemId(item.id)
    setPracticeAnswer(null)
    setPracticeFeedback(null)
  }

  const handleSubmitPractice = async () => {
    if (!practiceItem || !isAnswerFilled(practiceAnswer)) return
    triggerHaptic(settings.hapticFeedback)

    const syntheticQuestion: QuestionConfig = {
      id: practiceItem.questionId,
      number: practiceItem.questionNumber,
      type: practiceItem.questionType,
      optionCount: practiceItem.optionCount,
      isMulti: practiceItem.questionType === 'multi',
      isNumericFill: practiceItem.questionType === 'math_fill',
      isSubQuestion: false,
      subFields: practiceItem.subFields,
      points: 1,
      includeInScore: true,
      userAnswer: practiceAnswer,
      correctAnswer: practiceItem.correctAnswer,
      flagged: false,
      status: 'answered',
    }

    const res = gradeQuestion(syntheticQuestion, {
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: settings.mathEquivalentDefault,
    })

    const isCorrect = res.verdict === 'correct'
    setPracticeFeedback(isCorrect ? 'correct' : 'wrong')

    await updateWrongQuestion(practiceItem.id, {
      practiceHistory: [
        ...practiceItem.practiceHistory,
        {
          practicedAt: Date.now(),
          answer: practiceAnswer!,
          isCorrect,
        },
      ],
    })
  }

  const uncorrectedTotal = activeRecords.filter((w) => !w.corrected).length

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-5">
      {/* Header: either Workbook List or Selected Workbook Detail */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              if (selectedBook) {
                setSelectedBookKey(null)
                setSelectedExamId('all')
                setFlaggedOnly(false)
              } else {
                onBack()
              }
            }}
            aria-label="返回"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" />
          </button>
          <div className="min-w-0">
            {selectedBook ? (
              <>
                <div className="flex items-center gap-1.5">
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${SUBJECTS[selectedBook.subject].pillClass}`}
                  >
                    {SUBJECTS[selectedBook.subject].shortName}
                  </span>
                  <h1 className="truncate text-xl font-extrabold tracking-tight text-black dark:text-white">
                    {selectedBook.bookName}
                  </h1>
                  <button
                    type="button"
                    aria-label="重新命名題本"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setRenameBookTarget({
                        subject: selectedBook.subject,
                        bookName: selectedBook.bookName,
                      })
                    }}
                    className="shrink-0 flex h-9 w-9 items-center justify-center rounded-full bg-white/10 text-[#AEAEB2]"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
                <p className="text-xs text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                  {selectedBook.examCount > 1 ? `共 ${selectedBook.examCount} 回・` : ''}
                  待訂正 {selectedBook.uncorrectedCount} ／ {selectedBook.totalCount} 題
                </p>
              </>
            ) : (
              <>
                <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
                  錯題題本
                </h1>
                <p className="text-xs text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                  待訂正 {uncorrectedTotal} ／ {activeRecords.length} 題
                </p>
              </>
            )}
          </div>
        </div>

        <button
          type="button"
          onClick={() => {
            triggerHaptic(settings.hapticFeedback)
            setShowCorrected((v) => !v)
          }}
          className={`tap-target shrink-0 rounded-full px-3.5 py-2 text-xs font-bold border ${
            showCorrected
              ? 'border-[#0A84FF]/40 bg-[#0A84FF]/18 text-[#409CFF]'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#AEAEB2]'
          }`}
        >
          {showCorrected ? '含已訂正' : '僅待訂正'}
        </button>
      </header>

      {selectedBook ? (
        /* ============ LEVEL 2: Inside One Workbook ============ */
        <div className="space-y-4">
          {(roundOptions.length > 1 || flaggedInBookCount > 0) && (
            <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
              {roundOptions.length > 1 && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setSelectedExamId('all')
                    }}
                    className={`tap-target shrink-0 rounded-full px-4 py-2 text-xs font-bold border ${
                      selectedExamId === 'all'
                        ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                        : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    全部回數 ({selectedBook.totalCount})
                  </button>
                  {roundOptions.map((opt) => (
                    <button
                      key={opt.examId}
                      type="button"
                      onClick={() => {
                        triggerHaptic(settings.hapticFeedback)
                        setSelectedExamId(opt.examId)
                      }}
                      className={`tap-target shrink-0 rounded-full px-4 py-2 text-xs font-bold border ${
                        selectedExamId === opt.examId
                          ? 'border-white bg-white text-black'
                          : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
                      }`}
                    >
                      {opt.label} ({opt.count})
                    </button>
                  ))}
                </>
              )}
              {flaggedInBookCount > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setFlaggedOnly((v) => !v)
                  }}
                  className={`tap-target shrink-0 inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-bold border ${
                    flaggedOnly
                      ? 'border-[#FF9500] dark:border-[#FF9F0A] bg-[#FF9500] dark:bg-[#FF9F0A] text-white dark:text-black'
                      : 'border-[#FF9500]/40 dark:border-[#FF9F0A]/40 bg-[#FF9500]/10 dark:bg-[#FF9F0A]/14 text-[#C26900] dark:text-[#FF9F0A]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5 fill-current shrink-0" />
                  <span>只看標記 ({flaggedInBookCount})</span>
                </button>
              )}
            </div>
          )}

          {detailItems.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#409CFF]" />
              <p className="text-base font-bold text-black dark:text-white">
                {flaggedOnly ? '這個篩選下沒有標記過的錯題' : '這本目前沒有待訂正錯題'}
              </p>
            </div>
          ) : (
            <div className="space-y-3">
              {detailItems.map((item) => {
                const meta = SUBJECTS[item.subject]
                const wb = inferWorkbookMeta(item.examTitle, item.bookName, item.roundNumber)
                const syntheticQ = { subFields: item.subFields, type: item.questionType }

                return (
                  <article
                    key={item.id}
                    className={`card-apple p-4 space-y-3 ${
                      item.flagged ? 'ring-1 ring-[#FF9500]/50 dark:ring-[#FF9F0A]/45' : ''
                    }`}
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                          {wb.roundLabel ?? meta.shortName}
                        </span>
                        <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                          {item.examDate}
                        </span>
                        {item.flagged && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 px-2 py-0.5 text-[11px] font-bold text-[#C26900] dark:text-[#FF9F0A]">
                            <Flag className="h-3 w-3 fill-current shrink-0" />
                            <span>當時標記</span>
                          </span>
                        )}
                        {item.corrected && (
                          <span className="rounded-full bg-[#0A84FF]/18 px-2 py-0.5 text-[11px] font-bold text-[#409CFF]">
                            ✓ 已訂正
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1.5 text-base font-extrabold text-black dark:text-white">
                        第 {item.questionNumber} 題
                        {item.section ? (
                          <span className="ml-2 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                            {item.section}
                          </span>
                        ) : null}
                      </h2>
                      {item.practiceHistory.length > 0 && (
                        <p className="text-xs text-neutral-500 dark:text-[#8E8E93] mt-0.5">
                          重練 {item.practiceHistory.length} 次（最近：
                          {item.practiceHistory[item.practiceHistory.length - 1].isCorrect
                            ? '答對'
                            : '仍答錯'}
                          ）
                        </p>
                      )}
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 text-sm">
                      <div>
                        <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                          原本作答
                        </div>
                        <div className="mt-0.5 font-bold text-[#FF3B30] dark:text-[#FF453A] break-all">
                          {formatAnswerDisplay(item.userAnswer, syntheticQ)}
                        </div>
                      </div>
                      <div className="border-l border-black/10 dark:border-white/10 pl-3">
                        <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                          標準答案
                        </div>
                        <div className="mt-0.5 font-bold text-[#409CFF] break-all">
                          {formatAnswerDisplay(item.correctAnswer, syntheticQ)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => openPractice(item)}
                        className="tap-target flex items-center justify-center gap-1 rounded-xl bg-white px-2 py-2.5 text-xs font-bold text-black whitespace-nowrap"
                      >
                        <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                        <span>重練</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          void updateWrongQuestion(item.id, { corrected: !item.corrected })
                        }}
                        className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold border whitespace-nowrap ${
                          item.corrected
                            ? 'border-[#FF9F0A]/35 bg-[#FF9500]/12 dark:bg-[#FF9F0A]/18 text-[#C26900] dark:text-[#FF9F0A]'
                            : 'border-[#0A84FF]/35 bg-[#0A84FF]/16 text-[#409CFF]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.corrected ? '取消訂正' : '已訂正'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          void updateWrongQuestion(item.id, { removed: true })
                        }}
                        className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-2.5 text-xs font-bold text-neutral-600 dark:text-[#AEAEB2] hover:text-[#FF3B30] dark:hover:text-[#FF453A] whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>移除</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        /* ============ LEVEL 1: Subject-Categorized Workbook List ============ */
        <div className="space-y-4">
          {/* Subject Filter Chips */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setSubjectFilter('all')
              }}
              className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
                subjectFilter === 'all'
                  ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                  : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
              }`}
            >
              全部 ({visibleRecords.length})
            </button>
            {SUBJECT_LIST.map((s) => {
              const cnt = visibleRecords.filter((w) => w.subject === s.id).length
              return (
                <button
                  key={s.id}
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setSubjectFilter(s.id)
                  }}
                  className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
                    subjectFilter === s.id
                      ? 'border-white bg-white text-black'
                      : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
                  }`}
                >
                  {s.shortName} ({cnt})
                </button>
              )
            })}
          </div>

          {booksBySubject.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#409CFF]" />
              <p className="text-base font-bold text-black dark:text-white">無待訂正錯題</p>
            </div>
          ) : (
            <div className="space-y-5">
              {booksBySubject.map(({ subjectMeta, books }) => (
                <section key={subjectMeta.id} className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <div className="flex items-center gap-2">
                      <span
                        className={`rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${subjectMeta.pillClass}`}
                      >
                        {subjectMeta.name}
                      </span>
                      <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                        {books.length} 本題本
                      </span>
                    </div>
                  </div>

                  <div className="space-y-2.5">
                    {books.map((book) => (
                      <button
                        key={book.key}
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          setSelectedBookKey(book.key)
                          setSelectedExamId('all')
                        }}
                        className="card-apple tap-target w-full p-4 text-left flex items-center justify-between gap-3"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-black dark:text-white">
                            <BookOpen className="h-5 w-5 shrink-0" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-base font-extrabold text-black dark:text-white">
                              {book.bookName}
                            </div>
                            <div className="mt-0.5 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                              {book.examCount > 1 ? `共 ${book.examCount} 回・` : ''}
                              {book.latestDate}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-extrabold tabular-nums ${
                              book.uncorrectedCount > 0
                                ? 'bg-[#FF3B30]/14 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]'
                                : 'bg-[#0A84FF]/18 text-[#409CFF]'
                            }`}
                          >
                            {book.uncorrectedCount > 0
                              ? `${book.uncorrectedCount} 題`
                              : `${book.totalCount} 已訂正`}
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-neutral-400 dark:text-[#636366]" />
                        </div>
                      </button>
                    ))}
                  </div>
                </section>
              ))}
            </div>
          )}
        </div>
      )}

      {/* Re-Practice iOS Sheet Modal */}
      {practiceItem &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            onClick={() => setPracticeItemId(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[28px] bg-[#111111] border border-white/14 p-5 shadow-2xl space-y-4 safe-pb"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-white">
                    錯題重練
                  </div>
                  <h2 className="text-lg font-extrabold text-black dark:text-white">
                    {practiceItem.examTitle} — 第 {practiceItem.questionNumber} 題
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="關閉練習視窗"
                  onClick={() => setPracticeItemId(null)}
                  className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-white"
                >
                  <X className="h-5 w-5 shrink-0" />
                </button>
              </div>

              {practiceItem.questionType === 'math_fill' ? (
                <MathKeypad
                  subFields={
                    practiceItem.subFields ?? [
                      { id: 'main', label: `第 ${practiceItem.questionNumber} 題` },
                    ]
                  }
                  value={practiceAnswer}
                  onChange={(val) => {
                    setPracticeAnswer(val)
                    setPracticeFeedback(null)
                  }}
                  defaultMode={settings.defaultMathInputMode}
                  hapticEnabled={settings.hapticFeedback}
                />
              ) : (
                <AnswerChoicePad
                  mode={practiceItem.questionType === 'multi' ? 'multi' : 'single'}
                  optionCount={practiceItem.optionCount}
                  optionStyle={getOptionStyleForSubject(practiceItem.subject)}
                  value={practiceAnswer}
                  onChange={(val) => {
                    setPracticeAnswer(val)
                    setPracticeFeedback(null)
                  }}
                  hapticEnabled={settings.hapticFeedback}
                />
              )}

              {practiceFeedback && (
                <div
                  className={`rounded-2xl p-4 flex items-center justify-between gap-3 ${
                    practiceFeedback === 'correct'
                      ? 'bg-[#0A84FF]/16 border border-[#0A84FF]/35 text-[#409CFF]'
                      : 'bg-[#FF3B30]/12 dark:bg-[#FF453A]/18 border border-[#FF453A]/30 text-[#FF3B30] dark:text-[#FF453A]'
                  }`}
                >
                  <div className="flex items-center gap-2 font-bold text-sm">
                    {practiceFeedback === 'correct' ? (
                      <>
                        <CheckCircle2 className="h-5 w-5 shrink-0" />
                        <span>答對了！</span>
                      </>
                    ) : (
                      <>
                        <XCircle className="h-5 w-5 shrink-0" />
                        <span>
                          正確答案：
                          {formatAnswerDisplay(practiceItem.correctAnswer, {
                            subFields: practiceItem.subFields,
                            type: practiceItem.questionType,
                          })}
                        </span>
                      </>
                    )}
                  </div>
                  {practiceFeedback === 'correct' && !practiceItem.corrected && (
                    <button
                      type="button"
                      onClick={async () => {
                        await updateWrongQuestion(practiceItem.id, { corrected: true })
                        setPracticeItemId(null)
                      }}
                      className="tap-target shrink-0 rounded-xl bg-[#0A84FF] px-3 py-2 text-xs font-bold text-white"
                    >
                      標記已訂正
                    </button>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={!isAnswerFilled(practiceAnswer)}
                onClick={handleSubmitPractice}
                className="tap-target w-full rounded-2xl bg-black dark:bg-white py-4 text-base font-bold text-white dark:text-black disabled:opacity-35"
              >
                檢查重練答案
              </button>
            </div>
          </div>,
          document.body,
        )}

      <RenameDialog
        open={Boolean(renameBookTarget)}
        title="重新命名整個題本"
        label="題本名稱（會同步套用到所有回數）"
        initialValue={renameBookTarget?.bookName ?? ''}
        helperText="所有同科目、同題本的回數與錯題紀錄會一併更新；若名稱與其他題本相同，會自動合併。"
        onConfirm={async (nextBookName) => {
          if (renameBookTarget) {
            await renameWorkbook(
              renameBookTarget.subject,
              renameBookTarget.bookName,
              nextBookName,
            )
            setSelectedBookKey(`${renameBookTarget.subject}::${nextBookName}`)
          }
          setRenameBookTarget(null)
        }}
        onCancel={() => setRenameBookTarget(null)}
      />
    </div>
  )
}
