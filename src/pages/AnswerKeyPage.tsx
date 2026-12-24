import {
  ArrowLeft,
  Check,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Eye,
  EyeOff,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  XCircle,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { MathKeypad } from '../components/MathKeypad'
import { QuickQuestionConfigBar } from '../components/QuickQuestionConfigBar'
import { buildMathSubFields, getOptionStyleForSubject, SUBJECTS } from '../data/subjects'
import {
  canDeleteQuestionFromExam,
  deleteQuestionFromExam,
  updateQuestionConfigInExam,
  updateQuestionCorrectAnswer,
} from '../db/database'
import type { AnswerValue, AppSettings, ExamRecord, QuestionConfig } from '../types/exam'
import {
  formatAnswerDisplay,
  getGradableQuestions,
  gradeQuestion,
  isAnswerFilled,
  isQuestionAnswerComplete,
} from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'

interface AnswerKeyPageProps {
  exam: ExamRecord
  settings: AppSettings
  onBackToTake: () => void
  onGradeExam: () => Promise<void>
}

export function AnswerKeyPage({
  exam,
  settings,
  onBackToTake,
  onGradeExam,
}: AnswerKeyPageProps) {
  const gradableQuestions = getGradableQuestions(exam.questions)
  const [rawIdx, setRawIdx] = useState<number>(() => {
    const firstMissing = gradableQuestions.findIndex(
      (q) => !isQuestionAnswerComplete(q.correctAnswer, q),
    )
    return firstMissing >= 0 ? firstMissing : 0
  })
  const [showTypeBar, setShowTypeBar] = useState<boolean>(exam.subject === 'science')
  const [liveCompare, setLiveCompare] = useState<boolean>(true)
  const [showGrid, setShowGrid] = useState<boolean>(false)
  const [confirmIncompleteOpen, setConfirmIncompleteOpen] = useState<boolean>(false)
  const [deleteTarget, setDeleteTarget] = useState<QuestionConfig | null>(null)
  const [grading, setGrading] = useState<boolean>(false)
  const autoAdvanceTimerRef = useRef<number | null>(null)

  useEffect(() => {
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current)
      }
    }
  }, [])

  const idx = Math.min(rawIdx, Math.max(0, gradableQuestions.length - 1))
  const current = gradableQuestions[idx]
  const enteredCount = gradableQuestions.filter((q) =>
    isQuestionAnswerComplete(q.correctAnswer, q),
  ).length
  const missingCount = gradableQuestions.length - enteredCount
  const subjectMeta = SUBJECTS[exam.subject]

  const moveNext = () => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current)
      autoAdvanceTimerRef.current = null
    }
    if (idx < gradableQuestions.length - 1) {
      setRawIdx(idx + 1)
    }
  }

  const handleCorrectAnswerChange = async (nextVal: AnswerValue | null) => {
    if (!current) return
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current)
      autoAdvanceTimerRef.current = null
    }
    await updateQuestionCorrectAnswer(exam.id, current.id, nextVal)

    if (
      current.type === 'single' &&
      nextVal !== null &&
      settings.autoAdvanceAnswerKey &&
      idx < gradableQuestions.length - 1
    ) {
      const targetIdx = idx
      autoAdvanceTimerRef.current = window.setTimeout(() => {
        autoAdvanceTimerRef.current = null
        setRawIdx((prev) =>
          prev === targetIdx && prev < gradableQuestions.length - 1 ? prev + 1 : prev,
        )
      }, 160)
    }
  }

  const handleChangeQuestionConfig = async (
    patch: Partial<Pick<QuestionConfig, 'type' | 'optionCount' | 'points' | 'includeInScore'>>,
  ) => {
    if (!current) return
    await updateQuestionConfigInExam(exam.id, current.id, patch)
  }

  const handleStartGradingClick = async () => {
    triggerHaptic(settings.hapticFeedback)
    if (missingCount > 0) {
      setConfirmIncompleteOpen(true)
      return
    }
    setGrading(true)
    await onGradeExam()
  }

  const liveResult =
    liveCompare && current && isAnswerFilled(current.correctAnswer)
      ? gradeQuestion(current, {
          multiChoiceScoringMode: exam.multiChoiceScoringMode,
          mathEquivalentMode: exam.mathEquivalentMode,
        })
      : null

  if (!current) {
    return (
      <div className="p-6 text-center">
        <button
          type="button"
          onClick={onBackToTake}
          className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
        >
          返回答案卡
        </button>
      </div>
    )
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Pinned Top Header */}
      <header className="ios-glass-header shrink-0 z-20 px-4 pb-2.5 pt-3 safe-pt">
        <div className="mx-auto w-full max-w-xl space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={onBackToTake}
            aria-label="返回"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="truncate text-sm font-extrabold text-black dark:text-white">
              {subjectMeta.shortName} • 標準答案
            </div>
            <div className="text-xs font-bold text-[#409CFF] tabular-nums">
              {enteredCount} / {gradableQuestions.length}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLiveCompare((v) => !v)}
            aria-label="即時比對"
            className={`tap-target shrink-0 flex h-11 w-11 items-center justify-center rounded-full border ${
              liveCompare
                ? 'border-white/40 bg-white/14 text-white'
                : 'border-black/10 dark:border-white/12 bg-white dark:bg-[#1C1C1E] text-neutral-500 dark:text-[#8E8E93]'
            }`}
          >
            {liveCompare ? <Eye className="h-5 w-5" /> : <EyeOff className="h-5 w-5" />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-3 text-xs">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
            <div
              className="h-full rounded-full bg-[#0A84FF] transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
              style={{
                width: `${Math.round((enteredCount / Math.max(1, gradableQuestions.length)) * 100)}%`,
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className="min-h-[38px] shrink-0 rounded-full bg-[#1C1C1E] border border-white/14 px-3.5 py-1.5 text-xs font-bold text-white"
          >
            {showGrid ? '收合' : '跳題'}
          </button>
        </div>
        </div>
      </header>

      <main className="app-scroll-pane">
        <div className="mx-auto w-full max-w-xl px-4 pt-4 pb-6 space-y-4">
        {showGrid && (
          <div className="animate-question-in card-apple p-3.5">
            <div className="grid grid-cols-5 gap-2">
              {gradableQuestions.map((q, i) => {
                const hasKey = isQuestionAnswerComplete(q.correctAnswer, q)
                const isCur = i === idx
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setRawIdx(i)
                      setShowGrid(false)
                    }}
                    className={`tap-target flex flex-col items-center justify-center gap-0.5 rounded-xl border-2 py-2 px-1 text-xs font-bold ${
                      hasKey
                        ? 'border-[#0A84FF] bg-[#0A84FF]/16 text-[#409CFF]'
                        : 'border-white/10 bg-[#1C1C1E] text-zinc-300'
                    } ${isCur ? 'ring-2 ring-white' : ''}`}
                  >
                    <span className="inline-flex items-center gap-0.5 text-sm font-extrabold">
                      <span>{q.number}</span>
                      {q.type === 'multi' && (
                        <span className="text-[10px] text-white">多</span>
                      )}
                    </span>
                    <span className="truncate max-w-full px-1 text-[10px] opacity-85">
                      {hasKey ? formatAnswerDisplay(q.correctAnswer, q) : '—'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <div key={current.id} className="animate-question-in card-apple p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-3xl font-extrabold tracking-tight text-black dark:text-white tabular-nums">
                {current.number}
              </h2>
              <span className="rounded-lg bg-[#0A84FF]/18 px-2.5 py-0.5 text-xs font-bold text-[#409CFF]">
                解答
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {exam.subject !== 'science' && (
                <button
                  type="button"
                  onClick={() => setShowTypeBar((v) => !v)}
                  className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-black/6 dark:bg-[#2C2C2E] px-3 py-1.5 text-xs font-bold text-neutral-700 dark:text-neutral-200"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                  <span>題型</span>
                </button>
              )}
              {canDeleteQuestionFromExam(exam, current.id) && (
                <button
                  type="button"
                  aria-label={`刪除第 ${current.number} 題`}
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setDeleteTarget(current)
                  }}
                  className="tap-target shrink-0 flex h-10 w-10 items-center justify-center rounded-xl bg-[#FF453A]/18 text-[#FF453A]"
                >
                  <Trash2 className="h-4 w-4 shrink-0" />
                </button>
              )}
            </div>
          </div>

          {showTypeBar && (
            <QuickQuestionConfigBar
              subject={exam.subject}
              question={current}
              hapticEnabled={settings.hapticFeedback}
              compact
              onChangeConfig={handleChangeQuestionConfig}
            />
          )}

          {liveCompare && (
            <div className="rounded-2xl bg-black/5 dark:bg-[#2C2C2E] px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
              <div className="min-w-0 truncate">
                <span className="text-neutral-500 dark:text-[#8E8E93]">作答：</span>
                <strong className="text-black dark:text-white">
                  {formatAnswerDisplay(current.userAnswer, current)}
                </strong>
              </div>
              {liveResult && (
                <span
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    liveResult.verdict === 'correct'
                      ? 'bg-[#0A84FF]/18 text-[#409CFF]'
                      : liveResult.verdict === 'partial'
                        ? 'bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 text-[#C26900] dark:text-[#FF9F0A]'
                        : liveResult.verdict === 'needs_manual'
                          ? 'bg-white/15 text-white'
                          : 'bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]'
                  }`}
                >
                  {liveResult.verdict === 'correct' && (
                    <CheckCircle2 className="h-3.5 w-3.5 shrink-0" />
                  )}
                  {liveResult.verdict === 'wrong' && <XCircle className="h-3.5 w-3.5 shrink-0" />}
                  <span>
                    {liveResult.verdict === 'correct'
                      ? '正確'
                      : liveResult.verdict === 'partial'
                        ? '部分'
                        : liveResult.verdict === 'needs_manual'
                          ? '待確認'
                          : liveResult.verdict === 'unanswered'
                            ? '未答'
                            : '錯誤'}
                  </span>
                </span>
              )}
            </div>
          )}

          {current.type === 'math_fill' ? (
            <MathKeypad
              subFields={current.subFields ?? buildMathSubFields(current.number, 1)}
              value={current.correctAnswer}
              onChange={handleCorrectAnswerChange}
              onChangeSubFieldCount={(nextCount) => {
                void updateQuestionConfigInExam(exam.id, current.id, {
                  subFields: buildMathSubFields(current.number, nextCount),
                })
              }}
              defaultMode={settings.defaultMathInputMode}
              hapticEnabled={settings.hapticFeedback}
            />
          ) : (
            <AnswerChoicePad
              mode={current.type === 'multi' ? 'multi' : 'single'}
              optionCount={current.optionCount}
              optionStyle={getOptionStyleForSubject(exam.subject)}
              value={current.correctAnswer}
              onChange={handleCorrectAnswerChange}
              hapticEnabled={settings.hapticFeedback}
            />
          )}

          {(current.type === 'multi' || current.type === 'math_fill') &&
            idx < gradableQuestions.length - 1 && (
              <button
                type="button"
                id="answer-key-confirm-next"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  moveNext()
                }}
                className="tap-target w-full rounded-2xl bg-black dark:bg-white px-5 py-3.5 text-base font-bold text-white dark:text-black flex items-center justify-center gap-2"
              >
                <Check className="h-5 w-5 shrink-0" />
                <span>下一題</span>
              </button>
            )}
        </div>
        </div>
      </main>

      <footer className="ios-glass-bar shrink-0 w-full z-20 px-4 pt-2 safe-bottom-nav">
        <div className="mx-auto max-w-xl space-y-2">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setRawIdx(idx - 1)
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-black/8 dark:bg-[#2C2C2E] py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4 shrink-0" />
              <span>上一題</span>
            </button>
            <button
              type="button"
              disabled={idx >= gradableQuestions.length - 1}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                moveNext()
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-black/8 dark:bg-[#2C2C2E] py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
            >
              <span>下一題</span>
              <ChevronRight className="h-4 w-4 shrink-0" />
            </button>
          </div>

          <button
            type="button"
            id="start-grading-btn"
            disabled={grading}
            onClick={handleStartGradingClick}
            className="tap-target w-full rounded-2xl bg-[#0A84FF] px-6 py-4 text-lg font-extrabold text-white flex items-center justify-center gap-2"
          >
            <Sparkles className="h-5 w-5 shrink-0" />
            <span>
              {grading
                ? '批改中…'
                : exam.status === 'graded'
                  ? missingCount === 0
                    ? '完成並回報告'
                    : `完成並回報告（剩 ${missingCount} 題未填）`
                  : missingCount === 0
                    ? '開始批改'
                    : `開始批改（剩 ${missingCount} 題）`}
            </span>
          </button>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmIncompleteOpen}
        title={`尚餘 ${missingCount} 題未填解答`}
        description={
          exam.subject === 'science'
            ? '未填解答的題目會自動視為超綱／不存在（不計分），並依實際計分題數按比例換算為滿分 128 分。確定開始批改嗎？'
            : '未填解答的題目將自動視為不計分（之後仍可補填解答重新批改）。確定開始批改嗎？'
        }
        confirmLabel="立即批改"
        cancelLabel="繼續輸入"
        onConfirm={async () => {
          setConfirmIncompleteOpen(false)
          setGrading(true)
          await onGradeExam()
        }}
        onCancel={() => setConfirmIncompleteOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`刪除第 ${deleteTarget?.number ?? ''} 題？`}
        description="將永久移除此題與其作答紀錄，無法復原。"
        confirmLabel="刪除題目"
        cancelLabel="取消"
        danger
        onConfirm={async () => {
          if (!deleteTarget) return
          const targetId = deleteTarget.id
          setDeleteTarget(null)
          await deleteQuestionFromExam(exam.id, targetId)
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
