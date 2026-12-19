import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, BookOpenCheck, History, Home, Settings } from 'lucide-react'
import { useCallback, useEffect, useRef, useState } from 'react'
import {
  createExam,
  db,
  DEFAULT_SETTINGS,
  gradeAndPersistExam,
  requestPersistentStorage,
  seedSampleVerificationData,
  syncAndRegradeExistingExams,
  updateSettings,
} from './db/database'
import { AnswerKeyPage } from './pages/AnswerKeyPage'
import { CreateExamPage } from './pages/CreateExamPage'
import { ExamResultPage } from './pages/ExamResultPage'
import { ExamTakingPage } from './pages/ExamTakingPage'
import { HistoryPage } from './pages/HistoryPage'
import { type AppRoute, HomePage } from './pages/HomePage'
import { SettingsPage } from './pages/SettingsPage'
import { StatisticsPage } from './pages/StatisticsPage'
import { WrongQuestionsPage } from './pages/WrongQuestionsPage'
import type { ExamRecord } from './types/exam'

function parseHashToRoute(hash: string): AppRoute {
  const clean = hash.replace(/^#\/?/, '')
  const parts = clean.split('/').filter(Boolean)
  if (parts.length === 0) return { page: 'home' }
  const [head, id] = parts
  if (head === 'create') return { page: 'create' }
  if (head === 'history') return { page: 'history' }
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
    case 'create':
      return '#/create'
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
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(prefers-color-scheme: dark)').matches
      : true,
  )

  const exams =
    useLiveQuery(() => db.exams.orderBy('updatedAt').reverse().toArray(), []) ?? []
  const wrongQuestions =
    useLiveQuery(() => db.wrongQuestions.orderBy('updatedAt').reverse().toArray(), []) ?? []
  const settingsRecord = useLiveQuery(() => db.settings.get('default'), [])
  const settings = settingsRecord ? { ...DEFAULT_SETTINGS, ...settingsRecord } : DEFAULT_SETTINGS

  const resolvedTheme: 'light' | 'dark' =
    settings.themeMode === 'system'
      ? systemPrefersDark
        ? 'dark'
        : 'light'
      : settings.themeMode

  // Listen to OS color scheme changes
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)')
    const onChange = (e: MediaQueryListEvent) => setSystemPrefersDark(e.matches)
    mq.addEventListener('change', onChange)
    return () => mq.removeEventListener('change', onChange)
  }, [])

  // Apply theme & dynamic iPhone status bar theme-color
  useEffect(() => {
    document.documentElement.dataset.theme = resolvedTheme
    const metaTheme = document.querySelector('meta[name="theme-color"]')
    if (metaTheme) {
      metaTheme.setAttribute('content', resolvedTheme === 'dark' ? '#000000' : '#F2F2F7')
    }
  }, [resolvedTheme])

  // Apply dynamic font scale globally
  useEffect(() => {
    document.documentElement.dataset.fontScale = settings.fontScale
  }, [settings.fontScale])

  // Request persistent storage, auto-upgrade legacy exams & listen for SW offline-ready
  useEffect(() => {
    void requestPersistentStorage()
    void syncAndRegradeExistingExams()
    const onOfflineReady = () => {
      setPwaBanner('離線就緒')
      window.setTimeout(() => setPwaBanner(null), 2600)
    }
    window.addEventListener('gsat-pwa-offline-ready', onOfflineReady)
    return () => window.removeEventListener('gsat-pwa-offline-ready', onOfflineReady)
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

  const handleToggleQuickTheme = async () => {
    const nextMode = resolvedTheme === 'dark' ? 'light' : 'dark'
    await updateSettings({ themeMode: nextMode })
  }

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
    route.page === 'history' ||
    route.page === 'wrongs' ||
    route.page === 'stats' ||
    route.page === 'settings'

  const activeWrongBadge = wrongQuestions.filter((w) => !w.removed && !w.corrected).length

  return (
    <div className="h-full w-full flex flex-col overflow-hidden bg-[#F2F2F7] text-[#111113] dark:bg-black dark:text-white">
      {pwaBanner && (
        <div className="shrink-0 mx-auto w-full max-w-xl px-4 pt-2 safe-pt">
          <div
            role="status"
            className="rounded-xl bg-[#34C759]/15 dark:bg-[#30D158]/18 px-3.5 py-2 text-center text-xs font-bold text-[#248A3D] dark:text-[#30D158]"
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
        {route.page === 'home' && (
          <HomePage
            exams={exams}
            wrongQuestions={wrongQuestions}
            resolvedTheme={resolvedTheme}
            onToggleTheme={handleToggleQuickTheme}
            onNavigate={navigate}
            onLoadDemoData={handleLoadDemo}
          />
        )}

        {route.page === 'create' && (
          <CreateExamPage
            settings={settings}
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
                  <p className="text-neutral-500 dark:text-neutral-400">找不到模考</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
                  </button>
                </div>
              )
            }
            return (
              <ExamTakingPage
                key={exam.id}
                exam={exam}
                settings={settings}
                onBack={() => navigate({ page: 'home' })}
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
                  <p className="text-neutral-500 dark:text-neutral-400">找不到模考</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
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
                  <p className="text-neutral-500 dark:text-neutral-400">找不到模考</p>
                  <button
                    type="button"
                    onClick={() => navigate({ page: 'home' })}
                    className="tap-target rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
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
                onEditAnswerKey={() => navigate({ page: 'answerKey', examId: exam.id })}
                onGoWrongBank={() => navigate({ page: 'wrongs' })}
              />
            )
          })()}

        {route.page === 'history' && <HistoryPage exams={exams} onNavigate={navigate} />}

        {route.page === 'wrongs' && (
          <WrongQuestionsPage
            wrongQuestions={wrongQuestions}
            settings={settings}
            onBack={() => navigate({ page: 'home' })}
          />
        )}

        {route.page === 'stats' && (
          <StatisticsPage
            exams={exams}
            resolvedTheme={resolvedTheme}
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

      {/* Clean Full-Width Native iOS Bottom Tab Bar */}
      {showBottomNav && (
        <nav
          aria-label="主導覽列"
          className="ios-glass-bar shrink-0 w-full z-30 px-2 pt-1 safe-bottom-nav"
        >
          <div className="mx-auto max-w-xl grid grid-cols-5">
            {(
              [
                { page: 'home', label: '首頁', icon: Home },
                { page: 'history', label: '歷史', icon: History },
                { page: 'wrongs', label: '錯題', icon: BookOpenCheck, badge: activeWrongBadge },
                { page: 'stats', label: '統計', icon: BarChart3 },
                { page: 'settings', label: '設定', icon: Settings },
              ] as const
            ).map((tab) => {
              const Icon = tab.icon
              const active = route.page === tab.page
              return (
                <button
                  key={tab.page}
                  type="button"
                  onClick={() => navigate({ page: tab.page })}
                  className={`flex min-h-[48px] flex-col items-center justify-center gap-0.5 py-0.5 text-[11px] font-semibold transition-colors ${
                    active
                      ? 'text-[#007AFF] dark:text-[#0A84FF]'
                      : 'text-neutral-500 dark:text-[#8E8E93]'
                  }`}
                >
                  <span className="inline-flex items-center justify-center h-6 w-6">
                    <Icon
                      className={`h-[21px] w-[21px] shrink-0 ${active ? 'stroke-[2.4]' : 'stroke-[1.9]'}`}
                    />
                  </span>
                  <span className="inline-flex items-center justify-center gap-1 leading-none">
                    <span>{tab.label}</span>
                    {'badge' in tab && tab.badge > 0 && (
                      <span className="inline-flex h-[15px] min-w-[15px] items-center justify-center rounded-full bg-[#FF3B30] dark:bg-[#FF453A] px-1 text-[10px] font-bold leading-none text-white tabular-nums">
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
  )
}

export default App
