import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Edit3,
  HelpCircle,
  Home,
  MinusCircle,
  X,
  XCircle,
} from 'lucide-react'
import { useState } from 'react'
import { SUBJECTS } from '../data/subjects'
import { gradeAndPersistExam, saveExam, setManualGradeOverride } from '../db/database'
import type { AppSettings, ExamRecord, MultiChoiceScoringMode } from '../types/exam'
import { formatAnswerDisplay } from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'

interface ExamResultPageProps {
  exam: ExamRecord
  settings: AppSettings
  onBackHome: () => void
  onEditAnswerKey: () => void
  onGoWrongBank: () => void
}

type ResultFilter = 'all' | 'wrong' | 'manual'

export function ExamResultPage({
  exam,
  settings,
  onBackHome,
  onEditAnswerKey,
  onGoWrongBank,
}: ExamResultPageProps) {
  const [filter, setFilter] = useState<ResultFilter>('all')
  const summary = exam.summary
  const subjectMeta = SUBJECTS[exam.subject]
  const isMath = exam.subject === 'mathA' || exam.subject === 'mathB'

  const handleToggleScoringMode = async () => {
    triggerHaptic(settings.hapticFeedback)
    const nextMode: MultiChoiceScoringMode =
      exam.multiChoiceScoringMode === 'all_or_nothing' ? 'ceec_partial' : 'all_or_nothing'
    await saveExam({ ...exam, multiChoiceScoringMode: nextMode })
    await gradeAndPersistExam(exam.id)
  }

  const handleToggleMathEquivalent = async () => {
    triggerHaptic(settings.hapticFeedback)
    // Clear previous auto notes while preserving manual overrides
    await saveExam({ ...exam, mathEquivalentMode: !exam.mathEquivalentMode })
    await gradeAndPersistExam(exam.id)
  }

  const handleManualOverride = async (questionId: string, verdict: 'correct' | 'wrong') => {
    triggerHaptic(settings.hapticFeedback)
    await setManualGradeOverride(exam.id, questionId, verdict)
  }

  const visibleQuestions = exam.questions.filter((q) => {
    const v = q.gradeResult?.verdict
    if (filter === 'wrong') {
      return v === 'wrong' || v === 'unanswered' || v === 'partial'
    }
    if (filter === 'manual') {
      return v === 'needs_manual'
    }
    return true
  })

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-3 safe-pt space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackHome}
          aria-label="返回首頁"
          className="tap-target flex h-11 w-11 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-700"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-xs font-bold text-slate-500">自動批改報告</div>
          <h1 className="truncate text-base font-extrabold text-slate-900">{exam.title}</h1>
        </div>
        <button
          type="button"
          onClick={onEditAnswerKey}
          className="tap-target inline-flex items-center gap-1 rounded-2xl bg-white border border-slate-200 px-3 py-2 text-xs font-bold text-slate-700"
        >
          <Edit3 className="h-3.5 w-3.5" />
          改解答
        </button>
      </header>

      {/* Main Score Hero Card */}
      {summary && (
        <section className="card-apple p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span
              className="rounded-full px-3 py-1 text-xs font-bold"
              style={{ backgroundColor: subjectMeta.softBg, color: subjectMeta.badgeText }}
            >
              {subjectMeta.name}
            </span>
            <span className="text-xs font-semibold text-slate-500">{exam.examDate}</span>
          </div>

          <div className="grid grid-cols-2 gap-4 items-center">
            <div>
              <div className="text-xs font-semibold text-slate-500">總得分</div>
              <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                <span className="text-4xl font-extrabold text-slate-900">
                  {summary.earnedPoints}
                </span>
                <span className="text-base font-bold text-slate-400">/ {summary.maxPoints}</span>
              </div>
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-slate-500">完全答對率</div>
              <div
                className={`mt-0.5 text-4xl font-extrabold tabular-nums ${
                  summary.accuracy >= 80
                    ? 'text-emerald-600'
                    : summary.accuracy >= 60
                      ? 'text-[#007AFF]'
                      : 'text-amber-600'
                }`}
              >
                {summary.accuracy}%
              </div>
            </div>
          </div>

          {/* Metrics Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-2 border-t border-slate-100 text-center">
            <div className="rounded-xl bg-slate-50 p-2.5">
              <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.scoredQuestions}
              </div>
              <div className="text-[11px] font-semibold text-slate-500">計分總題</div>
            </div>
            <div className="rounded-xl bg-slate-50 p-2.5">
              <div className="text-lg font-extrabold text-slate-900 tabular-nums">
                {summary.answeredCount}
              </div>
              <div className="text-[11px] font-semibold text-slate-500">已作答</div>
            </div>
            <div className="rounded-xl bg-emerald-50 p-2.5">
              <div className="text-lg font-extrabold text-emerald-700 tabular-nums">
                {summary.correctCount}
              </div>
              <div className="text-[11px] font-semibold text-emerald-700">答對</div>
            </div>
            <div className="rounded-xl bg-rose-50 p-2.5">
              <div className="text-lg font-extrabold text-rose-700 tabular-nums">
                {summary.wrongCount + summary.partialCount}
              </div>
              <div className="text-[11px] font-semibold text-rose-700">錯題/部分</div>
            </div>
            <div className="rounded-xl bg-amber-50 p-2.5">
              <div className="text-lg font-extrabold text-amber-800 tabular-nums">
                {summary.unansweredCount}
              </div>
              <div className="text-[11px] font-semibold text-amber-800">未作答</div>
            </div>
          </div>

          {/* Live Re-grade Rule Toggles */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleToggleScoringMode}
              className="tap-target rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
            >
              多選規則：{exam.multiChoiceScoringMode === 'all_or_nothing' ? '全對給分' : '學測比例計分'}
            </button>
            {isMath && (
              <button
                type="button"
                onClick={handleToggleMathEquivalent}
                className="tap-target rounded-xl bg-slate-100 px-3 py-2 text-xs font-bold text-slate-700 hover:bg-slate-200"
              >
                數學等值比對：{exam.mathEquivalentMode ? '開啟 (2/4 = 1/2)' : '關閉（嚴格）'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Manual Confirmation Banner if Needed */}
      {summary && summary.needsManualCount > 0 && (
        <div className="rounded-2xl border-2 border-blue-200 bg-blue-50 p-4 flex items-start gap-3">
          <AlertCircle className="h-5 w-5 text-[#007AFF] shrink-0 mt-0.5" />
          <div className="text-sm text-slate-800">
            <strong className="font-bold">有 {summary.needsManualCount} 題需要您人工確認</strong>
            <p className="mt-0.5 text-xs text-slate-600">
              可能是複合根式格式不同或尚未輸入標準答案，請在下方點擊「判定正確」或「判定錯誤」，系統將立即重算分數與錯題。
            </p>
          </div>
        </div>
      )}

      {/* Filter Tabs */}
      <div className="grid grid-cols-3 gap-2">
        {(
          [
            { id: 'all', label: `全部 (${exam.questions.length})` },
            {
              id: 'wrong',
              label: `錯題與未答 (${(summary?.wrongCount ?? 0) + (summary?.unansweredCount ?? 0) + (summary?.partialCount ?? 0)})`,
            },
            { id: 'manual', label: `待確認 (${summary?.needsManualCount ?? 0})` },
          ] as const
        ).map((tab) => (
          <button
            key={tab.id}
            type="button"
            onClick={() => setFilter(tab.id)}
            className={`tap-target rounded-2xl px-2 py-2.5 text-xs font-bold border transition-colors ${
              filter === tab.id
                ? 'border-slate-900 bg-slate-900 text-white'
                : 'border-slate-200 bg-white text-slate-600'
            }`}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Question-by-Question Grading List */}
      <section className="space-y-2.5" aria-label="逐題批改明細">
        {visibleQuestions.map((q) => {
          const res = q.gradeResult
          const verdict = res?.verdict ?? 'unanswered'

          const badgeMap = {
            correct: {
              label: '正確',
              cls: 'bg-emerald-100 text-emerald-800',
              Icon: CheckCircle2,
            },
            partial: {
              label: `部分得分 (+${res?.earnedPoints ?? 0})`,
              cls: 'bg-amber-100 text-amber-800',
              Icon: HelpCircle,
            },
            wrong: {
              label: '錯誤',
              cls: 'bg-rose-100 text-rose-700',
              Icon: XCircle,
            },
            unanswered: {
              label: '未作答',
              cls: 'bg-amber-100 text-amber-900',
              Icon: MinusCircle,
            },
            needs_manual: {
              label: '需人工確認',
              cls: 'bg-blue-100 text-[#007AFF]',
              Icon: AlertCircle,
            },
            excluded: {
              label: '紙本手寫（不計分）',
              cls: 'bg-slate-100 text-slate-600',
              Icon: MinusCircle,
            },
          }[verdict]

          const BadgeIcon = badgeMap.Icon

          return (
            <article key={q.id} className="card-apple p-4 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <span className="text-lg font-extrabold text-slate-900 tabular-nums">
                    第 {q.number} 題
                  </span>
                  {q.section && <span className="text-xs text-slate-500">{q.section}</span>}
                </div>
                <span
                  className={`inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${badgeMap.cls}`}
                >
                  <BadgeIcon className="h-3.5 w-3.5" />
                  {badgeMap.label}
                </span>
              </div>

              {verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-slate-50 p-3 text-sm">
                  <div>
                    <div className="text-xs font-semibold text-slate-400">你的答案</div>
                    <div className="mt-0.5 font-bold text-slate-900 break-all">
                      {formatAnswerDisplay(q.userAnswer, q)}
                    </div>
                  </div>
                  <div className="border-l border-slate-200 pl-3">
                    <div className="text-xs font-semibold text-slate-400">標準答案</div>
                    <div className="mt-0.5 font-bold text-emerald-700 break-all">
                      {formatAnswerDisplay(q.correctAnswer, q)}
                    </div>
                  </div>
                </div>
              )}

              {res?.note && <p className="text-xs text-slate-500">{res.note}</p>}

              {/* Manual confirmation controls for math / ambiguous questions */}
              {(verdict === 'needs_manual' || res?.manualOverride) && verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'correct')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'correct'
                        ? 'border-emerald-600 bg-emerald-600 text-white'
                        : 'border-emerald-200 bg-emerald-50 text-emerald-800'
                    }`}
                  >
                    <Check className="h-4 w-4" />
                    判定正確
                  </button>
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'wrong')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'wrong'
                        ? 'border-rose-600 bg-rose-600 text-white'
                        : 'border-rose-200 bg-rose-50 text-rose-700'
                    }`}
                  >
                    <X className="h-4 w-4" />
                    判定錯誤
                  </button>
                </div>
              )}
            </article>
          )
        })}
      </section>

      {/* Bottom Action Bar */}
      <div className="fixed inset-x-0 bottom-0 z-20 border-t border-slate-200/90 bg-white/95 backdrop-blur-md px-4 pt-3 safe-bottom-nav">
        <div className="mx-auto max-w-xl grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-slate-100 py-3.5 text-base font-bold text-slate-800"
          >
            <Home className="h-5 w-5" />
            回首頁
          </button>
          <button
            type="button"
            onClick={onGoWrongBank}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#007AFF] py-3.5 text-base font-bold text-white"
          >
            <BookOpenCheck className="h-5 w-5" />
            前往錯題紀錄
          </button>
        </div>
      </div>
    </div>
  )
}
