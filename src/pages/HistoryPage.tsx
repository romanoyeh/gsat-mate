import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  ChevronRight,
  Clock,
  Edit3,
  FilePlus2,
  MoreHorizontal,
  Pencil,
  Play,
  Search,
  Trash2,
  X,
} from 'lucide-react'
import { useEffect, useMemo, useState } from 'react'
import { createPortal } from 'react-dom'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EditExamTimeDialog } from '../components/EditExamTimeDialog'
import { RenameDialog } from '../components/RenameDialog'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { deleteExam, renameExam, updateExamTimeSpent } from '../db/database'
import type { ExamRecord, SubjectId } from '../types/exam'
import {
  getGradableQuestions,
  inferWorkbookMeta,
  isAnswerFilled,
  parseWorkbookTitle,
} from '../utils/gradingEngine'
import { describeExamTimeSpent } from '../utils/haptics'
import {
  getHistoryViewState,
  type HistorySortMode,
  patchHistoryViewState,
} from '../utils/navHistory'
import type { AppRoute } from './HomePage'

interface HistoryPageProps {
  exams: ExamRecord[]
  onNavigate: (route: AppRoute) => void
  onBack?: () => void
  embedded?: boolean
}

type SortMode = HistorySortMode

const SORT_OPTIONS: { id: SortMode; label: string; shortLabel: string }[] = [
  { id: 'recent', label: 'Recent edits', shortLabel: 'Recent' },
  { id: 'date_desc', label: 'Exam date', shortLabel: 'Date' },
  { id: 'book_asc', label: 'Book / Round', shortLabel: 'Book' },
  { id: 'score_desc', label: 'Score high→low', shortLabel: 'High' },
  { id: 'score_asc', label: 'Score low→high', shortLabel: 'Low' },
]

function getComparableScoreRatio(exam: ExamRecord): number | null {
  if (exam.status !== 'graded' || !exam.summary || exam.summary.maxPoints <= 0) return null
  return exam.summary.earnedPoints / exam.summary.maxPoints
}

