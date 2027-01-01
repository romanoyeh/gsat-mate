import type { ExamRecord } from '../types/exam'
import { HistoryPage } from './HistoryPage'
import type { AppRoute } from './HomePage'
import { StatisticsPage } from './StatisticsPage'

export function RecordsPage({
  activeTab,
  onSwitchTab,
  exams,
  onNavigate,
  onBack,
  onOpenResult,
}: {
  activeTab: 'history' | 'stats'
  onSwitchTab: (tab: 'history' | 'stats') => void
  exams: ExamRecord[]
  onNavigate: (route: AppRoute) => void
  onBack?: () => void
  onOpenResult: (examId: string) => void
}) {
  const handleBack = onBack ?? (() => onNavigate({ page: 'home' }))
  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-4 safe-pt space-y-3">
      <div
        role="tablist"
        aria-label="Records view switcher"
        className="grid grid-cols-2 gap-1 rounded-2xl border border-white/[0.065] bg-[#131316] p-1"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'history'}
          onClick={() => onSwitchTab('history')}
          className={`min-h-[42px] rounded-xl text-sm font-bold transition-colors ${
            activeTab === 'history'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'text-[#8E9297] hover:text-[#F4F4F6]'
          }`}
        >
          History
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'stats'}
          onClick={() => onSwitchTab('stats')}
          className={`min-h-[42px] rounded-xl text-sm font-bold transition-colors ${
            activeTab === 'stats'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'text-[#8E9297] hover:text-[#F4F4F6]'
          }`}
        >
          Stats
        </button>
      </div>

      {activeTab === 'history' ? (
        <HistoryPage exams={exams} onNavigate={onNavigate} onBack={handleBack} embedded />
      ) : (
        <StatisticsPage
          exams={exams}
          onBack={handleBack}
          onOpenResult={onOpenResult}
          embedded
        />
      )}
    </div>
  )
}
