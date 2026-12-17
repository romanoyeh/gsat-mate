import {
  ArrowLeft,
  Check,
  CheckCircle2,
  RotateCcw,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { MathKeypad } from '../components/MathKeypad'
import { SUBJECTS } from '../data/subjects'
import { updateWrongQuestion } from '../db/database'
import type { AnswerValue, AppSettings, QuestionConfig, WrongQuestionRecord } from '../types/exam'
import { formatAnswerDisplay, gradeQuestion, isAnswerFilled } from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'

interface WrongQuestionsPageProps {
  wrongQuestions: WrongQuestionRecord[]
  settings: AppSettings
  onBack: () => void
}

type WrongFilter = 'all' | 'math' | 'science' | 'chinese' | 'english'

export function WrongQuestionsPage({
  wrongQuestions,
  settings,
  onBack,
}: WrongQuestionsPageProps) {
  const [filter, setFilter] = useState<WrongFilter>('all')
  const [showCorrected, setShowCorrected] = useState<boolean>(false)
  const [practiceItem, setPracticeItem] = useState<WrongQuestionRecord | null>(null)
  const [practiceAnswer, setPracticeAnswer] = useState<AnswerValue | null>(null)
  const [practiceFeedback, setPracticeFeedback] = useState<'correct' | 'wrong' | null>(null)

  const activeRecords = wrongQuestions.filter((w) => !w.removed)

  const filtered = activeRecords.filter((w) => {
    if (!showCorrected && w.corrected) return false
    if (filter === 'math') return w.subject === 'mathA' || w.subject === 'mathB'
    if (filter === 'science') return w.subject === 'science'
    if (filter === 'chinese') return w.subject === 'chinese'
    if (filter === 'english') return w.subject === 'english'
    return true
  })

  const openPractice = (item: WrongQuestionRecord) => {
    triggerHaptic(settings.hapticFeedback)
    setPracticeItem(item)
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
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-3 safe-pt space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回首頁"
            className="tap-target flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-black dark:text-white"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
              錯題紀錄本
            </h1>
            <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">
              待訂正 {uncorrectedTotal} 題 ／ 全部 {activeRecords.length} 題
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCorrected((v) => !v)}
          className={`tap-target rounded-full px-3.5 py-2 text-xs font-bold border ${
            showCorrected
              ? 'border-[#30D158]/40 bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]'
              : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#AEAEB2]'
          }`}
        >
          {showCorrected ? '含已訂正' : '僅待訂正'}
        </button>
      </header>

      {/* Filter Bar */}
      <div className="flex gap-2 overflow-x-auto pb-1">
        {(
          [
            { id: 'all', label: '全部錯題' },
            { id: 'math', label: '只看數學' },
            { id: 'science', label: '只看自然' },
            { id: 'chinese', label: '國綜' },
            { id: 'english', label: '英文' },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setFilter(tab.id)
            }}
            className={`tap-target shrink-0 rounded-full px-4 py-2 text-sm font-bold border ${
              filter === tab.id
                ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Wrong Question Cards */}
      {filtered.length === 0 ? (
        <div className="card-apple p-8 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 mx-auto text-[#34C759] dark:text-[#30D158]" />
          <p className="text-base font-bold text-black dark:text-white">目前沒有符合篩選的錯題</p>
          <p className="text-sm text-neutral-500 dark:text-[#8E8E93]">
            完成模考批改後，答錯或未作答的題目會自動整理到這裡並保留來源考試資訊。
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          {filtered.map((item) => {
            const meta = SUBJECTS[item.subject]
            const syntheticQ = { subFields: item.subFields, type: item.questionType }

            return (
              <article key={item.id} className="card-apple p-4 space-y-3">
                <div>
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                      {meta.name}
                    </span>
                    <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                      {item.examDate}
                    </span>
                    {item.corrected && (
                      <span className="rounded-full bg-[#34C759]/15 dark:bg-[#30D158]/20 px-2 py-0.5 text-[11px] font-bold text-[#248A3D] dark:text-[#30D158]">
                        ✓ 已訂正
                      </span>
                    )}
                  </div>
                  <h2 className="mt-1.5 text-base font-extrabold text-black dark:text-white">
                    {item.examTitle} — 第 {item.questionNumber} 題
                  </h2>
                  {item.practiceHistory.length > 0 && (
                    <p className="text-xs text-neutral-500 dark:text-[#8E8E93] mt-0.5">
                      重練次數：{item.practiceHistory.length} 次（最近一次：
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
                    <div className="mt-0.5 font-bold text-[#248A3D] dark:text-[#30D158] break-all">
                      {formatAnswerDisplay(item.correctAnswer, syntheticQ)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => openPractice(item)}
                    className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#007AFF] dark:bg-[#0A84FF] py-2.5 text-xs font-bold text-white"
                  >
                    <RotateCcw className="h-3.5 w-3.5" />
                    再次練習
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      void updateWrongQuestion(item.id, { corrected: !item.corrected })
                    }}
                    className={`tap-target flex items-center justify-center gap-1 rounded-xl py-2.5 text-xs font-bold border ${
                      item.corrected
                        ? 'border-[#FF9F0A]/35 bg-[#FF9500]/12 dark:bg-[#FF9F0A]/18 text-[#C26900] dark:text-[#FF9F0A]'
                        : 'border-[#30D158]/35 bg-[#34C759]/12 dark:bg-[#30D158]/18 text-[#248A3D] dark:text-[#30D158]'
                    }`}
                  >
                    <Check className="h-3.5 w-3.5" />
                    {item.corrected ? '取消訂正' : '標記已訂正'}
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      void updateWrongQuestion(item.id, { removed: true })
                    }}
                    className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] py-2.5 text-xs font-bold text-neutral-600 dark:text-[#AEAEB2] hover:text-[#FF3B30] dark:hover:text-[#FF453A]"
                  >
                    <Trash2 className="h-3.5 w-3.5" />
                    移除標記
                  </button>
                </div>
              </article>
            )
          })}
        </div>
      )}

      {/* Re-Practice iOS Sheet Modal */}
      {practiceItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/60 p-3 backdrop-blur-sm"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[28px] bg-white dark:bg-[#1C1C1E] border border-black/5 dark:border-white/10 p-5 shadow-2xl space-y-4 safe-pb">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#007AFF] dark:text-[#0A84FF]">
                  錯題再次練習
                </div>
                <h2 className="text-lg font-extrabold text-black dark:text-white">
                  {practiceItem.examTitle} — 第 {practiceItem.questionNumber} 題
                </h2>
                <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                  請對照紙本原題重新作答
                </p>
              </div>
              <button
                type="button"
                aria-label="關閉練習視窗"
                onClick={() => setPracticeItem(null)}
                className="tap-target flex h-10 w-10 items-center justify-center rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-white"
              >
                <X className="h-5 w-5" />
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
                    ? 'bg-[#34C759]/14 dark:bg-[#30D158]/18 border border-[#30D158]/30 text-[#248A3D] dark:text-[#30D158]'
                    : 'bg-[#FF3B30]/12 dark:bg-[#FF453A]/18 border border-[#FF453A]/30 text-[#FF3B30] dark:text-[#FF453A]'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  {practiceFeedback === 'correct' ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 shrink-0" />
                      太棒了！這次答對了！
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 shrink-0" />
                      這次仍答錯，正確答案：
                      {formatAnswerDisplay(practiceItem.correctAnswer, {
                        subFields: practiceItem.subFields,
                        type: practiceItem.questionType,
                      })}
                    </>
                  )}
                </div>
                {practiceFeedback === 'correct' && !practiceItem.corrected && (
                  <button
                    type="button"
                    onClick={async () => {
                      await updateWrongQuestion(practiceItem.id, { corrected: true })
                      setPracticeItem(null)
                    }}
                    className="tap-target shrink-0 rounded-xl bg-[#34C759] dark:bg-[#30D158] px-3 py-2 text-xs font-bold text-white dark:text-black"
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
        </div>
      )}
    </div>
  )
}
