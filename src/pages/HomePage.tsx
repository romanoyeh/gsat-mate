import {
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  Clock,
  FilePlus2,
  History,
  Moon,
  Play,
  Settings,
  Sparkles,
  Sun,
  Wifi,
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
    <div className="relative flex items-center justify-center shrink-0" style={{ width: size, height: size }}>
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
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-4 safe-pt space-y-5">
      {/* iOS Large Title Header */}
      <header className="flex items-start justify-between gap-3 pt-1">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93]">
            115 學測模考數位答案卡
          </p>
          <h1 className="mt-0.5 text-[34px] leading-tight font-extrabold tracking-tight text-black dark:text-white">
            GSAT Mate
          </h1>
        </div>

        <div className="flex items-center gap-2 pt-1">
          <span
            className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border ${
              isOnline
                ? 'border-emerald-500/25 bg-emerald-500/10 text-emerald-700 dark:text-[#30D158]'
                : 'border-amber-500/30 bg-amber-500/15 text-amber-700 dark:text-[#FF9F0A]'
            }`}
          >
            {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
            {isOnline ? '已就緒' : '離線中'}
          </span>

          <button
            type="button"
            id="home-theme-toggle"
            aria-label={resolvedTheme === 'dark' ? '切換淺色模式' : '切換深色模式'}
            onClick={() => void onToggleTheme()}
            className="tap-target flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-neutral-800 dark:text-[#FF9F0A] shadow-xs"
          >
            {resolvedTheme === 'dark' ? (
              <Sun className="h-5 w-5" />
            ) : (
              <Moon className="h-5 w-5 text-[#007AFF]" />
            )}
          </button>
        </div>
      </header>

      {/* Primary Hero CTA: Start New Mock Exam */}
      <button
        type="button"
        id="home-start-new-exam"
        onClick={() => onNavigate({ page: 'create' })}
        className="tap-target ios-hero-blue w-full rounded-[24px] px-5 py-5 text-left text-white transition-all flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-[18px] bg-white/20 backdrop-blur-xs">
            <FilePlus2 className="h-7 w-7 stroke-[2.2]" />
          </div>
          <div>
            <div className="text-xl font-bold tracking-tight">開始新模考</div>
            <div className="mt-0.5 text-sm text-white/80">
              紙本作答 × 手機單手記卡・支援國英數自 5 科
            </div>
          </div>
        </div>
        <ChevronRight className="h-6 w-6 shrink-0 opacity-85" />
      </button>

      {/* Continue Last Exam Card with Apple Fitness Progress Ring */}
      {activeExam &&
        (() => {
          const prog = getExamProgress(activeExam)
          const ringPercent =
            activeExam.status === 'graded' ? (activeExam.summary?.accuracy ?? 0) : prog.pct
          const ringColor =
            activeExam.status === 'graded' ? '#30D158' : '#0A84FF'

          return (
            <section className="card-apple p-5 space-y-4">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93]">
                  {activeExam.status === 'graded' ? '最近一次模考' : '繼續上次模考'}
                </span>
                <span
                  className={`rounded-full px-2.5 py-0.5 text-xs font-bold ${SUBJECTS[activeExam.subject].pillClass}`}
                >
                  {SUBJECTS[activeExam.subject].name}
                </span>
              </div>

              <div className="flex items-center justify-between gap-4">
                <div className="min-w-0 flex-1">
                  <h2 className="text-lg font-bold tracking-tight text-black dark:text-white leading-snug">
                    {activeExam.title}
                  </h2>
                  <p className="mt-1 text-sm text-neutral-500 dark:text-[#AEAEB2] flex items-center gap-1.5 flex-wrap">
                    <span>{activeExam.examDate}</span>
                    <span>•</span>
                    {activeExam.status === 'graded' && activeExam.summary ? (
                      <span className="font-semibold text-[#248A3D] dark:text-[#30D158] tabular-nums">
                        {activeExam.summary.earnedPoints} / {activeExam.summary.maxPoints} 分
                      </span>
                    ) : (
                      <span className="tabular-nums">
                        已答 {prog.answered} / {prog.total} 題
                      </span>
                    )}
                  </p>
                </div>

                <ActivityRing
                  percent={ringPercent}
                  color={ringColor}
                  label={`${Math.round(ringPercent)}%`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5 pt-0.5">
                {activeExam.status === 'graded' ? (
                  <button
                    type="button"
                    onClick={() => onNavigate({ page: 'result', examId: activeExam.id })}
                    className="tap-target col-span-2 flex items-center justify-center gap-2 rounded-2xl bg-black dark:bg-white px-4 py-3.5 text-base font-bold text-white dark:text-black"
                  >
                    查看批改報告
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      id="home-continue-exam"
                      onClick={() => onNavigate({ page: 'take', examId: activeExam.id })}
                      className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-black dark:bg-white px-4 py-3.5 text-base font-bold text-white dark:text-black"
                    >
                      <Play className="h-4 w-4 fill-current" />
                      繼續作答
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'answerKey', examId: activeExam.id })}
                      className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#34C759] dark:bg-[#30D158] px-4 py-3.5 text-base font-bold text-white dark:text-black"
                    >
                      輸入解答
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })()}

      {/* 2x2 Apple Fitness-style Feature Tiles */}
      <section className="grid grid-cols-2 gap-3" aria-label="主要功能選單">
        <button
          type="button"
          id="nav-history"
          onClick={() => onNavigate({ page: 'history' })}
          className="card-apple tap-target p-4 text-left hover:opacity-95 transition-all flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#0A84FF]">
              <History className="h-6 w-6" />
            </div>
            <span className="text-2xl font-extrabold text-black dark:text-white tabular-nums">
              {exams.length}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-black dark:text-white">歷史模考</div>
            <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">管理所有考試與答案卡</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-wrongs"
          onClick={() => onNavigate({ page: 'wrongs' })}
          className="card-apple tap-target p-4 text-left hover:opacity-95 transition-all flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#FF3B30]/12 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]">
              <BookOpenCheck className="h-6 w-6" />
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
          <div className="mt-3">
            <div className="text-base font-bold text-black dark:text-white">錯題紀錄</div>
            <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">待訂正題目與重練</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-stats"
          onClick={() => onNavigate({ page: 'stats' })}
          className="card-apple tap-target p-4 text-left hover:opacity-95 transition-all flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-[#34C759]/14 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]">
              <BarChart3 className="h-6 w-6" />
            </div>
            <span className="text-xl font-extrabold text-black dark:text-white tabular-nums">
              {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-black dark:text-white">成績統計</div>
            <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">各科正確率與趨勢</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-settings"
          onClick={() => onNavigate({ page: 'settings' })}
          className="card-apple tap-target p-4 text-left hover:opacity-95 transition-all flex flex-col justify-between min-h-[126px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-[14px] bg-neutral-200/80 dark:bg-[#2C2C2E] text-neutral-700 dark:text-[#EBEBF5]">
              <Settings className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-black dark:text-white">設定與備份</div>
            <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">外觀、字體與匯出</div>
          </div>
        </button>
      </section>

      {/* First-time empty helper */}
      {exams.length === 0 && (
        <section className="card-apple p-5 space-y-3">
          <div className="flex items-center gap-2.5 text-black dark:text-white">
            <Sparkles className="h-5 w-5 text-[#007AFF] dark:text-[#0A84FF]" />
            <h2 className="text-base font-bold">第一次使用？快速體驗全功能</h2>
          </div>
          <p className="text-sm leading-relaxed text-neutral-600 dark:text-[#AEAEB2]">
            所有資料皆儲存於您的本機裝置（IndexedDB），免登入即可離線使用。您可以立即建立新模考，或載入一組包含國、英、數A、自然 115 學測題型的示範紀錄。
          </p>
          <button
            type="button"
            disabled={seeding}
            onClick={async () => {
              setSeeding(true)
              await onLoadDemoData()
              setSeeding(false)
            }}
            className="tap-target w-full rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3.5 text-sm font-bold text-black dark:text-white hover:opacity-90 transition-colors"
          >
            {seeding ? '載入中…' : '載入 115 學測各科示範資料（4 份）'}
          </button>
        </section>
      )}

      {/* Recent Exams List */}
      {exams.length > 1 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93]">
              近期模考
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'history' })}
              className="text-xs font-bold text-[#007AFF] dark:text-[#0A84FF]"
            >
              查看全部
            </button>
          </div>
          <div className="space-y-2.5">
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
                  className="card-apple tap-target w-full p-4 text-left flex items-center justify-between gap-3 hover:opacity-95"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span className={`rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                        {meta.shortName}
                      </span>
                      <span className="text-xs text-neutral-500 dark:text-[#8E8E93] flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {exam.examDate}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-base font-bold text-black dark:text-white">
                      {exam.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {exam.status === 'graded' && exam.summary ? (
                      <>
                        <div className="text-base font-extrabold text-[#248A3D] dark:text-[#30D158] tabular-nums">
                          {exam.summary.accuracy}%
                        </div>
                        <div className="text-xs text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                          {exam.summary.earnedPoints}/{exam.summary.maxPoints} 分
                        </div>
                      </>
                    ) : (
                      <span className="rounded-full bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 px-2.5 py-1 text-xs font-bold text-[#007AFF] dark:text-[#64D2FF]">
                        作答中
                      </span>
                    )}
                  </div>
                </button>
              )
            })}
          </div>
        </section>
      )}
    </div>
  )
}
