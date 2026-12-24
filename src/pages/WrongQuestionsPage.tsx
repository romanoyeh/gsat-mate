import {
  ArrowLeft,
  ArrowRight,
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
import {
  ReviewAnswerSheet,
  ReviewAnswerSheetLegend,
  ReviewViewModeToggle,
} from '../components/ReviewAnswerSheet'
import { getOptionStyleForSubject, SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { renameWorkbook, updateWrongQuestion } from '../db/database'
import type {
  AnswerValue,
  AppSettings,
  ExamRecord,
  QuestionConfig,
  SubjectId,
  WrongQuestionRecord,
} from '../types/exam'
import {
  buildWrongBookSheetTiles,
  formatAnswerDisplay,
  gradeQuestion,
  inferWorkbookMeta,
  isAnswerFilled,
} from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'

interface WrongQuestionsPageProps {
  wrongQuestions: WrongQuestionRecord[]
  exams?: ExamRecord[]
  settings: AppSettings
  onBack: () => void
  onOpenResult?: (examId: string) => void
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
  exams = [],
  settings,
  onBack,
  onOpenResult,
}: WrongQuestionsPageProps) {
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>('all')
  const [showCorrected, setShowCorrected] = useState<boolean>(false)
  const [selectedBookKey, setSelectedBookKey] = useState<string | null>(null)
  const [selectedExamId, setSelectedExamId] = useState<string>('all')
  const [flaggedOnly, setFlaggedOnly] = useState<boolean>(false)
  const [bookViewMode, setBookViewMode] = useState<'list' | 'sheet'>('list')
  const [sheetFocus, setSheetFocus] = useState<{ examId: string; tileId: string } | null>(null)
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

  useEffect(() => {
    if (!sheetFocus || practiceItemId || renameBookTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetFocus(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheetFocus, practiceItemId, renameBookTarget])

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

  const activeSheetFocus = selectedBook ? sheetFocus : null

  const sheetRounds = useMemo(() => {
    if (!selectedBook) return []
    const byExam = new Map<
      string,
      { examId: string; label: string; title: string; roundNumber?: number; examDate: string }
    >()
    for (const item of activeRecords) {
      if (item.subject !== selectedBook.subject) continue
      const meta = inferWorkbookMeta(item.examTitle, item.bookName, item.roundNumber)
      if (meta.bookName !== selectedBook.bookName) continue
      if (selectedExamId !== 'all' && item.examId !== selectedExamId) continue
      if (!byExam.has(item.examId)) {
        byExam.set(item.examId, {
          examId: item.examId,
          label: meta.roundLabel ?? item.examTitle,
          title: item.examTitle,
          roundNumber: meta.roundNumber,
          examDate: item.examDate,
        })
      }
    }
    return [...byExam.values()]
      .sort((a, b) => {
        if (a.roundNumber !== undefined && b.roundNumber !== undefined) {
          return a.roundNumber - b.roundNumber
        }
        if (a.examDate !== b.examDate) return a.examDate.localeCompare(b.examDate)
        return a.label.localeCompare(b.label, undefined, { numeric: true })
      })
      .map((round) => {
        const examRecord = exams.find((e) => e.id === round.examId) ?? null
        const allRoundWrongs = activeRecords.filter((w) => w.examId === round.examId)
        const tiles = buildWrongBookSheetTiles({
          exam: examRecord,
          wrongItems: allRoundWrongs,
          flaggedOnly,
          showCorrected,
        })
        const uncorrectedCount = allRoundWrongs.filter((w) => !w.corrected).length
        return {
          ...round,
          examRecord,
          allRoundWrongs,
          tiles,
          uncorrectedCount,
        }
      })
  }, [selectedBook, activeRecords, selectedExamId, exams, flaggedOnly, showCorrected])

  const focusedExam = useMemo(
    () => (activeSheetFocus ? exams.find((e) => e.id === activeSheetFocus.examId) ?? null : null),
    [activeSheetFocus, exams],
  )
  const focusedExamQ = useMemo(
    () =>
      focusedExam && activeSheetFocus
        ? focusedExam.questions.find((q) => q.id === activeSheetFocus.tileId) ?? null
        : null,
    [focusedExam, activeSheetFocus],
  )
  const focusedWrong = useMemo(() => {
    if (!activeSheetFocus) return null
    return (
      activeRecords.find(
        (w) =>
          w.examId === activeSheetFocus.examId &&
          (w.questionId === activeSheetFocus.tileId ||
            (focusedExamQ !== null && w.questionNumber === focusedExamQ.number)),
      ) ?? null
    )
  }, [activeSheetFocus, activeRecords, focusedExamQ])

  const focusedWrongIdx = useMemo(
    () => (focusedWrong ? detailItems.findIndex((i) => i.id === focusedWrong.id) : -1),
    [focusedWrong, detailItems],
  )

  const jumpDetailItemFromSheet = (direction: -1 | 1) => {
    if (detailItems.length === 0) return
    triggerHaptic(settings.hapticFeedback)
    let nextIdx = 0
    if (focusedWrongIdx >= 0) {
      nextIdx = (focusedWrongIdx + direction + detailItems.length) % detailItems.length
    } else if (direction === -1) {
      nextIdx = detailItems.length - 1
    }
    const target = detailItems[nextIdx]
    setSheetFocus({ examId: target.examId, tileId: target.questionId })
  }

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
                setSheetFocus(null)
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
              ? 'border-[#34C77B]/40 bg-[#34C77B]/18 text-[#34C77B]'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#AEAEB2]'
          }`}
        >
          {showCorrected ? '含已訂正' : '僅待訂正'}
        </button>
      </header>

      {selectedBook ? (
        /* ============ LEVEL 2: Inside One Workbook ============ */
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <ReviewViewModeToggle
              idPrefix="wrong-view"
              mode={bookViewMode}
              onChange={(nextMode) => {
                triggerHaptic(settings.hapticFeedback)
                setBookViewMode(nextMode)
              }}
              listLabel="錯題列表"
              sheetLabel="答案卡"
            />
            {bookViewMode === 'sheet' && (
              <span className="text-[11px] font-bold text-[#8E9297] text-right leading-tight">
                點題號重練・訂正
              </span>
            )}
          </div>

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
                      ? 'border-[#F5B82E] bg-[#F5B82E] text-black'
                      : 'border-[#F5B82E]/40 bg-[#F5B82E]/14 text-[#F5B82E]'
                  }`}
                >
                  <Flag className="h-3.5 w-3.5 fill-current shrink-0" />
                  <span>只看標記 ({flaggedInBookCount})</span>
                </button>
              )}
            </div>
          )}

          {bookViewMode === 'sheet' ? (
            <div className="space-y-4">
              <ReviewAnswerSheetLegend
                variant="wrong_book"
                hasFullExamContext={sheetRounds.some((r) => r.examRecord !== null)}
              />
              {sheetRounds.map((round) => (
                <section key={round.examId} className="space-y-2.5">
                  {(sheetRounds.length > 1 || (round.examRecord && onOpenResult)) && (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="min-w-0 flex items-center gap-2">
                        <span className="truncate text-sm font-extrabold text-[#F4F4F6]">
                          {round.label}
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-[#8E9297] tabular-nums">
                          待訂正 {round.uncorrectedCount} 題
                        </span>
                      </div>
                      {round.examRecord && onOpenResult && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(settings.hapticFeedback)
                            onOpenResult(round.examId)
                          }}
                          className="shrink-0 rounded-full bg-[#1C1C1E] border border-white/12 px-3 py-1.5 text-[11px] font-bold text-[#3B96F3] whitespace-nowrap"
                        >
                          查看報告
                        </button>
                      )}
                    </div>
                  )}
                  <ReviewAnswerSheet
                    tiles={round.tiles}
                    activeTileId={
                      sheetFocus?.examId === round.examId ? sheetFocus.tileId : null
                    }
                    onSelectTile={(tileId) => {
                      triggerHaptic(settings.hapticFeedback)
                      setSheetFocus({ examId: round.examId, tileId })
                    }}
                    ariaLabel={`${round.label}錯題答案卡`}
                  />
                </section>
              ))}
            </div>
          ) : detailItems.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#34C77B]" />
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
                      item.flagged ? 'ring-1 ring-[#F5B82E]/50' : ''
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
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/18 px-2 py-0.5 text-[11px] font-bold text-[#F5B82E]">
                            <Flag className="h-3 w-3 fill-current shrink-0" />
                            <span>當時標記</span>
                          </span>
                        )}
                        {item.corrected && (
                          <span className="rounded-full bg-[#34C77B]/18 px-2 py-0.5 text-[11px] font-bold text-[#34C77B]">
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
                        <div className="mt-0.5 font-bold text-[#EA4335] break-all">
                          {formatAnswerDisplay(item.userAnswer, syntheticQ)}
                        </div>
                      </div>
                      <div className="border-l border-black/10 dark:border-white/10 pl-3">
                        <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                          標準答案
                        </div>
                        <div className="mt-0.5 font-bold text-[#34C77B] break-all">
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
                            ? 'border-[#F5B82E]/35 bg-[#F5B82E]/18 text-[#F5B82E]'
                            : 'border-[#34C77B]/35 bg-[#34C77B]/16 text-[#34C77B]'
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
                        className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-2.5 text-xs font-bold text-neutral-600 dark:text-[#AEAEB2] hover:text-[#EA4335] whitespace-nowrap"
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
                  style={
                    subjectFilter === s.id
                      ? {
                          backgroundColor: s.accentColor,
                          borderColor: 'transparent',
                          color: '#000000',
                        }
                      : undefined
                  }
                  className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
                    subjectFilter === s.id
                      ? ''
                      : 'border-white/10 bg-[#111111] text-[#F4F4F6]'
                  }`}
                >
                  {s.shortName} ({cnt})
                </button>
              )
            })}
          </div>

          {booksBySubject.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#34C77B]" />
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
                                ? 'bg-[#EA4335]/18 text-[#EA4335]'
                                : 'bg-[#34C77B]/18 text-[#34C77B]'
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

      {/* Answer Sheet Detail Modal (z-[90] below Re-Practice & dialogs at z-[100]) */}
      {activeSheetFocus &&
        (focusedWrong || focusedExamQ) &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-label={`第 ${focusedWrong?.questionNumber ?? focusedExamQ?.number ?? ''} 題答案卡詳情`}
            onClick={() => setSheetFocus(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-[28px] bg-[#111111] border border-white/14 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/10">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#8E9297] tabular-nums">
                    {focusedWrong
                      ? focusedWrongIdx >= 0
                        ? `答案卡詳情（錯題 ${focusedWrongIdx + 1} / ${detailItems.length}）`
                        : '答案卡詳情（已篩選隱藏）'
                      : '答案卡詳情'}
                  </div>
                  <h2 className="truncate text-base font-extrabold text-[#F4F4F6]">
                    第 {focusedWrong?.questionNumber ?? focusedExamQ?.number} 題
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="關閉答案卡詳情"
                  onClick={() => setSheetFocus(null)}
                  className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
                >
                  <X className="h-5 w-5 shrink-0" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4 space-y-3">
                {focusedWrong ? (
                  (() => {
                    const meta = SUBJECTS[focusedWrong.subject]
                    const wb = inferWorkbookMeta(
                      focusedWrong.examTitle,
                      focusedWrong.bookName,
                      focusedWrong.roundNumber,
                    )
                    const syntheticQ = {
                      subFields: focusedWrong.subFields,
                      type: focusedWrong.questionType,
                    }
                    return (
                      <div className="rounded-2xl bg-[#1C1C1E] border border-white/10 p-4 space-y-3">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}
                          >
                            {wb.roundLabel ?? meta.shortName}
                          </span>
                          <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
                            {focusedWrong.examDate}
                          </span>
                          {focusedWrong.flagged && (
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/18 px-2 py-0.5 text-[11px] font-bold text-[#F5B82E]">
                              <Flag className="h-3 w-3 fill-current shrink-0" />
                              <span>當時標記</span>
                            </span>
                          )}
                          {focusedWrong.corrected && (
                            <span className="rounded-full bg-[#34C77B]/18 px-2 py-0.5 text-[11px] font-bold text-[#34C77B]">
                              ✓ 已訂正
                            </span>
                          )}
                        </div>
                        {focusedWrong.section && (
                          <div className="text-xs font-semibold text-[#8E9297]">
                            {focusedWrong.section}
                          </div>
                        )}
                        {focusedWrong.practiceHistory.length > 0 && (
                          <p className="text-xs text-[#8E9297]">
                            重練 {focusedWrong.practiceHistory.length} 次（最近：
                            {focusedWrong.practiceHistory[
                              focusedWrong.practiceHistory.length - 1
                            ].isCorrect
                              ? '答對'
                              : '仍答錯'}
                            ）
                          </p>
                        )}
                        <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#2C2C2E] p-3 text-sm">
                          <div>
                            <div className="text-xs font-semibold text-[#8E9297]">原本作答</div>
                            <div className="mt-0.5 font-bold text-[#EA4335] break-all">
                              {formatAnswerDisplay(focusedWrong.userAnswer, syntheticQ)}
                            </div>
                          </div>
                          <div className="border-l border-white/10 pl-3">
                            <div className="text-xs font-semibold text-[#8E9297]">標準答案</div>
                            <div className="mt-0.5 font-bold text-[#34C77B] break-all">
                              {formatAnswerDisplay(focusedWrong.correctAnswer, syntheticQ)}
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-3 gap-2">
                          <button
                            type="button"
                            onClick={() => {
                              const item = focusedWrong
                              setSheetFocus(null)
                              openPractice(item)
                            }}
                            className="tap-target flex items-center justify-center gap-1 rounded-xl bg-white px-2 py-2.5 text-xs font-bold text-black whitespace-nowrap"
                          >
                            <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                            <span>重練</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              const nextCorrected = !focusedWrong.corrected
                              if (
                                nextCorrected &&
                                !showCorrected &&
                                selectedBook &&
                                selectedBook.uncorrectedCount <= 1
                              ) {
                                setSheetFocus(null)
                              }
                              void updateWrongQuestion(focusedWrong.id, {
                                corrected: nextCorrected,
                              })
                            }}
                            className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold border whitespace-nowrap ${
                              focusedWrong.corrected
                                ? 'border-[#F5B82E]/35 bg-[#F5B82E]/18 text-[#F5B82E]'
                                : 'border-[#34C77B]/35 bg-[#34C77B]/16 text-[#34C77B]'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 shrink-0" />
                            <span>{focusedWrong.corrected ? '取消訂正' : '已訂正'}</span>
                          </button>
                          <button
                            type="button"
                            onClick={async () => {
                              triggerHaptic(settings.hapticFeedback)
                              const currentId = focusedWrong.id
                              const remaining = detailItems.filter((i) => i.id !== currentId)
                              const nextTarget =
                                remaining.length > 0
                                  ? remaining[
                                      Math.min(
                                        Math.max(0, focusedWrongIdx),
                                        remaining.length - 1,
                                      )
                                    ]
                                  : null
                              await updateWrongQuestion(currentId, { removed: true })
                              setSheetFocus(
                                nextTarget
                                  ? { examId: nextTarget.examId, tileId: nextTarget.questionId }
                                  : null,
                              )
                            }}
                            className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#2C2C2E] px-2 py-2.5 text-xs font-bold text-[#AEAEB2] hover:text-[#EA4335] whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                            <span>移除</span>
                          </button>
                        </div>
                      </div>
                    )
                  })()
                ) : focusedExamQ ? (
                  (() => {
                    const isExcluded =
                      focusedExamQ.type === 'handwritten_skip' ||
                      focusedExamQ.gradeResult?.verdict === 'excluded'
                    return (
                      <div className="rounded-2xl bg-[#1C1C1E] border border-white/10 p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-[#F4F4F6]">
                            第 {focusedExamQ.number} 題
                            {focusedExamQ.section ? (
                              <span className="ml-2 text-xs font-semibold text-[#8E9297]">
                                {focusedExamQ.section}
                              </span>
                            ) : null}
                          </span>
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-bold ${
                              isExcluded
                                ? 'bg-[#2C2C2E] text-[#AEAEB2]'
                                : 'bg-[#34C77B]/18 text-[#34C77B]'
                            }`}
                          >
                            {isExcluded
                              ? focusedExamQ.type === 'handwritten_skip'
                                ? '紙本手寫（不計分）'
                                : '無解答（不計分）'
                              : focusedExamQ.gradeResult?.verdict === 'needs_manual'
                                ? '待人工確認'
                                : '原本答對 ✓'}
                          </span>
                        </div>
                        {!isExcluded && (
                          <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#2C2C2E] p-3 text-sm">
                            <div>
                              <div className="text-xs font-semibold text-[#8E9297]">當時作答</div>
                              <div className="mt-0.5 font-bold text-[#F4F4F6] break-all">
                                {formatAnswerDisplay(focusedExamQ.userAnswer, focusedExamQ)}
                              </div>
                            </div>
                            <div className="border-l border-white/10 pl-3">
                              <div className="text-xs font-semibold text-[#8E9297]">標準答案</div>
                              <div className="mt-0.5 font-bold text-[#34C77B] break-all">
                                {formatAnswerDisplay(focusedExamQ.correctAnswer, focusedExamQ)}
                              </div>
                            </div>
                          </div>
                        )}
                      </div>
                    )
                  })()
                ) : null}
              </div>

              {detailItems.length > 0 && (
                <div className="shrink-0 grid grid-cols-2 gap-2.5 px-4 pt-3 pb-3 border-t border-white/10 safe-pb">
                  <button
                    type="button"
                    onClick={() => jumpDetailItemFromSheet(-1)}
                    className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#2C2C2E] px-3 py-3 text-xs font-bold text-[#F4F4F6]"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    <span>上一錯題</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => jumpDetailItemFromSheet(1)}
                    className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#F4F4F6] px-3 py-3 text-xs font-bold text-black"
                  >
                    <span>下一錯題</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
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
                      ? 'bg-[#34C77B]/16 border border-[#34C77B]/35 text-[#34C77B]'
                      : 'bg-[#EA4335]/18 border border-[#EA4335]/30 text-[#EA4335]'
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
                      className="tap-target shrink-0 rounded-xl bg-[#3B96F3] px-3 py-2 text-xs font-bold text-white"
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
