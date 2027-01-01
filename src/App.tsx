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
import type { ExamRecord } from './types/exam'
import { flushCalendarOfflineQueue } from './utils/calendarApi'
import {
  createInitialNavStack,
  getPreviousRoute,
  getRouteScrollTop,
  NAV_STACK_STORAGE_KEY,
  parseHashToRoute,
  patchWrongsViewState,
  popNavStack,
  pushNavRoute,
  routeToHash,
  saveRouteScrollTop,
  serializeNavStack,
  settleExamResultOnStack,
  switchBottomTabOnStack,
  syncStackOnExternalHashChange,
} from './utils/navHistory'
import { computeSubjectRecommendations } from './utils/studyRecommendation'

function safeReadSessionNavStack(): string | null {
  try {
    return typeof sessionStorage !== 'undefined'
      ? sessionStorage.getItem(NAV_STACK_STORAGE_KEY)
      : null
  } catch {
    return null
  }
}

function safeWriteSessionNavStack(stack: AppRoute[]): void {
  try {
    if (typeof sessionStorage !== 'undefined') {
      sessionStorage.setItem(NAV_STACK_STORAGE_KEY, serializeNavStack(stack))
    }
  } catch {
    // Ignore storage quota/privacy mode errors
  }
}

export function App() {
  const [navStack, setNavStack] = useState<AppRoute[]>(() =>
    createInitialNavStack(
      typeof window !== 'undefined' ? window.location.hash : '',
      safeReadSessionNavStack(),
    ),
  )
  const navStackRef = useRef<AppRoute[]>(navStack)
  const ignoreHashChangeRef = useRef<string | null>(null)
  const [wrongsResetCounter, setWrongsResetCounter] = useState(0)
  const [pwaBanner, setPwaBanner] = useState<string | null>(null)

  const route: AppRoute = navStack[navStack.length - 1] ?? { page: 'home' }
  const previousRoute: AppRoute = getPreviousRoute(navStack)

  useEffect(() => {
    navStackRef.current = navStack
    safeWriteSessionNavStack(navStack)
  }, [navStack])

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

  const syncUrlHash = useCallback((nextHash: string, replace: boolean) => {
    if (window.location.hash === nextHash) return
    if (replace) {
      window.history.replaceState(null, '', nextHash)
    } else {
      ignoreHashChangeRef.current = nextHash
      window.location.hash = nextHash
    }
  }, [])

  const restoreScrollForHash = useCallback((nextHash: string) => {
    const saved = getRouteScrollTop(nextHash)
    window.requestAnimationFrame(() => {
      scrollRef.current?.scrollTo({ top: saved })
    })
  }, [])

  const saveCurrentScroll = useCallback(() => {
    const cur = navStackRef.current[navStackRef.current.length - 1] ?? { page: 'home' }
    saveRouteScrollTop(routeToHash(cur), scrollRef.current?.scrollTop ?? 0)
  }, [])

  // Sync with browser hash navigation (Back/Forward buttons or manual URL edits)
  useEffect(() => {
    const onHashChange = () => {
      const incomingHash = window.location.hash
      if (ignoreHashChangeRef.current !== null && ignoreHashChangeRef.current === incomingHash) {
        ignoreHashChangeRef.current = null
        return
      }
      ignoreHashChangeRef.current = null
      const cur = navStackRef.current[navStackRef.current.length - 1] ?? { page: 'home' }
      saveRouteScrollTop(routeToHash(cur), scrollRef.current?.scrollTop ?? 0)
      const nextRoute = parseHashToRoute(incomingHash)
      const synced = syncStackOnExternalHashChange(navStackRef.current, nextRoute)
      navStackRef.current = synced.stack
      setNavStack(synced.stack)
      if (synced.isBack) {
        restoreScrollForHash(routeToHash(nextRoute))
      } else {
        scrollRef.current?.scrollTo({ top: 0 })
      }
    }
    window.addEventListener('hashchange', onHashChange)
    return () => window.removeEventListener('hashchange', onHashChange)
  }, [restoreScrollForHash])

  const navigate = useCallback(
    (next: AppRoute, options?: { replace?: boolean }) => {
      saveCurrentScroll()
      const transitioned = pushNavRoute(navStackRef.current, next, options)
      navStackRef.current = transitioned.stack
      setNavStack(transitioned.stack)
      syncUrlHash(routeToHash(transitioned.route), transitioned.usedReplace)
      scrollRef.current?.scrollTo({ top: 0 })
    },
    [saveCurrentScroll, syncUrlHash],
  )

  const navigateBottomTab = useCallback(
    (target: AppRoute) => {
      const cur = navStackRef.current[navStackRef.current.length - 1] ?? { page: 'home' }
      if (target.page === 'wrongs' && cur.page === 'wrongs') {
        patchWrongsViewState({
          selectedBookKey: null,
          selectedExamId: 'all',
          flaggedOnly: false,
        })
        setWrongsResetCounter((c) => c + 1)
        scrollRef.current?.scrollTo({ top: 0 })
        return
      }
      saveCurrentScroll()
      const transitioned = switchBottomTabOnStack(navStackRef.current, target)
      navStackRef.current = transitioned.stack
      setNavStack(transitioned.stack)
      syncUrlHash(routeToHash(transitioned.route), transitioned.usedReplace)
      scrollRef.current?.scrollTo({ top: 0 })
    },
    [saveCurrentScroll, syncUrlHash],
  )

  const goBack = useCallback(() => {
    saveCurrentScroll()
    const popped = popNavStack(navStackRef.current)
    const nextHash = routeToHash(popped.route)
    navStackRef.current = popped.stack
    setNavStack(popped.stack)
    syncUrlHash(nextHash, true)
    restoreScrollForHash(nextHash)
  }, [saveCurrentScroll, syncUrlHash, restoreScrollForHash])

  const goHome = useCallback(() => {
    saveCurrentScroll()
    const transitioned = switchBottomTabOnStack(navStackRef.current, { page: 'home' })
    navStackRef.current = transitioned.stack
    setNavStack(transitioned.stack)
    syncUrlHash(routeToHash(transitioned.route), true)
    scrollRef.current?.scrollTo({ top: 0 })
  }, [saveCurrentScroll, syncUrlHash])

  const handleOpenSettledResult = useCallback(
    (examId: string) => {
      saveCurrentScroll()
      const settled = settleExamResultOnStack(navStackRef.current, examId)
      navStackRef.current = settled.stack
      setNavStack(settled.stack)
      syncUrlHash(routeToHash(settled.route), true)
      scrollRef.current?.scrollTo({ top: 0 })
    },
    [saveCurrentScroll, syncUrlHash],
  )

  const handleCreatedExam = async (exam: ExamRecord) => {
    await createExam(exam)
    navigate({ page: 'take', examId: exam.id }, { replace: true })
  }

  const handleGradeExam = async (examId: string) => {
    await gradeAndPersistExam(examId)
    handleOpenSettledResult(examId)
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
            onBack={goBack}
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
                    onClick={goBack}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back
                  </button>
                </div>
              )
            }
            return (
              <ExamTakingPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBack={goBack}
                onFinishGradedReview={() => handleOpenSettledResult(exam.id)}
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
                    onClick={goBack}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back
                  </button>
                </div>
              )
            }
            return (
              <AnswerKeyPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBack={goBack}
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
                    onClick={goBack}
                    className="tap-target rounded-2xl bg-white px-6 py-3 font-bold text-black"
                  >
                    Back
                  </button>
                </div>
              )
            }
            return (
              <ExamResultPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBack={goBack}
                onBackHome={goHome}
                canGoBackToPrevious={previousRoute.page !== 'home'}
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
            onBack={goBack}
            onOpenResult={(examId) => navigate({ page: 'result', examId })}
          />
        )}

        {route.page === 'wrongs' && (
          <WrongQuestionsPage
            key={wrongsResetCounter}
            wrongQuestions={wrongQuestions}
            exams={exams}
            settings={settings}
            onBack={goBack}
            onOpenResult={(examId) => navigate({ page: 'result', examId })}
          />
        )}

        {route.page === 'settings' && (
          <SettingsPage
            settings={settings}
            examCount={exams.length}
            wrongCount={wrongQuestions.filter((w) => !w.removed).length}
            onBack={goBack}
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
                  onClick={() => navigateBottomTab(tab.target)}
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
