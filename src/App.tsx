import { useLiveQuery } from 'dexie-react-hooks'
import { BarChart3, BookOpenCheck, History, Home, Settings } from 'lucide-react'
import { useCallback, useEffect, useState } from 'react'
import {
  createExam,
  db,
  DEFAULT_SETTINGS,
  gradeAndPersistExam,
  requestPersistentStorage,
  seedSampleVerificationData,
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

  // Request persistent storage & listen for SW offline-ready custom event
  useEffect(() => {
    void requestPersistentStorage()
    const onOfflineReady = () => {
      setPwaBanner('離線就緒')
      window.setTimeout(() => setPwaBanner(null), 2600)
    }
    window.addEventListener('gsat-pwa-offline-ready', onOfflineReady)
    return () => window.removeEventListener('gsat-pwa-offline-ready', onOfflineReady)
  }, [])

  // Sync with browser hash navigation
  useEffect(() => {
    const onHashChange = () => {
      setRoute(parseHashToRoute(window.location.hash))
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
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
    window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior })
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
    <div className="min-h-dvh flex flex-col text-black dark:text-white transition-colors">
      {pwaBanner && (
        <div
          role="status"
          className="liquid-glass-pill fixed top-4 inset-x-4 z-50 mx-auto w-fit rounded-full px-5 py-2 text-center text-xs font-bold text-black dark:text-white"
        >
          ✓ {pwaBanner}
        </div>
      )}

      <div className="flex-1">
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
                    className="tap-target rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
                  </button>
                </div>
              )
            }
            return (
              <ExamTakingPage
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
                    className="tap-target rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
                  </button>
                </div>
              )
            }
            return (
              <AnswerKeyPage
                exam={exam}
                settings={settings}
                onBackToTake={() => navigate({ page: 'take', examId: exam.id })}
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
                    className="tap-target rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-6 py-3 font-bold text-white"
                  >
                    返回首頁
                  </button>
                </div>
              )
            }
            return (
              <ExamResultPage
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

      {/* Floating iOS 26 Liquid Glass Capsule Dock */}
      {showBottomNav && (
        <div className="fixed inset-x-0 bottom-0 z-30 px-4 safe-bottom-nav pointer-events-none">
          <nav
            aria-label="主導覽列"
            className="liquid-glass-dock pointer-events-auto mx-auto max-w-md rounded-full p-1.5"
          >
            <div className="grid grid-cols-5 gap-1">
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
                    className={`relative flex min-h-[48px] flex-col items-center justify-center rounded-full py-1 text-[11px] font-bold transition-all ${
                      active
                        ? 'bg-black/8 dark:bg-white/15 text-[#007AFF] dark:text-[#64D2FF]'
                        : 'text-neutral-500 dark:text-[#8E8E93] hover:text-black dark:hover:text-white'
                    }`}
                  >
                    <span className="relative">
                      <Icon
                        className={`h-[20px] w-[20px] ${active ? 'stroke-[2.5]' : 'stroke-[1.9]'}`}
                      />
                      {'badge' in tab && tab.badge > 0 && (
                        <span className="absolute -right-2.5 -top-1.5 min-w-[17px] rounded-full bg-[#FF3B30] dark:bg-[#FF453A] px-1 text-center text-[10px] font-bold text-white">
                          {tab.badge > 99 ? '99+' : tab.badge}
                        </span>
                      )}
                    </span>
                    <span className="mt-0.5 leading-none">{tab.label}</span>
                  </button>
                )
              })}
            </div>
          </nav>
        </div>
      )}
    </div>
  )
}

export default App
