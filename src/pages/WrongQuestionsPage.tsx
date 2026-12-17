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
    <div className="mx-auto w-full max-w-xl px-4 pb-24 pt-3 safe-pt space-y-5">
      <header className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-3">
          <button
            type="button"
            onClick={onBack}
            aria-label="返回首頁"
            className="tap-target flex h-11 w-11 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-700"
          >
            <ArrowLeft className="h-5 w-5" />
          </button>
          <div>
            <h1 className="text-xl font-extrabold text-slate-900">錯題紀錄本</h1>
            <p className="text-xs text-slate-500">
              待訂正 {uncorrectedTotal} 題 ／ 全部 {activeRecords.length} 題
            </p>
          </div>
        </div>

        <button
          type="button"
          onClick={() => setShowCorrected((v) => !v)}
          className={`tap-target rounded-2xl px-3 py-2 text-xs font-bold border ${
            showCorrected
              ? 'border-emerald-300 bg-emerald-50 text-emerald-800'
              : 'border-slate-200 bg-white text-slate-600'
          }`}
        >
          {showCorrected ? '含已訂正' : '僅待訂正'}
        </button>
      </header>

      {/* Filter Bar (All / Math / Science / Chinese / English) */}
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
            className={`tap-target shrink-0 rounded-2xl px-4 py-2 text-sm font-bold border ${
              filter === tab.id
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-700'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Wrong Question Cards */}
      {filtered.length === 0 ? (
        <div className="card-apple p-8 text-center space-y-2">
          <CheckCircle2 className="h-10 w-10 mx-auto text-emerald-500" />
          <p className="text-base font-bold text-slate-800">目前沒有符合篩選的錯題</p>
          <p className="text-sm text-slate-500">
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
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <div className="flex items-center gap-2 flex-wrap">
                      <span
                        className="rounded-lg px-2 py-0.5 text-xs font-bold"
                        style={{ backgroundColor: meta.softBg, color: meta.badgeText }}
                      >
                        {meta.name}
                      </span>
                      <span className="text-xs font-semibold text-slate-500">{item.examDate}</span>
                      {item.corrected && (
                        <span className="rounded-full bg-emerald-100 px-2 py-0.5 text-[11px] font-bold text-emerald-800">
                          ✓ 已訂正
                        </span>
                      )}
                    </div>
                    <h2 className="mt-1.5 text-base font-extrabold text-slate-900">
                      {item.examTitle} — 第 {item.questionNumber} 題
                    </h2>
                    {item.practiceHistory.length > 0 && (
                      <p className="text-xs text-slate-500 mt-0.5">
                        重練次數：{item.practiceHistory.length} 次（最近一次：
                        {item.practiceHistory[item.practiceHistory.length - 1].isCorrect
                          ? '答對'
                          : '仍答錯'}
                        ）
                      </p>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-slate-50 p-3 text-sm">
                  <div>
                    <div className="text-xs font-semibold text-slate-400">原本作答</div>
                    <div className="mt-0.5 font-bold text-rose-700 break-all">
                      {formatAnswerDisplay(item.userAnswer, syntheticQ)}
                    </div>
                  </div>
                  <div className="border-l border-slate-200 pl-3">
                    <div className="text-xs font-semibold text-slate-400">標準答案</div>
                    <div className="mt-0.5 font-bold text-emerald-700 break-all">
                      {formatAnswerDisplay(item.correctAnswer, syntheticQ)}
                    </div>
                  </div>
                </div>

                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => openPractice(item)}
                    className="tap-target flex items-center justify-center gap-1 rounded-xl bg-[#007AFF] py-2.5 text-xs font-bold text-white"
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
                        ? 'border-amber-200 bg-amber-50 text-amber-800'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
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
                    className="tap-target flex items-center justify-center gap-1 rounded-xl bg-slate-100 py-2.5 text-xs font-bold text-slate-600 hover:bg-rose-50 hover:text-rose-600"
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

      {/* Re-Practice Modal */}
      {practiceItem && (
        <div
          className="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-slate-900/50 p-3 backdrop-blur-[2px]"
          role="dialog"
          aria-modal="true"
        >
          <div className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-[24px] bg-white p-5 shadow-2xl space-y-4 safe-pb">
            <div className="flex items-start justify-between gap-2">
              <div>
                <div className="text-xs font-bold text-[#007AFF]">錯題再次練習</div>
                <h2 className="text-lg font-extrabold text-slate-900">
                  {practiceItem.examTitle} — 第 {practiceItem.questionNumber} 題
                </h2>
                <p className="text-xs text-slate-500">請對照紙本原題重新作答</p>
              </div>
              <button
                type="button"
                aria-label="關閉練習視窗"
                onClick={() => setPracticeItem(null)}
                className="tap-target flex h-10 w-10 items-center justify-center rounded-xl bg-slate-100 text-slate-600"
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
                    ? 'bg-emerald-50 border border-emerald-200 text-emerald-900'
                    : 'bg-rose-50 border border-rose-200 text-rose-900'
                }`}
              >
                <div className="flex items-center gap-2 font-bold text-sm">
                  {practiceFeedback === 'correct' ? (
                    <>
                      <CheckCircle2 className="h-5 w-5 text-emerald-600" />
                      太棒了！這次答對了！
                    </>
                  ) : (
                    <>
                      <XCircle className="h-5 w-5 text-rose-600" />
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
                    className="tap-target shrink-0 rounded-xl bg-emerald-600 px-3 py-2 text-xs font-bold text-white"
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
              className="tap-target w-full rounded-2xl bg-slate-900 py-4 text-base font-bold text-white disabled:opacity-35"
            >
              檢查重練答案
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
