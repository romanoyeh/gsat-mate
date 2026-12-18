import {
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  FilePlus2,
  History,
  Moon,
  Play,
  Settings,
  Sparkles,
  Sun,
  WifiOff,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { SUBJECTS } from '../data/subjects'
import type { ExamRecord, WrongQuestionRecord } from '../types/exam'
import { getGradableQuestions, isAnswerFilled } from '../utils/gradingEngine'

export type AppRoute =
  | { page: 'home' }
  | { page: 'create' }
  | { page: 'take'; examId: string }
  | { page: 'answerKey'; examId: string }
  | { page: 'result'; examId: string }
  | { page: 'history' }
  | { page: 'wrongs' }
  | { page: 'stats' }
  | { page: 'settings' }

interface HomePageProps {
  exams: ExamRecord[]
  wrongQuestions: WrongQuestionRecord[]
  resolvedTheme: 'light' | 'dark'
  onToggleTheme: () => Promise<void>
  onNavigate: (route: AppRoute) => void
  onLoadDemoData: () => Promise<void>
}

function ActivityRing({
  percent,
  color,
  size = 54,
  stroke = 5.5,
  label,
}: {
  percent: number
  color: string
  size?: number
  stroke?: number
  label: string
}) {
  const clamped = Math.max(0, Math.min(100, percent))
  const r = (size - stroke) / 2
  const circ = 2 * Math.PI * r
  const offset = circ - (clamped / 100) * circ

  return (
    <div
      className="relative flex items-center justify-center shrink-0"
      style={{ width: size, height: size }}
    >
      <svg width={size} height={size} className="-rotate-90" aria-hidden="true">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth={stroke}
          className="text-black/8 dark:text-white/12"
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={stroke}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          className="transition-all duration-500"
        />
      </svg>
      <span className="absolute text-[11px] font-extrabold tabular-nums text-black dark:text-white">
        {label}
      </span>
    </div>
  )
}

export function HomePage({
  exams,
  wrongQuestions,
  resolvedTheme,
  onToggleTheme,
  onNavigate,
  onLoadDemoData,
}: HomePageProps) {
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [seeding, setSeeding] = useState(false)

  useEffect(() => {
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const activeExam = exams.find((e) => e.status !== 'graded') ?? exams[0]
  const activeWrongCount = wrongQuestions.filter((w) => !w.removed && !w.corrected).length
  const gradedExams = exams.filter((e) => e.status === 'graded')
  const avgAccuracy =
    gradedExams.length > 0
      ? Math.round(
          (gradedExams.reduce((acc, e) => acc + (e.summary?.accuracy ?? 0), 0) /
            gradedExams.length) *
            10,
        ) / 10
      : null

  const getExamProgress = (exam: ExamRecord) => {
    const gradable = getGradableQuestions(exam.questions)
    const answered = gradable.filter((q) => isAnswerFilled(q.userAnswer)).length
    const pct = gradable.length > 0 ? Math.round((answered / gradable.length) * 100) : 0
    return { answered, total: gradable.length, pct }
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-5 safe-pt space-y-4">
      {/* Minimal Header */}
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[32px] leading-none font-extrabold tracking-tight text-black dark:text-white">
          GSAT Mate
        </h1>

        <div className="flex items-center gap-2">
          {!isOnline && (
            <span className="inline-flex items-center gap-1 rounded-full bg-amber-500/18 px-3 py-1.5 text-xs font-bold text-amber-700 dark:text-[#FF9F0A]">
              <WifiOff className="h-3.5 w-3.5" />
              離線
            </span>
          )}

          <button
            type="button"
            id="home-theme-toggle"
            aria-label={resolvedTheme === 'dark' ? '切換淺色' : '切換深色'}
            onClick={() => void onToggleTheme()}
            className="liquid-glass-orb tap-target flex h-11 w-11 items-center justify-center rounded-full text-black dark:text-[#FF9F0A]"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-5 w-5" />
            ) : (
              <Moon className="h-5 w-5 text-[#007AFF]" />
            )}
          </button>
        </div>
      </header>

      {/* Primary Hero CTA */}
      <button
        type="button"
        id="home-start-new-exam"
        onClick={() => onNavigate({ page: 'create' })}
        className="tap-target ios-hero-blue w-full rounded-[26px] px-5 py-5 text-left text-white transition-all flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5">
          <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-2xl bg-white/20">
            <FilePlus2 className="h-6 w-6 stroke-[2.3]" />
          </div>
          <span className="text-xl font-bold tracking-tight">開始新模考</span>
        </div>
        <ChevronRight className="h-6 w-6 shrink-0 opacity-85" />
      </button>

      {/* Continue Last Exam Card */}
      {activeExam &&
        (() => {
          const prog = getExamProgress(activeExam)
          const ringPercent =
            activeExam.status === 'graded' ? (activeExam.summary?.accuracy ?? 0) : prog.pct
          const ringColor = activeExam.status === 'graded' ? '#30D158' : '#0A84FF'

          return (
            <section className="card-apple p-5 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${SUBJECTS[activeExam.subject].pillClass}`}
                    >
                      {SUBJECTS[activeExam.subject].shortName}
                    </span>
                    <span className="text-xs text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                      {activeExam.examDate}
                    </span>
                  </div>
                  <h2 className="truncate text-lg font-bold text-black dark:text-white">
                    {activeExam.title}
                  </h2>
                  <p className="text-sm text-neutral-500 dark:text-[#AEAEB2] tabular-nums">
                    {activeExam.status === 'graded' && activeExam.summary
                      ? `${activeExam.summary.earnedPoints} / ${activeExam.summary.maxPoints} 分`
                      : `${prog.answered} / ${prog.total} 題`}
                  </p>
                </div>

                <ActivityRing
                  percent={ringPercent}
                  color={ringColor}
                  label={`${Math.round(ringPercent)}%`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                {activeExam.status === 'graded' ? (
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'result', examId: activeExam.id })}
                    className="tap-target col-span-2 rounded-full bg-black dark:bg-white px-4 py-3 text-base font-bold text-white dark:text-black"
                  >
                    查看報告
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      id="home-continue-exam"
                      onClick={() => onNavigate({ page: 'take', examId: activeExam.id })}
                      className="tap-target flex items-center justify-center gap-2 rounded-full bg-black dark:bg-white px-4 py-3 text-base font-bold text-white dark:text-black"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      繼續作答
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'answerKey', examId: activeExam.id })}
                      className="tap-target rounded-full bg-[#34C759] dark:bg-[#30D158] px-4 py-3 text-base font-bold text-white dark:text-black"
                    >
                      對答案
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })()}

      {/* Clean 2x2 Liquid Glass Bento Tiles */}
      <section className="grid grid-cols-2 gap-3" aria-label="功能選單">
        <button
          type="button"
          id="nav-history"
          onClick={() => onNavigate({ page: 'history' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[108px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#007AFF]/15 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF]">
              <History className="h-5 w-5" />
            </div>
            <span className="text-2xl font-extrabold text-black dark:text-white tabular-nums">
              {exams.length}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-black dark:text-white">歷史模考</div>
        </button>

        <button
          type="button"
          id="nav-wrongs"
          onClick={() => onNavigate({ page: 'wrongs' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[108px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#FF3B30]/15 dark:bg-[#FF453A]/22 text-[#FF3B30] dark:text-[#FF453A]">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <span
              className={`text-2xl font-extrabold tabular-nums ${
                activeWrongCount > 0
                  ? 'text-[#FF3B30] dark:text-[#FF453A]'
                  : 'text-black dark:text-white'
              }`}
            >
              {activeWrongCount}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-black dark:text-white">錯題紀錄</div>
        </button>

        <button
          type="button"
          id="nav-stats"
          onClick={() => onNavigate({ page: 'stats' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[108px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-[#34C759]/15 dark:bg-[#30D158]/22 text-[#248A3D] dark:text-[#30D158]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <span className="text-xl font-extrabold text-black dark:text-white tabular-nums">
              {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-black dark:text-white">成績統計</div>
        </button>

        <button
          type="button"
          id="nav-settings"
          onClick={() => onNavigate({ page: 'settings' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[108px]"
        >
          <div className="flex h-10 w-10 items-center justify-center rounded-2xl bg-black/8 dark:bg-white/12 text-neutral-700 dark:text-[#EBEBF5]">
            <Settings className="h-5 w-5" />
          </div>
          <div className="mt-3 text-base font-bold text-black dark:text-white">設定</div>
        </button>
      </section>

      {/* Minimal Demo Data Loader when empty */}
      {exams.length === 0 && (
        <div className="flex justify-center pt-1">
          <button
            type="button"
            disabled={seeding}
            onClick={async () => {
              setSeeding(true)
              await onLoadDemoData()
              setSeeding(false)
            }}
            className="liquid-glass-pill tap-target inline-flex items-center gap-2 rounded-full px-5 py-3 text-sm font-bold text-black dark:text-white"
          >
            <Sparkles className="h-4 w-4 text-[#007AFF] dark:text-[#64D2FF]" />
            {seeding ? '載入中…' : '載入示範資料'}
          </button>
        </div>
      )}

      {/* Recent Exams */}
      {exams.length > 1 && (
        <section className="space-y-2">
          {exams.slice(0, 3).map((exam) => {
            const meta = SUBJECTS[exam.subject]
            return (
              <button
                key={exam.id}
                type="button"
                onClick={() =>
                  onNavigate(
                    exam.status === 'graded'
                      ? { page: 'result', examId: exam.id }
                      : { page: 'take', examId: exam.id },
                  )
                }
                className="card-apple tap-target w-full px-4 py-3.5 text-left flex items-center justify-between gap-3"
              >
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                      {meta.shortName}
                    </span>
                    <span className="truncate text-sm font-bold text-black dark:text-white">
                      {exam.title}
                    </span>
                  </div>
                </div>
                <div className="text-right shrink-0 tabular-nums">
                  {exam.status === 'graded' && exam.summary ? (
                    <span className="text-base font-extrabold text-[#248A3D] dark:text-[#30D158]">
                      {exam.summary.accuracy}%
                    </span>
                  ) : (
                    <span className="text-xs font-bold text-[#007AFF] dark:text-[#64D2FF]">
                      作答中
                    </span>
                  )}
                </div>
              </button>
            )
          })}
        </section>
      )}
    </div>
  )
}
