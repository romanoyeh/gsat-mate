import {
  ChevronRight,
  Clock,
  Cloud,
  CloudOff,
  FilePlus2,
  Play,
  Plus,
  RefreshCw,
  Sparkles,
  WifiOff,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { useCloudSync } from '../cloud/cloudSyncContext'
import {
  MidSwipeCard,
  NextClassAndTodoSplit,
  TopSwipeCard,
} from '../components/HomePlannerWidgets'
import { SUBJECT_LIST, SUBJECTS } from '../data/subjects'
import { updateSettings } from '../db/database'
import type { AppSettings, ExamRecord, SubjectId, WrongQuestionRecord } from '../types/exam'
import { getGradableQuestions, isAnswerFilled } from '../utils/gradingEngine'
import { describeExamTimeSpent, triggerHaptic } from '../utils/haptics'
import {
  type DailyRecommendationResult,
  type FreshnessLevel,
  toggleTargetSubject,
} from '../utils/studyRecommendation'

function formatShortAgeEn(days: number | null): string {
  if (days === null) return 'New'
  if (days === 0) return 'Today'
  if (days === 1) return '1d'
  return `${days}d`
}

function formatDetailReasonEn(params: {
  hasAnyExamHistory: boolean
  allTargetsTouchedToday: boolean
  daysSinceLastTouch: number | null
  freshnessLevel: FreshnessLevel
}): string {
  const { hasAnyExamHistory, allTargetsTouchedToday, daysSinceLastTouch, freshnessLevel } = params
  if (!hasAnyExamHistory) return 'No exams yet'
  if (freshnessLevel === 'never') return 'Not practiced yet'
  if (freshnessLevel === 'overdue') return `${daysSinceLastTouch}d since last`
  if (freshnessLevel === 'due') return `${daysSinceLastTouch}d ago`
  if (freshnessLevel === 'recent') return 'Yesterday'
  return allTargetsTouchedToday ? 'All practiced today ✓' : 'Practiced today'
}

export type AppRoute =
  | { page: 'home' }
  | { page: 'schedule'; tab?: 'timetable' | 'add' }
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
  const inProgressExam = exams.find((e) => e.status !== 'graded')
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
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-5 safe-pt space-y-3.5">
      {/* Clean Minimal Header */}
      <header className="flex items-center justify-between gap-2">
        <h1 className="whitespace-nowrap text-[26px] leading-tight font-extrabold tracking-tight text-[#F4F4F6]">
          GSAT Mate
        </h1>

        <div className="flex items-center gap-2 shrink-0">
          <button
            type="button"
            onClick={() => onNavigate({ page: 'schedule', tab: 'add' })}
            aria-label="Add Event"
            className="min-h-[38px] shrink-0 inline-flex items-center gap-1 rounded-full bg-[#1A1A20] hover:bg-[#24242C] px-3 py-1.5 text-xs font-bold text-[#F4F4F6] transition-colors whitespace-nowrap"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Event</span>
          </button>

          <button
            type="button"
            id="home-cloud-sync-pill"
            onClick={() => onNavigate({ page: 'settings' })}
            className={`min-h-[38px] shrink-0 inline-flex items-center gap-1.5 rounded-full px-3.5 py-1.5 text-xs font-bold transition-colors whitespace-nowrap ${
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
                <span>Offline</span>
              </>
            ) : !user ? (
              <>
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
                <span>Backup</span>
              </>
            ) : syncStatus === 'syncing' || syncStatus === 'connecting' ? (
              <>
                <RefreshCw className="h-3.5 w-3.5 shrink-0 animate-spin" />
                <span>Syncing</span>
              </>
            ) : syncStatus === 'error' ? (
              <>
                <CloudOff className="h-3.5 w-3.5 shrink-0" />
                <span>Retry</span>
              </>
            ) : (
              <>
                <Cloud className="h-3.5 w-3.5 shrink-0" />
                <span>Synced</span>
              </>
            )}
          </button>
        </div>
      </header>

      {/* Top Swipe Card: GSAT Countdown / Mobile Carrier Barcode */}
      <TopSwipeCard settings={settings} />

      {/* Primary Hero CTA */}
      <button
        type="button"
        id="home-start-new-exam"
        onClick={() => onNavigate({ page: 'create' })}
        className="tap-target ios-hero-blue w-full rounded-[20px] px-4 py-3.5 text-left text-[#09090B] transition-opacity hover:opacity-95 flex items-center justify-between gap-3"
      >
        <div className="flex items-center gap-3 min-w-0">
          <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-2xl bg-black/[0.07]">
            <FilePlus2 className="h-5 w-5" />
          </div>
          <span className="text-lg font-extrabold tracking-tight leading-tight">New Exam</span>
        </div>
        <ChevronRight className="h-5 w-5 shrink-0 opacity-60" />
      </button>

      {/* Continue In-Progress Exam Card */}
      {inProgressExam &&
        (() => {
          const prog = getExamProgress(inProgressExam)
          const inProgTime = describeExamTimeSpent(inProgressExam)
          return (
            <section className="card-apple p-4 space-y-3.5">
              <div className="flex items-center justify-between gap-3">
                <div className="min-w-0 flex-1 space-y-1">
                  <div className="flex items-center gap-x-2 gap-y-0.5 flex-wrap">
                    <span
                      className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${SUBJECTS[inProgressExam.subject].pillClass}`}
                    >
                      {SUBJECTS[inProgressExam.subject].shortName}
                    </span>
                    <span className="text-xs text-[#8E9297] tabular-nums">
                      {prog.answered}/{prog.total} done
                    </span>
                    {inProgTime.hasTime && (
                      <span
                        className={`inline-flex items-center gap-1 text-xs font-semibold tabular-nums ${
                          inProgTime.isOvertime || inProgTime.isTimeUpStop
                            ? 'text-[#F87171]'
                            : 'text-[#A1A1AA]'
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>
                          {inProgTime.isTimeUpStop
                            ? `${inProgTime.durationLabel} · Time's Up`
                            : inProgTime.limitLabel && !inProgTime.isOvertime
                              ? `${inProgTime.durationLabel} / ${inProgTime.limitLabel}`
                              : inProgTime.compactBadgeLabel}
                        </span>
                      </span>
                    )}
                  </div>
                  <h2 className="truncate text-base font-bold text-[#F4F4F6]">
                    {inProgressExam.title}
                  </h2>
                </div>

                <ActivityRing
                  percent={prog.pct}
                  color={SUBJECTS[inProgressExam.subject].accentColor}
                  label={`${Math.round(prog.pct)}%`}
                />
              </div>

              <div className="grid grid-cols-2 gap-2.5">
                <button
                  type="button"
                  id="home-continue-exam"
                  onClick={() => onNavigate({ page: 'take', examId: inProgressExam.id })}
                  className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-base font-bold text-[#09090B]"
                >
                  <Play className="h-4 w-4 shrink-0 fill-current" />
                  <span>Resume</span>
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'answerKey', examId: inProgressExam.id })}
                  className="tap-target rounded-2xl bg-[#3B96F3] px-4 py-3 text-base font-bold text-white"
                >
                  Answer Key
                </button>
              </div>
            </section>
          )
        })()}

      {/* Split Row: Next Class Status & Local To-Do */}
      <NextClassAndTodoSplit
        settings={settings}
        onOpenTimetable={() => onNavigate({ page: 'schedule', tab: 'timetable' })}
      />

      {/* Mid Swipe Card: Upcoming Events / Quick Links */}
      <MidSwipeCard
        settings={settings}
        onQuickAddEvent={() => onNavigate({ page: 'schedule', tab: 'add' })}
      />

      {/* Non-mandatory Daily Subject Recommendation */}
      <section
        id="home-daily-recommendation"
        className="card-apple p-4 space-y-2.5"
        aria-label="Daily practice suggestion"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0 flex-wrap">
            <Sparkles className="h-3.5 w-3.5 shrink-0 text-[#FBBF24]" />
            <h2 className="text-[11px] font-extrabold uppercase tracking-widest text-[#F4F4F6] shrink-0">
              DAILY PICK
            </h2>
            {recommendation.touchedTodaySubjects.length > 0 && (
              <span className="rounded-full bg-[#34C77B]/[0.15] px-2 py-0.5 text-[10px] font-bold text-[#4ADE80] whitespace-nowrap">
                {recommendation.touchedTodaySubjects.length > 2
                  ? `${recommendation.touchedTodaySubjects.length} done ✓`
                  : `✓ ${recommendation.touchedTodaySubjects
                      .map((id) => SUBJECTS[id].shortName)
                      .join(' · ')}`}
              </span>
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
                <span>Switch</span>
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
              Subjects
            </button>
          </div>
        </div>

        {showTargetPicker && (
          <div className="rounded-2xl bg-[#18181D] p-2.5">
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
          <div className="min-w-0 flex-1 flex items-center gap-2.5">
            <span
              className="h-2.5 w-2.5 shrink-0 rounded-full"
              style={{ backgroundColor: shownMeta.accentColor }}
            />
            <span className="text-base font-extrabold text-[#F4F4F6] shrink-0">
              {shownMeta.name}
            </span>
            <span className="text-xs font-semibold text-[#8E9297] truncate">
              {formatDetailReasonEn({
                hasAnyExamHistory: recommendation.hasAnyExamHistory,
                allTargetsTouchedToday: recommendation.allTargetsTouchedToday,
                daysSinceLastTouch: shownRec.daysSinceLastTouch,
                freshnessLevel: shownRec.freshnessLevel,
              })}
            </span>
          </div>
          <span className="shrink-0 inline-flex items-center gap-0.5 text-xs font-bold text-[#60A5FA]">
            <span>Start</span>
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
                  {formatShortAgeEn(stat.daysSinceLastTouch)}
                </span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Compact 3-Column KPI Strip */}
      <section className="grid grid-cols-3 gap-2.5" aria-label="Summary stats">
        <button
          type="button"
          id="nav-history"
          onClick={() => onNavigate({ page: 'history' })}
          className="card-apple tap-target py-3.5 px-2 flex flex-col items-center justify-center gap-0.5 hover:bg-[#19191E] transition-colors"
        >
          <span className="text-2xl font-extrabold text-[#F4F4F6] tabular-nums leading-tight">
            {exams.length}
          </span>
          <span className="text-xs font-bold text-[#8E9297]">Exams</span>
        </button>

        <button
          type="button"
          id="nav-wrongs"
          onClick={() => onNavigate({ page: 'wrongs' })}
          className="card-apple tap-target py-3.5 px-2 flex flex-col items-center justify-center gap-0.5 hover:bg-[#19191E] transition-colors"
        >
          <span
            className={`text-2xl font-extrabold tabular-nums leading-tight ${
              activeWrongCount > 0 ? 'text-[#F87171]' : 'text-[#F4F4F6]'
            }`}
          >
            {activeWrongCount}
          </span>
          <span className="text-xs font-bold text-[#8E9297]">Wrongs</span>
        </button>

        <button
          type="button"
          id="nav-stats"
          onClick={() => onNavigate({ page: 'stats' })}
          className="card-apple tap-target py-3.5 px-2 flex flex-col items-center justify-center gap-0.5 hover:bg-[#19191E] transition-colors"
        >
          <span className="text-2xl font-extrabold text-[#F4F4F6] tabular-nums leading-tight">
            {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
          </span>
          <span className="text-xs font-bold text-[#8E9297]">Accuracy</span>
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
            <span>{seeding ? 'Loading...' : 'Demo Data'}</span>
          </button>
        </div>
      )}

      {/* Recent Exams — iOS Inset Grouped List */}
      {exams.length > 0 && (
        <section className="space-y-2">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-[11px] font-extrabold uppercase tracking-widest text-[#8E9297]">
              RECENT
            </h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'history' })}
              className="text-xs font-bold text-[#60A5FA]"
            >
              All
            </button>
          </div>
          <div className="card-apple divide-y divide-white/[0.06] overflow-hidden">
            {exams.slice(0, 3).map((exam) => {
              const meta = SUBJECTS[exam.subject]
              const timeInfo = describeExamTimeSpent(exam)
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
                  <div className="min-w-0 flex-1 space-y-0.5">
                    <div className="flex items-center gap-2.5 min-w-0">
                      <span className={`shrink-0 rounded-lg px-2 py-0.5 text-xs font-bold ${meta.pillClass}`}>
                        {meta.shortName}
                      </span>
                      <span className="truncate text-sm font-bold text-[#F4F4F6]">
                        {exam.title}
                      </span>
                    </div>
                    <div className="flex items-center gap-x-1.5 gap-y-0.5 flex-wrap text-xs text-[#8E9297] tabular-nums">
                      <span>{exam.examDate}</span>
                      <span>·</span>
                      <span
                        data-testid="home-recent-time-spent"
                        className={`inline-flex items-center gap-1 ${
                          timeInfo.isOvertime || timeInfo.isTimeUpStop
                            ? 'font-semibold text-[#F87171]'
                            : ''
                        }`}
                      >
                        <Clock className="h-3 w-3 shrink-0" />
                        <span>{timeInfo.compactBadgeLabel}</span>
                      </span>
                    </div>
                  </div>
                  <div className="text-right shrink-0 tabular-nums">
                    {exam.status === 'graded' && exam.summary ? (
                      <span className="text-base font-extrabold text-[#4ADE80]">
                        {exam.summary.accuracy}%
                      </span>
                    ) : (
                      <span className="rounded-full bg-[#1C1C21] px-2.5 py-0.5 text-xs font-bold text-[#A1A1AA]">
                        In Progress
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
