import {
  ArrowLeft,
  ArrowRight,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronRight,
  Clock,
  Flag,
  Pencil,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { RenameDialog } from '../components/RenameDialog'
import {
  ReviewAnswerSheet,
  ReviewAnswerSheetLegend,
  ReviewViewModeToggle,
} from '../components/ReviewAnswerSheet'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { renameWorkbook, updateWrongQuestion } from '../db/database'
import type {
  AppSettings,
  ExamRecord,
  SubjectId,
  WrongQuestionRecord,
} from '../types/exam'
import {
  buildWrongBookSheetTiles,
  formatAnswerDisplay,
  inferWorkbookMeta,
  parseWorkbookTitle,
} from '../utils/gradingEngine'
import { describeExamTimeSpent, triggerHaptic } from '../utils/haptics'
import { getWrongsViewState, patchWrongsViewState } from '../utils/navHistory'

interface WrongQuestionsPageProps {
  wrongQuestions: WrongQuestionRecord[]
  exams?: ExamRecord[]
  settings: AppSettings
  onBack: () => void
  onOpenResult?: (examId: string) => void
}

type SubjectFilter = 'all' | SubjectId

interface WorkbookGroup {
  key: string
  subject: SubjectId
  bookName: string
  items: WrongQuestionRecord[]
  uncorrectedCount: number
  totalCount: number
  examCount: number
  singleRoundLabel?: string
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
  const [initialView] = useState(() => getWrongsViewState())
  const [subjectFilter, setSubjectFilter] = useState<SubjectFilter>(initialView.subjectFilter)
  const [showCorrected, setShowCorrected] = useState<boolean>(initialView.showCorrected)
  const [selectedBookKey, setSelectedBookKey] = useState<string | null>(initialView.selectedBookKey)
  const [selectedExamId, setSelectedExamId] = useState<string>(initialView.selectedExamId)
  const [flaggedOnly, setFlaggedOnly] = useState<boolean>(initialView.flaggedOnly)
  const [bookViewMode, setBookViewMode] = useState<'list' | 'sheet'>(initialView.bookViewMode)
  const [sheetFocus, setSheetFocus] = useState<{ examId: string; tileId: string } | null>(null)
  const [renameBookTarget, setRenameBookTarget] = useState<{
    subject: SubjectId
    bookName: string
  } | null>(null)

  useEffect(() => {
    patchWrongsViewState({
      subjectFilter,
      showCorrected,
      selectedBookKey,
      selectedExamId,
      flaggedOnly,
      bookViewMode,
    })
  }, [subjectFilter, showCorrected, selectedBookKey, selectedExamId, flaggedOnly, bookViewMode])
  useEffect(() => {
    if (!sheetFocus || renameBookTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetFocus(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheetFocus, renameBookTarget])

  const activeRecords = useMemo(
    () => wrongQuestions.filter((w) => !w.removed),
    [wrongQuestions],
  )

  const visibleRecords = useMemo(
    () => activeRecords.filter((w) => showCorrected || !w.corrected),
    [activeRecords, showCorrected],
  )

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
      const sortedItems = [...entry.items].sort((a, b) => {
        const ma = inferWorkbookMeta(a.examTitle, a.bookName, a.roundNumber)
        const mb = inferWorkbookMeta(b.examTitle, b.bookName, b.roundNumber)
        if (ma.roundNumber !== undefined && mb.roundNumber !== undefined && ma.roundNumber !== mb.roundNumber) {
          return ma.roundNumber - mb.roundNumber
        }
        if (a.examDate !== b.examDate) return b.examDate.localeCompare(a.examDate)
        return a.questionNumber.localeCompare(b.questionNumber, undefined, { numeric: true })
      })

      const singleRoundLabel =
        entry.examIds.size === 1 && sortedItems.length > 0
          ? inferWorkbookMeta(
              sortedItems[0].examTitle,
              sortedItems[0].bookName,
              sortedItems[0].roundNumber,
            ).roundLabel
          : undefined

      result.push({
        key,
        subject: entry.subject,
        bookName: entry.bookName,
        items: sortedItems,
        uncorrectedCount: sortedItems.filter((i) => !i.corrected).length,
        totalCount: sortedItems.length,
        examCount: entry.examIds.size,
        singleRoundLabel,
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

  const uncorrectedTotal = activeRecords.filter((w) => !w.corrected).length

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3 min-w-0 flex-1">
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
            aria-label="Back"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" />
          </button>
          <div className="min-w-0 flex-1">
            {selectedBook ? (
              <>
                <div className="flex items-center gap-2 min-w-0">
                  <span
                    className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${SUBJECTS[selectedBook.subject].pillClass}`}
                  >
                    {SUBJECTS[selectedBook.subject].shortName}
                  </span>
                  <h1 className="truncate text-lg font-extrabold tracking-tight text-[#F4F4F6]">
                    {selectedBook.bookName}
                  </h1>
                  <button
                    type="button"
                    aria-label="Rename workbook"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setRenameBookTarget({
                        subject: selectedBook.subject,
                        bookName: selectedBook.bookName,
                      })
                    }}
                    className="shrink-0 flex h-8 w-8 items-center justify-center rounded-full bg-[#1A1A1F] text-[#A1A1AA] hover:text-white"
                  >
                    <Pencil className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
                <p className="mt-0.5 text-xs text-[#8E9297] tabular-nums">
                  {selectedBook.examCount > 1
                    ? `${selectedBook.examCount} rounds · `
                    : selectedBook.singleRoundLabel
                      ? `${selectedBook.singleRoundLabel} · `
                      : ''}
                  {selectedBook.uncorrectedCount} / {selectedBook.totalCount}
                </p>
              </>
            ) : (
              <div className="flex items-baseline gap-2">
                <h1 className="text-2xl font-extrabold tracking-tight text-[#F4F4F6]">
                  Wrong Bank
                </h1>
                <span className="text-sm font-bold text-[#8E9297] tabular-nums">
                  {uncorrectedTotal}
                </span>
              </div>
            )}
          </div>
        </div>

        {!selectedBook && (
          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setShowCorrected((v) => !v)
            }}
            className={`tap-target shrink-0 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
              showCorrected
                ? 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
                : 'bg-[#16161A] text-[#A1A1AA]'
            }`}
          >
            {showCorrected ? 'All (incl. Fixed)' : 'Active Only'}
          </button>
        )}
      </header>

      {selectedBook ? (
        <div className="space-y-4">
          <div className="flex items-center justify-between gap-2">
            <ReviewViewModeToggle
              idPrefix="wrong-view"
              mode={bookViewMode}
              onChange={(nextMode) => {
                triggerHaptic(settings.hapticFeedback)
                setBookViewMode(nextMode)
              }}
              listLabel="List"
              sheetLabel="Sheet"
            />
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setShowCorrected((v) => !v)
              }}
              className={`tap-target shrink-0 rounded-xl px-3.5 py-2 text-xs font-bold transition-colors whitespace-nowrap ${
                showCorrected
                  ? 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
                  : 'bg-[#16161A] text-[#A1A1AA]'
              }`}
            >
              {showCorrected ? 'All' : 'Active'}
            </button>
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
                    className={`tap-target shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                      selectedExamId === 'all'
                        ? 'bg-[#F4F4F6] text-[#09090B]'
                        : 'bg-[#16161A] text-[#A1A1AA]'
                    }`}
                  >
                    All ({selectedBook.totalCount})
                  </button>
                  {roundOptions.map((opt) => (
                    <button
                      key={opt.examId}
                      type="button"
                      onClick={() => {
                        triggerHaptic(settings.hapticFeedback)
                        setSelectedExamId(opt.examId)
                      }}
                      className={`tap-target shrink-0 rounded-full px-4 py-2 text-xs font-bold ${
                        selectedExamId === opt.examId
                          ? 'bg-[#F4F4F6] text-[#09090B]'
                          : 'bg-[#16161A] text-[#A1A1AA]'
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
                  className={`tap-target shrink-0 inline-flex items-center gap-1 rounded-full px-4 py-2 text-xs font-bold ${
                    flaggedOnly
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#16161A] text-[#A1A1AA]'
                  }`}
                >
                  <Flag className={`h-3.5 w-3.5 fill-current shrink-0 ${flaggedOnly ? 'text-[#09090B]' : 'text-[#FBBF24]'}`} />
                  <span>Flagged ({flaggedInBookCount})</span>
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
              {sheetRounds.map((round) => {
                const roundTime = round.examRecord
                  ? describeExamTimeSpent(round.examRecord)
                  : null
                return (
                <section key={round.examId} className="space-y-2.5">
                  {(sheetRounds.length > 1 || (round.examRecord && onOpenResult)) && (
                    <div className="flex items-center justify-between gap-2 px-1">
                      <div className="min-w-0 flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                        <span className="truncate text-sm font-extrabold text-[#F4F4F6]">
                          {round.label}
                        </span>
                        <span className="shrink-0 text-xs font-semibold text-[#8E9297] tabular-nums">
                          {round.uncorrectedCount} left
                        </span>
                        {roundTime?.hasTime && (
                          <span
                            className={`shrink-0 inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                              roundTime.isOvertime || roundTime.isTimeUpStop
                                ? 'text-[#F87171]'
                                : 'text-[#A1A1AA]'
                            }`}
                          >
                            <Clock className="h-3 w-3 shrink-0" />
                            <span>{roundTime.compactBadgeLabel}</span>
                          </span>
                        )}
                      </div>
                      {round.examRecord && onOpenResult && (
                        <button
                          type="button"
                          onClick={() => {
                            triggerHaptic(settings.hapticFeedback)
                            onOpenResult(round.examId)
                          }}
                          className="shrink-0 rounded-full bg-[#3B96F3]/[0.15] px-3 py-1.5 text-[11px] font-bold text-[#60A5FA] whitespace-nowrap"
                        >
                          Result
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
                    ariaLabel={`${round.label} wrong answer sheet`}
                  />
                </section>
                )
              })}
            </div>
          ) : detailItems.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#34C77B]" />
              <p className="text-base font-bold text-[#F4F4F6]">
                {flaggedOnly ? 'No flagged wrongs' : 'No active wrongs'}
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
                    className="card-apple p-4 space-y-3"
                  >
                    <div>
                      <div className="flex items-center gap-2 flex-wrap">
                        <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                          {wb.roundLabel ?? meta.shortName}
                        </span>
                        <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
                          {item.examDate}
                        </span>
                        {item.flagged && (
                          <span className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/[0.15] px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                            <Flag className="h-3 w-3 fill-current shrink-0" />
                            <span>Flagged</span>
                          </span>
                        )}
                        {item.corrected && (
                          <span className="rounded-full bg-[#34C77B]/[0.15] px-2 py-0.5 text-[11px] font-bold text-[#4ADE80]">
                            ✓ Fixed
                          </span>
                        )}
                      </div>
                      <h2 className="mt-1.5 text-base font-extrabold text-[#F4F4F6]">
                        Q{item.questionNumber}
                        {item.section ? (
                          <span className="ml-2 text-xs font-semibold text-[#8E9297]">
                            {item.section}
                          </span>
                        ) : null}
                      </h2>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#1C1C21] p-3 text-sm">
                      <div>
                        <div className="text-xs font-semibold text-[#8E9297]">
                          Your Answer
                        </div>
                        <div className="mt-0.5 font-bold text-[#F87171] break-all">
                          {formatAnswerDisplay(item.userAnswer, syntheticQ)}
                        </div>
                      </div>
                      <div className="border-l border-white/10 pl-3">
                        <div className="text-xs font-semibold text-[#8E9297]">
                          Correct Key
                        </div>
                        <div className="mt-0.5 font-bold text-[#4ADE80] break-all">
                          {formatAnswerDisplay(item.correctAnswer, syntheticQ)}
                        </div>
                      </div>
                    </div>

                    <div className="grid grid-cols-2 gap-2.5">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          void updateWrongQuestion(item.id, { corrected: !item.corrected })
                        }}
                        className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold whitespace-nowrap ${
                          item.corrected
                            ? 'bg-[#F5B82E]/[0.15] text-[#FBBF24]'
                            : 'bg-[#34C77B]/[0.16] text-[#4ADE80]'
                        }`}
                      >
                        <Check className="h-3.5 w-3.5 shrink-0" />
                        <span>{item.corrected ? 'Undo' : 'Mark Fixed'}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          void updateWrongQuestion(item.id, { removed: true })
                        }}
                        className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#1C1C21] px-2 py-2.5 text-xs font-bold text-[#A1A1AA] hover:text-[#F87171] whitespace-nowrap"
                      >
                        <Trash2 className="h-3.5 w-3.5 shrink-0" />
                        <span>Remove</span>
                      </button>
                    </div>
                  </article>
                )
              })}
            </div>
          )}
        </div>
      ) : (
        <div className="space-y-4">
          {/* Subject Filter Chips */}
          <div className="no-scrollbar flex gap-2 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setSubjectFilter('all')
              }}
              className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold ${
                subjectFilter === 'all'
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'bg-[#16161A] text-[#A1A1AA]'
              }`}
            >
              All ({visibleRecords.length})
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
                  className={`tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full px-4 py-2 text-sm font-bold transition-colors ${
                    subjectFilter === s.id
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#16161A] text-[#A1A1AA]'
                  }`}
                >
                  <span
                    className="h-2 w-2 shrink-0 rounded-full"
                    style={{ backgroundColor: s.accentColor }}
                  />
                  <span>{s.shortName} ({cnt})</span>
                </button>
              )
            })}
          </div>

          {booksBySubject.length === 0 ? (
            <div className="card-apple p-8 text-center space-y-2">
              <CheckCircle2 className="h-9 w-9 mx-auto text-[#34C77B]" />
              <p className="text-base font-bold text-[#F4F4F6]">All clear — no active wrongs</p>
            </div>
          ) : (
            <div className="space-y-5">
              {booksBySubject.map(({ subjectMeta, books }) => (
                <section key={subjectMeta.id} className="space-y-2.5">
                  <div className="flex items-center justify-between px-1">
                    <span
                      className={`rounded-lg px-2.5 py-0.5 text-xs font-extrabold ${subjectMeta.pillClass}`}
                    >
                      {subjectMeta.name}
                    </span>
                  </div>

                  <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
                    {books.map((book) => (
                      <button
                        key={book.key}
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          setSelectedBookKey(book.key)
                          setSelectedExamId('all')
                        }}
                        className="tap-target w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                      >
                        <div className="flex items-center gap-3 min-w-0 flex-1">
                          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#1C1C21] text-[#D4D4D8]">
                            <BookOpen className="h-5 w-5 shrink-0" />
                          </div>
                          <div className="min-w-0 flex-1">
                            <div className="truncate text-[15px] font-bold text-[#F4F4F6]">
                              {book.bookName}
                            </div>
                            <div className="mt-0.5 text-xs font-medium text-[#8E9297] tabular-nums">
                              {book.examCount > 1
                                ? `${book.examCount} rounds · `
                                : book.singleRoundLabel
                                  ? `${book.singleRoundLabel} · `
                                  : ''}
                              {book.latestDate}
                            </div>
                          </div>
                        </div>

                        <div className="flex items-center gap-2 shrink-0">
                          <span
                            className={`rounded-full px-2.5 py-1 text-xs font-bold tabular-nums ${
                              book.uncorrectedCount > 0
                                ? 'bg-[#EA4335]/[0.15] text-[#F87171]'
                                : 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
                            }`}
                          >
                            {book.uncorrectedCount > 0
                              ? `${book.uncorrectedCount} left`
                              : `${book.totalCount} fixed`}
                          </span>
                          <ChevronRight className="h-4 w-4 shrink-0 text-[#52525B]" />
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

      {/* Answer Sheet Detail Modal */}
      {activeSheetFocus &&
        (focusedWrong || focusedExamQ) &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-label={`Q${focusedWrong?.questionNumber ?? focusedExamQ?.number ?? ''} detail`}
            onClick={() => setSheetFocus(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-[28px] bg-[#111111] border border-white/14 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/10">
                <div className="min-w-0 flex items-baseline gap-2">
                  <h2 className="truncate text-base font-extrabold text-[#F4F4F6]">
                    Q{focusedWrong?.questionNumber ?? focusedExamQ?.number}
                  </h2>
                  {focusedWrong && focusedWrongIdx >= 0 && (
                    <span className="text-xs font-bold text-[#8E9297] tabular-nums shrink-0">
                      {focusedWrongIdx + 1} / {detailItems.length}
                    </span>
                  )}
                </div>
                <button
                  type="button"
                  aria-label="Close detail"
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
                      <div className="rounded-2xl bg-[#1C1C21] p-4 space-y-3">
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
                            <span className="inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/[0.15] px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                              <Flag className="h-3 w-3 fill-current shrink-0" />
                              <span>Flagged</span>
                            </span>
                          )}
                          {focusedWrong.corrected && (
                            <span className="rounded-full bg-[#34C77B]/[0.15] px-2 py-0.5 text-[11px] font-bold text-[#4ADE80]">
                              ✓ Fixed
                            </span>
                          )}
                        </div>
                        {focusedWrong.section && (
                          <div className="text-xs font-semibold text-[#8E9297]">
                            {focusedWrong.section}
                          </div>
                        )}
                        <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#2C2C2E] p-3 text-sm">
                          <div>
                            <div className="text-xs font-semibold text-[#8E9297]">Your Answer</div>
                            <div className="mt-0.5 font-bold text-[#F87171] break-all">
                              {formatAnswerDisplay(focusedWrong.userAnswer, syntheticQ)}
                            </div>
                          </div>
                          <div className="border-l border-white/10 pl-3">
                            <div className="text-xs font-semibold text-[#8E9297]">Correct Key</div>
                            <div className="mt-0.5 font-bold text-[#4ADE80] break-all">
                              {formatAnswerDisplay(focusedWrong.correctAnswer, syntheticQ)}
                            </div>
                          </div>
                        </div>
                        <div className="grid grid-cols-2 gap-2.5">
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
                            className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2.5 text-xs font-bold whitespace-nowrap ${
                              focusedWrong.corrected
                                ? 'bg-[#F5B82E]/[0.15] text-[#FBBF24]'
                                : 'bg-[#34C77B]/[0.16] text-[#4ADE80]'
                            }`}
                          >
                            <Check className="h-3.5 w-3.5 shrink-0" />
                            <span>{focusedWrong.corrected ? 'Undo' : 'Mark Fixed'}</span>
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
                            className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#141417] px-2 py-2.5 text-xs font-bold text-[#A1A1AA] hover:text-[#F87171] whitespace-nowrap"
                          >
                            <Trash2 className="h-3.5 w-3.5 shrink-0" />
                            <span>Remove</span>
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
                      <div className="rounded-2xl bg-[#1C1C21] p-4 space-y-3">
                        <div className="flex items-center justify-between gap-2 flex-wrap">
                          <span className="text-sm font-extrabold text-[#F4F4F6]">
                            Q{focusedExamQ.number}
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
                                : focusedExamQ.gradeResult?.verdict === 'needs_manual'
                                  ? 'bg-[#3B96F3]/[0.16] text-[#60A5FA]'
                                  : 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
                            }`}
                          >
                            {isExcluded
                              ? focusedExamQ.type === 'handwritten_skip'
                                ? 'Written (Excluded)'
                                : 'No Key (Excluded)'
                              : focusedExamQ.gradeResult?.verdict === 'needs_manual'
                                ? 'Needs Review'
                                : 'Correct ✓'}
                          </span>
                        </div>
                        {!isExcluded && (
                          <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#2C2C2E] p-3 text-sm">
                            <div>
                              <div className="text-xs font-semibold text-[#8E9297]">Your Answer</div>
                              <div className="mt-0.5 font-bold text-[#F4F4F6] break-all">
                                {formatAnswerDisplay(focusedExamQ.userAnswer, focusedExamQ)}
                              </div>
                            </div>
                            <div className="border-l border-white/10 pl-3">
                              <div className="text-xs font-semibold text-[#8E9297]">Correct Key</div>
                              <div className="mt-0.5 font-bold text-[#4ADE80] break-all">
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
                    disabled={detailItems.length <= 1}
                    onClick={() => jumpDetailItemFromSheet(-1)}
                    className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#1C1C21] px-3 py-3 text-xs font-bold text-[#F4F4F6] disabled:opacity-30"
                  >
                    <ArrowLeft className="h-4 w-4 shrink-0" />
                    <span>Prev Wrong</span>
                  </button>
                  <button
                    type="button"
                    disabled={detailItems.length <= 1}
                    onClick={() => jumpDetailItemFromSheet(1)}
                    className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#F4F4F6] px-3 py-3 text-xs font-bold text-[#09090B] disabled:bg-[#1C1C21] disabled:text-[#F4F4F6] disabled:opacity-30"
                  >
                    <span>Next Wrong</span>
                    <ArrowRight className="h-4 w-4 shrink-0" />
                  </button>
                </div>
              )}
            </div>
          </div>,
          document.body,
        )}

      <RenameDialog
        open={Boolean(renameBookTarget)}
        title="Rename Workbook"
        label="Workbook name (updates all rounds)"
        initialValue={renameBookTarget?.bookName ?? ''}
        helperText="Updates all matching rounds and wrong entries; merges automatically if name matches another workbook."
        onConfirm={async (nextBookName) => {
          if (renameBookTarget) {
            const wasSingleUnrounded =
              selectedBook !== null &&
              selectedBook.examCount <= 1 &&
              selectedBook.items.every(
                (i) => inferWorkbookMeta(i.examTitle, i.bookName, i.roundNumber).roundNumber === undefined,
              )
            await renameWorkbook(
              renameBookTarget.subject,
              renameBookTarget.bookName,
              nextBookName,
            )
            const targetBook = wasSingleUnrounded
              ? parseWorkbookTitle(nextBookName).bookName
              : nextBookName.trim()
            setSelectedBookKey(`${renameBookTarget.subject}::${targetBook}`)
          }
          setRenameBookTarget(null)
        }}
        onCancel={() => setRenameBookTarget(null)}
      />
    </div>
  )
}
