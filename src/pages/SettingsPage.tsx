import {
  ArrowLeft,
  CalendarDays,
  CheckCircle2,
  ChevronDown,
  Cloud,
  CloudOff,
  Database,
  Download,
  ExternalLink,
  LogOut,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Trash2,
  Type,
  Upload,
  WifiOff,
  X,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useCloudSync } from '../cloud/cloudSyncContext'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  clearAllData,
  exportAllDataAsJson,
  getPlannerState,
  importDataFromJson,
  seedSampleVerificationData,
  syncAndRegradeExistingExams,
  updatePlannerSection,
  updateSettings,
} from '../db/database'
import { SUBJECT_LIST } from '../data/subjects'
import type { AppSettings, FontScale, MathInputMode } from '../types/exam'
import {
  DEFAULT_GAS_API_URL,
  SUBJECT_COLOR_SWATCHES,
  UPCOMING_EVENTS_LIMIT_OPTIONS,
  type CalendarInfo,
} from '../types/planner'
import {
  CALENDAR_QUEUE_UPDATED_EVENT,
  fetchUserCalendars,
  flushCalendarOfflineQueue,
  getCalendarOfflineQueue,
  getCachedCalendars,
} from '../utils/calendarApi'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'
import { parseLocalDateString, validateCarrierCode } from '../utils/plannerUtils'
import {
  normalizeTargetSubjects,
  toggleTargetSubject,
} from '../utils/studyRecommendation'

interface SettingsPageProps {
  settings: AppSettings
  examCount: number
  wrongCount: number
  onBack: () => void
}

function formatSyncTime(ts: number | null): string {
  if (!ts) return 'Not synced yet'
  try {
    return new Date(ts).toLocaleTimeString('en-US', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  } catch {
    return 'Just now'
  }
}

function IosToggleSwitch({
  checked,
  label,
  onChange,
}: {
  checked: boolean
  label: string
  onChange: () => void
}) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      onClick={onChange}
      className={`relative inline-flex h-[32px] w-[54px] shrink-0 items-center rounded-full transition-colors duration-200 ${
        checked ? 'bg-[#34C77B]' : 'bg-[#39393D]'
      }`}
    >
      <span
        className={`inline-block h-[26px] w-[26px] rounded-full bg-white shadow-md transition-transform duration-200 ${
          checked ? 'translate-x-[25px]' : 'translate-x-[3px]'
        }`}
      />
    </button>
  )
}

