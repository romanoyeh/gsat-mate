import {
  BarChart3,
  BookOpenCheck,
  ChevronRight,
  Clock,
  FilePlus2,
  History,
  Play,
  Settings,
  Sparkles,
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
  onNavigate: (route: AppRoute) => void
  onLoadDemoData: () => Promise<void>
}

export function HomePage({
  exams,
  wrongQuestions,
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
    return { answered, total: gradable.length }
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-24 pt-4 safe-pt space-y-5">
      {/* Header */}
      <header className="flex items-start justify-between gap-3">
        <div>
          <p className="text-xs font-semibold uppercase tracking-wider text-slate-500">
            115 學測模考數位答案卡
          </p>
          <h1 className="mt-0.5 text-3xl font-extrabold tracking-tight text-slate-900">
            GSAT Mate
          </h1>
        </div>

        <span
          className={`inline-flex items-center gap-1.5 rounded-full px-3 py-1.5 text-xs font-semibold border ${
            isOnline
              ? 'border-emerald-200 bg-emerald-50 text-emerald-700'
              : 'border-amber-200 bg-amber-50 text-amber-800'
          }`}
        >
          {isOnline ? <Wifi className="h-3.5 w-3.5" /> : <WifiOff className="h-3.5 w-3.5" />}
          {isOnline ? '本機就緒' : '離線運作中'}
        </span>
      </header>

      {/* Primary Hero CTA: Start New Mock Exam */}
      <button
        type="button"
        id="home-start-new-exam"
        onClick={() => onNavigate({ page: 'create' })}
        className="tap-target w-full rounded-[22px] bg-[#007AFF] px-6 py-5 text-left text-white shadow-md hover:bg-[#005FCC] transition-colors flex items-center justify-between gap-4"
      >
        <div className="flex items-center gap-4">
          <div className="flex h-13 w-13 shrink-0 items-center justify-center rounded-2xl bg-white/18">
            <FilePlus2 className="h-7 w-7" />
          </div>
          <div>
            <div className="text-xl font-bold">開始新模考</div>
            <div className="mt-0.5 text-sm text-blue-100">
              紙本作答＋手機快速記卡，支援國英數自 5 科
            </div>
          </div>
        </div>
        <ChevronRight className="h-6 w-6 shrink-0 opacity-80" />
      </button>

      {/* Continue Last Exam Card */}
      {activeExam && (
        <section className="card-apple p-5 space-y-3.5">
          <div className="flex items-center justify-between">
            <span className="text-xs font-bold uppercase tracking-wide text-slate-500">
              {activeExam.status === 'graded' ? '最近一次模考' : '繼續上次模考'}
            </span>
            <span
              className="rounded-full px-2.5 py-0.5 text-xs font-bold"
              style={{
                backgroundColor: SUBJECTS[activeExam.subject].softBg,
                color: SUBJECTS[activeExam.subject].badgeText,
              }}
            >
              {SUBJECTS[activeExam.subject].name}
            </span>
          </div>

          <div>
            <h2 className="text-lg font-bold text-slate-900">{activeExam.title}</h2>
            <p className="mt-0.5 text-sm text-slate-500 flex items-center gap-2">
              <span>{activeExam.examDate}</span>
              <span>•</span>
              {activeExam.status === 'graded' && activeExam.summary ? (
                <span className="font-semibold text-emerald-700">
                  已批改 {activeExam.summary.earnedPoints} / {activeExam.summary.maxPoints} 分（
                  {activeExam.summary.accuracy}%）
                </span>
              ) : (
                <span>
                  已答 {getExamProgress(activeExam).answered} / {getExamProgress(activeExam).total}{' '}
                  題
                </span>
              )}
            </p>
          </div>

          {activeExam.status !== 'graded' && (
            <div className="h-2 w-full overflow-hidden rounded-full bg-slate-100">
              <div
                className="h-full rounded-full bg-[#007AFF] transition-all"
                style={{
                  width: `${
                    getExamProgress(activeExam).total > 0
                      ? Math.round(
                          (getExamProgress(activeExam).answered /
                            getExamProgress(activeExam).total) *
                            100,
                        )
                      : 0
                  }%`,
                }}
              />
            </div>
          )}

          <div className="grid grid-cols-2 gap-2.5 pt-1">
            {activeExam.status === 'graded' ? (
              <>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'result', examId: activeExam.id })}
                  className="tap-target col-span-2 flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-base font-bold text-white"
                >
                  查看批改報告
                </button>
              </>
            ) : (
              <>
                <button
                  type="button"
                  id="home-continue-exam"
                  onClick={() => onNavigate({ page: 'take', examId: activeExam.id })}
                  className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3 text-base font-bold text-white"
                >
                  <Play className="h-4 w-4 fill-current" />
                  繼續作答
                </button>
                <button
                  type="button"
                  onClick={() => onNavigate({ page: 'answerKey', examId: activeExam.id })}
                  className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-emerald-600 px-4 py-3 text-base font-bold text-white"
                >
                  輸入解答
                </button>
              </>
            )}
          </div>
        </section>
      )}

      {/* 2x2 Apple Fitness-style Feature Tiles */}
      <section className="grid grid-cols-2 gap-3.5" aria-label="主要功能選單">
        <button
          type="button"
          id="nav-history"
          onClick={() => onNavigate({ page: 'history' })}
          className="card-apple tap-target p-4 text-left hover:bg-slate-50 transition-colors flex flex-col justify-between min-h-[124px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-blue-50 text-[#007AFF]">
              <History className="h-6 w-6" />
            </div>
            <span className="text-2xl font-extrabold text-slate-900 tabular-nums">
              {exams.length}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-slate-900">歷史模考</div>
            <div className="text-xs text-slate-500">管理所有考試與答案卡</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-wrongs"
          onClick={() => onNavigate({ page: 'wrongs' })}
          className="card-apple tap-target p-4 text-left hover:bg-slate-50 transition-colors flex flex-col justify-between min-h-[124px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-rose-50 text-rose-600">
              <BookOpenCheck className="h-6 w-6" />
            </div>
            <span
              className={`text-2xl font-extrabold tabular-nums ${
                activeWrongCount > 0 ? 'text-rose-600' : 'text-slate-900'
              }`}
            >
              {activeWrongCount}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-slate-900">錯題紀錄</div>
            <div className="text-xs text-slate-500">待訂正題目與重練</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-stats"
          onClick={() => onNavigate({ page: 'stats' })}
          className="card-apple tap-target p-4 text-left hover:bg-slate-50 transition-colors flex flex-col justify-between min-h-[124px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-emerald-50 text-emerald-600">
              <BarChart3 className="h-6 w-6" />
            </div>
            <span className="text-xl font-extrabold text-slate-900 tabular-nums">
              {avgAccuracy !== null ? `${avgAccuracy}%` : '—'}
            </span>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-slate-900">成績統計</div>
            <div className="text-xs text-slate-500">各科正確率與趨勢</div>
          </div>
        </button>

        <button
          type="button"
          id="nav-settings"
          onClick={() => onNavigate({ page: 'settings' })}
          className="card-apple tap-target p-4 text-left hover:bg-slate-50 transition-colors flex flex-col justify-between min-h-[124px]"
        >
          <div className="flex items-center justify-between">
            <div className="flex h-11 w-11 items-center justify-center rounded-2xl bg-slate-100 text-slate-700">
              <Settings className="h-6 w-6" />
            </div>
          </div>
          <div className="mt-3">
            <div className="text-base font-bold text-slate-900">設定與備份</div>
            <div className="text-xs text-slate-500">字體放大、匯出匯入</div>
          </div>
        </button>
      </section>

      {/* First-time empty helper */}
      {exams.length === 0 && (
        <section className="card-apple p-5 space-y-3 border-dashed border-slate-300">
          <div className="flex items-center gap-2.5 text-slate-800">
            <Sparkles className="h-5 w-5 text-[#007AFF]" />
            <h2 className="text-base font-bold">第一次使用？快速體驗全功能</h2>
          </div>
          <p className="text-sm leading-relaxed text-slate-600">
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
            className="tap-target w-full rounded-2xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-200 transition-colors"
          >
            {seeding ? '載入中…' : '載入 115 學測各科示範資料（4 份）'}
          </button>
        </section>
      )}

      {/* Recent Exams List */}
      {exams.length > 1 && (
        <section className="space-y-2.5">
          <div className="flex items-center justify-between px-1">
            <h2 className="text-sm font-bold text-slate-500">近期模考</h2>
            <button
              type="button"
              onClick={() => onNavigate({ page: 'history' })}
              className="text-sm font-semibold text-[#007AFF]"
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
                  className="card-apple tap-target w-full p-4 text-left flex items-center justify-between gap-3 hover:bg-slate-50"
                >
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-2">
                      <span
                        className="rounded-lg px-2 py-0.5 text-xs font-bold"
                        style={{ backgroundColor: meta.softBg, color: meta.badgeText }}
                      >
                        {meta.shortName}
                      </span>
                      <span className="text-xs text-slate-500 flex items-center gap-1">
                        <Clock className="h-3 w-3" />
                        {exam.examDate}
                      </span>
                    </div>
                    <div className="mt-1 truncate text-base font-bold text-slate-900">
                      {exam.title}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    {exam.status === 'graded' && exam.summary ? (
                      <>
                        <div className="text-base font-extrabold text-emerald-700 tabular-nums">
                          {exam.summary.accuracy}%
                        </div>
                        <div className="text-xs text-slate-500 tabular-nums">
                          {exam.summary.earnedPoints}/{exam.summary.maxPoints} 分
                        </div>
                      </>
                    ) : (
                      <span className="rounded-full bg-blue-50 px-2.5 py-1 text-xs font-bold text-[#007AFF]">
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
