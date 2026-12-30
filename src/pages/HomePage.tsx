import {
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  Cloud,
  CloudOff,
  FilePlus2,
  History,
  Play,
  RefreshCw,
  Settings,
  Sparkles,
  WifiOff,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useCloudSync } from '../cloud/cloudSyncContext'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { updateSettings } from '../db/database'
import type { AppSettings, ExamRecord, SubjectId, WrongQuestionRecord } from '../types/exam'
import { getGradableQuestions, isAnswerFilled } from '../utils/gradingEngine'
import { triggerHaptic } from '../utils/haptics'
import {
  type DailyRecommendationResult,
  toggleTargetSubject,
} from '../utils/studyRecommendation'

export type AppRoute =
  | { page: 'home' }
  | { page: 'create'; initialSubject?: SubjectId }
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
  settings: AppSettings
  recommendation: DailyRecommendationResult
  onNavigate: (route: AppRoute) => void
  onLoadDemoData: () => Promise<void>
}

function ActivityRing({
  percent,
  color,
  size = 60,
  stroke = 5,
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
          className="transition-all duration-300"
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
  settings,
  recommendation,
  onNavigate,
  onLoadDemoData,
}: HomePageProps) {
  const { user, syncStatus } = useCloudSync()
  const [isOnline, setIsOnline] = useState(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )
  const [seeding, setSeeding] = useState(false)
  const [recOffset, setRecOffset] = useState(0)
  const [showTargetPicker, setShowTargetPicker] = useState(false)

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

  const shownRec =
    recommendation.rankedTargets[recOffset % recommendation.rankedTargets.length] ??
    recommendation.primary
  const shownMeta = SUBJECTS[shownRec.subject]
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
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-5 safe-pt space-y-4">
      {/* Clean Minimal Header */}
      <header className="flex items-center justify-between gap-3">
        <div>
          <h1 className="text-[28px] leading-tight font-extrabold tracking-tight text-[#F4F4F6]">
            GSAT Mate
          </h1>
          <p className="text-xs font-semibold text-[#8E9297]">學測數位答案卡</p>
        </div>

        <button
          type="button"
          id="home-cloud-sync-pill"
          onClick={() => onNavigate({ page: 'settings' })}
          className={`min-h-[40px] shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
            !isOnline || syncStatus === 'offline'
              ? 'bg-[#F5B82E]/[0.16] text-[#FBBF24]'
              : !user
                ? 'bg-[#16161A] hover:bg-[#1E1E24] text-[#A1A1AA]'
                : syncStatus === 'syncing' || syncStatus === 'connecting'
                  ? 'bg-[#3B96F3]/[0.16] text-[#60A5FA]'
                  : syncStatus === 'error'
                    ? 'bg-[#EA4335]/[0.16] text-[#F87171]'
                    : 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
          }`}
        >
          {!isOnline || syncStatus === 'offline' ? (
            <>
              <WifiOff className="h-3.5 w-3.5 shrink-0" />
              <span>{user ? '離線待同步' : '離線'}</span>
            </>
          ) : !user ? (
            <>
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span>雲端備份</span>
            </>
          ) : syncStatus === 'syncing' || syncStatus === 'connecting' ? (
            <>
              <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
              <span>同步中…</span>
            </>
          ) : syncStatus === 'error' ? (
            <>
              <CloudOff className="h-3.5 w-3.5 shrink-0" />
              <span>同步重試</span>
            </>
          ) : (
            <>
              <Cloud className="h-3.5 w-3.5 shrink-0" />
              <span>已雲端同步</span>
            </>
          )}
        </button>
      </header>

      {/* Primary Hero CTA */}
      <button
        type="button"
        id="home-start-new-exam"
        onClick={() => onNavigate({ page: 'create' })}
        className="tap-target ios-hero-blue w-full rounded-[22px] px-5 py-4 text-left text-[#09090B] transition-opacity hover:opacity-95 flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-3.5 min-w-0">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-black/[0.07]">
            <FilePlus2 className="h-6 w-6" />
          </div>
          <div className="min-w-0">
            <div className="text-lg font-extrabold tracking-tight leading-tight">開始新模考</div>
            <div className="mt-0.5 text-xs font-medium text-black/60 truncate">
              建立五科答案卡，考完快速對答案
            </div>
          </div>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 opacity-60" />
      </button>

      {/* Non-mandatory Daily Subject Recommendation */}
      <section
        id="home-daily-recommendation"
        className="card-apple p-4 space-y-3"
        aria-label="今日練習建議"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
            <h2 className="text-xs font-bold tracking-wider text-[#F4F4F6] shrink-0">
              今日建議
            </h2>
            {recommendation.touchedTodaySubjects.length > 0 ? (
              <span className="rounded-full bg-[#34C77B]/[0.15] px-2 py-0.5 text-[10px] font-bold text-[#4ADE80] whitespace-nowrap">
                {recommendation.touchedTodaySubjects.length > 2
                  ? `今日已練 ${recommendation.touchedTodaySubjects.length} 科 ✓`
                  : `今日已練 ${recommendation.touchedTodaySubjects
                      .map((id) => SUBJECTS[id].shortName)
                      .join('・')} ✓`}
              </span>
            ) : (
              <span className="text-[11px] font-semibold text-[#8E9297] shrink-0">不強制</span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {recommendation.rankedTargets.length > 1 && (
              <button
                type="button"
                id="home-rec-cycle-btn"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setRecOffset((prev) => (prev + 1) % recommendation.rankedTargets.length)
                }}
                className="min-h-[34px] inline-flex items-center gap-1 rounded-xl bg-[#1A1A20] hover:bg-[#24242C] px-2.5 py-1.5 text-xs font-bold text-[#D4D4D8]"
              >
                <RefreshCw className="h-3 w-3 shrink-0" />
                <span>換一科</span>
              </button>
            )}
            <button
              type="button"
              id="home-rec-filter-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setShowTargetPicker((v) => !v)
              }}
              className={`min-h-[34px] rounded-xl px-2.5 py-1.5 text-xs font-bold transition-colors ${
                showTargetPicker
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'bg-[#1A1A20] hover:bg-[#24242C] text-[#A1A1AA]'
              }`}
            >
              選考
            </button>
          </div>
        </div>

        {showTargetPicker && (
          <div className="rounded-2xl bg-[#18181D] p-3 space-y-2">
            <div className="text-[11px] font-semibold text-[#8E9297]">
              選擇你要準備的科目（不會推薦未勾選科目）：
            </div>
            <div className="flex flex-wrap gap-1.5">
              {SUBJECT_LIST.map((s) => {
                const selected = recommendation.targetSubjects.includes(s.id)
                return (
                  <button
                    key={s.id}
                    type="button"
                    aria-pressed={selected}
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      const next = toggleTargetSubject(settings.targetSubjects, s.id)
                      setRecOffset(0)
                      void updateSettings({ targetSubjects: next })
                    }}
                    className={`min-h-[36px] inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-bold transition-colors ${
                      selected
                        ? 'bg-[#F4F4F6] text-[#09090B]'
                        : 'bg-[#121216] text-[#8E9297]'
                    }`}
                  >
                    <span
                      className="h-2 w-2 shrink-0 rounded-full"
                      style={{ backgroundColor: s.accentColor }}
                    />
                    <span>{s.shortName}</span>
                  </button>
                )
              })}
            </div>
          </div>
        )}

        <button
          type="button"
          id="home-rec-start-btn"
          onClick={() => onNavigate({ page: 'create', initialSubject: shownRec.subject })}
          className="tap-target w-full rounded-2xl bg-[#18181D] hover:bg-[#202028] px-3.5 py-3 text-left flex items-center justify-between gap-3 transition-colors"
        >
          <div className="min-w-0 flex-1 space-y-1">
            <div className="flex items-center gap-2">
              <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${shownMeta.pillClass}`}>
                {shownMeta.shortName}
              </span>
              <span className="truncate text-base font-extrabold text-[#F4F4F6]">
                {shownMeta.name}
              </span>
            </div>
            <p className="text-xs font-medium text-[#A1A1AA] truncate">
              {shownRec.detailReason}
            </p>
          </div>
          <span className="shrink-0 inline-flex items-center gap-0.5 text-xs font-bold text-[#60A5FA]">
            <span>開新卷</span>
            <ChevronRight className="h-4 w-4 shrink-0" />
          </span>
        </button>

        {/* Per-subject Freshness Strip */}
        <div
          className="grid gap-1.5"
          style={{
            gridTemplateColumns: `repeat(${recommendation.targetSubjects.length}, minmax(0, 1fr))`,
          }}
        >
          {recommendation.targetSubjects.map((id) => {
            const stat = recommendation.allSubjectStats[id]
            const meta = SUBJECTS[id]
            const isShown = id === shownRec.subject
            const ageColor =
              stat.freshnessLevel === 'today'
                ? 'text-[#4ADE80]'
                : stat.freshnessLevel === 'overdue' ||
                    (stat.freshnessLevel === 'never' && recommendation.hasAnyExamHistory)
                  ? 'text-[#FBBF24]'
                  : 'text-[#8E9297]'

            return (
              <button
                key={id}
                type="button"
                onClick={() => onNavigate({ page: 'create', initialSubject: id })}
                className={`min-h-[48px] rounded-xl py-2 px-1 flex flex-col items-center justify-center gap-0.5 transition-colors ${
                  isShown
                    ? 'bg-[#22222B] ring-1 ring-white/25'
                    : 'bg-[#16161A] hover:bg-[#1D1D23]'
                }`}
              >
                <span className="inline-flex items-center gap-1 max-w-full">
                  <span
                    className="h-1.5 w-1.5 shrink-0 rounded-full"
                    style={{ backgroundColor: meta.accentColor }}
                  />
                  <span className="text-[11px] font-bold text-[#E4E4E7] whitespace-nowrap">
                    {meta.shortName}
                  </span>
                </span>
                <span className={`text-[10px] font-bold tabular-nums leading-tight ${ageColor}`}>
                  {stat.shortAgeLabel}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Continue Last Exam Card */}
      {activeExam &&
        (() => {
          const prog = getExamProgress(activeExam)
          const ringPercent =
            activeExam.status === 'graded' ? (activeExam.summary?.accuracy ?? 0) : prog.pct
          const ringColor =
            activeExam.status === 'graded' ? '#34C77B' : SUBJECTS[activeExam.subject].accentColor

          return (
            <section className="card-apple p-4 space-y-4">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-2">
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${SUBJECTS[activeExam.subject].pillClass}`}
                    >
                      {SUBJECTS[activeExam.subject].shortName}
                    </span>
                    <span className="text-xs text-[#8E9297] tabular-nums">
                      {activeExam.examDate}
                    </span>
                  </div>
                  <h2 className="truncate text-base font-bold text-[#F4F4F6]">
                    {activeExam.title}
                  </h2>
                  <p className="text-sm text-[#8E9297] tabular-nums">
                    {activeExam.status === 'graded' && activeExam.summary
                      ? activeExam.subject === 'science' &&
                        activeExam.summary.scaledScore !== undefined &&
                        activeExam.summary.maxPoints !== 128
                        ? `${activeExam.summary.scaledScore} / 128 分（原 ${activeExam.summary.earnedPoints}/${activeExam.summary.maxPoints}）`
                        : `${activeExam.summary.earnedPoints} / ${activeExam.summary.maxPoints} 分`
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
                    className="tap-target col-span-2 rounded-2xl bg-[#1F1F25] hover:bg-[#27272F] px-4 py-3 text-base font-bold text-[#F4F4F6]"
                  >
                    查看批改報告
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      id="home-continue-exam"
                      onClick={() => onNavigate({ page: 'take', examId: activeExam.id })}
                      className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B]"
                    >
                      <Play className="h-4 w-4 shrink-0 fill-current" />
                      <span>繼續作答</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => onNavigate({ page: 'answerKey', examId: activeExam.id })}
                      className="tap-target rounded-2xl bg-[#3B96F3] px-4 py-3 text-base font-bold text-white"
                    >
                      對答案
                    </button>
                  </>
                )}
              </div>
            </section>
          )
        })()}

      {/* Clean 2x2 Summary Tiles */}
      <section className="grid grid-cols-2 gap-3" aria-label="功能選單">
        <button
          type="button"
          id="nav-history"
          onClick={() => onNavigate({ page: 'history' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[106px]"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#3B96F3]/[0.15] text-[#60A5FA]">
              <History className="h-5 w-5" />
            </div>
            <span className="text-2xl font-extrabold text-[#F4F4F6] tabular-nums">
              {exams.length}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-[#F4F4F6]">歷史模考</div>
        </button>

        <button
          type="button"
          id="nav-wrongs"
          onClick={() => onNavigate({ page: 'wrongs' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[106px]"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#EA4335]/[0.15] text-[#F87171]">
              <BookOpenCheck className="h-5 w-5" />
            </div>
            <span
              className={`text-2xl font-extrabold tabular-nums ${
                activeWrongCount > 0 ? 'text-[#F87171]' : 'text-[#F4F4F6]'
              }`}
            >
              {activeWrongCount}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-[#F4F4F6]">錯題紀錄</div>
        </button>

        <button
          type="button"
          id="nav-stats"
          onClick={() => onNavigate({ page: 'stats' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[106px]"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#34C77B]/[0.15] text-[#4ADE80]">
              <BarChart3 className="h-5 w-5" />
            </div>
            <span className="text-xl font-extrabold text-[#F4F4F6] tabular-nums">
              {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
            </span>
          </div>
          <div className="mt-3 text-base font-bold text-[#F4F4F6]">成績統計</div>
        </button>

        <button
          type="button"
          id="nav-settings"
          onClick={() => onNavigate({ page: 'settings' })}
          className="card-apple tap-target p-4 text-left flex flex-col justify-between min-h-[106px]"
        >
          <div className="flex w-full items-center justify-between gap-2">
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-white/[0.07] text-[#A1A1AA]">
              <Settings className="h-5 w-5" />
            </div>
          </div>
          <div className="mt-3 text-base font-bold text-[#F4F4F6]">設定</div>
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
            className="card-apple tap-target inline-flex items-center gap-2 rounded-2xl px-5 py-3 text-sm font-bold text-[#F4F4F6]"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#FBBF24]" />
            <span>{seeding ? '載入中…' : '載入示範資料'}</span>
          </button>
        </div>
      )}

      {/* Recent Exams — iOS Inset Grouped List */}
      {exams.length > 1 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-xs font-bold tracking-wider text-[#8E9297]">最近模考</h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'history' })}
              className="text-xs font-bold text-[#60A5FA]"
            >
              全部
            </button>
          </div>
          <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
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
                  className="tap-target w-full px-4 py-3.5 text-left flex items-center justify-between gap-3 hover:bg-white/[0.03] transition-colors"
                >
                  <div className="min-w-0 flex-1 flex items-center gap-2.5">
                    <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                      {meta.shortName}
                    </span>
                    <span className="truncate text-sm font-bold text-[#F4F4F6]">
                      {exam.title}
                    </span>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    {exam.status === 'graded' && exam.summary ? (
                      <span className="text-base font-extrabold text-[#4ADE80]">
                        {exam.summary.accuracy}%
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#1C1C21] px-2.5 py-0.5 text-xs font-bold text-[#A1A1AA]">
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
