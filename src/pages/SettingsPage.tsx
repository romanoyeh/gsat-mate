import {
  ArrowLeft,
  CheckCircle2,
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
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { useCloudSync } from '../cloud/cloudSyncContext'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  clearAllData,
  exportAllDataAsJson,
  importDataFromJson,
  seedSampleVerificationData,
  syncAndRegradeExistingExams,
  updateSettings,
} from '../db/database'
import { SUBJECT_LIST } from '../data/subjects'
import type { AppSettings, FontScale, MathInputMode } from '../types/exam'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'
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
  const [swInfo, setSwInfo] = useState<{ active: boolean; cacheCount: number }>({
    active: false,
    cacheCount: 0,
  })

  useEffect(() => {
    const inspectPwa = async () => {
      try {
        let active = false
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations()
          active = regs.some((r) => Boolean(r.active))
        }
        let cacheCount = 0
        if ('caches' in window) {
          const keys = await caches.keys()
          for (const key of keys) {
            const cache = await caches.open(key)
            cacheCount += (await cache.keys()).length
          }
        }
        setSwInfo({ active, cacheCount })
      } catch {
        // Ignore
      }
    }
    void inspectPwa()
  }, [])

  const showToast = (type: 'ok' | 'err', text: string) => {
    setStatusMessage({ type, text })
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
      <section className="card-apple p-4 space-y-3.5" aria-label="雲端同步與備份">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-[#F4F4F6]">
            {syncStatus === 'offline' ? (
              <WifiOff className="h-4 w-4 shrink-0 text-[#FBBF24]" />
            ) : user ? (
              <Cloud className="h-4 w-4 shrink-0 text-[#4ADE80]" />
            ) : (
              <CloudOff className="h-4 w-4 shrink-0 text-[#60A5FA]" />
            )}
            <span>雲端同步與備份</span>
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
          <div className="space-y-3">
            <p className="text-xs leading-relaxed text-[#A1A1AA]">
              登入 Google 帳號後，所有模考紀錄、錯題訂正與偏好設定都會自動備份到雲端並跨裝置即時同步；沒有網路時仍可照常作答，連線後自動補傳。
            </p>
            <button
              type="button"
              id="cloud-google-signin-btn"
              disabled={!authReady || cloudBusy === 'signin'}
              onClick={() => void handleCloudSignIn()}
              className="tap-target w-full rounded-2xl bg-[#F4F4F6] px-4 py-3 text-sm font-extrabold text-[#09090B] flex items-center justify-center gap-2 disabled:opacity-50"
            >
              <Cloud className="h-4 w-4 shrink-0" />
              <span>{cloudBusy === 'signin' ? '登入中…' : '使用 Google 帳號登入'}</span>
            </button>
            {needsOpenInBrowserFallback && standaloneBrowserUrl && (
              <a
                href={standaloneBrowserUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="tap-target w-full rounded-2xl bg-[#1A1A20] px-4 py-2.5 text-xs font-bold text-[#60A5FA] flex items-center justify-center gap-1.5"
              >
                <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                <span>在新分頁開啟以登入 Google</span>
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
                雲端已備份 {cloudExamCount} 模考・{cloudWrongCount} 錯題
              </span>
              <span>同步 {formatSyncTime(lastSyncedAt)}</span>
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
                <span>{cloudBusy === 'sync' ? '同步中…' : '立即同步備份'}</span>
              </button>

              <button
                type="button"
                id="cloud-restore-btn"
                disabled={cloudBusy !== null || syncStatus === 'offline'}
                onClick={() => void handleCloudRestore()}
                className="tap-target flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-3 py-3 text-xs font-bold text-[#F4F4F6] disabled:opacity-45"
              >
                <RotateCcw className="h-4 w-4 shrink-0 text-[#60A5FA]" />
                <span>{cloudBusy === 'restore' ? '還原中…' : '從雲端還原'}</span>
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
              <span>登出雲端帳號</span>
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

        <div className="space-y-2 pt-3 border-t border-black/6 dark:border-white/10">
          <div className="text-sm font-bold text-black dark:text-white">數學鍵盤</div>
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

        <div className="space-y-2 pt-3 border-t border-black/6 dark:border-white/10">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">選考科目（每日推薦範圍）</span>
            <span className="text-xs font-semibold text-[#8E9297]">
              已選 {normalizeTargetSubjects(settings.targetSubjects).length} 科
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
        <div className="divide-y divide-black/6 dark:divide-white/10 pt-2 border-t border-black/6 dark:border-white/10">
          {[
            {
              title: '單選對答案自動跳題',
              active: settings.autoAdvanceAnswerKey,
              onToggle: () =>
                void updateSettings({ autoAdvanceAnswerKey: !settings.autoAdvanceAnswerKey }),
            },
            {
              title: '數學等值比對 (2/4 = 1/2)',
              active: settings.mathEquivalentDefault,
              onToggle: () =>
                void updateSettings({ mathEquivalentDefault: !settings.mathEquivalentDefault }),
            },
            {
              title: '多選學測比例計分',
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
              <span className="text-sm font-bold text-black dark:text-white">{row.title}</span>
              <IosToggleSwitch
                checked={row.active}
                label={row.title}
                onChange={row.onToggle}
              />
            </div>
          ))}
        </div>
      </section>

      {/* Local Backup & Data */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
            <Database className="h-4 w-4 shrink-0 text-[#2CC597]" />
            <span>本機檔案備份與資料</span>
          </div>
          <span
            data-testid="pwa-sw-status"
            className="text-xs font-semibold text-[#8E9297] tabular-nums"
          >
            {examCount} 模考・{wrongCount} 錯題
            {swInfo.active ? `・離線 ${swInfo.cacheCount}` : ''}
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
            <span>匯出 JSON</span>
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#1A1A20] px-4 py-3 text-sm font-bold text-[#F4F4F6]"
          >
            <Upload className="h-4 w-4 shrink-0" />
            <span>匯入 JSON</span>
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
            showToast('ok', `已套用新規則更新 ${count} 份舊紀錄`)
          }}
          className="tap-target w-full flex items-center justify-center gap-1.5 rounded-2xl bg-[#1A1A20] px-4 py-3 text-xs font-bold text-[#60A5FA]"
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>套用新規則重算全部舊紀錄</span>
        </button>
      </section>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="清除全部資料？"
        description={
          user
            ? `將刪除 ${examCount} 份模考與 ${wrongCount} 筆錯題，並同步清除已連結雲端帳號的紀錄，無法復原（若只想清空此裝置，請先登出雲端帳號）。`
            : `將刪除 ${examCount} 份模考與 ${wrongCount} 筆錯題，無法復原。`
        }
        confirmLabel="清除"
        danger
        requireDoubleConfirm
        secondConfirmPrompt={
          user
            ? '再次確認：確定永久清除本機與已連結雲端帳號的全部資料？'
            : '再次確認：確定永久清除全部本機資料？'
        }
        onConfirm={handleClearAll}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}

