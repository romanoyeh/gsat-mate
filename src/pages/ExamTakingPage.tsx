import {
  ArrowLeft,
  ChevronLeft,
  ChevronRight,
  Clock,
  Flag,
  LayoutGrid,
  ListChecks,
  Minus,
  Pause,
  PenLine,
  Play,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  SquareCheckBig,
  Trash2,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { MathKeypad } from '../components/MathKeypad'
import { QuickQuestionConfigBar } from '../components/QuickQuestionConfigBar'
import { buildMathSubFields, getOptionStyleForSubject, SUBJECTS } from '../data/subjects'
import {
  appendQuestionToExam,
  canDeleteQuestionFromExam,
  computeExamElapsedSec,
  deleteQuestionFromExam,
  toggleQuestionFlag,
  updateExamTimerState,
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
  const isGradedReview = exam.status === 'graded'
  const [viewMode, setViewMode] = useState<'single' | 'sheet'>('single')
  const [currentIndex, setCurrentIndex] = useState<number>(() =>
    Math.min(exam.currentQuestionIndex || 0, Math.max(0, exam.questions.length - 1)),
  )
  const [showTypeBar, setShowTypeBar] = useState<boolean>(exam.subject === 'science')
  const [timerPaused, setTimerPaused] = useState<boolean>(isGradedReview)
  const [elapsedSec, setElapsedSec] = useState<number>(() => computeExamElapsedSec(exam))
  const [justSavedText, setJustSavedText] = useState<string>('')
  const saveTimerRef = useRef<number | null>(null)
  const elapsedSecRef = useRef(elapsedSec)
  const currentIndexRef = useRef(currentIndex)
  const runStartMsRef = useRef<number | null>(
    isGradedReview ? null : (exam.timerRunningSince ?? null),
  )
  const examIdRef = useRef(exam.id)
  const isGradedReviewRef = useRef(isGradedReview)
  const baseElapsedSecRef = useRef<number>(exam.elapsedSec || 0)
  const overtimeAlertedRef = useRef<boolean>(
    exam.timerEnabled && computeExamElapsedSec(exam) >= exam.timerDurationSec,
  )

  useEffect(() => {
    examIdRef.current = exam.id
    isGradedReviewRef.current = isGradedReview
  }, [exam.id, isGradedReview])

  useEffect(() => {
    elapsedSecRef.current = elapsedSec
  }, [elapsedSec])

  useEffect(() => {
    currentIndexRef.current = currentIndex
  }, [currentIndex])

  // Settle timer cleanly if unmounted via browser back / hashchange (screen-off keeps component mounted)
  useEffect(() => {
    return () => {
      if (!isGradedReviewRef.current && runStartMsRef.current !== null) {
        const delta = Math.max(0, Math.floor((Date.now() - runStartMsRef.current) / 1000))
        const settled = baseElapsedSecRef.current + delta
        runStartMsRef.current = null
        void updateExamTimerState(examIdRef.current, {
          elapsedSec: settled,
          timerRunningSince: null,
        })
      }
    }
  }, [])

  useEffect(() => {
    if (!exam.timerEnabled || timerPaused || isGradedReview) {
      runStartMsRef.current = null
      return
    }

    // Reuse persisted timerRunningSince if app was killed/reloaded while screen was off
    const persistedStart = runStartMsRef.current
    const startMs = persistedStart ?? Date.now()
    const baseSec = persistedStart ? baseElapsedSecRef.current : elapsedSecRef.current
    baseElapsedSecRef.current = baseSec
    runStartMsRef.current = startMs

    void updateExamTimerState(exam.id, {
      elapsedSec: baseSec,
      timerRunningSince: startMs,
    })

    const syncElapsed = () => {
      if (runStartMsRef.current === null) return
      const delta = Math.max(0, Math.floor((Date.now() - runStartMsRef.current) / 1000))
      const next = baseElapsedSecRef.current + delta
      setElapsedSec(next)
      elapsedSecRef.current = next
      if (!overtimeAlertedRef.current && next >= exam.timerDurationSec) {
        overtimeAlertedRef.current = true
        triggerHaptic(settings.hapticFeedback, 120)
      }
    }

    syncElapsed()
    const interval = window.setInterval(syncElapsed, 1000)

    const handleResumeVisibility = () => {
      if (document.visibilityState === 'visible') {
        syncElapsed()
      }
    }

    document.addEventListener('visibilitychange', handleResumeVisibility)
    window.addEventListener('focus', syncElapsed)
    window.addEventListener('pageshow', syncElapsed)

    return () => {
      window.clearInterval(interval)
      document.removeEventListener('visibilitychange', handleResumeVisibility)
      window.removeEventListener('focus', syncElapsed)
      window.removeEventListener('pageshow', syncElapsed)
    }
  }, [
    exam.id,
    exam.timerEnabled,
    exam.timerDurationSec,
    timerPaused,
    isGradedReview,
    settings.hapticFeedback,
  ])

  const getCurrentExactElapsedSec = (): number => {
    if (!exam.timerEnabled || timerPaused || runStartMsRef.current === null) {
      return elapsedSecRef.current
    }
    const delta = Math.max(0, Math.floor((Date.now() - runStartMsRef.current) / 1000))
    return baseElapsedSecRef.current + delta
  }

  const handleTogglePause = async () => {
    triggerHaptic(settings.hapticFeedback)
    if (!timerPaused) {
      const exact = getCurrentExactElapsedSec()
      setElapsedSec(exact)
      elapsedSecRef.current = exact
      baseElapsedSecRef.current = exact
      runStartMsRef.current = null
      setTimerPaused(true)
      await updateExamTimerState(exam.id, {
        elapsedSec: exact,
        timerRunningSince: null,
      })
    } else {
      const now = Date.now()
      baseElapsedSecRef.current = elapsedSecRef.current
      runStartMsRef.current = now
      setTimerPaused(false)
      await updateExamTimerState(exam.id, {
        elapsedSec: elapsedSecRef.current,
        timerRunningSince: now,
      })
    }
  }

  const handleResetTimer = async () => {
    triggerHaptic(settings.hapticFeedback)
    setElapsedSec(0)
    elapsedSecRef.current = 0
    baseElapsedSecRef.current = 0
    runStartMsRef.current = null
    overtimeAlertedRef.current = false
    setTimerPaused(true)
    await updateExamTimerState(exam.id, {
      elapsedSec: 0,
      timerRunningSince: null,
    })
    flashSaved('已歸零')
  }

  const goToIndex = (nextIdx: number) => {
    const clamped = Math.max(0, Math.min(exam.questions.length - 1, nextIdx))
    setCurrentIndex(clamped)
    void updateExamTimerState(exam.id, { currentQuestionIndex: clamped })
  }

  const safeIndex = Math.min(currentIndex, Math.max(0, exam.questions.length - 1))
  const question: QuestionConfig | undefined = exam.questions[safeIndex]
  const subjectMeta = SUBJECTS[exam.subject]
  const gradable = getGradableQuestions(exam.questions)
  const answeredCount = gradable.filter((q) => isAnswerFilled(q.userAnswer)).length
  const flaggedCount = exam.questions.filter((q) => q.flagged).length
  const progressPct = gradable.length > 0 ? Math.round((answeredCount / gradable.length) * 100) : 0

  const remainingSec = Math.max(0, exam.timerDurationSec - elapsedSec)
  const isOvertime = exam.timerEnabled && elapsedSec >= exam.timerDurationSec

  const flashSaved = (label = '已存') => {
    setJustSavedText(label)
    if (saveTimerRef.current) window.clearTimeout(saveTimerRef.current)
    saveTimerRef.current = window.setTimeout(() => setJustSavedText(''), 1200)
  }

  const handleAnswerChange = async (nextAnswer: AnswerValue | null) => {
    if (!question) return
    await updateQuestionUserAnswer(exam.id, question.id, nextAnswer, safeIndex)
    flashSaved()
  }

  const handleChangeQuestionConfig = async (
    patch: Partial<Pick<QuestionConfig, 'type' | 'optionCount' | 'points' | 'includeInScore'>>,
  ) => {
    if (!question) return
    await updateQuestionConfigInExam(exam.id, question.id, patch)
    flashSaved('已切換')
  }

  const [customNewQNum, setCustomNewQNum] = useState<string>('')
  const [sheetDeleteMode, setSheetDeleteMode] = useState<boolean>(false)
  const [deleteTarget, setDeleteTarget] = useState<QuestionConfig | null>(null)
  const defaultNextQNum = (() => {
    const nums = exam.questions
      .map((q) => Number.parseInt(q.number, 10))
      .filter((n) => !Number.isNaN(n))
    const maxNum = nums.length > 0 ? Math.max(...nums) : 0
    return Math.max(exam.questions.length + 1, maxNum + 1)
  })()

  const handleAppendQuestion = async () => {
    triggerHaptic(settings.hapticFeedback)
    const targetNum = customNewQNum.trim() || String(defaultNextQNum)
    const updated = await appendQuestionToExam(exam.id, targetNum)
    if (updated) {
      setCustomNewQNum('')
      flashSaved(`+第${targetNum}題`)
    }
  }

  const handleDeleteQuestion = async (target: QuestionConfig) => {
    if (exam.questions.length <= 1) return
    triggerHaptic(settings.hapticFeedback)
    const updated = await deleteQuestionFromExam(exam.id, target.id)
    if (updated) {
      setCurrentIndex((prev) => Math.min(prev, Math.max(0, updated.questions.length - 1)))
      if (updated.questions.length <= 1) {
        setSheetDeleteMode(false)
      }
      flashSaved(`已刪第${target.number}題`)
    }
  }

  const handleToggleFlag = async () => {
    if (!question) return
    triggerHaptic(settings.hapticFeedback)
    await toggleQuestionFlag(exam.id, question.id)
  }

  const handleExit = async () => {
    if (isGradedReview) {
      onBack()
      return
    }
    const exact = getCurrentExactElapsedSec()
    await updateExamTimerState(exam.id, {
      elapsedSec: exact,
      timerRunningSince: null,
      currentQuestionIndex: currentIndex,
    })
    onBack()
  }

  const handleFinishToAnswerKey = async () => {
    triggerHaptic(settings.hapticFeedback)
    const exact = getCurrentExactElapsedSec()
    await updateExamTimerState(exam.id, {
      elapsedSec: exact,
      timerRunningSince: null,
      currentQuestionIndex: currentIndex,
    })
    onGoAnswerKey()
  }

  if (!question) {
    return (
      <div className="p-6 text-center">
        <button
          type="button"
          onClick={onBack}
          className="tap-target rounded-2xl bg-white px-6 py-3 text-black font-bold"
        >
          返回首頁
        </button>
      </div>
    )
  }

  const shortType =
    question.type === 'single'
      ? '單選'
      : question.type === 'multi'
        ? '多選'
        : question.type === 'math_fill'
          ? '選填'
          : '手寫'

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      {/* Pinned Top Header */}
      <header className="ios-glass-header shrink-0 z-20 px-4 pb-2.5 pt-3 safe-pt">
        <div className="mx-auto w-full max-w-xl space-y-2.5">
        <div className="flex items-center justify-between gap-2.5">
          <button
            type="button"
            onClick={handleExit}
            aria-label="返回"
            className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>

          <div className="min-w-0 flex-1 text-center">
            <div className="flex items-center justify-center gap-1.5 min-w-0">
              <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${subjectMeta.pillClass}`}>
                {subjectMeta.shortName}
              </span>
              <span className="truncate text-sm font-bold text-black dark:text-white">
                {exam.title}
              </span>
            </div>
            <div className="mt-0.5 text-xs text-neutral-500 dark:text-[#8E8E93] flex items-center justify-center gap-2 tabular-nums">
              <span>
                {answeredCount}/{gradable.length}
              </span>
              {flaggedCount > 0 && (
                <span className="text-[#FF9500] dark:text-[#FF9F0A]">⚑ {flaggedCount}</span>
              )}
              {justSavedText && (
                <span className="text-[#409CFF] font-bold">
                  {justSavedText}
                </span>
              )}
            </div>
          </div>

          <button
            type="button"
            id="exam-go-answer-key"
            onClick={isGradedReview ? handleExit : handleFinishToAnswerKey}
            className="tap-target shrink-0 rounded-2xl bg-[#0A84FF] px-3.5 py-2 text-xs font-bold text-white"
          >
            {isGradedReview ? '回報告' : '對答案'}
          </button>
        </div>

        {/* Mode Switch + Timer */}
        <div className="flex items-center justify-between gap-2">
          <div className="grid grid-cols-2 rounded-xl bg-[#1C1C1E] border border-white/10 p-1 flex-1 max-w-[208px]">
            <button
              type="button"
              id="mode-single-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setViewMode('single')
              }}
              className={`min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${
                viewMode === 'single'
                  ? 'bg-white text-black shadow-2xs'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <SquareCheckBig className="h-3.5 w-3.5 shrink-0" />
              <span>單題</span>
            </button>
            <button
              type="button"
              id="mode-sheet-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setViewMode('sheet')
              }}
              className={`min-h-[36px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors ${
                viewMode === 'sheet'
                  ? 'bg-white text-black shadow-2xs'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
              <span>答案卡</span>
            </button>
          </div>

          {isGradedReview ? (
            <span className="shrink-0 inline-flex items-center gap-1.5 rounded-xl border border-[#0A84FF]/35 bg-[#0A84FF]/14 px-3 py-1.5 text-xs font-bold text-[#409CFF]">
              修改作答・自動重算
            </span>
          ) : exam.timerEnabled ? (
            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => void handleTogglePause()}
                aria-label={timerPaused ? '繼續計時' : '暫停計時'}
                className={`min-h-[40px] shrink-0 inline-flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold tabular-nums border ${
                  isOvertime
                    ? 'border-[#FF453A]/40 bg-[#FF453A]/15 text-[#FF453A]'
                    : timerPaused
                      ? 'border-[#FF9F0A]/40 bg-[#FF9F0A]/15 text-[#FF9F0A]'
                      : 'border-white/10 bg-[#1C1C1E] text-white'
                }`}
              >
                <Clock className="h-3.5 w-3.5 shrink-0" />
                <span>
                  {isOvertime
                    ? `超時 +${formatSeconds(elapsedSec - exam.timerDurationSec)}`
                    : formatSeconds(remainingSec)}
                </span>
                {timerPaused ? (
                  <Play className="h-3.5 w-3.5 shrink-0" />
                ) : (
                  <Pause className="h-3.5 w-3.5 shrink-0" />
                )}
              </button>
              {timerPaused && elapsedSec > 0 && (
                <button
                  type="button"
                  onClick={() => void handleResetTimer()}
                  aria-label="重設計時"
                  className="min-h-[40px] min-w-[40px] shrink-0 inline-flex items-center justify-center rounded-xl border border-white/10 bg-[#1C1C1E] text-zinc-300"
                >
                  <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                </button>
              )}
            </div>
          ) : null}
        </div>

        <div className="h-1 w-full overflow-hidden rounded-full bg-white/10">
          <div
            className="h-full rounded-full bg-white transition-[width] duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]"
            style={{ width: `${progressPct}%` }}
          />
        </div>
        </div>
      </header>

      {/* Main Content */}
      <main className="app-scroll-pane">
        <div className="mx-auto w-full max-w-xl px-4 pt-4 pb-6">
        {viewMode === 'single' ? (
          <div key={question.id} className="animate-question-in card-apple p-5 space-y-4">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-baseline gap-2.5 flex-wrap">
                <h2 className="text-3xl font-extrabold tracking-tight text-black dark:text-white tabular-nums">
                  {question.number}
                </h2>
                <span className="rounded-lg bg-black/6 dark:bg-[#2C2C2E] px-2.5 py-0.5 text-xs font-bold text-neutral-700 dark:text-neutral-200">
                  {shortType}
                </span>
                {question.includeInScore && question.type !== 'handwritten_skip' && (
                  <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                    {question.points} 分
                  </span>
                )}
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
                {canDeleteQuestionFromExam(exam, question.id) && (
                  <button
                    type="button"
                    aria-label={`刪除第 ${question.number} 題`}
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setDeleteTarget(question)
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
                question={question}
                hapticEnabled={settings.hapticFeedback}
                onChangeConfig={handleChangeQuestionConfig}
              />
            )}

            {question.type === 'handwritten_skip' ? (
              <div className="rounded-2xl bg-black/5 dark:bg-[#2C2C2E] py-8 px-4 text-center space-y-2">
                <PenLine className="h-7 w-7 mx-auto text-neutral-500 dark:text-[#AEAEB2]" />
                <div className="text-base font-bold text-black dark:text-white">紙本手寫</div>
              </div>
            ) : question.type === 'math_fill' ? (
              <MathKeypad
                subFields={question.subFields ?? buildMathSubFields(question.number, 1)}
                value={question.userAnswer}
                onChange={handleAnswerChange}
                onChangeSubFieldCount={(nextCount) => {
                  void updateQuestionConfigInExam(exam.id, question.id, {
                    subFields: buildMathSubFields(question.number, nextCount),
                  })
                  flashSaved(`${nextCount} 欄`)
                }}
                defaultMode={settings.defaultMathInputMode}
                hapticEnabled={settings.hapticFeedback}
              />
            ) : (
              <AnswerChoicePad
                mode={question.type}
                optionCount={question.optionCount}
                optionStyle={getOptionStyleForSubject(exam.subject)}
                value={question.userAnswer}
                onChange={handleAnswerChange}
                hapticEnabled={settings.hapticFeedback}
              />
            )}
          </div>
        ) : (
          /* Mode 2: Full Page Answer Sheet Grid (Zero Overlapping Badges!) */
          <div className="space-y-4">
            <div className="card-apple px-3 py-2 flex items-center justify-between gap-2 text-xs font-bold">
              <div className="flex items-center gap-2.5 flex-wrap">
                <span className="inline-flex items-center gap-1 text-neutral-500 dark:text-[#AEAEB2]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full border-2 border-neutral-400 inline-block" />
                  未答
                </span>
                <span className="inline-flex items-center gap-1 text-white">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-white inline-block" />
                  已答
                </span>
                <span className="inline-flex items-center gap-1 text-[#FF9500] dark:text-[#FF9F0A]">
                  <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#FF9500] dark:bg-[#FF9F0A] inline-block" />
                  ⚑
                </span>
              </div>
              {exam.questions.length > 1 && (
                <button
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setSheetDeleteMode((v) => !v)
                  }}
                  className={`shrink-0 inline-flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors ${
                    sheetDeleteMode
                      ? 'bg-[#FF453A] text-white'
                      : 'bg-[#FF453A]/18 text-[#FF453A]'
                  }`}
                >
                  <Trash2 className="h-3.5 w-3.5 shrink-0" />
                  <span>{sheetDeleteMode ? '完成刪除' : '刪除題目'}</span>
                </button>
              )}
            </div>

            {sheetDeleteMode && (
              <div className="rounded-2xl bg-[#FF453A]/18 px-3.5 py-2 text-xs font-bold text-[#FF453A] text-center">
                點擊任一題號即可刪除（未作答題目一鍵刪除，已作答題目會先確認；最後一計分題受保護）
              </div>
            )}

            <div className="grid grid-cols-5 gap-2" role="grid" aria-label="答案卡">
              {exam.questions.map((q, idx) => {
                const isHandwritten = q.type === 'handwritten_skip'
                const filled = isAnswerFilled(q.userAnswer)
                const isCurrent = idx === safeIndex
                const canDeleteTile = canDeleteQuestionFromExam(exam, q.id)
                const shortAns = isHandwritten
                  ? '手寫'
                  : filled
                    ? formatAnswerDisplay(q.userAnswer, q)
                    : '—'

                let tileStyle =
                  'border-white/10 bg-[#1C1C1E] text-white'
                if (sheetDeleteMode) {
                  tileStyle = canDeleteTile
                    ? 'border-[#FF453A]/55 bg-[#FF453A]/14 text-white'
                    : 'border-white/8 bg-[#1C1C1E]/60 text-zinc-500 opacity-50'
                } else if (isHandwritten) {
                  tileStyle =
                    'border-dashed border-[#3A3A3C] bg-[#1C1C1E]/50 text-[#636366]'
                } else if (q.flagged) {
                  tileStyle =
                    'border-[#FF9F0A] bg-[#FF9F0A]/20 text-[#FFD60A]'
                } else if (filled) {
                  tileStyle =
                    'border-white bg-white text-black'
                }

                return (
                  <button
                    key={q.id}
                    type="button"
                    disabled={sheetDeleteMode && !canDeleteTile}
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      if (sheetDeleteMode) {
                        if (!canDeleteTile) return
                        if (filled) {
                          setDeleteTarget(q)
                        } else {
                          void handleDeleteQuestion(q)
                        }
                        return
                      }
                      goToIndex(idx)
                      setViewMode('single')
                    }}
                    className={`tap-target flex flex-col items-center justify-center gap-0.5 rounded-2xl border-2 px-1 py-2 transition-all ${tileStyle} ${
                      isCurrent && !sheetDeleteMode
                        ? 'ring-2 ring-white ring-offset-2 ring-offset-black'
                        : ''
                    }`}
                  >
                    <span className="inline-flex items-center justify-center gap-0.5 leading-tight">
                      <span className="text-sm font-extrabold tabular-nums">{q.number}</span>
                      {!sheetDeleteMode && q.type === 'multi' && (
                        <span
                          className={`rounded px-1 text-[9px] font-extrabold leading-tight ${
                            filled && !q.flagged
                              ? 'bg-black/15 text-black'
                              : 'bg-white/15 text-white'
                          }`}
                        >
                          多
                        </span>
                      )}
                    </span>
                    <span
                      className={`max-w-full truncate px-1 text-[11px] font-bold leading-tight ${
                        sheetDeleteMode
                          ? 'text-[#FF453A]'
                          : filled && !q.flagged && !isHandwritten
                            ? 'text-black/75'
                            : 'opacity-75'
                      }`}
                    >
                      {sheetDeleteMode ? '✕ 刪除' : q.flagged ? `⚑ ${shortAns}` : shortAns}
                    </span>
                  </button>
                )
              })}
            </div>

            <div className="card-apple p-3 flex items-center gap-2">
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  aria-label="減少新增題號"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    const cur = Number.parseInt(customNewQNum || String(defaultNextQNum), 10)
                    const next = Number.isNaN(cur)
                      ? Math.max(1, defaultNextQNum - 1)
                      : Math.max(1, cur - 1)
                    setCustomNewQNum(String(next))
                  }}
                  className="h-10 w-9 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                >
                  <Minus className="h-4 w-4 shrink-0" />
                </button>
                <input
                  type="text"
                  aria-label="自訂新增題號"
                  value={customNewQNum}
                  onChange={(e) => setCustomNewQNum(e.target.value)}
                  placeholder={String(defaultNextQNum)}
                  className="h-10 w-16 rounded-xl border border-black/10 dark:border-white/12 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-1.5 text-center text-sm font-extrabold tabular-nums text-black dark:text-white outline-none focus:border-white"
                />
                <button
                  type="button"
                  aria-label="增加新增題號"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    const cur = Number.parseInt(customNewQNum || String(defaultNextQNum), 10)
                    const next = Number.isNaN(cur) ? defaultNextQNum + 1 : cur + 1
                    setCustomNewQNum(String(next))
                  }}
                  className="h-10 w-9 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                </button>
              </div>
              <button
                type="button"
                onClick={handleAppendQuestion}
                className="tap-target flex-1 rounded-xl bg-black dark:bg-white px-3 py-2.5 text-sm font-bold text-white dark:text-black flex items-center justify-center gap-1"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>新增第 {customNewQNum.trim() || defaultNextQNum} 題</span>
              </button>
            </div>

            <button
              type="button"
              onClick={isGradedReview ? handleExit : handleFinishToAnswerKey}
              className="tap-target w-full rounded-2xl bg-[#0A84FF] px-5 py-4 text-base font-bold text-white flex items-center justify-center gap-2"
            >
              <ListChecks className="h-5 w-5 shrink-0" />
              <span>{isGradedReview ? '返回批改報告' : '輸入解答'}</span>
            </button>
          </div>
        )}
        </div>
      </main>

      {/* Clean Bottom Navigation Bar */}
      {viewMode === 'single' && (
        <footer className="ios-glass-bar shrink-0 w-full z-20 px-4 pt-2 safe-bottom-nav">
          <div className="mx-auto max-w-xl grid grid-cols-3 gap-2.5">
            <button
              type="button"
              id="exam-prev-btn"
              disabled={safeIndex === 0}
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                goToIndex(safeIndex - 1)
              }}
              className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-black/8 dark:bg-[#2C2C2E] px-3 py-3.5 text-base font-bold text-black dark:text-white disabled:opacity-30"
            >
              <ChevronLeft className="h-5 w-5 shrink-0" />
              <span>上一題</span>
            </button>

            <button
              type="button"
              id="exam-flag-btn"
              disabled={question.type === 'handwritten_skip'}
              onClick={handleToggleFlag}
              className={`tap-target flex items-center justify-center gap-1.5 rounded-2xl px-3 py-3.5 text-sm font-bold border transition-colors disabled:opacity-30 ${
                question.flagged
                  ? 'border-[#FF9500] dark:border-[#FF9F0A] bg-[#FF9500]/18 text-[#C26900] dark:text-[#FF9F0A]'
                  : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
              }`}
            >
              <Flag className={`h-4 w-4 shrink-0 ${question.flagged ? 'fill-current' : ''}`} />
              <span>{question.flagged ? '已標記' : '標記'}</span>
            </button>

            {safeIndex < exam.questions.length - 1 ? (
              <button
                type="button"
                id="exam-next-btn"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  goToIndex(safeIndex + 1)
                }}
                className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-white px-3 py-3.5 text-base font-bold text-black"
              >
                <span>下一題</span>
                <ChevronRight className="h-5 w-5 shrink-0" />
              </button>
            ) : (
              <button
                type="button"
                id="exam-finish-btn"
                onClick={isGradedReview ? handleExit : handleFinishToAnswerKey}
                className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#0A84FF] px-3 py-3.5 text-base font-bold text-white"
              >
                <span>{isGradedReview ? '回報告' : '對答案'}</span>
                <ChevronRight className="h-5 w-5 shrink-0" />
              </button>
            )}
          </div>
        </footer>
      )}

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`刪除第 ${deleteTarget?.number ?? ''} 題？`}
        description="將永久移除此題與其作答紀錄，無法復原。"
        confirmLabel="刪除題目"
        cancelLabel="取消"
        danger
        onConfirm={async () => {
          if (!deleteTarget) return
          const target = deleteTarget
          setDeleteTarget(null)
          await handleDeleteQuestion(target)
        }}
        onCancel={() => setDeleteTarget(null)}
      />
    </div>
  )
}
