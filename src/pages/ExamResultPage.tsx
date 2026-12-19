import {
  AlertCircle,
  ArrowLeft,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Edit3,
  Flag,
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

type ResultFilter = 'all' | 'wrong' | 'flagged' | 'manual'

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
  const flaggedCount = exam.questions.filter((q) => q.flagged).length
  const wrongTotalCount =
    (summary?.wrongCount ?? 0) + (summary?.unansweredCount ?? 0) + (summary?.partialCount ?? 0)
  const manualCount = summary?.needsManualCount ?? 0

  const handleToggleScoringMode = async () => {
    triggerHaptic(settings.hapticFeedback)
    const nextMode: MultiChoiceScoringMode =
      exam.multiChoiceScoringMode === 'all_or_nothing' ? 'ceec_partial' : 'all_or_nothing'
    await saveExam({ ...exam, multiChoiceScoringMode: nextMode })
    await gradeAndPersistExam(exam.id)
  }

  const handleToggleMathEquivalent = async () => {
    triggerHaptic(settings.hapticFeedback)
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
    if (filter === 'flagged') {
      return q.flagged
    }
    if (filter === 'manual') {
      return v === 'needs_manual'
    }
    return true
  })

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      <div className="app-scroll-pane">
        <div className="mx-auto w-full max-w-xl px-4 pb-6 pt-3 safe-pt space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          onClick={onBackHome}
          aria-label="返回首頁"
          className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" />
        </button>
        <div className="min-w-0 flex-1 text-center">
          <div className="text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">批改報告</div>
          <h1 className="truncate text-base font-extrabold text-black dark:text-white">
            {exam.title}
          </h1>
        </div>
        <button
          type="button"
          onClick={onEditAnswerKey}
          className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 px-3.5 py-2 text-xs font-bold text-black dark:text-white"
        >
          <Edit3 className="h-3.5 w-3.5 shrink-0" />
          <span>改解答</span>
        </button>
      </header>

      {/* Main Score Hero Card */}
      {summary && (
        <section className="card-apple p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${subjectMeta.pillClass}`}>
              {subjectMeta.name}
            </span>
            <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
              {exam.examDate}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 items-center">
            <div>
              {exam.subject === 'science' &&
              summary.scaledScore !== undefined &&
              summary.scaledMaxPoints === 128 &&
              summary.maxPoints !== 128 ? (
                <>
                  <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                    比例換算（滿分 128）
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span
                      data-testid="science-scaled-score"
                      className="text-4xl font-extrabold text-black dark:text-white"
                    >
                      {summary.scaledScore}
                    </span>
                    <span className="text-base font-bold text-neutral-400 dark:text-[#8E8E93]">
                      / 128
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                    原始 {summary.earnedPoints} / {summary.maxPoints} 分（實計{' '}
                    {summary.scoredQuestions} 題）
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                    總得分
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-4xl font-extrabold text-black dark:text-white">
                      {summary.earnedPoints}
                    </span>
                    <span className="text-base font-bold text-neutral-400 dark:text-[#8E8E93]">
                      / {summary.maxPoints}
                    </span>
                  </div>
                </>
              )}
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                完全答對率
              </div>
              <div
                className={`mt-0.5 text-4xl font-extrabold tabular-nums ${
                  summary.accuracy >= 80
                    ? 'text-[#248A3D] dark:text-[#30D158]'
                    : summary.accuracy >= 60
                      ? 'text-[#007AFF] dark:text-[#0A84FF]'
                      : 'text-[#C26900] dark:text-[#FF9F0A]'
                }`}
              >
                {summary.accuracy}%
              </div>
              {summary.excludedQuestions > 0 && (
                <div className="mt-1 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                  不計分 {summary.excludedQuestions} 題
                </div>
              )}
            </div>
          </div>

          {/* Metrics Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-3 border-t border-black/6 dark:border-white/10 text-center">
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5">
              <div className="text-lg font-extrabold text-black dark:text-white tabular-nums">
                {summary.scoredQuestions}
              </div>
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-[#8E8E93]">
                計分總題
              </div>
            </div>
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5">
              <div className="text-lg font-extrabold text-black dark:text-white tabular-nums">
                {summary.answeredCount}
              </div>
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-[#8E8E93]">
                已作答
              </div>
            </div>
            <div className="rounded-2xl bg-[#34C759]/12 dark:bg-[#30D158]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#248A3D] dark:text-[#30D158] tabular-nums">
                {summary.correctCount}
              </div>
              <div className="text-[11px] font-semibold text-[#248A3D] dark:text-[#30D158]">
                答對
              </div>
            </div>
            <div className="rounded-2xl bg-[#FF3B30]/12 dark:bg-[#FF453A]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#FF3B30] dark:text-[#FF453A] tabular-nums">
                {summary.wrongCount + summary.partialCount}
              </div>
              <div className="text-[11px] font-semibold text-[#FF3B30] dark:text-[#FF453A]">
                錯題/部分
              </div>
            </div>
            <div className="rounded-2xl bg-[#FF9500]/12 dark:bg-[#FF9F0A]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#C26900] dark:text-[#FF9F0A] tabular-nums">
                {summary.unansweredCount}
              </div>
              <div className="text-[11px] font-semibold text-[#C26900] dark:text-[#FF9F0A]">
                未作答
              </div>
            </div>
          </div>

          {/* Live Re-grade Rule Toggles */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleToggleScoringMode}
              className="tap-target rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-neutral-800 dark:text-neutral-200"
            >
              多選規則：{exam.multiChoiceScoringMode === 'all_or_nothing' ? '全對給分' : '學測比例計分'}
            </button>
            {isMath && (
              <button
                type="button"
                onClick={handleToggleMathEquivalent}
                className="tap-target rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-neutral-800 dark:text-neutral-200"
              >
                數學等值比對：{exam.mathEquivalentMode ? '開啟 (2/4 = 1/2)' : '關閉（嚴格）'}
              </button>
            )}
          </div>
        </section>
      )}

      {/* Manual Confirmation Banner */}
      {summary && summary.needsManualCount > 0 && (
        <div className="rounded-2xl border border-[#0A84FF]/35 bg-[#007AFF]/10 dark:bg-[#0A84FF]/16 px-4 py-3 flex items-center gap-2.5 text-sm font-bold text-black dark:text-white">
          <AlertCircle className="h-5 w-5 text-[#007AFF] dark:text-[#64D2FF] shrink-0" />
          <span>有 {summary.needsManualCount} 題待人工確認</span>
        </div>
      )}

      {/* Filter Tabs */}
      <div className={`grid gap-2 ${manualCount > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {(
          [
            { id: 'all' as const, label: `全部 (${exam.questions.length})`, isFlag: false },
            { id: 'wrong' as const, label: `錯題 (${wrongTotalCount})`, isFlag: false },
            { id: 'flagged' as const, label: `標記 (${flaggedCount})`, isFlag: true },
            ...(manualCount > 0
              ? [{ id: 'manual' as const, label: `待確認 (${manualCount})`, isFlag: false }]
              : []),
          ] as const
        ).map((tab) => {
          const isActive = filter === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setFilter(tab.id)
              }}
              className={`tap-target inline-flex items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-xs font-bold border transition-colors ${
                isActive
                  ? tab.isFlag
                    ? 'border-[#FF9500] dark:border-[#FF9F0A] bg-[#FF9500] dark:bg-[#FF9F0A] text-white dark:text-black'
                    : 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                  : tab.isFlag && flaggedCount > 0
                    ? 'border-[#FF9500]/40 dark:border-[#FF9F0A]/40 bg-[#FF9500]/10 dark:bg-[#FF9F0A]/14 text-[#C26900] dark:text-[#FF9F0A]'
                    : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#AEAEB2]'
              }`}
            >
              {tab.isFlag && (
                <Flag className={`h-3.5 w-3.5 shrink-0 ${isActive || flaggedCount > 0 ? 'fill-current' : ''}`} />
              )}
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Question-by-Question Grading List */}
      <section className="space-y-2.5" aria-label="逐題批改明細">
        {visibleQuestions.length === 0 ? (
          <div className="card-apple p-8 text-center space-y-2">
            {filter === 'flagged' ? (
              <>
                <Flag className="h-8 w-8 mx-auto text-neutral-400 dark:text-[#8E8E93]" />
                <p className="text-base font-bold text-black dark:text-white">
                  這份考卷沒有標記待檢查的題目
                </p>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-8 w-8 mx-auto text-[#34C759] dark:text-[#30D158]" />
                <p className="text-base font-bold text-black dark:text-white">
                  這個分類目前沒有題目
                </p>
              </>
            )}
          </div>
        ) : (
        visibleQuestions.map((q) => {
          const res = q.gradeResult
          const verdict = res?.verdict ?? 'unanswered'

          const badgeMap = {
            correct: {
              label: '正確',
              cls: 'bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]',
              Icon: CheckCircle2,
            },
            partial: {
              label: `部分得分 (+${res?.earnedPoints ?? 0})`,
              cls: 'bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 text-[#C26900] dark:text-[#FF9F0A]',
              Icon: HelpCircle,
            },
            wrong: {
              label: '錯誤',
              cls: 'bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]',
              Icon: XCircle,
            },
            unanswered: {
              label: '未作答',
              cls: 'bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 text-[#C26900] dark:text-[#FF9F0A]',
              Icon: MinusCircle,
            },
            needs_manual: {
              label: '需人工確認',
              cls: 'bg-[#007AFF]/15 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF]',
              Icon: AlertCircle,
            },
            excluded: {
              label: q.type === 'handwritten_skip' ? '紙本手寫（不計分）' : '無解答（不計分）',
              cls: 'bg-neutral-200/80 dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#AEAEB2]',
              Icon: MinusCircle,
            },
          }[verdict]

          const BadgeIcon = badgeMap.Icon

          return (
            <article
              key={q.id}
              className={`card-apple p-4 space-y-3 ${
                q.flagged ? 'ring-1 ring-[#FF9500]/50 dark:ring-[#FF9F0A]/45' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="text-lg font-extrabold text-black dark:text-white tabular-nums shrink-0">
                    第 {q.number} 題
                  </span>
                  {q.flagged && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#FF9500]/15 dark:bg-[#FF9F0A]/22 px-2 py-0.5 text-[11px] font-bold text-[#C26900] dark:text-[#FF9F0A]">
                      <Flag className="h-3 w-3 fill-current shrink-0" />
                      <span>當時標記</span>
                    </span>
                  )}
                  {q.section && (
                    <span className="truncate text-xs text-neutral-500 dark:text-[#8E8E93]">
                      {q.section}
                    </span>
                  )}
                </div>
                <span
                  className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${badgeMap.cls}`}
                >
                  <BadgeIcon className="h-3.5 w-3.5 shrink-0" />
                  <span>{badgeMap.label}</span>
                </span>
              </div>

              {verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 text-sm">
                  <div>
                    <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                      你的答案
                    </div>
                    <div className="mt-0.5 font-bold text-black dark:text-white break-all">
                      {formatAnswerDisplay(q.userAnswer, q)}
                    </div>
                  </div>
                  <div className="border-l border-black/10 dark:border-white/10 pl-3">
                    <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                      標準答案
                    </div>
                    <div className="mt-0.5 font-bold text-[#248A3D] dark:text-[#30D158] break-all">
                      {formatAnswerDisplay(q.correctAnswer, q)}
                    </div>
                  </div>
                </div>
              )}

              {res?.note && (
                <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">{res.note}</p>
              )}

              {(verdict === 'needs_manual' || res?.manualOverride) && verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'correct')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'correct'
                        ? 'border-[#34C759] dark:border-[#30D158] bg-[#34C759] dark:bg-[#30D158] text-white dark:text-black'
                        : 'border-[#30D158]/35 bg-[#30D158]/12 text-[#248A3D] dark:text-[#30D158]'
                    }`}
                  >
                    <Check className="h-4 w-4 shrink-0" />
                    <span>判定正確</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'wrong')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'wrong'
                        ? 'border-[#FF3B30] dark:border-[#FF453A] bg-[#FF3B30] dark:bg-[#FF453A] text-white'
                        : 'border-[#FF453A]/35 bg-[#FF453A]/12 text-[#FF3B30] dark:text-[#FF453A]'
                    }`}
                  >
                    <X className="h-4 w-4 shrink-0" />
                    <span>判定錯誤</span>
                  </button>
                </div>
              )}
            </article>
          )
        })
        )}
      </section>
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="ios-glass-bar shrink-0 w-full z-20 px-4 pt-2 safe-bottom-nav">
        <div className="mx-auto max-w-xl grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={onBackHome}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#E5E5EA] dark:bg-[#2C2C2E] py-3.5 text-base font-bold text-black dark:text-white"
          >
            <Home className="h-5 w-5 shrink-0" />
            <span>回首頁</span>
          </button>
          <button
            type="button"
            onClick={onGoWrongBank}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] py-3.5 text-base font-bold text-white"
          >
            <BookOpenCheck className="h-5 w-5 shrink-0" />
            <span>錯題紀錄</span>
          </button>
        </div>
      </div>
    </div>
  )
}
