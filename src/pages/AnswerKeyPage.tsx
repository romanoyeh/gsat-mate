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
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { LiquidGlassVoiceBar } from '../components/LiquidGlassVoiceBar'
import { MathKeypad } from '../components/MathKeypad'
import { QuickQuestionConfigBar } from '../components/QuickQuestionConfigBar'
import { SUBJECTS } from '../data/subjects'
import { updateQuestionConfigInExam, updateQuestionCorrectAnswer } from '../db/database'
import type { AnswerValue, AppSettings, ExamRecord, QuestionConfig } from '../types/exam'
import {
  formatAnswerDisplay,
  getGradableQuestions,
  gradeQuestion,
  isAnswerFilled,
} from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'
import type { VoiceAction } from '../utils/voiceParser'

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
    const firstMissing = gradableQuestions.findIndex((q) => !isAnswerFilled(q.correctAnswer))
    return firstMissing >= 0 ? firstMissing : 0
  })
  const [showTypeBar, setShowTypeBar] = useState<boolean>(exam.subject === 'science')
  const [liveCompare, setLiveCompare] = useState<boolean>(true)
  const [showGrid, setShowGrid] = useState<boolean>(false)
  const [confirmIncompleteOpen, setConfirmIncompleteOpen] = useState<boolean>(false)
  const [grading, setGrading] = useState<boolean>(false)

  const idx = Math.min(rawIdx, Math.max(0, gradableQuestions.length - 1))
  const current = gradableQuestions[idx]
  const enteredCount = gradableQuestions.filter((q) => isAnswerFilled(q.correctAnswer)).length
  const missingCount = gradableQuestions.length - enteredCount
  const subjectMeta = SUBJECTS[exam.subject]

  const moveNext = () => {
    if (idx < gradableQuestions.length - 1) {
      setRawIdx(idx + 1)
    }
  }

  const handleCorrectAnswerChange = async (nextVal: AnswerValue | null) => {
    if (!current) return
    await updateQuestionCorrectAnswer(exam.id, current.id, nextVal)

    if (
      current.type === 'single' &&
      nextVal !== null &&
      settings.autoAdvanceAnswerKey &&
      idx < gradableQuestions.length - 1
    ) {
      window.setTimeout(() => {
        setRawIdx((prev) =>
          prev === idx && prev < gradableQuestions.length - 1 ? prev + 1 : prev,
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

  const handleVoiceAction = async (action: VoiceAction) => {
    if (!current) return
    if (action.kind === 'next') {
      moveNext()
      return
    }
    if (action.kind === 'prev') {
      if (idx > 0) setRawIdx(idx - 1)
      return
    }
    if (action.kind === 'clear') {
      await handleCorrectAnswerChange(null)
      return
    }
    if (action.kind === 'set_type') {
      await handleChangeQuestionConfig({ type: action.questionType })
      return
    }
    if (action.kind === 'answer') {
      if (action.value.kind === 'math_fill' && current.correctAnswer?.kind === 'math_fill') {
        await handleCorrectAnswerChange({
          kind: 'math_fill',
          fields: { ...current.correctAnswer.fields, ...action.value.fields },
        })
      } else {
        await handleCorrectAnswerChange(action.value)
      }
    }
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
          className="tap-target rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
        >
          返回答案卡
        </button>
      </div>
    )
  }

  const firstMathFieldId = current.subFields?.[0]?.id ?? 'main'

  return (
    <div className="mx-auto w-full max-w-xl min-h-dvh flex flex-col">
      {/* Sticky Frosted Header */}
      <header className="ios-glass-header sticky top-0 z-20 px-4 pb-2.5 pt-3 safe-pt space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToTake}
            aria-label="返回"
            className="liquid-glass-orb tap-target flex h-11 w-11 items-center justify-center rounded-full text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="truncate text-sm font-extrabold text-black dark:text-white">
              {subjectMeta.shortName} • 標準答案
            </div>
            <div className="text-xs font-bold text-[#248A3D] dark:text-[#30D158] tabular-nums">
              {enteredCount} / {gradableQuestions.length}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLiveCompare((v) => !v)}
            aria-label="即時比對"
            className={`tap-target flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold border ${
              liveCompare
                ? 'border-[#0A84FF]/35 bg-[#007AFF]/14 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF]'
                : 'border-black/10 dark:border-white/12 bg-white/70 dark:bg-white/8 text-neutral-500 dark:text-[#8E8E93]'
            }`}
          >
            {liveCompare ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
            <div
              className="h-full rounded-full bg-[#34C759] dark:bg-[#30D158] transition-all duration-200"
              style={{
                width: `${Math.round((enteredCount / Math.max(1, gradableQuestions.length)) * 100)}%`,
              }}
            />
          </div>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className="shrink-0 font-bold text-[#007AFF] dark:text-[#64D2FF] pl-2"
          >
            {showGrid ? '收合' : '跳題'}
          </button>
        </div>
      </header>

      <main className="flex-1 px-4 pt-4 pb-44 space-y-4">
        {showGrid && (
          <div className="card-apple p-3.5">
            <div className="grid grid-cols-5 gap-2">
              {gradableQuestions.map((q, i) => {
                const hasKey = isAnswerFilled(q.correctAnswer)
                const isCur = i === idx
                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      setRawIdx(i)
                      setShowGrid(false)
                    }}
                    className={`tap-target flex flex-col items-center justify-center rounded-xl border-2 py-2 text-xs font-bold ${
                      hasKey
                        ? 'border-[#34C759] dark:border-[#30D158] bg-[#34C759]/12 dark:bg-[#30D158]/18 text-[#248A3D] dark:text-[#30D158]'
                        : 'border-black/8 dark:border-white/12 bg-white/70 dark:bg-white/8 text-neutral-600 dark:text-neutral-300'
                    } ${isCur ? 'ring-2 ring-black dark:ring-white' : ''}`}
                  >
                    <span className="text-sm font-extrabold">
                      {q.number}
                      {q.type === 'multi' && (
                        <span className="ml-0.5 text-[10px] text-[#007AFF] dark:text-[#64D2FF]">
                          多
                        </span>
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

        <div className="card-apple p-5 space-y-4">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-baseline gap-2.5">
              <h2 className="text-3xl font-extrabold tracking-tight text-black dark:text-white tabular-nums">
                {current.number}
              </h2>
              <span className="rounded-full bg-[#34C759]/15 dark:bg-[#30D158]/20 px-2.5 py-0.5 text-xs font-bold text-[#248A3D] dark:text-[#30D158]">
                解答
              </span>
            </div>

            {exam.subject !== 'science' && (
              <button
                type="button"
                onClick={() => setShowTypeBar((v) => !v)}
                className="tap-target inline-flex items-center gap-1 rounded-full bg-black/6 dark:bg-white/10 px-3 py-1.5 text-xs font-bold text-neutral-700 dark:text-neutral-200"
              >
                <SlidersHorizontal className="h-3.5 w-3.5" />
                題型
              </button>
            )}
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
            <div className="rounded-2xl bg-black/5 dark:bg-white/6 px-4 py-2.5 flex items-center justify-between gap-2 text-sm">
              <div>
                <span className="text-neutral-500 dark:text-[#8E8E93]">作答：</span>
                <strong className="text-black dark:text-white">
                  {formatAnswerDisplay(current.userAnswer, current)}
                </strong>
              </div>
              {liveResult && (
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-xs font-bold ${
                    liveResult.verdict === 'correct'
                      ? 'bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]'
                      : liveResult.verdict === 'partial'
                        ? 'bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 text-[#C26900] dark:text-[#FF9F0A]'
                        : liveResult.verdict === 'needs_manual'
                          ? 'bg-[#007AFF]/15 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF]'
                          : 'bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]'
                  }`}
                >
                  {liveResult.verdict === 'correct' && <CheckCircle2 className="h-3.5 w-3.5" />}
                  {liveResult.verdict === 'wrong' && <XCircle className="h-3.5 w-3.5" />}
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
              )}
            </div>
          )}

          {current.type === 'math_fill' ? (
            <MathKeypad
              subFields={current.subFields ?? [{ id: 'main', label: current.number }]}
              value={current.correctAnswer}
              onChange={handleCorrectAnswerChange}
              defaultMode={settings.defaultMathInputMode}
              hapticEnabled={settings.hapticFeedback}
            />
          ) : (
            <AnswerChoicePad
              mode={current.type === 'multi' ? 'multi' : 'single'}
              optionCount={current.optionCount}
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
                className="tap-target w-full rounded-full bg-black dark:bg-white px-5 py-3.5 text-base font-bold text-white dark:text-black flex items-center justify-center gap-2"
              >
                <Check className="h-5 w-5" />
                下一題
              </button>
            )}
        </div>

        {/* Liquid Glass Voice Pill for hands-free answer key dictation */}
        <div className="flex justify-center">
          <LiquidGlassVoiceBar
            questionType={current.type}
            optionCount={current.optionCount}
            activeMathFieldId={firstMathFieldId}
            hapticEnabled={settings.hapticFeedback}
            onVoiceAction={(action) => void handleVoiceAction(action)}
          />
        </div>
      </main>

      <footer className="ios-glass-bar fixed inset-x-0 bottom-0 z-20 px-4 pt-3 safe-bottom-nav">
        <div className="mx-auto max-w-xl space-y-2">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setRawIdx(idx - 1)
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-full bg-black/8 dark:bg-white/12 py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-4 w-4" />
              上一題
            </button>
            <button
              type="button"
              disabled={idx >= gradableQuestions.length - 1}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                moveNext()
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-full bg-black/8 dark:bg-white/12 py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
            >
              下一題
              <ChevronRight className="h-4 w-4" />
            </button>
          </div>

          <button
            type="button"
            id="start-grading-btn"
            disabled={grading}
            onClick={handleStartGradingClick}
            className="tap-target w-full rounded-full bg-[#34C759] dark:bg-[#30D158] px-6 py-4 text-lg font-extrabold text-white dark:text-black flex items-center justify-center gap-2"
          >
            <Sparkles className="h-5 w-5" />
            {grading
              ? '批改中…'
              : missingCount === 0
                ? '開始批改'
                : `開始批改（剩 ${missingCount} 題）`}
          </button>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmIncompleteOpen}
        title={`尚餘 ${missingCount} 題未填解答`}
        description="確定先批改嗎？之後可隨時補填。"
        confirmLabel="立即批改"
        cancelLabel="繼續輸入"
        onConfirm={async () => {
          setConfirmIncompleteOpen(false)
          setGrading(true)
          await onGradeExam()
        }}
        onCancel={() => setConfirmIncompleteOpen(false)}
      />
    </div>
  )
}