export function SettingsPage({
  settings,
  examCount,
  wrongCount,
  onBack,
}: SettingsPageProps) {
  const {
    user,
    authReady,
    syncStatus,
    lastSyncedAt,
    cloudExamCount,
    cloudWrongCount,
    syncError,
    needsOpenInBrowserFallback,
    standaloneBrowserUrl,
    signInWithGoogle,
    signOutCloud,
    syncNow,
    restoreFromCloud,
  } = useCloudSync()

  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  )
  const [cloudBusy, setCloudBusy] = useState<'signin' | 'sync' | 'restore' | 'signout' | null>(null)
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false)

  const planner = getPlannerState(settings)
  const [calendars, setCalendars] = useState<CalendarInfo[]>(() => getCachedCalendars())
  const [calendarsLoading, setCalendarsLoading] = useState(false)
  const [calendarError, setCalendarError] = useState<string | null>(null)
  const [newSubjectName, setNewSubjectName] = useState('')
  const [subjectError, setSubjectError] = useState<string | null>(null)
  const [carrierState, setCarrierState] = useState({
    synced: planner.carrierCode,
    draft: planner.carrierCode,
  })
  const carrierDraft =
    carrierState.synced === planner.carrierCode ? carrierState.draft : planner.carrierCode
  const [carrierError, setCarrierError] = useState<string | null>(null)
  const [gasUrlState, setGasUrlState] = useState({
    synced: planner.gasApiUrl,
    draft: planner.gasApiUrl,
  })
  const gasUrlDraft =
    gasUrlState.synced === planner.gasApiUrl ? gasUrlState.draft : planner.gasApiUrl
  const [gasUrlError, setGasUrlError] = useState<string | null>(null)
  const [queuedCount, setQueuedCount] = useState<number>(() => getCalendarOfflineQueue().length)
  const [flushingQueue, setFlushingQueue] = useState(false)
  const [isOnline, setIsOnline] = useState<boolean>(
    typeof navigator !== 'undefined' ? navigator.onLine : true,
  )

  useEffect(() => {
    const onQueueUpdate = () => setQueuedCount(getCalendarOfflineQueue().length)
    const onOnline = () => setIsOnline(true)
    const onOffline = () => setIsOnline(false)
    window.addEventListener(CALENDAR_QUEUE_UPDATED_EVENT, onQueueUpdate)
    window.addEventListener('online', onOnline)
    window.addEventListener('offline', onOffline)
    return () => {
      window.removeEventListener(CALENDAR_QUEUE_UPDATED_EVENT, onQueueUpdate)
      window.removeEventListener('online', onOnline)
      window.removeEventListener('offline', onOffline)
    }
  }, [])

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusMessage({ type, text })
  }

  const handleRefreshCalendars = async () => {
    triggerHaptic(settings.hapticFeedback)
    if (!isOnline) {
      setCalendarError('Offline — unable to refresh calendars')
      return
    }
    setCalendarsLoading(true)
    setCalendarError(null)
    try {
      const list = await fetchUserCalendars(planner.gasApiUrl)
      setCalendars(list)
      showToast('ok', `Updated ${list.length} Google calendar${list.length === 1 ? '' : 's'}`)
    } catch (err) {
      setCalendarError(err instanceof Error ? err.message : 'Failed to load calendars')
    } finally {
      setCalendarsLoading(false)
    }
  }

  const handleToggleVisibleCalendar = (calendarId: string) => {
    triggerHaptic(settings.hapticFeedback)
    void updatePlannerSection('widgets', (cur) => {
      const exists = cur.visibleCalendarIds.includes(calendarId)
      return {
        visibleCalendarIds: exists
          ? cur.visibleCalendarIds.filter((id) => id !== calendarId)
          : [...cur.visibleCalendarIds, calendarId],
      }
    })
  }

  const handleAddSubject = () => {
    const trimmed = newSubjectName.trim()
    if (!trimmed) {
      setSubjectError('Enter a subject name')
      return
    }
    if (planner.subjects.includes(trimmed)) {
      setSubjectError('Subject already exists')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setSubjectError(null)
    setNewSubjectName('')
    void updatePlannerSection('presets', (cur) =>
      cur.subjects.includes(trimmed) ? {} : { subjects: [...cur.subjects, trimmed] },
    )
  }

  const handleRemoveSubject = (subj: string) => {
    triggerHaptic(settings.hapticFeedback)
    void updatePlannerSection('presets', (cur) => {
      const nextColors = { ...cur.subjectColors }
      delete nextColors[subj]
      return {
        subjects: cur.subjects.filter((s) => s !== subj),
        subjectColors: nextColors,
      }
    })
  }

  const handleSetSubjectColor = (subj: string, colorHex: string) => {
    triggerHaptic(settings.hapticFeedback)
    void updatePlannerSection('presets', (cur) => ({
      subjectColors: { ...cur.subjectColors, [subj]: colorHex },
    }))
  }

  const handleSaveCarrier = async () => {
    const { valid, normalized } = validateCarrierCode(carrierDraft)
    if (!valid) {
      setCarrierError('Must start with / followed by 7 chars (0-9, A-Z, . - +)')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setCarrierError(null)
    await updatePlannerSection('widgets', () => ({ carrierCode: normalized }))
    setCarrierState({ synced: normalized, draft: normalized })
    showToast('ok', 'Carrier barcode saved')
  }

  const handleSaveGasUrl = async () => {
    const trimmed = gasUrlDraft.trim()
    if (!trimmed) {
      setGasUrlError('Enter an Apps Script URL')
      return
    }
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:') {
        setGasUrlError('URL must start with https://')
        return
      }
    } catch {
      setGasUrlError('Invalid URL format')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setGasUrlError(null)
    await updatePlannerSection('widgets', () => ({ gasApiUrl: trimmed }))
    setGasUrlState({ synced: trimmed, draft: trimmed })
    showToast('ok', 'Google Calendar bridge URL saved')
  }

  const handleResetGasUrl = async () => {
    triggerHaptic(settings.hapticFeedback)
    setGasUrlError(null)
    await updatePlannerSection('widgets', () => ({ gasApiUrl: DEFAULT_GAS_API_URL }))
    setGasUrlState({ synced: DEFAULT_GAS_API_URL, draft: DEFAULT_GAS_API_URL })
    showToast('ok', 'Reset to default Apps Script URL')
  }

  const handleFlushQueue = async () => {
    triggerHaptic(settings.hapticFeedback)
    if (!isOnline) {
      showToast('err', 'Offline — will sync automatically when online')
      return
    }
    setFlushingQueue(true)
    try {
      const res = await flushCalendarOfflineQueue(planner.gasApiUrl)
      setQueuedCount(res.remaining)
      if (res.flushed > 0 && res.remaining === 0) {
        showToast('ok', `Synced ${res.flushed} queued event${res.flushed === 1 ? '' : 's'}`)
      } else if (res.flushed > 0) {
        showToast('ok', `Synced ${res.flushed}, ${res.remaining} still pending`)
      } else if (res.remaining > 0) {
        showToast('err', `Sync incomplete — ${res.remaining} still pending`)
      }
    } finally {
      setFlushingQueue(false)
    }
  }

  const handleCloudSignIn = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('signin')
    try {
      await signInWithGoogle()
    } finally {
      setCloudBusy(null)
    }
  }

  const handleCloudSyncNow = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('sync')
    try {
      await syncNow()
      showToast('ok', 'Cloud sync completed')
    } catch {
      showToast('err', 'Cloud sync failed — check connection and retry')
    } finally {
      setCloudBusy(null)
    }
  }

  const handleCloudRestore = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('restore')
    try {
      const res = await restoreFromCloud()
      showToast('ok', `Restored ${res.examsRestored} exams · ${res.wrongsRestored} wrongs`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Cloud restore failed')
    } finally {
      setCloudBusy(null)
    }
  }

  const handleCloudSignOut = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('signout')
    try {
      await signOutCloud()
      showToast('ok', 'Signed out (local data kept)')
    } finally {
      setCloudBusy(null)
    }
  }

  const handleExport = async () => {
    triggerHaptic(settings.hapticFeedback)
    try {
      const json = await exportAllDataAsJson()
      const blob = new Blob([json], { type: 'application/json;charset=utf-8' })
      const url = URL.createObjectURL(blob)
      const a = document.createElement('a')
      a.href = url
      a.download = `gsat-mate-backup-${getTodayDateString()}.json`
      document.body.appendChild(a)
      a.click()
      document.body.removeChild(a)
      URL.revokeObjectURL(url)
      showToast('ok', `Exported (${examCount} exams · ${wrongCount} wrongs)`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Export failed')
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const res = await importDataFromJson(text, 'merge')
      showToast('ok', `Imported ${res.examsImported} exams · ${res.wrongsImported} wrongs`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : 'Import failed')
    }
  }

  const handleLoadDemo = async () => {
    triggerHaptic(settings.hapticFeedback)
    const count = await seedSampleVerificationData()
    showToast('ok', `Loaded ${count} demo record${count === 1 ? '' : 's'}`)
  }

  const handleClearAll = async () => {
    await clearAllData()
    setClearConfirmOpen(false)
    showToast(
      'ok',
      user ? 'Local data cleared (syncing cloud deletion)' : 'All local data cleared',
    )
  }

  const statusPill = (() => {
    if (!user) return { label: 'Signed Out', cls: 'bg-[#1C1C21] text-[#8E9297]' }
    if (syncStatus === 'offline') {
      return { label: 'Offline', cls: 'bg-[#F5B82E]/[0.16] text-[#FBBF24]' }
    }
    if (syncStatus === 'syncing' || syncStatus === 'connecting') {
      return { label: 'Syncing...', cls: 'bg-[#3B96F3]/[0.16] text-[#60A5FA]' }
    }
    if (syncStatus === 'error') {
      return { label: 'Retry', cls: 'bg-[#EA4335]/[0.16] text-[#F87171]' }
    }
    return { label: 'Synced', cls: 'bg-[#34C77B]/[0.15] text-[#4ADE80]' }
  })()

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-4 safe-pt space-y-4">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="Back"
          className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" />
        </button>
        <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
          Settings
        </h1>
      </header>

      {statusMessage && (
        <div
          role="status"
          className={`rounded-2xl p-3.5 text-sm font-bold flex items-center gap-2 ${
            statusMessage.type === 'ok'
              ? 'bg-[#34C77B]/[0.15] text-[#4ADE80]'
              : 'bg-[#EA4335]/[0.16] text-[#F87171]'
          }`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Cloud Sync & Backup */}
      <section className="card-apple p-4 space-y-3" aria-label="Cloud Sync">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
            {syncStatus === 'offline' ? (
              <WifiOff className="h-4 w-4 shrink-0 text-[#FBBF24]" />
            ) : user ? (
              <Cloud className="h-4 w-4 shrink-0 text-[#4ADE80]" />
            ) : (
              <CloudOff className="h-4 w-4 shrink-0 text-[#60A5FA]" />
            )}
            <span>Cloud Sync</span>
          </div>
          <span
            id="settings-cloud-status-pill"
            className={`shrink-0 rounded-full px-2.5 py-0.5 text-xs font-bold ${statusPill.cls}`}
          >
            {statusPill.label}
          </span>
        </div>

        {syncError && (
          <div
            role="alert"
            className="rounded-2xl bg-[#EA4335]/[0.14] px-3.5 py-2.5 text-xs font-semibold text-[#FCA5A5] leading-relaxed"
          >
            {syncError}
          </div>
        )}

        {!user ? (
          <div className="space-y-2.5">
            <p className="text-xs text-[#8E9297]">
              Sync automatically across devices, works offline too.
            </p>
            <button
              type="button"
              id="cloud-google-signin-btn"
              disabled={!authReady || cloudBusy === 'signin'}
              onClick={() => void handleCloudSignIn()}
              className="tap-target w-full rounded-2xl bg-[#F4F4F6] px-4 py-3 text-sm font-extrabold text-[#09090B] flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Cloud className="h-4 w-4 shrink-0" />
              <span>{cloudBusy === 'signin' ? 'Signing in...' : 'Sign in with Google'}</span>
            </button>
            {needsOpenInBrowserFallback && standaloneBrowserUrl && (
              <a
                href={standaloneBrowserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tap-target w-full rounded-2xl bg-[#1A1A20] px-4 py-2.5 text-xs font-bold text-[#60A5FA] flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>Open in new tab to sign in</span>
              </a>
            )}
          </div>
        ) : (
          <div className="space-y-3">
            <div className="rounded-2xl bg-[#18181D] p-3 flex items-center gap-3">
              {user.photoURL ? (
                <img
                  src={user.photoURL}
                  alt=""
                  referrerPolicy="no-referrer"
                  className="h-10 w-10 rounded-full object-cover shrink-0 bg-[#25252D]"
                />
              ) : (
                <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#3B96F3]/[0.18] text-sm font-extrabold text-[#7DD3FC]">
                  {(user.displayName || user.email || 'G').slice(0, 1).toUpperCase()}
                </div>
              )}
              <div className="min-w-0 flex-1">
                <div className="truncate text-sm font-bold text-[#F4F4F6]">
                  {user.displayName || 'Google User'}
                </div>
                <div className="truncate text-xs text-[#8E9297]">{user.email}</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#8E9297] px-0.5 tabular-nums">
              <span>
                Cloud: {cloudExamCount} exams · {cloudWrongCount} wrongs
              </span>
              <span>{formatSyncTime(lastSyncedAt)}</span>
            </div>

            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                id="cloud-sync-now-btn"
                disabled={cloudBusy !== null || syncStatus === 'offline'}
                onClick={() => void handleCloudSyncNow()}
                className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#3B96F3] px-3 py-3 text-xs font-bold text-white disabled:opacity-45"
              >
                <RefreshCw
                  className={`h-4 w-4 shrink-0 ${
                    cloudBusy === 'sync' || syncStatus === 'syncing' ? 'animate-spin' : ''
                  }`}
                />
                <span>{cloudBusy === 'sync' ? 'Syncing...' : 'Sync Now'}</span>
              </button>

              <button
                type="button"
                id="cloud-restore-btn"
                disabled={cloudBusy !== null || syncStatus === 'offline'}
                onClick={() => void handleCloudRestore()}
                className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-3 py-3 text-xs font-bold text-[#F4F4F6] disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4 shrink-0 text-[#60A5FA]" />
                <span>{cloudBusy === 'restore' ? 'Restoring...' : 'Restore'}</span>
              </button>
            </div>

            <button
              type="button"
              id="cloud-signout-btn"
              disabled={cloudBusy !== null}
              onClick={() => void handleCloudSignOut()}
              className="tap-target w-full flex items-center justify-center gap-1.5 rounded-2xl bg-[#16161A] px-4 py-2.5 text-xs font-bold text-[#A1A1AA] hover:text-[#F4F4F6] disabled:opacity-45"
            >
              <LogOut className="h-3.5 w-3.5 shrink-0" />
              <span>Sign Out</span>
            </button>
          </div>
        )}
      </section>

      {/* Preferences */}
      <section className="card-apple p-4 space-y-4" aria-label="Preferences">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Type className="h-4 w-4 shrink-0 text-white" />
            <span>Font Size</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'normal', label: 'Normal' },
                { id: 'large', label: 'Large' },
                { id: 'xlarge', label: 'XL' },
              ] as { id: FontScale; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  void updateSettings({ fontScale: opt.id })
                }}
                className={`tap-target rounded-2xl py-2.5 text-sm font-bold ${
                  settings.fontScale === opt.id
                    ? 'bg-[#F4F4F6] text-[#09090B]'
                    : 'bg-[#1A1A20] text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-white/[0.06]">
          <div className="text-sm font-bold text-[#F4F4F6]">Math Keypad</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'keypad', label: 'Keypad' },
                { id: 'fraction', label: 'Fraction' },
                { id: 'bubble', label: 'Bubble' },
              ] as { id: MathInputMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  void updateSettings({ defaultMathInputMode: opt.id })
                }}
                className={`tap-target rounded-2xl py-2.5 text-sm font-bold ${
                  settings.defaultMathInputMode === opt.id
                    ? 'bg-[#F4F4F6] text-[#09090B]'
                    : 'bg-[#1A1A20] text-zinc-300'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">Target Subjects</span>
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {normalizeTargetSubjects(settings.targetSubjects).length} selected
            </span>
          </div>
          <div className="flex flex-wrap gap-2">
            {SUBJECT_LIST.map((s) => {
              const active = normalizeTargetSubjects(settings.targetSubjects).includes(s.id)
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    void updateSettings({
                      targetSubjects: toggleTargetSubject(settings.targetSubjects, s.id),
                    })
                  }}
                  className={`min-h-[40px] inline-flex items-center gap-1.5 rounded-full px-3.5 py-2 text-xs font-bold transition-colors ${
                    active
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#1A1A20] text-[#8E9297]'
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

        <div className="divide-y divide-white/[0.06] pt-2 border-t border-white/[0.06]">
          {[
            {
              title: 'Auto-Advance Key',
              active: settings.autoAdvanceAnswerKey,
              onToggle: () =>
                void updateSettings({ autoAdvanceAnswerKey: !settings.autoAdvanceAnswerKey }),
            },
            {
              title: 'Math Equivalence',
              active: settings.mathEquivalentDefault,
              onToggle: () =>
                void updateSettings({ mathEquivalentDefault: !settings.mathEquivalentDefault }),
            },
            {
              title: 'Partial Credit (Multi)',
              active: settings.multiChoiceScoringDefault === 'ceec_partial',
              onToggle: () =>
                void updateSettings({
                  multiChoiceScoringDefault:
                    settings.multiChoiceScoringDefault === 'ceec_partial'
                      ? 'all_or_nothing'
                      : 'ceec_partial',
                }),
            },
            {
              title: 'Haptic Feedback',
              active: settings.hapticFeedback,
              onToggle: () => void updateSettings({ hapticFeedback: !settings.hapticFeedback }),
            },
          ].map((row) => (
            <div
              key={row.title}
              className="flex items-center justify-between gap-3 py-3 first:pt-2 last:pb-0"
            >
              <span className="text-sm font-bold text-[#F4F4F6]">{row.title}</span>
              <IosToggleSwitch
                checked={row.active}
                label={row.title}
                onChange={row.onToggle}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Timetable & Calendar Settings */}
      <section className="card-apple p-4 space-y-4" aria-label="Timetable & Calendar">
        <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
          <CalendarDays className="h-4 w-4 shrink-0 text-[#3B96F3]" />
          <span>Timetable &amp; Calendar</span>
        </div>

        {/* Upcoming Events Count Selector */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">Upcoming Events Shown</span>
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {planner.upcomingEventsLimit} events
            </span>
          </div>
          <div
            id="settings-upcoming-events-limit"
            className="grid grid-cols-5 gap-1.5"
            role="group"
            aria-label="Upcoming events count"
          >
            {UPCOMING_EVENTS_LIMIT_OPTIONS.map((count) => {
              const active = planner.upcomingEventsLimit === count
              return (
                <button
                  key={count}
                  type="button"
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    void updatePlannerSection('widgets', () => ({ upcomingEventsLimit: count }))
                  }}
                  className={`min-h-[40px] rounded-xl text-sm font-extrabold tabular-nums transition-colors ${
                    active
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#18181D] text-[#A1A1AA] hover:text-[#F4F4F6]'
                  }`}
                >
                  {count}
                </button>
              )
            })}
          </div>
        </div>

        {/* Visible Google Calendars */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">Visible Calendars</span>
            <button
              type="button"
              disabled={calendarsLoading}
              onClick={() => void handleRefreshCalendars()}
              className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#1A1A20] hover:bg-[#24242C] px-3 py-1.5 text-xs font-bold text-[#60A5FA] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${calendarsLoading ? 'animate-spin' : ''}`}
              />
              <span>{calendarsLoading ? 'Loading...' : 'Refresh'}</span>
            </button>
          </div>

          {calendarError && (
            <div
              role="alert"
              className="rounded-xl bg-[#EA4335]/[0.14] px-3 py-2 text-xs font-semibold text-[#FCA5A5]"
            >
              {calendarError}
            </div>
          )}

          {calendars.length === 0 ? (
            <p className="rounded-2xl bg-[#18181D] px-3.5 py-3 text-xs text-[#8E9297] leading-relaxed">
              No calendars loaded yet. Tap Refresh to fetch Google Calendars.
            </p>
          ) : (
            <div className="space-y-1.5">
              {calendars.map((cal) => {
                const checked = planner.visibleCalendarIds.includes(cal.id)
                return (
                  <label
                    key={cal.id}
                    className="flex min-h-[44px] cursor-pointer items-center gap-3 rounded-xl bg-[#18181D] px-3 py-2 text-sm font-semibold text-[#F4F4F6]"
                  >
                    <input
                      type="checkbox"
                      checked={checked}
                      onChange={() => handleToggleVisibleCalendar(cal.id)}
                      className="h-4 w-4 shrink-0 rounded accent-[#3B96F3]"
                    />
                    <span className="min-w-0 flex-1 truncate">{cal.name}</span>
                  </label>
                )
              })}
            </div>
          )}
        </div>

        {/* Timetable Options */}
        <div className="space-y-3 pt-3 border-t border-white/[0.06]">
          <div className="text-sm font-bold text-[#F4F4F6]">Timetable</div>

          <div className="flex items-center justify-between gap-3">
            <label htmlFor="settings-total-periods" className="text-sm font-semibold text-[#D4D4D8]">
              Periods per day
            </label>
            <div className="relative w-28 shrink-0">
              <select
                id="settings-total-periods"
                value={planner.totalPeriods}
                onChange={(e) => {
                  const nextPeriods = Number(e.target.value)
                  triggerHaptic(settings.hapticFeedback)
                  void updatePlannerSection('timetable', () => ({ totalPeriods: nextPeriods }))
                }}
                className="w-full min-w-0 max-w-full min-h-[42px] appearance-none rounded-xl border border-white/[0.08] bg-[#18181D] pl-3.5 pr-9 py-2 text-base font-bold text-[#F4F4F6] outline-none focus:border-white/30"
              >
                {[6, 7, 8, 9, 10].map((n) => (
                  <option key={n} value={n} className="bg-[#18181D] text-[#F4F4F6]">
                    {n}
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9297]" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#D4D4D8]">Swap Dot Pulse</span>
            <IosToggleSwitch
              checked={planner.showSwapPulse}
              label="Swap Dot Pulse"
              onChange={() => {
                triggerHaptic(settings.hapticFeedback)
                void updatePlannerSection('timetable', (cur) => ({
                  showSwapPulse: !cur.showSwapPulse,
                }))
              }}
            />
          </div>
        </div>

        {/* Subjects & Color Swatches */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">Subjects &amp; Colors</span>
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {planner.subjects.length}
            </span>
          </div>

          <div className="space-y-2 max-h-[320px] overflow-y-auto pr-0.5">
            {planner.subjects.map((subj) => {
              const currentColor = planner.subjectColors[subj]?.toUpperCase() ?? ''
              return (
                <div key={subj} className="rounded-xl bg-[#18181D] p-2.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex min-w-0 items-center gap-2">
                      <span
                        className="h-3 w-3 shrink-0 rounded-full border border-white/25"
                        style={{
                          backgroundColor: planner.subjectColors[subj] || '#52525B',
                        }}
                      />
                      <span className="truncate text-sm font-bold text-[#F4F4F6]">{subj}</span>
                    </div>
                    <button
                      type="button"
                      aria-label={`Remove ${subj}`}
                      onClick={() => handleRemoveSubject(subj)}
                      className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg text-[#8E9297] hover:bg-white/[0.08] hover:text-[#F87171]"
                    >
                      <X className="h-4 w-4" />
                    </button>
                  </div>

                  <div className="flex flex-wrap items-center gap-1.5">
                    {SUBJECT_COLOR_SWATCHES.map((hex) => {
                      const active = currentColor === hex.toUpperCase()
                      const isBlack = hex.toUpperCase() === '#111111'
                      return (
                        <button
                          key={hex}
                          type="button"
                          aria-label={`${subj} color ${hex}`}
                          aria-pressed={active}
                          onClick={() => handleSetSubjectColor(subj, hex)}
                          style={{ backgroundColor: hex }}
                          className={`h-6 w-6 shrink-0 rounded-full transition-transform ${
                            isBlack ? 'border border-white/35' : 'border border-white/10'
                          } ${
                            active
                              ? 'ring-2 ring-[#F4F4F6] ring-offset-2 ring-offset-[#18181D]'
                              : ''
                          }`}
                        />
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>

          <form
            className="flex items-center gap-2 pt-0.5"
            onSubmit={(e) => {
              e.preventDefault()
              handleAddSubject()
            }}
          >
            <input
              type="text"
              value={newSubjectName}
              onChange={(e) => {
                setNewSubjectName(e.target.value)
                if (subjectError) setSubjectError(null)
              }}
              placeholder="New subject name"
              aria-label="New subject name"
              className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-white/[0.08] bg-[#18181D] px-3 py-2 text-base font-semibold text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-white/30"
            />
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-[#F4F4F6] px-4 py-2 text-sm font-bold text-[#09090B]"
            >
              Add
            </button>
          </form>
          {subjectError && (
            <p role="alert" className="text-xs font-semibold text-[#F87171]">
              {subjectError}
            </p>
          )}
        </div>

        {/* GSAT Target Date & Carrier Code */}
        <div className="space-y-3 pt-3 border-t border-white/[0.06]">
          <div className="space-y-1.5">
            <label htmlFor="settings-gsat-date" className="block text-sm font-bold text-[#F4F4F6]">
              GSAT Target Date
            </label>
            <input
              id="settings-gsat-date"
              type="date"
              value={planner.gsatTargetDate}
              onChange={(e) => {
                const nextDate = e.target.value
                if (!parseLocalDateString(nextDate)) return
                triggerHaptic(settings.hapticFeedback)
                void updatePlannerSection('widgets', () => ({ gsatTargetDate: nextDate }))
              }}
              className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl border border-white/[0.08] bg-[#18181D] px-3 py-2 text-base font-semibold text-[#F4F4F6] outline-none focus:border-white/30"
            />
          </div>

          <div className="space-y-1.5">
            <label htmlFor="settings-carrier-code" className="block text-sm font-bold text-[#F4F4F6]">
              Carrier Barcode
            </label>
            <form
              className="flex items-center gap-2"
              onSubmit={(e) => {
                e.preventDefault()
                void handleSaveCarrier()
              }}
            >
              <input
                id="settings-carrier-code"
                type="text"
                value={carrierDraft}
                onChange={(e) => {
                  setCarrierState({ synced: planner.carrierCode, draft: e.target.value })
                  if (carrierError) setCarrierError(null)
                }}
                placeholder="/ABC1234"
                autoCapitalize="characters"
                spellCheck={false}
                className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-white/[0.08] bg-[#18181D] px-3 py-2 text-base font-mono font-semibold text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-white/30"
              />
              <button
                type="submit"
                className="min-h-[44px] shrink-0 rounded-xl bg-[#F4F4F6] px-4 py-2 text-sm font-bold text-[#09090B]"
              >
                Save
              </button>
            </form>
            {carrierError && (
              <p role="alert" className="text-xs font-semibold text-[#F87171]">
                {carrierError}
              </p>
            )}
          </div>
        </div>

        {/* Google Calendar GAS Bridge */}
        <div className="space-y-2.5 pt-3 border-t border-white/[0.06]">
          <label htmlFor="settings-gas-url" className="block text-sm font-bold text-[#F4F4F6]">
            Calendar Bridge (Apps Script)
          </label>
          <input
            id="settings-gas-url"
            type="url"
            value={gasUrlDraft}
            onChange={(e) => {
              setGasUrlState({ synced: planner.gasApiUrl, draft: e.target.value })
              if (gasUrlError) setGasUrlError(null)
            }}
            placeholder="https://script.google.com/macros/s/..."
            spellCheck={false}
            className="w-full min-w-0 max-w-full min-h-[44px] rounded-xl border border-white/[0.08] bg-[#18181D] px-3 py-2 text-base font-medium text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-white/30"
          />
          {gasUrlError && (
            <p role="alert" className="text-xs font-semibold text-[#F87171]">
              {gasUrlError}
            </p>
          )}
          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={() => void handleSaveGasUrl()}
              className="min-h-[44px] rounded-xl bg-[#F4F4F6] px-3 py-2 text-sm font-bold text-[#09090B]"
            >
              Save
            </button>
            <button
              type="button"
              onClick={() => void handleResetGasUrl()}
              className="min-h-[44px] rounded-xl bg-[#1A1A20] px-3 py-2 text-sm font-bold text-[#D4D4D8]"
            >
              Reset Default
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#18181D] px-3 py-2.5">
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {queuedCount > 0 ? `Offline Queue: ${queuedCount} pending` : 'Offline Queue: Empty'}
            </span>
            {queuedCount > 0 && (
              <button
                type="button"
                disabled={flushingQueue || !isOnline}
                onClick={() => void handleFlushQueue()}
                className="min-h-[34px] shrink-0 rounded-lg bg-[#F5B82E]/[0.18] px-3 py-1 text-xs font-bold text-[#FBBF24] disabled:opacity-50"
              >
                {flushingQueue ? 'Syncing...' : 'Sync Now'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Local Backup & Data */}
      <section className="card-apple p-4 space-y-3" aria-label="Data & Backup">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
            <Database className="h-4 w-4 shrink-0 text-[#2CC597]" />
            <span>Data &amp; Backup</span>
          </div>
          <span
            data-testid="pwa-sw-status"
            className="text-xs font-semibold text-[#8E9297] tabular-nums"
          >
            {examCount} exams · {wrongCount} wrongs
          </span>
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            id="settings-export-json"
            onClick={handleExport}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#F4F4F6] px-4 py-3 text-sm font-bold text-[#09090B]"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>Export</span>
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#1A1A20] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>Import</span>
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className="grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={handleLoadDemo}
            className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-4 py-3 text-xs font-bold text-[#F4F4F6]"
          >
            <Sparkles className="h-4 w-4 shrink-0 text-[#F5B82E]" />
            <span>Demo Data</span>
          </button>

          <button
            type="button"
            id="settings-clear-all"
            onClick={() => setClearConfirmOpen(true)}
            className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#EA4335]/[0.14] px-4 py-3 text-xs font-bold text-[#F87171]"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>Clear Data</span>
          </button>
        </div>

        <button
          type="button"
          onClick={async () => {
            triggerHaptic(settings.hapticFeedback)
            const count = await syncAndRegradeExistingExams(true)
            showToast('ok', `Regraded ${count} exam${count === 1 ? '' : 's'}`)
          }}
          className="tap-target w-full flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-4 py-3 text-xs font-bold text-[#60A5FA]"
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>Regrade All Exams</span>
        </button>
      </section>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="Clear all data?"
        description={
          user
            ? `This will delete ${examCount} exams and ${wrongCount} wrongs locally and in the cloud.`
            : `This will delete ${examCount} exams and ${wrongCount} wrongs locally.`
        }
        confirmLabel="Clear"
        danger
        requireDoubleConfirm
        secondConfirmPrompt={
          user
            ? 'Permanently delete all local and cloud data?'
            : 'Permanently delete all local data?'
        }
        onConfirm={handleClearAll}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}
