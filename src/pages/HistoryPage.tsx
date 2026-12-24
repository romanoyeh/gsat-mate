import {
  ArrowLeft,
  ArrowUpDown,
  BookOpen,
  ChevronRight,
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
import { RenameDialog } from '../components/RenameDialog'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { deleteExam, renameExam } from '../db/database'
import type { ExamRecord, SubjectId } from '../types/exam'
import { getGradableQuestions, inferWorkbookMeta, isAnswerFilled } from '../utils/gradingEngine'
import type { AppRoute } from './HomePage'

interface HistoryPageProps {
  exams: ExamRecord[]
  onNavigate: (route: AppRoute) => void
}

type SortMode = 'recent' | 'date_desc' | 'book_asc' | 'score_desc' | 'score_asc'

const SORT_OPTIONS: { id: SortMode; label: string; shortLabel: string }[] = [
  { id: 'recent', label: '最新修改', shortLabel: '最新' },
  { id: 'date_desc', label: '考試日期', shortLabel: '日期' },
  { id: 'book_asc', label: '題本／回數', shortLabel: '題本' },
  { id: 'score_desc', label: '分數高→低', shortLabel: '高分' },
  { id: 'score_asc', label: '分數低→高', shortLabel: '低分' },
]

function getComparableScoreRatio(exam: ExamRecord): number | null {
  if (exam.status !== 'graded' || !exam.summary || exam.summary.maxPoints <= 0) return null
  return exam.summary.earnedPoints / exam.summary.maxPoints
}

export function HistoryPage({ exams, onNavigate }: HistoryPageProps) {
  const [subjectFilter, setSubjectFilter] = useState<'all' | SubjectId>('all')
  const [bookFilter, setBookFilter] = useState<string | null>(null)
  const [searchQuery, setSearchQuery] = useState('')
  const [sortMode, setSortMode] = useState<SortMode>('recent')
  const [showSortMenu, setShowSortMenu] = useState(false)
  const [actionTarget, setActionTarget] = useState<ExamRecord | null>(null)
  const [deleteTarget, setDeleteTarget] = useState<ExamRecord | null>(null)
  const [renameTarget, setRenameTarget] = useState<ExamRecord | null>(null)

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

  // Distinct workbooks in current subject scope for 1-tap filtering without typing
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
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-3 safe-pt space-y-3.5">
      {/* Header */}
      <header className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'home' })}
            aria-label="返回"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
          >
            <ArrowLeft className="h-5 w-5 shrink-0" />
          </button>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white leading-tight">
              歷史模考
            </h1>
            <p className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
              共 {filteredAndSorted.length} 份
            </p>
          </div>
        </div>
        <button
          type="button"
          onClick={() => onNavigate({ page: 'create' })}
          className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white px-4 py-2 text-xs font-bold text-black"
        >
          <FilePlus2 className="h-4 w-4 shrink-0" />
          <span>新增</span>
        </button>
      </header>

      {/* Search + Sort Row */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-neutral-400 dark:text-[#8E8E93]" />
          <input
            type="search"
            aria-label="搜尋題本名稱"
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            placeholder="搜尋題本或考試名稱"
            className="w-full min-h-[46px] rounded-2xl border border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] pl-10 pr-11 py-2.5 text-sm font-semibold text-black dark:text-white placeholder:text-neutral-400 dark:placeholder:text-[#8E8E93] outline-none focus:border-white"
          />
          {searchQuery && (
            <button
              type="button"
              aria-label="清除搜尋"
              onClick={() => setSearchQuery('')}
              className="absolute right-1.5 top-1/2 -translate-y-1/2 flex h-9 w-9 items-center justify-center rounded-full bg-white/12 text-zinc-200"
            >
              <X className="h-4 w-4" />
            </button>
          )}
        </div>

        <button
          type="button"
          aria-label="切換排序方式"
          aria-expanded={showSortMenu}
          onClick={() => setShowSortMenu((v) => !v)}
          className={`tap-target shrink-0 inline-flex items-center gap-1.5 rounded-2xl border px-3.5 py-2.5 text-xs font-bold transition-colors ${
            showSortMenu || sortMode !== 'recent'
              ? 'border-white bg-white/14 text-white'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
          }`}
        >
          <ArrowUpDown className="h-4 w-4 shrink-0" />
          <span>{activeSortOption.shortLabel}</span>
        </button>
      </div>

      {/* Expandable 1-Tap Sort Pills */}
      {showSortMenu && (
        <div className="animate-question-in card-apple p-2.5 flex flex-wrap gap-1.5" role="group" aria-label="排序方式">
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
          className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border ${
            subjectFilter === 'all'
              ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
          }`}
        >
          全部 ({exams.length})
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
              style={
                subjectFilter === s.id
                  ? {
                      backgroundColor: `${s.accentColor}26`,
                      borderColor: s.accentColor,
                      color: s.accentColor,
                    }
                  : undefined
              }
              className={`min-h-[40px] shrink-0 rounded-full px-3.5 py-1.5 text-xs font-bold border ${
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

      {/* 1-Tap Workbook Quick-Search Chips (Zero Typing!) */}
      {workbookChips.length > 1 && (
        <div className="no-scrollbar flex items-center gap-1.5 overflow-x-auto pb-0.5" aria-label="快速篩選題本">
          <button
            type="button"
            onClick={() => setBookFilter(null)}
            className={`min-h-[36px] shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold border ${
              activeBookFilter === null
                ? 'border-black/20 dark:border-white/25 bg-black/8 dark:bg-white/14 text-black dark:text-white'
                : 'border-black/6 dark:border-white/8 bg-white/70 dark:bg-[#1C1C1E]/70 text-neutral-500 dark:text-[#8E8E93]'
            }`}
          >
            <BookOpen className="h-3.5 w-3.5 shrink-0" />
            <span>全部題本</span>
          </button>
          {workbookChips.map((chip) => {
            const active = activeBookFilter === chip.name
            return (
              <button
                key={chip.name}
                type="button"
                onClick={() => setBookFilter(active ? null : chip.name)}
                className={`min-h-[36px] shrink-0 rounded-xl px-3 py-1.5 text-xs font-bold border transition-colors ${
                  active
                    ? 'border-white bg-white text-black'
                    : 'border-black/6 dark:border-white/8 bg-white/70 dark:bg-[#1C1C1E]/70 text-neutral-700 dark:text-neutral-200'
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
          <p className="text-base font-bold text-neutral-500 dark:text-[#8E8E93]">
            {searchQuery || activeBookFilter ? '找不到符合的題本紀錄' : '尚無紀錄'}
          </p>
          {searchQuery || activeBookFilter ? (
            <button
              type="button"
              onClick={() => {
                setSearchQuery('')
                setBookFilter(null)
              }}
              className="tap-target rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-5 py-2.5 text-sm font-bold text-black dark:text-white"
            >
              清除篩選
            </button>
          ) : (
            <button
              type="button"
              onClick={() => onNavigate({ page: 'create' })}
              className="tap-target rounded-full bg-white px-6 py-3 text-sm font-bold text-black"
            >
              開始新模考
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-2">
          {filteredAndSorted.map((exam) => {
            const meta = SUBJECTS[exam.subject]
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
                className="card-apple flex items-center gap-1 pl-3.5 pr-1.5 py-2.5"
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
                      <h2 className="truncate text-[15px] font-extrabold text-black dark:text-white">
                        {exam.title}
                      </h2>
                    </div>
                    <div className="mt-0.5 flex items-center gap-2 text-xs text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                      <span>{exam.examDate}</span>
                      {!isGraded && (
                        <span>
                          ・{answered}/{gradable.length} 題
                        </span>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 tabular-nums">
                    {isGraded && exam.summary ? (
                      <div className="text-right">
                        <div className="text-sm font-extrabold text-[#34C77B] leading-tight">
                          {scoreLabel}
                        </div>
                        <div className="text-[11px] font-semibold text-neutral-400 dark:text-[#8E8E93]">
                          {exam.summary.accuracy}%
                        </div>
                      </div>
                    ) : (
                      <span className="rounded-full bg-white/14 px-2.5 py-1 text-[11px] font-bold text-white">
                        作答中
                      </span>
                    )}
                    <ChevronRight className="h-4 w-4 shrink-0 text-neutral-300 dark:text-[#48484A]" />
                  </div>
                </button>

                <button
                  type="button"
                  aria-label={`更多操作 ${exam.title}`}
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

      {/* iOS Action Sheet for Secondary Actions (Edit Key / Rename / Delete) */}
      {actionTarget &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-label="模考操作選單"
            onClick={() => setActionTarget(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-sm rounded-[28px] bg-[#111111] border border-white/14 p-4 space-y-2 shadow-2xl safe-pb"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="px-2 pb-1">
                <div className="text-xs font-bold text-neutral-400 dark:text-[#8E8E93]">
                  {SUBJECTS[actionTarget.subject].name}・{actionTarget.examDate}
                </div>
                <div className="truncate text-base font-extrabold text-black dark:text-white">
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
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-sm font-bold text-black dark:text-white"
              >
                <Play className="h-4 w-4 shrink-0 text-white" />
                <span>{actionTarget.status === 'graded' ? '查看批改報告' : '繼續作答'}</span>
              </button>

              {actionTarget.status === 'graded' && (
                <button
                  type="button"
                  onClick={() => {
                    const target = actionTarget
                    setActionTarget(null)
                    onNavigate({ page: 'take', examId: target.id })
                  }}
                  className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-sm font-bold text-black dark:text-white"
                >
                  <Pencil className="h-4 w-4 shrink-0 text-white" />
                  <span>修改當時作答</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  onNavigate({ page: 'answerKey', examId: target.id })
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-sm font-bold text-black dark:text-white"
              >
                <Edit3 className="h-4 w-4 shrink-0 text-[#3B96F3]" />
                <span>{actionTarget.status === 'graded' ? '修改標準答案' : '輸入標準答案'}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  setRenameTarget(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-sm font-bold text-black dark:text-white"
              >
                <Pencil className="h-4 w-4 shrink-0 text-neutral-600 dark:text-[#AEAEB2]" />
                <span>重新命名</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const target = actionTarget
                  setActionTarget(null)
                  setDeleteTarget(target)
                }}
                className="tap-target w-full flex items-center gap-3 rounded-2xl bg-[#EA4335]/18 px-4 py-3 text-sm font-bold text-[#EA4335]"
              >
                <Trash2 className="h-4 w-4 shrink-0" />
                <span>刪除此份紀錄</span>
              </button>

              <button
                type="button"
                onClick={() => setActionTarget(null)}
                className="tap-target w-full rounded-2xl bg-black/6 dark:bg-white/10 py-3 text-sm font-bold text-neutral-700 dark:text-neutral-200 mt-1"
              >
                取消
              </button>
            </div>
          </div>,
          document.body,
        )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title="刪除此份模考紀錄？"
        description={`確定要刪除「${deleteTarget?.title ?? ''}」嗎？此操作也會一併移除該次模考產生的錯題紀錄。`}
        confirmLabel="確定刪除"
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
        title="重新命名模考／題本"
        label="名稱（例如：刷霸 8）"
        initialValue={renameTarget?.title ?? ''}
        helperText="錯題本會自動同步更新名稱與歸類。"
        onConfirm={async (nextTitle) => {
          if (renameTarget) {
            await renameExam(renameTarget.id, nextTitle)
          }
          setRenameTarget(null)
        }}
        onCancel={() => setRenameTarget(null)}
      />
    </div>
  )
}
