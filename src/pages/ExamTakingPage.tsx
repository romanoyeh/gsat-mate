import {
  ArrowLeft,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  LayoutGrid,
  ListChecks,
  Pause,
  PenLine,
  Play,
  Plus,
  SlidersHorizontal,
  SquareCheckBig,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { MathKeypad } from '../components/MathKeypad'
import { QuickQuestionConfigBar } from '../components/QuickQuestionConfigBar'
import { SUBJECTS } from '../data/subjects'
import {
  appendQuestionToExam,
  saveExam,
  toggleQuestionFlag,
  updateQuestionConfigInExam,
  updateQuestionUserAnswer,
} from '../db/database'
import type { AnswerValue, AppSettings, ExamRecord, QuestionConfig } from '../types/exam'
import {
  formatAnswerDisplay,
  getGradableQuestions,
  isAnswerFilled,
} from '../utils/gradingEngine'
import { formatSeconds, triggerHaptic } from '../utils/haptics'

interface ExamTakingPageProps {
  exam: ExamRecord
  settings: AppSettings
  onBack: () => void
  onGoAnswerKey: () => void
}

export function ExamTakingPage({
  exam,
  settings,
  onBack,
  onGoAnswerKey,
}: ExamTakingPageProps) {
  const [viewMode, setViewMode] = useState<'single' | 'sheet'>('single')
  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.min(exam.currentQuestionIndex || 0, Math.max(0, exam.questions.length - 1)),
  )
  const [showTypeBar, setShowTypeBar] = useState<boolean>(exam.subject === 'science')
  const [timerPaused, setTimerPaused] = useState<boolean>(false)
  const [elapsedSec, setElapsedSec] = useState<number>(exam.elapsedSec || 0)
  const [justSavedText, setJustSavedText] = useState<string>('')
  const saveTimerRef = useRef<number | null>(null)
  const examRef = useRef(exam)
  useEffect(() => {
    examRef.current = exam
  }, [exam])

  useEffect(() => {
    if (!exam.timerEnabled || timerPaused) return
    const interval = window.setInterval(() => {
      setElapsedSec((prev) => {
        const next = prev + 1
        if (next % 5 === 0) {
          void saveExam({ ...examRef.current, elapsedSec: next, currentQuestionIndex: currentIndex })
        }
        return next
      })
    }, 1000)
    return () => window.clearInterval(interval)
  }, [exam.timerEnabled, timerPaused, currentIndex])

  const goToIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(exam.questions.length - 1, nextIdx))
    setCurrentIndex(clamped)
    void saveExam({ ...examRef.current, currentQuestionIndex: clamped, elapsedSec })
  }

  const question: QuestionConfig | undefined = exam.questions[currentIndex]
  const subjectMeta = SUBJECTS[exam.subject]
  const gradable = getGradableQuestions(exam.questions)
  const answeredCount = gradable.filter((q) => isAnswerFilled(q.userAnswer)).length
  const flaggedCount = exam.questions.filter((q) => q.flagged).length
  const progressPct = gradable.length > 0 ? Math.round((answeredCount / gradable.length) * 100) : 0

  const remainingSec = Math.max(0, exam.timerDurationSec - elapsedSec)
  const isOvertime = exam.timerEnabled && elapsedSec > exam.timerDurationSec

  const flashSaved = (label = '已自動保存') => {
    setJustSavedText(label)
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => setJustSavedText(''), 1400)
  }

  const handleAnswerChange = async (nextAnswer: AnswerValue | null) => {
    if (!question) return
    await updateQuestionUserAnswer(exam.id, question.id, nextAnswer, currentIndex)
    flashSaved()
  }

  const handleChangeQuestionConfig = async (
    patch: Partial<Pick<QuestionConfig, 'type' | 'optionCount' | 'points' | 'includeInScore'>>,
  ) => {
    if (!question) return
    await updateQuestionConfigInExam(exam.id, question.id, patch)
    flashSaved('已更新題型')
  }

  const handleAppendQuestion = async () => {
    triggerHaptic(settings.hapticFeedback)
    const updated = await appendQuestionToExam(exam.id)
    if (updated) {
      flashSaved(`已新增第 ${updated.questions[updated.questions.length - 1].number} 題`)
    }
  }

  const handleToggleFlag = async () => {
    if (!question) return
    triggerHaptic(settings.hapticFeedback)
    await toggleQuestionFlag(exam.id, question.id)
    flashSaved()
  }

  const handleExit = async () => {
    await saveExam({ ...examRef.current, elapsedSec, currentQuestionIndex: currentIndex })
    onBack()
  }

  const handleFinishToAnswerKey = async () => {
    triggerHaptic(settings.hapticFeedback)
    await saveExam({ ...examRef.current, elapsedSec, currentQuestionIndex: currentIndex })
    onGoAnswerKey()
  }

  if (!question) {
    return (
      <div className="p-6 text-center">
        <p className="text-neutral-500 dark:text-[#8E8E93]">此模考尚無題目。</p>
        <button
          type="button"
          onClick={onBack}
          className="tap-target mt-4 rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 text-white font-bold"
        >
          返回首頁
        </button>
      </div>
    )
  }

  const questionTypeLabel =
    question.type === 'single'
      ? `單選題（A–${String.fromCharCode(64 + Math.max(2, question.optionCount))}）`
      : question.type === 'multi'
        ? `多選題（A–${String.fromCharCode(64 + Math.max(2, question.optionCount))}）`
        : question.type === 'math_fill'
          ? '數學數字選填題'
          : '紙本手寫題（手機略過）'

  return (
    <div className="mx-auto w-full max-w-xl min-h-dvh flex flex-col">
      {/* Sticky iOS Frosted Header */}
      <header className="ios-glass-header sticky top-0 z-20 px-4 pb-3 pt-3 safe-pt space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={handleExit}
            aria-label="暫離並返回首頁"
            className="tap-target flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="flex items-center justify-center gap-1.5">
              <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${subjectMeta.pillClass}`}>
                {subjectMeta.shortName}
              </span>
              <span className="truncate text-sm font-bold text-black dark:text-white">
                {exam.title}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-[#8E8E93] flex items-center justify-center gap-2 tabular-nums">
              <span>
                已答 {answeredCount}/{gradable.length}
              </span>
              {flaggedCount > 0 && (
                <span className="text-[#FF9500] dark:text-[#FF9F0A]">⚑ {flaggedCount}</span>
              )}
              {justSavedText && (
                <span className="text-[#248A3D] dark:text-[#30D158] font-semibold">
                  • {justSavedText}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            id="exam-go-answer-key"
            onClick={handleFinishToAnswerKey}
            className="tap-target rounded-full bg-[#34C759] dark:bg-[#30D158] px-4 py-2 text-xs font-bold text-white dark:text-black shadow-xs"
          >
            對答案
          </button>
        </div>

        {/* Mode Switch + Timer Row */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 rounded-[14px] bg-neutral-200/80 dark:bg-[#2C2C2E] p-1 flex-1 max-w-[232px]">
            <button
              type="button"
              id="mode-single-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setViewMode('single')
              }}
              className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-bold transition-all ${
                viewMode === 'single'
                  ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                  : 'text-neutral-600 dark:text-[#AEAEB2]'
              }`}
            >
              <SquareCheckBig className="h-4 w-4" />
              單題作答
            </button>
            <button
              type="button"
              id="mode-sheet-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setViewMode('sheet')
              }}
              className={`min-h-[38px] flex items-center justify-center gap-1.5 rounded-[10px] px-3 text-xs font-bold transition-all ${
                viewMode === 'sheet'
                  ? 'bg-white dark:bg-[#636366] text-black dark:text-white shadow-xs'
                  : 'text-neutral-600 dark:text-[#AEAEB2]'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              整頁答案卡
            </button>
          </div>

          {exam.timerEnabled && (
            <button
              type="button"
              onClick={() => setTimerPaused((p) => !p)}
              className={`min-h-[42px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold tabular-nums border ${
                isOvertime
                  ? 'border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF3B30] dark:text-[#FF453A]'
                  : timerPaused
                    ? 'border-[#FF9F0A]/40 bg-[#FF9F0A]/15 text-[#C26900] dark:text-[#FF9F0A]'
                    : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-black dark:text-white'
              }`}
            >
              <Clock className="h-3.5 w-3.5" />
              <span>
                {isOvertime
                  ? `超時 ${formatSeconds(elapsedSec - exam.timerDurationSec)}`
                  : formatSeconds(remainingSec)}
              </span>
              {timerPaused ? <Play className="h-3.5 w-3.5" /> : <Pause className="h-3.5 w-3.5" />}
            </button>
          )}
        </div>

        {/* Thin Progress Bar */}
        <div className="h-1.5 w-full overflow-hidden rounded-full bg-black/8 dark:bg-white/10">
          <div
            className="h-full rounded-full bg-[#007AFF] dark:bg-[#0A84FF] transition-all duration-200"
            style={{ width: `${progressPct}%` }}
          />
        </div>
      </header>

      {/* Main Content */}
      <main className="flex-1 px-4 pt-4 pb-36">
        {viewMode === 'single' ? (
          <div className="space-y-4">
            {/* Question Header Card */}
            <div className="card-apple p-5 space-y-4">
              <div className="flex items-start justify-between gap-2">
                <div>
                  {question.section && (
                    <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                      {question.section}
                    </div>
                  )}
                  <div className="mt-0.5 flex items-baseline gap-2 flex-wrap">
                    <h2 className="text-3xl font-extrabold tracking-tight text-black dark:text-white tabular-nums">
                      第 {question.number} 題
                    </h2>
                    <span className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-xs font-bold text-neutral-700 dark:text-neutral-200">
                      {questionTypeLabel}
                    </span>
                    {question.includeInScore && question.type !== 'handwritten_skip' && (
                      <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                        {question.points} 分
                      </span>
                    )}
                    {exam.subject !== 'science' && (
                      <button
                        type="button"
                        onClick={() => setShowTypeBar((v) => !v)}
                        className="inline-flex items-center gap-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-xs font-bold text-neutral-600 dark:text-neutral-300"
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5" />
                        {showTypeBar ? '收合題型' : '換題型'}
                      </button>
                    )}
                  </div>
                </div>

                {/* Clear text + color status pill */}
                <div className="shrink-0">
                  {question.type === 'handwritten_skip' ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-neutral-200/80 dark:bg-[#2C2C2E] px-2.5 py-1 text-xs font-bold text-neutral-600 dark:text-[#AEAEB2]">
                      <PenLine className="h-3.5 w-3.5" />
                      紙本手寫
                    </span>
                  ) : question.flagged ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 px-2.5 py-1 text-xs font-bold text-[#C26900] dark:text-[#FF9F0A]">
                      <Flag className="h-3.5 w-3.5 fill-current" />
                      待檢查
                    </span>
                  ) : isAnswerFilled(question.userAnswer) ? (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#34C759]/15 dark:bg-[#30D158]/20 px-2.5 py-1 text-xs font-bold text-[#248A3D] dark:text-[#30D158]">
                      <CheckCircle2 className="h-3.5 w-3.5" />
                      已作答
                    </span>
                  ) : (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">
                      未作答
                    </span>
                  )}
                </div>
              </div>

              {/* Instant Per-Question Type & Option Switcher */}
              {showTypeBar && (
                <QuickQuestionConfigBar
                  subject={exam.subject}
                  question={question}
                  hapticEnabled={settings.hapticFeedback}
                  onChangeConfig={handleChangeQuestionConfig}
                />
              )}

              {/* Input Widget per Question Type */}
              {question.type === 'handwritten_skip' ? (
                <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-5 text-center space-y-2">
                  <PenLine className="h-8 w-8 mx-auto text-neutral-500 dark:text-[#AEAEB2]" />
                  <div className="text-base font-bold text-black dark:text-white">
                    本題為紙本非選擇／手寫題
                  </div>
                  <p className="text-sm text-neutral-600 dark:text-[#AEAEB2] leading-relaxed">
                    請直接在紙本答題卷作答（列式、繪圖或簡答），無須在手機輸入。本題不納入客觀題自動批改統計，請直接點「下一題」繼續。
                  </p>
                </div>
              ) : question.type === 'math_fill' ? (
                <MathKeypad
                  subFields={question.subFields ?? [{ id: 'main', label: `第 ${question.number} 題` }]}
                  value={question.userAnswer}
                  onChange={handleAnswerChange}
                  defaultMode={settings.defaultMathInputMode}
                  hapticEnabled={settings.hapticFeedback}
                />
              ) : (
                <AnswerChoicePad
                  mode={question.type}
                  optionCount={question.optionCount}
                  value={question.userAnswer}
                  onChange={handleAnswerChange}
                  hapticEnabled={settings.hapticFeedback}
                />
              )}
            </div>

            {/* Compact Quick Question Strip */}
            <div className="flex items-center justify-between px-1 text-xs text-neutral-500 dark:text-[#8E8E93]">
              <span>
                進度：第 {currentIndex + 1} / {exam.questions.length} 格
              </span>
              <button
                type="button"
                onClick={() => setViewMode('sheet')}
                className="font-bold text-[#007AFF] dark:text-[#0A84FF]"
              >
                開啟整頁答案卡跳題 →
              </button>
            </div>
          </div>
        ) : (
          /* Mode 2: Full Page Answer Sheet Grid */
          <div className="space-y-4">
            <div className="card-apple p-3.5 flex flex-wrap items-center justify-around gap-2 text-xs font-bold">
              <span className="inline-flex items-center gap-1.5 text-neutral-600 dark:text-[#AEAEB2]">
                <span className="h-3.5 w-3.5 rounded-md border-2 border-neutral-300 dark:border-[#48484A] bg-white dark:bg-[#1C1C1E] inline-block" />
                未作答
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#007AFF] dark:text-[#0A84FF]">
                <span className="h-3.5 w-3.5 rounded-md bg-[#007AFF] dark:bg-[#0A84FF] inline-block" />
                已作答
              </span>
              <span className="inline-flex items-center gap-1.5 text-[#C26900] dark:text-[#FF9F0A]">
                <span className="h-3.5 w-3.5 rounded-md bg-[#FF9500] dark:bg-[#FF9F0A] inline-block" />
                ⚑ 待檢查
              </span>
              <span className="inline-flex items-center gap-1.5 text-neutral-500 dark:text-[#8E8E93]">
                <span className="h-3.5 w-3.5 rounded-md bg-neutral-300 dark:bg-[#3A3A3C] inline-block" />
                ✎ 紙本手寫
              </span>
            </div>

            <div className="grid grid-cols-5 gap-2" role="grid" aria-label="整頁答案卡題號清單">
              {exam.questions.map((q, idx) => {
                const isHandwritten = q.type === 'handwritten_skip'
                const filled = isAnswerFilled(q.userAnswer)
                const isCurrent = idx === currentIndex
                const shortAns = isHandwritten
                  ? '紙本'
                  : filled
                    ? formatAnswerDisplay(q.userAnswer, q)
                    : '—'

                let tileStyle =
                  'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-black dark:text-white'
                if (isHandwritten) {
                  tileStyle =
                    'border-dashed border-neutral-300 dark:border-[#3A3A3C] bg-neutral-100 dark:bg-[#1C1C1E]/50 text-neutral-500 dark:text-[#636366]'
                } else if (q.flagged) {
                  tileStyle =
                    'border-[#FF9500] dark:border-[#FF9F0A] bg-[#FF9500]/12 dark:bg-[#FF9F0A]/18 text-[#9A5200] dark:text-[#FFD60A]'
                } else if (filled) {
                  tileStyle =
                    'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      goToIndex(idx)
                      setViewMode('single')
                    }}
                    className={`tap-target relative flex flex-col items-center justify-center rounded-2xl border-2 px-1 py-2.5 transition-all ${tileStyle} ${
                      isCurrent ? 'ring-2 ring-black dark:ring-white ring-offset-2 ring-offset-[#F2F2F7] dark:ring-offset-black' : ''
                    }`}
                  >
                    {q.type === 'multi' && (
                      <span
                        className={`absolute right-1 top-1 rounded px-1 text-[9px] font-extrabold leading-tight ${
                          filled && !q.flagged
                            ? 'bg-white/25 text-white'
                            : 'bg-[#007AFF]/15 dark:bg-[#0A84FF]/25 text-[#007AFF] dark:text-[#64D2FF]'
                        }`}
                      >
                        多
                      </span>
                    )}
                    <span className="text-base font-extrabold tabular-nums leading-tight">
                      {q.number}
                    </span>
                    <span
                      className={`mt-0.5 max-w-full truncate px-1 text-[11px] font-bold leading-tight ${
                        filled && !q.flagged && !isHandwritten ? 'text-white/85' : 'opacity-75'
                      }`}
                    >
                      {q.flagged ? `⚑ ${shortAns}` : shortAns}
                    </span>
                  </button>
                )
              })}
            </div>

            <button
              type="button"
              onClick={handleAppendQuestion}
              className="tap-target w-full rounded-2xl border-2 border-dashed border-neutral-300 dark:border-[#3A3A3C] bg-white dark:bg-[#1C1C1E] px-4 py-3 text-sm font-bold text-neutral-700 dark:text-neutral-200 hover:opacity-90 flex items-center justify-center gap-1.5"
            >
              <Plus className="h-4 w-4" />
              本份試卷題數更多？新增下一題（目前共 {exam.questions.length} 題）
            </button>

            <button
              type="button"
              onClick={handleFinishToAnswerKey}
              className="tap-target w-full rounded-2xl bg-[#34C759] dark:bg-[#30D158] px-5 py-4 text-base font-bold text-white dark:text-black shadow-sm flex items-center justify-center gap-2"
            >
              <ListChecks className="h-5 w-5" />
              作答完成，前往快速輸入標準答案
            </button>
          </div>
        )}
      </main>

      {/* Thumb-Zone Frosted Bottom Bar */}
      {viewMode === 'single' && (
        <footer className="ios-glass-bar fixed inset-x-0 bottom-0 z-20 px-4 pt-3 safe-bottom-nav">
          <div className="mx-auto max-w-xl grid grid-cols-3 gap-2.5">
            <button
              type="button"
              id="exam-prev-btn"
              disabled={currentIndex === 0}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                goToIndex(currentIndex - 1)
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-neutral-200/80 dark:bg-[#2C2C2E] px-3 py-3.5 text-base font-bold text-black dark:text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-5 w-5" />
              上一題
            </button>

            <button
              type="button"
              id="exam-flag-btn"
              disabled={question.type === 'handwritten_skip'}
              onClick={handleToggleFlag}
              className={`tap-target flex items-center justify-center gap-1.5 rounded-2xl px-3 py-3.5 text-sm font-bold border transition-colors disabled:opacity-30 ${
                question.flagged
                  ? 'border-[#FF9500] dark:border-[#FF9F0A] bg-[#FF9500]/18 dark:bg-[#FF9F0A]/22 text-[#C26900] dark:text-[#FF9F0A]'
                  : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
              }`}
            >
              <Flag className={`h-4 w-4 ${question.flagged ? 'fill-current' : ''}`} />
              {question.flagged ? '已標記' : '待檢查'}
            </button>

            {currentIndex < exam.questions.length - 1 ? (
              <button
                type="button"
                id="exam-next-btn"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  goToIndex(currentIndex + 1)
                }}
                className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-3 py-3.5 text-base font-bold text-white"
              >
                下一題
                <ChevronRight className="h-5 w-5" />
              </button>
            ) : (
              <button
                type="button"
                id="exam-finish-btn"
                onClick={handleFinishToAnswerKey}
                className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#34C759] dark:bg-[#30D158] px-3 py-3.5 text-base font-bold text-white dark:text-black"
              >
                輸入解答
                <ChevronRight className="h-5 w-5" />
              </button>
            )}
          </div>
        </footer>
      )}
    </div>
  )
}
