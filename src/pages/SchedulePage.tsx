import { useState } from 'react'
import { AddEventView } from '../components/AddEventView'
import { TimetableView } from '../components/TimetableView'
import type { AppSettings } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'

export function SchedulePage({
  settings,
  initialTab = 'timetable',
  onTabChange,
  onOpenSettings,
}: {
  settings: AppSettings
  initialTab?: 'timetable' | 'add'
  onTabChange?: (tab: 'timetable' | 'add') => void
  onOpenSettings?: () => void
}) {
  const [tabState, setTabState] = useState<{
    syncedInitial: 'timetable' | 'add'
    active: 'timetable' | 'add'
  }>({
    syncedInitial: initialTab,
    active: initialTab,
  })

  const activeTab =
    tabState.syncedInitial === initialTab ? tabState.active : initialTab

  const handleTabSelect = (nextTab: 'timetable' | 'add') => {
    if (nextTab === activeTab) return
    triggerHaptic(settings.hapticFeedback)
    setTabState({ syncedInitial: initialTab, active: nextTab })
    onTabChange?.(nextTab)
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-4 safe-pt space-y-4 animate-page-in">
      <header className="flex items-center justify-between gap-3">
        <h1 className="text-[26px] leading-tight font-extrabold tracking-tight text-[#F4F4F6]">
          {activeTab === 'timetable' ? 'Schedule' : 'Add Event'}
        </h1>
      </header>

      <div
        role="tablist"
        aria-label="Schedule and Event view switcher"
        className="grid grid-cols-2 gap-1 rounded-2xl bg-[#16161A] p-1 border border-white/[0.06]"
      >
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'timetable'}
          onClick={() => handleTabSelect('timetable')}
          className={`min-h-[44px] rounded-xl text-[15px] font-bold transition-colors ${
            activeTab === 'timetable'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'text-[#8E9297] hover:text-[#F4F4F6]'
          }`}
        >
          Timetable
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={activeTab === 'add'}
          onClick={() => handleTabSelect('add')}
          className={`min-h-[44px] rounded-xl text-[15px] font-bold transition-colors ${
            activeTab === 'add'
              ? 'bg-[#F4F4F6] text-[#09090B]'
              : 'text-[#8E9297] hover:text-[#F4F4F6]'
          }`}
        >
          Add Event
        </button>
      </div>

      {activeTab === 'timetable' ? (
        <TimetableView settings={settings} onOpenSettings={onOpenSettings} />
      ) : (
        <AddEventView settings={settings} />
      )}
    </div>
  )
}
