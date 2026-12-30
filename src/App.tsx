import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, BookOpenCheck, CalendarDays, Home, Settings } from 'lucide-react'
import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { CloudSyncProvider } from './cloud/cloudSync'
import {
  createExam,
  db,
  DEFAULT_SETTINGS,
  gradeAndPersistExam,
  migrateLegacyAllInOneStorage,
  requestPersistentStorage,
  seedSampleVerificationData,
  syncAndRegradeExistingExams,
} from './db/database'
import { AnswerKeyPage } from './pages/AnswerKeyPage'
import { CreateExamPage } from './pages/CreateExamPage'
import { ExamResultPage } from './pages/ExamResultPage'
import { ExamTakingPage } from './pages/ExamTakingPage'
import { type AppRoute, HomePage } from './pages/HomePage'
import { RecordsPage } from './pages/RecordsPage'
import { SchedulePage } from './pages/SchedulePage'
import { SettingsPage } from './pages/SettingsPage'
import { WrongQuestionsPage } from './pages/WrongQuestionsPage'
import type { ExamRecord, SubjectId } from './types/exam'
import { flushCalendarOfflineQueue } from './utils/calendarApi'
import { ALL_SUBJECT_IDS, computeSubjectRecommendations } from './utils/studyRecommendation'

function parseHashToRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length === 0) return { page: 'home' }
  const [head, id] = parts
  if (head === 'schedule') {
    return { page: 'schedule', tab: id === 'add' ? 'add' : 'timetable' }
  }
  if (head === 'create') {
    if (id && (ALL_SUBJECT_IDS as readonly string[]).includes(id)) {
      return { page: 'create', initialSubject: id as SubjectId }
    }
    return { page: 'create' }
  }
  if (head === 'records' || head === 'history') return { page: 'history' }
  if (head === 'wrongs') return { page: 'wrongs' }
  if (head === 'stats') return { page: 'stats' }
  if (head === 'settings') return { page: 'settings' }
  if (head === 'take' && id) return { page: 'take', examId: id }
  if (head === 'answer-key' && id) return { page: 'answerKey', examId: id }
  if (head === 'result' && id) return { page: 'result', examId: id }
  return { page: 'home' }
}

function routeToHash(route: AppRoute): string {
  switch (route.page) {
    case 'home':
      return '#/'
    case 'schedule':
      return route.tab === 'add' ? '#/schedule/add' : '#/schedule'
    case 'create':
      return route.initialSubject ? `#/create/${route.initialSubject}` : '#/create'
    case 'history':
      return '#/history'
    case 'wrongs':
      return '#/wrongs'
    case 'stats':
      return '#/stats'
    case 'settings':
      return '#/settings'
    case 'take':
      return `#/take/${route.examId}`
    case 'answerKey':
      return `#/answer-key/${route.examId}`
    case 'result':
      return `#/result/${route.examId}`
  }
}

