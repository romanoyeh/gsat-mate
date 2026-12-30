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
  if (!ts) return '尚未同步'
  try {
    return new Date(ts).toLocaleTimeString('zh-TW', {
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
      hour12: false,
    })
  } catch {
    return '剛剛'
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
      setCalendarError('目前離線，無法重新整理日曆清單')
      return
    }
    setCalendarsLoading(true)
    setCalendarError(null)
    try {
      const list = await fetchUserCalendars(planner.gasApiUrl)
      setCalendars(list)
      showToast('ok', `已更新 ${list.length} 個 Google 日曆`)
    } catch (err) {
      setCalendarError(err instanceof Error ? err.message : '取得日曆清單失敗')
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
      setSubjectError('請輸入科目名稱')
      return
    }
    if (planner.subjects.includes(trimmed)) {
      setSubjectError('此科目已存在')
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
      setCarrierError('格式需為 / 開頭共 8 碼（0-9、A-Z、. - +）')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setCarrierError(null)
    await updatePlannerSection('widgets', () => ({ carrierCode: normalized }))
    setCarrierState({ synced: normalized, draft: normalized })
    showToast('ok', '已儲存手機載具條碼')
  }

  const handleSaveGasUrl = async () => {
    const trimmed = gasUrlDraft.trim()
    if (!trimmed) {
      setGasUrlError('請輸入 Apps Script 網址')
      return
    }
    try {
      const parsed = new URL(trimmed)
      if (parsed.protocol !== 'https:') {
        setGasUrlError('網址必須以 https:// 開頭')
        return
      }
    } catch {
      setGasUrlError('網址格式不正確')
      return
    }
    triggerHaptic(settings.hapticFeedback)
    setGasUrlError(null)
    await updatePlannerSection('widgets', () => ({ gasApiUrl: trimmed }))
    setGasUrlState({ synced: trimmed, draft: trimmed })
    showToast('ok', '已儲存 Google 日曆橋接網址')
  }

  const handleResetGasUrl = async () => {
    triggerHaptic(settings.hapticFeedback)
    setGasUrlError(null)
    await updatePlannerSection('widgets', () => ({ gasApiUrl: DEFAULT_GAS_API_URL }))
    setGasUrlState({ synced: DEFAULT_GAS_API_URL, draft: DEFAULT_GAS_API_URL })
    showToast('ok', '已重設為預設 Apps Script 網址')
  }

  const handleFlushQueue = async () => {
    triggerHaptic(settings.hapticFeedback)
    if (!isOnline) {
      showToast('err', '目前離線，連線後將自動補傳')
      return
    }
    setFlushingQueue(true)
    try {
      const res = await flushCalendarOfflineQueue(planner.gasApiUrl)
      setQueuedCount(res.remaining)
      if (res.flushed > 0 && res.remaining === 0) {
        showToast('ok', `已補傳 ${res.flushed} 筆行程`)
      } else if (res.flushed > 0) {
        showToast('ok', `已補傳 ${res.flushed} 筆，尚有 ${res.remaining} 筆待補傳`)
      } else if (res.remaining > 0) {
        showToast('err', `補傳未完成，尚有 ${res.remaining} 筆待補傳`)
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
      showToast('ok', '已立即完成雲端同步與備份')
    } catch {
      showToast('err', '雲端同步失敗，請確認網路後再試')
    } finally {
      setCloudBusy(null)
    }
  }

  const handleCloudRestore = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('restore')
    try {
      const res = await restoreFromCloud()
      showToast('ok', `已從雲端還原 ${res.examsRestored} 模考・${res.wrongsRestored} 錯題`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '從雲端還原失敗')
    } finally {
      setCloudBusy(null)
    }
  }

  const handleCloudSignOut = async () => {
    triggerHaptic(settings.hapticFeedback)
    setCloudBusy('signout')
    try {
      await signOutCloud()
      showToast('ok', '已登出雲端帳號（本機資料仍保留）')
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
      showToast('ok', `已匯出（${examCount} 模考・${wrongCount} 錯題）`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '匯出失敗')
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const res = await importDataFromJson(text, 'merge')
      showToast('ok', `已匯入 ${res.examsImported} 模考・${res.wrongsImported} 錯題`)
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '匯入失敗')
    }
  }

  const handleLoadDemo = async () => {
    triggerHaptic(settings.hapticFeedback)
    const count = await seedSampleVerificationData()
    showToast('ok', `已載入 ${count} 份示範資料`)
  }

  const handleClearAll = async () => {
    await clearAllData()
    setClearConfirmOpen(false)
    showToast(
      'ok',
      user ? '已清除本機資料（同步刪除雲端紀錄中）' : '已清除全部資料',
    )
  }

  const statusPill = (() => {
    if (!user) return { label: '未登入', cls: 'bg-[#1C1C21] text-[#8E9297]' }
    if (syncStatus === 'offline') {
      return { label: '離線待同步', cls: 'bg-[#F5B82E]/[0.16] text-[#FBBF24]' }
    }
    if (syncStatus === 'syncing' || syncStatus === 'connecting') {
      return { label: '同步中…', cls: 'bg-[#3B96F3]/[0.16] text-[#60A5FA]' }
    }
    if (syncStatus === 'error') {
      return { label: '需重試', cls: 'bg-[#EA4335]/[0.16] text-[#F87171]' }
    }
    return { label: '已同步', cls: 'bg-[#34C77B]/[0.15] text-[#4ADE80]' }
  })()

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-8 pt-4 safe-pt space-y-4">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回"
          className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" />
        </button>
        <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">設定</h1>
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
      <section className="card-apple p-4 space-y-3" aria-label="雲端同步">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
            {syncStatus === 'offline' ? (
              <WifiOff className="h-4 w-4 shrink-0 text-[#FBBF24]" />
            ) : user ? (
              <Cloud className="h-4 w-4 shrink-0 text-[#4ADE80]" />
            ) : (
              <CloudOff className="h-4 w-4 shrink-0 text-[#60A5FA]" />
            )}
            <span>雲端同步</span>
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
              跨裝置自動同步，離線照常作答
            </p>
            <button
              type="button"
              id="cloud-google-signin-btn"
              disabled={!authReady || cloudBusy === 'signin'}
              onClick={() => void handleCloudSignIn()}
              className="tap-target w-full rounded-2xl bg-[#F4F4F6] px-4 py-3 text-sm font-extrabold text-[#09090B] flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Cloud className="h-4 w-4 shrink-0" />
              <span>{cloudBusy === 'signin' ? '登入中…' : 'Google 登入'}</span>
            </button>
            {needsOpenInBrowserFallback && standaloneBrowserUrl && (
              <a
                href={standaloneBrowserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tap-target w-full rounded-2xl bg-[#1A1A20] px-4 py-2.5 text-xs font-bold text-[#60A5FA] flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>新分頁開啟登入</span>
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
                  {user.displayName || 'Google 使用者'}
                </div>
                <div className="truncate text-xs text-[#8E9297]">{user.email}</div>
              </div>
            </div>

            <div className="flex items-center justify-between gap-2 text-xs font-semibold text-[#8E9297] px-0.5 tabular-nums">
              <span>
                雲端 {cloudExamCount} 模考 · {cloudWrongCount} 錯題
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
                <span>{cloudBusy === 'sync' ? '同步中…' : '立即同步'}</span>
              </button>

              <button
                type="button"
                id="cloud-restore-btn"
                disabled={cloudBusy !== null || syncStatus === 'offline'}
                onClick={() => void handleCloudRestore()}
                className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-3 py-3 text-xs font-bold text-[#F4F4F6] disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4 shrink-0 text-[#60A5FA]" />
                <span>{cloudBusy === 'restore' ? '還原中…' : '雲端還原'}</span>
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
              <span>登出</span>
            </button>
          </div>
        )}
      </section>

      {/* Font & Defaults */}
      <section className="card-apple p-4 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-white">
            <Type className="h-4 w-4 shrink-0 text-white" />
            <span>字體</span>
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'normal', label: '標準' },
                { id: 'large', label: '較大' },
                { id: 'xlarge', label: '特大' },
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
          <div className="text-sm font-bold text-[#F4F4F6]">數學鍵盤</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'keypad', label: '鍵盤' },
                { id: 'fraction', label: '分數' },
                { id: 'bubble', label: '劃記' },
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
            <span className="text-sm font-bold text-[#F4F4F6]">選考科目</span>
            <span className="text-xs font-semibold text-[#8E9297]">
              {normalizeTargetSubjects(settings.targetSubjects).length} 科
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

        {/* Toggle Rows — concise single-line labels */}
        <div className="divide-y divide-white/[0.06] pt-2 border-t border-white/[0.06]">
          {[
            {
              title: '單選自動跳題',
              active: settings.autoAdvanceAnswerKey,
              onToggle: () =>
                void updateSettings({ autoAdvanceAnswerKey: !settings.autoAdvanceAnswerKey }),
            },
            {
              title: '數學等值比對',
              active: settings.mathEquivalentDefault,
              onToggle: () =>
                void updateSettings({ mathEquivalentDefault: !settings.mathEquivalentDefault }),
            },
            {
              title: '多選比例計分',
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
              title: '震動回饋',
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
      <section className="card-apple p-4 space-y-4" aria-label="課表與行事曆">
        <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
          <CalendarDays className="h-4 w-4 shrink-0 text-[#3B96F3]" />
          <span>課表與行事曆</span>
        </div>

        {/* Visible Google Calendars */}
        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">首頁顯示日曆</span>
            <button
              type="button"
              disabled={calendarsLoading}
              onClick={() => void handleRefreshCalendars()}
              className="min-h-[36px] shrink-0 inline-flex items-center gap-1.5 rounded-xl bg-[#1A1A20] hover:bg-[#24242C] px-3 py-1.5 text-xs font-bold text-[#60A5FA] disabled:opacity-50"
            >
              <RefreshCw
                className={`h-3.5 w-3.5 shrink-0 ${calendarsLoading ? 'animate-spin' : ''}`}
              />
              <span>{calendarsLoading ? '更新中…' : '重新整理'}</span>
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
              尚未載入日曆清單，請點選「重新整理」取得 Google 日曆。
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
          <div className="text-sm font-bold text-[#F4F4F6]">課表設定</div>

          <div className="flex items-center justify-between gap-3">
            <label htmlFor="settings-total-periods" className="text-sm font-semibold text-[#D4D4D8]">
              每日節數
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
                    {n} 節
                  </option>
                ))}
              </select>
              <ChevronDown className="pointer-events-none absolute right-2.5 top-1/2 h-4 w-4 -translate-y-1/2 text-[#8E9297]" />
            </div>
          </div>

          <div className="flex items-center justify-between gap-3">
            <span className="text-sm font-semibold text-[#D4D4D8]">調課橘點提示</span>
            <IosToggleSwitch
              checked={planner.showSwapPulse}
              label="調課橘點提示"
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
            <span className="text-sm font-bold text-[#F4F4F6]">科目與色票</span>
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {planner.subjects.length} 科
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
                      aria-label={`移除 ${subj}`}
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
                          aria-label={`${subj} 色票 ${hex}`}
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
              placeholder="新增自訂科目"
              aria-label="新增自訂科目"
              className="min-w-0 flex-1 min-h-[44px] rounded-xl border border-white/[0.08] bg-[#18181D] px-3 py-2 text-base font-semibold text-[#F4F4F6] placeholder:text-[#71717A] outline-none focus:border-white/30"
            />
            <button
              type="submit"
              className="min-h-[44px] shrink-0 rounded-xl bg-[#F4F4F6] px-4 py-2 text-sm font-bold text-[#09090B]"
            >
              新增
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
              學測倒數日期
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
              手機載具條碼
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
                儲存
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
            Google 日曆橋接 (Apps Script)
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
              儲存
            </button>
            <button
              type="button"
              onClick={() => void handleResetGasUrl()}
              className="min-h-[44px] rounded-xl bg-[#1A1A20] px-3 py-2 text-sm font-bold text-[#D4D4D8]"
            >
              重設預設
            </button>
          </div>

          <div className="flex items-center justify-between gap-2 rounded-xl bg-[#18181D] px-3 py-2.5">
            <span className="text-xs font-semibold text-[#8E9297] tabular-nums">
              {queuedCount > 0 ? `離線佇列：${queuedCount} 筆待補傳` : '離線佇列：無待補傳行程'}
            </span>
            {queuedCount > 0 && (
              <button
                type="button"
                disabled={flushingQueue || !isOnline}
                onClick={() => void handleFlushQueue()}
                className="min-h-[34px] shrink-0 rounded-lg bg-[#F5B82E]/[0.18] px-3 py-1 text-xs font-bold text-[#FBBF24] disabled:opacity-50"
              >
                {flushingQueue ? '補傳中…' : '立即補傳'}
              </button>
            )}
          </div>
        </div>
      </section>

      {/* Local Backup & Data */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
            <Database className="h-4 w-4 shrink-0 text-[#2CC597]" />
            <span>資料備份</span>
          </div>
          <span
            data-testid="pwa-sw-status"
            className="text-xs font-semibold text-[#8E9297] tabular-nums"
          >
            {examCount} 模考 · {wrongCount} 錯題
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
            <span>匯出</span>
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#1A1A20] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>匯入</span>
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
            <span>示範資料</span>
          </button>

          <button
            type="button"
            id="settings-clear-all"
            onClick={() => setClearConfirmOpen(true)}
            className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#EA4335]/[0.14] px-4 py-3 text-xs font-bold text-[#F87171]"
          >
            <Trash2 className="h-4 w-4 shrink-0" />
            <span>清除資料</span>
          </button>
        </div>

        <button
          type="button"
          onClick={async () => {
            triggerHaptic(settings.hapticFeedback)
            const count = await syncAndRegradeExistingExams(true)
            showToast('ok', `已更新 ${count} 份舊紀錄`)
          }}
          className="tap-target w-full flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-4 py-3 text-xs font-bold text-[#60A5FA]"
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>重算舊紀錄</span>
        </button>
      </section>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="清除全部資料？"
        description={
          user
            ? `將刪除本機與雲端的 ${examCount} 模考・${wrongCount} 錯題`
            : `將刪除 ${examCount} 模考・${wrongCount} 錯題`
        }
        confirmLabel="清除"
        danger
        requireDoubleConfirm
        secondConfirmPrompt={
          user ? '確定永久清除本機與雲端資料？' : '確定永久清除全部資料？'
        }
        onConfirm={handleClearAll}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}