export function HistoryPage({ exams, onNavigate, onBack, embedded = false }: HistoryPageProps) {
  const [initialView] = useState(() => getHistoryViewState())
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectId>(initialView.subjectFilter)
  const [bookFilter, setBookFilter] = useState<string | null>(initialView.bookFilter)
  const [searchQuery, setSearchQuery] = useState(initialView.searchQuery)
  const [sortMode, setSortMode] = useState<SortMode>(initialView.sortMode)
  const [showSortMenu, setShowSortMenu] = useState(false)
  const [actionTarget, setActionTarget] = useState<ExamRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ExamRecord | null>(null)
  const [renameTarget, setRenameTarget] = useState<ExamRecord | null>(null)
  const [editTimeTarget, setEditTimeTarget] = useState<ExamRecord | null>(null)

  useEffect(() => {
    patchHistoryViewState({ subjectFilter, bookFilter, searchQuery, sortMode })
  }, [subjectFilter, bookFilter, searchQuery, sortMode])

  useEffect(() => {
    if (!actionTarget) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setActionTarget(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [actionTarget])

  const subjectScoped = useMemo(
    () => exams.filter((e) => subjectFilter === 'all' || e.subject === subjectFilter),
    [exams, subjectFilter],
  )

  const workbookChips = useMemo(() => {
    const counts = new Map<string, number>()
    for (const exam of subjectScoped) {
      const meta = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)
      counts.set(meta.bookName, (counts.get(meta.bookName) ?? 0) + 1)
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0], 'zh-Hant'))
      .map(([name, count]) => ({ name, count }))
  }, [subjectScoped])

  const activeBookFilter =
    bookFilter && workbookChips.some((c) => c.name === bookFilter) ? bookFilter : null

  const filteredAndSorted = useMemo(() => {
    const q = searchQuery.trim().toLowerCase()
    const list = subjectScoped.filter((exam) => {
      const meta = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)
      if (activeBookFilter && meta.bookName !== activeBookFilter) {
        return false
      }
      if (!q) return true
      const sub = SUBJECTS[exam.subject]
      return (
        exam.title.toLowerCase().includes(q) ||
        meta.bookName.toLowerCase().includes(q) ||
        sub.name.toLowerCase().includes(q) ||
        sub.shortName.toLowerCase().includes(q) ||
        exam.examDate.includes(q)
      )
    })

    return [...list].sort((a, b) => {
      if (sortMode === 'recent') {
        return b.updatedAt - a.updatedAt
      }
      if (sortMode === 'date_desc') {
        return b.examDate.localeCompare(a.examDate) || b.updatedAt - a.updatedAt
      }
      if (sortMode === 'book_asc') {
        const ma = inferWorkbookMeta(a.title, a.bookName, a.roundNumber)
        const mb = inferWorkbookMeta(b.title, b.bookName, b.roundNumber)
        const bookCmp = ma.bookName.localeCompare(mb.bookName, 'zh-Hant', { numeric: true })
        if (bookCmp !== 0) return bookCmp
        const ra = ma.roundNumber ?? Number.MAX_SAFE_INTEGER
        const rb = mb.roundNumber ?? Number.MAX_SAFE_INTEGER
        if (ra !== rb) return ra - rb
        return a.title.localeCompare(b.title, 'zh-Hant', { numeric: true })
      }
      if (sortMode === 'score_desc' || sortMode === 'score_asc') {
        const sa = getComparableScoreRatio(a)
        const sb = getComparableScoreRatio(b)
        if (sa === null && sb === null) return b.updatedAt - a.updatedAt
        if (sa === null) return 1
        if (sb === null) return -1
        if (sa !== sb) return sortMode === 'score_desc' ? sb - sa : sa - sb
        return b.updatedAt - a.updatedAt
      }
      return b.updatedAt - a.updatedAt
    })
  }, [subjectScoped, activeBookFilter, searchQuery, sortMode])

  const activeSortOption = SORT_OPTIONS.find((o) => o.id === sortMode) ?? SORT_OPTIONS[0]

  const openExamPrimary = (exam: ExamRecord) => {
    onNavigate(
      exam.status === 'graded'
        ? { page: 'result', examId: exam.id }
        : { page: 'take', examId: exam.id },
    )
  }

  return (
    <div
      className={
        embedded
          ? 'space-y-3.5'
          : 'mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-3.5'
      }
    >
      {!embedded && (
        <header className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => (onBack ? onBack() : onNavigate({ page: 'home' }))}
              aria-label="Back"
              className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
            >
              <ArrowLeft className="h-5 w-5 shrink-0" />
            </button>
            <div className="flex items-baseline gap-2">
              <h1 className="text-2xl font-extrabold tracking-tight text-[#F4F4F6] leading-tight">
                History
              </h1>
              <span className="text-sm font-bold text-[#8E9297] tabular-nums">
                {filteredAndSorted.length}
              </span>
            </div>
          </div>
          <button
            type="button"
            onClick={() => onNavigate({ page: 'create' })}
            className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black"
          >
            <FilePlus2 className="h-4 w-4 shrink-0" />
            <span>New</span>
          </button>
        </header>
      )}

      {/* Search + Sort Row */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9297]" />
          <input
            type="search"
            aria-label="Search workbooks"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="Search exams"
            className="w-full min-h-[46px] rounded-2xl border-0 bg-[#151519] pl-10 pr-11 py-2.5 text-base font-semibold text-[#F4F4F6] placeholder:text-[#71717A] outline-none ring-1 ring-white/[0.06] focus:ring-white/30"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="Clear search"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          aria-label="Change sort order"
          aria-expanded={showSortMenu}
          onClick={() => setShowSortMenu((v) => !v)}
          className={`tap-target shrink-0 inline-flex items-center gap-1.5 rounded-2xl px-3.5 py-2.5 text-xs font-bold transition-colors ${
            showSortMenu || sortMode !== 'recent'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'bg-[#151519] text-[#D4D4D8]'
          }`}
        >
          <ArrowUpDown className="h-4 w-4 shrink-0" />
          <span>{activeSortOption.shortLabel}</span>
        </button>
      </div>

      {/* Expandable 1-Tap Sort Pills */}
      {showSortMenu && (
        <div className="animate-question-in card-apple p-2.5 flex flex-wrap gap-1.5" role="group" aria-label="Sort order">
          {SORT_OPTIONS.map((opt) => {
            const active = sortMode === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  setSortMode(opt.id)
                  setShowSortMenu(false)
                }}
                className={`min-h-[40px] flex-1 min-w-[92px] rounded-xl px-3 py-2 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-white text-black'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}

      {/* Subject Filter Chips */}
      <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
        <button
          type="button"
          onClick={() => {
            setSubjectFilter('all')
            setBookFilter(null)
          }}
          className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
            subjectFilter === 'all'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'bg-[#16161A] text-[#A1A1AA]'
          }`}
        >
          All ({exams.length})
        </button>
        {SUBJECT_LIST.map((s) => {
          const cnt = exams.filter((e) => e.subject === s.id).length
          return (
            <button
              key={s.id}
              type="button"
              onClick={() => {
                setSubjectFilter(s.id)
                setBookFilter(null)
              }}
              className={`min-h-[40px] shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors ${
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

      {/* 1-Tap Workbook Quick-Search Chips */}
      {workbookChips.length > 1 && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="Quick workbook filter">
          <button
            type="button"
            onClick={() => setBookFilter(null)}
            className={`min-h-[36px] shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold ${
              activeBookFilter === null
                ? 'bg-white/[0.12] text-[#F4F4F6]'
                : 'bg-[#16161A] text-[#8E9297]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>All Books</span>
          </button>
          {workbookChips.map((chip) => {
            const active = activeBookFilter === chip.name
            return (
              <button
                key={chip.name}
                type="button"
                onClick={() => setBookFilter(active ? null : chip.name)}
                className={`min-h-[36px] shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#F4F4F6] text-[#09090B]'
                    : 'bg-[#16161A] text-[#A1A1AA]'
                }`}
              >
                {chip.name} ({chip.count})
              </button>
            )
          })}
        </div>
      )}

      {/* Compact Exam List */}
      {filteredAndSorted.length === 0 ? (
        <div className="card-apple p-8 text-center space-y-3">
          <p className="text-base font-bold text-[#8E9297]">
            {searchQuery || activeBookFilter ? 'No matching records' : 'No exam records yet'}
          </p>
          {searchQuery || activeBookFilter ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setBookFilter(null)
              }}
              className="tap-target rounded-full bg-[#1C1C21] px-5 py-2.5 text-sm font-bold text-[#F4F4F6]"
            >
              Clear
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'create' })}
              className="tap-target rounded-full bg-[#F4F4F6] px-6 py-3 text-sm font-bold text-[#09090B]"
            >
              Start New Exam
            </button>
          )}
        </div>
      ) : (
        <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
          {filteredAndSorted.map((exam) => {
            const meta = SUBJECTS[exam.subject]
            const wbMeta = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)
            const titleHasRound = parseWorkbookTitle(exam.title).roundNumber !== undefined
            const timeInfo = describeExamTimeSpent(exam)
            const gradable = getGradableQuestions(exam.questions)
            const answered = gradable.filter((q) => isAnswerFilled(q.userAnswer)).length
            const isGraded = exam.status === 'graded' && Boolean(exam.summary)
            const scoreLabel =
              isGraded && exam.summary
                ? exam.subject === 'science' &&
                  exam.summary.scaledScore !== undefined &&
                  exam.summary.maxPoints !== 128
                  ? `${exam.summary.scaledScore}/128`
                  : `${exam.summary.earnedPoints}/${exam.summary.maxPoints}`
                : null

            return (
              <article
                key={exam.id}
                className="flex items-center gap-1 pl-3.5 pr-1.5 py-2.5 hover:bg-white/[0.025] transition-colors"
              >
                <button
                  type="button"
                  onClick={() => openExamPrimary(exam)}
                  className="tap-target min-w-0 flex-1 flex items-center justify-between gap-2.5 text-left py-0.5"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className={`shrink-0 rounded-md px-2 py-0.5 text-[11px] font-bold ${meta.pillClass}`}
                      >
                        {meta.shortName}
                      </span>
                      <h2 className="truncate text-[15px] font-extrabold text-[#F4F4F6]">
                        {exam.title}
                      </h2>
                    </div>
                    <div className="mt-0.5 flex items-center gap-x-2 gap-y-0.5 flex-wrap text-xs text-[#8E9297] tabular-nums">
                      <span>{exam.examDate}</span>
                      {wbMeta.roundLabel && !titleHasRound && (
                        <span>· {wbMeta.roundLabel}</span>
                      )}
                      {!isGraded && (
                        <span>
                          · {answered}/{gradable.length}
                        </span>
                      )}
                      <span
                        data-testid="history-time-spent"
                        className={`inline-flex items-center gap-1 font-semibold ${
                          timeInfo.isOvertime || timeInfo.isTimeUpStop
                            ? 'text-[#F87171]'
                            : timeInfo.hasTime
                              ? 'text-[#A1A1AA]'
                              : 'text-[#71717A]'
                        }`}
                      >
                        <span>·</span>
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          {timeInfo.isTimeUpStop
                            ? `${timeInfo.durationLabel} · Time's Up`
                            : timeInfo.compactBadgeLabel}
                        </span>
                      </span>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    {isGraded && exam.summary ? (
                      <div className="text-right">
                        <div className="text-sm font-extrabold text-[#4ADE80] leading-tight">
                          {scoreLabel}
                        </div>
                        <div className="text-[11px] font-semibold text-[#8E9297]">
                          {exam.summary.accuracy}%
                        </div>
                      </div>
                    ) : (
                      <span className="rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-bold text-white">
                        In Progress
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-[#48484A]" />
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`More actions for ${exam.title}`}
                  onClick={() => setActionTarget(exam)}
                  className="tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-xl text-[#8E8E93] hover:bg-white/8"
                >
                  <MoreHorizontal className="h-5 w-5 shrink-0" />
                </button>
              </article>
            )
          })}
        </div>
      )}

      {/* Action Sheet */}
      {actionTarget &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-label="Exam actions"
            onClick={() => setActionTarget(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-sm rounded-[28px] bg-[#111111] border border-white/14 p-4 space-y-2 shadow-2xl safe-pb"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2 pb-1">
                <div className="text-xs font-bold text-[#8E9297] tabular-nums">
                  {SUBJECTS[actionTarget.subject].name} · {actionTarget.examDate} ·{' '}
                  {describeExamTimeSpent(actionTarget).compactBadgeLabel}
                </div>
                <div className="truncate text-base font-extrabold text-[#F4F4F6]">
                  {actionTarget.title}
                </div>
              </div>

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  openExamPrimary(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#1C1C21] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
              >
                <Play className="h-4 w-4 shrink-0 text-white" />
                <span>{actionTarget.status === 'graded' ? 'View Result' : 'Resume Exam'}</span>
              </button>

              {actionTarget.status === 'graded' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = actionTarget
                    setActionTarget(null)
                    onNavigate({ page: 'take', examId: target.id })
                  }}
                  className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#1C1C21] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
                >
                  <Pencil className="h-4 w-4 shrink-0 text-white" />
                  <span>Edit Answers</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  onNavigate({ page: 'answerKey', examId: target.id })
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#1C1C21] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
              >
                <Edit3 className="h-4 w-4 shrink-0 text-[#3B96F3]" />
                <span>Answer Key</span>
              </button>

              <button
                type="button"
                id="history-action-set-time-btn"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  setEditTimeTarget(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#1C1C21] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
              >
                <Clock className="h-4 w-4 shrink-0 text-[#60A5FA]" />
                <span>Set Time Spent</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  setRenameTarget(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#1C1C21] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
              >
                <Pencil className="h-4 w-4 shrink-0 text-[#A1A1AA]" />
                <span>Rename</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  setDeleteTarget(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#EA4335]/[0.15] px-4 py-3 text-sm font-bold text-[#F87171]"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>Delete</span>
              </button>

              <button
                type="button"
                onClick={() => setActionTarget(null)}
                className="tap-target w-full rounded-2xl bg-white/10 py-3 text-sm font-bold text-[#D4D4D8] mt-1"
              >
                Cancel
              </button>
            </div>
          </div>,
          document.body,
        )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="Delete exam record?"
        description={`This deletes "${deleteTarget?.title ?? ''}" and its wrong-question entries.`}
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteExam(deleteTarget.id)
          }
          setDeleteTarget(null)
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      <RenameDialog
        open={Boolean(renameTarget)}
        title="Rename Exam"
        label="Title"
        initialValue={renameTarget?.title ?? ''}
        onConfirm={async (nextTitle) => {
          if (renameTarget) {
            await renameExam(renameTarget.id, nextTitle)
          }
          setRenameTarget(null)
        }}
        onCancel={() => setRenameTarget(null)}
      />

      <EditExamTimeDialog
        open={Boolean(editTimeTarget)}
        exam={editTimeTarget}
        onSave={async (res) => {
          if (editTimeTarget) {
            await updateExamTimeSpent(editTimeTarget.id, res)
          }
          setEditTimeTarget(null)
        }}
        onCancel={() => setEditTimeTarget(null)}
      />
    </div>
  )
}