export function App() {
  const [route, setRoute] = useState<AppRoute>(() =>
    parseHashToRoute(typeof window !== 'undefined' ? window.location.hash : ''),
  )
  const [pwaBanner, setPwaBanner] = useState<string | null>(null)

  const examsRaw = useLiveQuery(() => db.exams.orderBy('updatedAt').reverse().toArray(), [])
  const wrongQuestionsRaw = useLiveQuery(
    () => db.wrongQuestions.orderBy('updatedAt').reverse().toArray(),
    [],
  )
  const settingsRecord = useLiveQuery(() => db.settings.get('default'), [])
  const exams = useMemo(() => examsRaw ?? [], [examsRaw])
  const wrongQuestions = useMemo(() => wrongQuestionsRaw ?? [], [wrongQuestionsRaw])
  const settings = useMemo(
    () => (settingsRecord ? { ...DEFAULT_SETTINGS, ...settingsRecord } : DEFAULT_SETTINGS),
    [settingsRecord],
  )
  const recommendation = useMemo(
    () =>
      computeSubjectRecommendations({
        exams,
        wrongQuestions,
        targetSubjects: settings.targetSubjects,
      }),
    [exams, wrongQuestions, settings.targetSubjects],
  )

  // Always enforce pure-black dark mode & iPhone status bar theme-color
  useEffect(() => {
    document.documentElement.dataset.theme = 'dark'
    const metaTheme = document.querySelector('meta[name="theme-color"]')
    if (metaTheme) {
      metaTheme.setAttribute('content', '#000000')
    }
  }, [])

  // Apply dynamic font scale globally
  useEffect(() => {
    document.documentElement.dataset.fontScale = settings.fontScale
  }, [settings.fontScale])

  // Request persistent storage, auto-upgrade legacy exams & listen for SW offline-ready
  useEffect(() => {
    void requestPersistentStorage()
    void syncAndRegradeExistingExams()
    void migrateLegacyAllInOneStorage()
    if (typeof navigator !== 'undefined' && navigator.onLine) {
      void flushCalendarOfflineQueue()
    }
    const onOfflineReady = () => {
      setPwaBanner('Offline Ready')
      window.setTimeout(() => setPwaBanner(null), 2600)
    }
    window.addEventListener('gsat-pwa-offline-ready', onOfflineReady)
    return () => window.removeEventListener('gsat-pwa-offline-ready', onOfflineReady)
  }, [])

  // Keep latest GAS API URL in a ref and flush queued calendar events on reconnect
  const gasApiUrlRef = useRef(settings.planner?.gasApiUrl)
  useEffect(() => {
    gasApiUrlRef.current = settings.planner?.gasApiUrl
  }, [settings.planner?.gasApiUrl])

  useEffect(() => {
    const onOnline = () => {
      void flushCalendarOfflineQueue(gasApiUrlRef.current)
    }
    window.addEventListener('online', onOnline)
    return () => window.removeEventListener('online', onOnline)
  }, [])

  const scrollRef = useRef<HTMLDivElement | null>(null)

  // Sync with browser hash navigation
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashToRoute(window.location.hash))
      scrollRef.current?.scrollTo({ top: 0 })
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [])

  const navigate = useCallback((next: AppRoute) => {
    const nextHash = routeToHash(next)
    if (window.location.hash !== nextHash) {
      window.location.hash = nextHash
    }
    setRoute(next)
    scrollRef.current?.scrollTo({ top: 0 })
  }, [])

  const handleCreatedExam = async (exam: ExamRecord) => {
    await createExam(exam)
    navigate({ page: 'take', examId: exam.id })
  }

  const handleGradeExam = async (examId: string) => {
    await gradeAndPersistExam(examId)
    navigate({ page: 'result', examId })
  }

  const handleLoadDemo = async () => {
    await seedSampleVerificationData()
  }

  const findExam = (examId: string) => exams.find((e) => e.id === examId)

  const showBottomNav =
    route.page === 'home' ||
    route.page === 'schedule' ||
    route.page === 'history' ||
    route.page === 'wrongs' ||
    route.page === 'stats' ||
    route.page === 'settings'

  const activeWrongBadge = wrongQuestions.filter((w) => !w.removed && !w.corrected).length

  const routeKey =
    route.page === 'create'
      ? `create-${route.initialSubject ?? 'auto'}`
      : route.page === 'schedule'
        ? 'schedule'
        : route.page === 'history' || route.page === 'stats'
          ? 'records'
          : 'examId' in route
            ? `${route.page}-${route.examId}`
            : route.page

  return (
    <CloudSyncProvider>
    <div className="h-full w-full flex flex-col overflow-hidden bg-black text-white">
      {pwaBanner && (
        <div className="shrink-0 mx-auto w-full max-w-xl px-4 pt-2 safe-pt">
          <div
            role="status"
            className="animate-pop-in rounded-xl bg-[#34C77B]/[0.16] px-3.5 py-2 text-center text-xs font-bold text-[#4ADE80]"
          >
            ✓ {pwaBanner}
          </div>
        </div>
      )}

      <div
        ref={scrollRef}
        className={
          showBottomNav
            ? 'app-scroll-pane'
            : 'flex-1 min-h-0 flex flex-col overflow-hidden'
        }
      >
        <div
          key={routeKey}
          className={
            showBottomNav
              ? 'animate-page-in'
              : 'animate-page-in h-full w-full flex flex-col overflow-hidden'
          }
        >
        {route.page === 'home' && (
          <HomePage
            exams={exams}
            wrongQuestions={wrongQuestions}
            settings={settings}
            recommendation={recommendation}
            onNavigate={navigate}
            onLoadDemoData={handleLoadDemo}
          />
        )}

        {route.page === 'create' && (
          <CreateExamPage
            settings={settings}
            initialSubject={route.initialSubject ?? recommendation.primary.subject}
            recommendation={recommendation}
            onBack={() => navigate({ page: 'home' })}
            onCreated={handleCreatedExam}
          />
        )}

        {route.page === 'take' &&
          (() => {
            const exam = findExam(route.examId)
            if (!exam) {
              return (
                <div className="p-8 text-center space-y-4">
                  <p className="text-zinc-400">Exam not found</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back Home
                  </button>
                </div>
              )
            }
            return (
              <ExamTakingPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBack={() =>
                  navigate(
                    exam.status === 'graded'
                      ? { page: 'result', examId: exam.id }
                      : { page: 'home' },
                  )
                }
                onGoAnswerKey={() => navigate({ page: 'answerKey', examId: exam.id })}
              />
            )
          })()}

        {route.page === 'answerKey' &&
          (() => {
            const exam = findExam(route.examId)
            if (!exam) {
              return (
                <div className="p-8 text-center space-y-4">
                  <p className="text-zinc-400">Exam not found</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back Home
                  </button>
                </div>
              )
            }
            return (
              <AnswerKeyPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBackToTake={() =>
                  navigate(
                    exam.status === 'graded'
                      ? { page: 'result', examId: exam.id }
                      : { page: 'take', examId: exam.id },
                  )
                }
                onGradeExam={() => handleGradeExam(exam.id)}
              />
            )
          })()}

        {route.page === 'result' &&
          (() => {
            const exam = findExam(route.examId)
            if (!exam) {
              return (
                <div className="p-8 text-center space-y-4">
                  <p className="text-neutral-500 dark:text-neutral-400">Exam not found</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back Home
                  </button>
                </div>
              )
            }
            return (
              <ExamResultPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBackHome={() => navigate({ page: 'home' })}
                onEditAnswers={() => navigate({ page: 'take', examId: exam.id })}
                onEditAnswerKey={() => navigate({ page: 'answerKey', examId: exam.id })}
                onGoWrongBank={() => navigate({ page: 'wrongs' })}
              />
            )
          })()}

        {route.page === 'schedule' && (
          <SchedulePage
            settings={settings}
            initialTab={route.tab ?? 'timetable'}
            onTabChange={(tab) => navigate({ page: 'schedule', tab })}
            onOpenSettings={() => navigate({ page: 'settings' })}
          />
        )}

        {(route.page === 'history' || route.page === 'stats') && (
          <RecordsPage
            activeTab={route.page === 'stats' ? 'stats' : 'history'}
            onSwitchTab={(tab) => navigate({ page: tab })}
            exams={exams}
            onNavigate={navigate}
            onOpenResult={(examId) => navigate({ page: 'result', examId })}
          />
        )}

        {route.page === 'wrongs' && (
          <WrongQuestionsPage
            wrongQuestions={wrongQuestions}
            exams={exams}
            settings={settings}
            onBack={() => navigate({ page: 'home' })}
            onOpenResult={(examId) => navigate({ page: 'result', examId })}
          />
        )}

        {route.page === 'settings' && (
          <SettingsPage
            settings={settings}
            examCount={exams.length}
            wrongCount={wrongQuestions.filter((w) => !w.removed).length}
            onBack={() => navigate({ page: 'home' })}
          />
        )}
        </div>
      </div>

      {/* Clean Full-Width Native iOS Bottom Tab Bar */}
      {showBottomNav && (
        <nav
          aria-label="Primary navigation"
          className="ios-glass-bar shrink-0 w-full z-30 px-2 pt-1 safe-bottom-nav"
        >
          <div className="mx-auto max-w-xl grid grid-cols-5">
            {(
              [
                {
                  key: 'home',
                  label: 'Home',
                  icon: Home,
                  active: route.page === 'home',
                  target: { page: 'home' } as AppRoute,
                },
                {
                  key: 'schedule',
                  label: 'Schedule',
                  icon: CalendarDays,
                  active: route.page === 'schedule',
                  target: { page: 'schedule', tab: 'timetable' } as AppRoute,
                },
                {
                  key: 'wrongs',
                  label: 'Wrongs',
                  icon: BookOpenCheck,
                  active: route.page === 'wrongs',
                  target: { page: 'wrongs' } as AppRoute,
                  badge: activeWrongBadge,
                },
                {
                  key: 'records',
                  label: 'Records',
                  icon: BarChart3,
                  active: route.page === 'history' || route.page === 'stats',
                  target: { page: 'history' } as AppRoute,
                },
                {
                  key: 'settings',
                  label: 'Settings',
                  icon: Settings,
                  active: route.page === 'settings',
                  target: { page: 'settings' } as AppRoute,
                },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              return (
                <button
                  key={tab.key}
                  type="button"
                  onClick={() => navigate(tab.target)}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-0.5 text-[11px] font-semibold transition-colors whitespace-nowrap ${
                    tab.active ? 'text-[#F4F4F6]' : 'text-[#8E9297]'
                  }`}
                >
                  <span className="inline-flex items-center justify-center h-6 w-6">
                    <Icon
                      className={`h-[21px] w-[21px] shrink-0 ${tab.active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`}
                    />
                  </span>
                  <span className="inline-flex items-center justify-center gap-1 leading-none whitespace-nowrap">
                    <span>{tab.label}</span>
                    {'badge' in tab && tab.badge > 0 && (
                      <span className="inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#EA4335] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
                        {tab.badge > 99 ? '99+' : tab.badge}
                      </span>
                    )}
                  </span>
                </button>
              )
            })}
          </div>
        </nav>
      )}
    </div>
    </CloudSyncProvider>
  )
}

export default App
