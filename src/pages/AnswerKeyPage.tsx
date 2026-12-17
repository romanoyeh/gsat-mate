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
      <div className="p-6 text-center space-y-4">
        <p className="text-neutral-500 dark:text-[#8E8E93]">此模考沒有需要對答案的計分題。</p>
        <button
          type="button"
          onClick={onBackToTake}
          className="tap-target rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
        >
          返回答案卡
        </button>
      </div>
    )
  }

  return (
    <div className="mx-auto w-full max-w-xl min-h-dvh flex flex-col">
      {/* Sticky Frosted Header */}
      <header className="ios-glass-header sticky top-0 z-20 px-4 pb-3 pt-3 safe-pt space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToTake}
            aria-label="返回作答答案卡"
            className="tap-target flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="text-xs font-bold text-[#248A3D] dark:text-[#30D158]">
              快速輸入標準答案模式
            </div>
            <div className="truncate text-sm font-extrabold text-black dark:text-white">
              {subjectMeta.shortName} • {exam.title}
            </div>
          </div>

          <button
            type="button"
            onClick={() => setLiveCompare((v) => !v)}
            aria-label="切換即時比對顯示"
            className={`tap-target flex items-center gap-1 rounded-full px-3 py-2 text-xs font-bold border ${
              liveCompare
                ? 'border-[#0A84FF]/30 bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF]'
                : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#8E8E93]'
            }`}
          >
            {liveCompare ? <Eye className="h-4 w-4" /> : <EyeOff className="h-4 w-4" />}
            即時比對
          </button>
        </div>

        <div className="flex items-center justify-between gap-2 text-xs">
          <span className="font-bold text-neutral-700 dark:text-neutral-200 tabular-nums">
            已輸入標準答案：{enteredCount} / {gradableQuestions.length} 題
          </span>
          <button
            type="button"
            onClick={() => setShowGrid((v) => !v)}
            className="font-bold text-[#007AFF] dark:text-[#0A84FF]"
          >
            {showGrid ? '收合題號總覽' : '快速跳題總覽'}
          </button>
        </div>

        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
          <div
            className="h-full rounded-full bg-[#34C759] dark:bg-[#30D158] transition-all duration-200"
            style={{
              width: `${Math.round((enteredCount / Math.max(1, gradableQuestions.length)) * 100)}%`,
            }}
          />
        </div>
      </header>

      <main className="flex-1 px-4 pt-4 pb-40 space-y-4">
        {/* Optional Quick Jump Grid */}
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
                        : 'border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300'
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
                      {hasKey ? formatAnswerDisplay(q.correctAnswer, q) : '未輸入'}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        {/* Current Question Answer Key Card */}
        <div className="card-apple p-5 space-y-4">
          <div className="flex items-start justify-between gap-2">
            <div>
              <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                {current.section || '標準答案輸入'} • 第 {idx + 1} / {gradableQuestions.length} 題
              </div>
              <h2 className="mt-0.5 text-3xl font-extrabold tracking-tight text-black dark:text-white tabular-nums">
                第 {current.number} 題解答
              </h2>
            </div>
            <div className="flex flex-col items-end gap-1.5">
              <span className="rounded-xl bg-[#34C759]/14 dark:bg-[#30D158]/20 px-3 py-1 text-xs font-bold text-[#248A3D] dark:text-[#30D158]">
                {current.type === 'single'
                  ? '單選（自動下一題）'
                  : current.type === 'multi'
                    ? '多選（選完按下一題）'
                    : '數學選填解答'}
              </span>
              {exam.subject !== 'science' && (
                <button
                  type="button"
                  onClick={() => setShowTypeBar((v) => !v)}
                  className="inline-flex items-center gap-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-xs font-bold text-neutral-600 dark:text-neutral-300"
                >
                  <SlidersHorizontal className="h-3.5 w-3.5" />
                  {showTypeBar ? '收合題型' : '換單/多選'}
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

          {/* Live non-destructive comparison preview */}
          {liveCompare && (
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 flex items-center justify-between gap-2 text-sm">
              <div>
                <span className="text-neutral-500 dark:text-[#8E8E93]">你的作答：</span>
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
                    ? '答對'
                    : liveResult.verdict === 'partial'
                      ? '部分給分'
                      : liveResult.verdict === 'needs_manual'
                        ? '待確認'
                        : liveResult.verdict === 'unanswered'
                          ? '未作答'
                          : '答錯'}
                </span>
              )}
            </div>
          )}

          {/* Input Pad for Standard Answer */}
          {current.type === 'math_fill' ? (
            <MathKeypad
              subFields={current.subFields ?? [{ id: 'main', label: `第 ${current.number} 題` }]}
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
                className="tap-target w-full rounded-2xl bg-black dark:bg-white px-5 py-3.5 text-base font-bold text-white dark:text-black flex items-center justify-center gap-2"
              >
                <Check className="h-5 w-5" />
                確認此題解答並跳下一題
              </button>
            )}
        </div>
      </main>

      {/* Bottom Navigation + Prominent Grade Button */}
      <footer className="ios-glass-bar fixed inset-x-0 bottom-0 z-20 px-4 pt-3 safe-bottom-nav">
        <div className="mx-auto max-w-xl space-y-2.5">
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              disabled={idx === 0}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setRawIdx(idx - 1)
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-neutral-200/80 dark:bg-[#2C2C2E] py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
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
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-neutral-200/80 dark:bg-[#2C2C2E] py-3 text-sm font-bold text-black dark:text-white disabled:opacity-30"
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
            className="tap-target w-full rounded-2xl bg-[#34C759] dark:bg-[#30D158] px-6 py-4 text-lg font-extrabold text-white dark:text-black shadow-sm flex items-center justify-center gap-2"
          >
            <Sparkles className="h-5 w-5" />
            {grading
              ? '批改計算中…'
              : missingCount === 0
                ? '開始批改（全部解答已輸入）'
                : `開始批改（尚餘 ${missingCount} 題未填解答）`}
          </button>
        </div>
      </footer>

      <ConfirmDialog
        open={confirmIncompleteOpen}
        title="仍有題目尚未輸入標準答案"
        description={`目前還有 ${missingCount} 題尚未輸入標準答案。提前批改不會覆蓋您的作答，未輸入標準答案的題目將標示為「待人工確認」，之後也可隨時補輸入重新批改。確定要先批改嗎？`}
        confirmLabel="立即批改"
        cancelLabel="繼續輸入解答"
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
