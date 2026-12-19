import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  MonitorSmartphone,
  Moon,
  RefreshCw,
  Sparkles,
  Sun,
  Trash2,
  Type,
  Upload,
} from 'lucide-react'
import { useEffect, useRef, useState } from 'react'
import { ConfirmDialog } from '../components/ConfirmDialog'
import {
  clearAllData,
  exportAllDataAsJson,
  importDataFromJson,
  seedSampleVerificationData,
  syncAndRegradeExistingExams,
  updateSettings,
} from '../db/database'
import type { AppSettings, FontScale, MathInputMode, ThemeMode } from '../types/exam'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'

interface SettingsPageProps {
  settings: AppSettings
  examCount: number
  wrongCount: number
  onBack: () => void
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
        checked ? 'bg-[#34C759] dark:bg-[#30D158]' : 'bg-neutral-300 dark:bg-[#39393D]'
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
  const fileInputRef = useRef<HTMLInputElement | null>(null)
  const [statusMessage, setStatusMessage] = useState<{ type: 'ok' | 'err'; text: string } | null>(
    null,
  )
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
    showToast('ok', '已清除全部資料')
  }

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
              ? 'bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]'
              : 'bg-[#FF3B30]/15 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A]'
          }`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Appearance */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
          <Moon className="h-4 w-4 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
          <span>外觀</span>
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'dark', label: '深色', icon: Moon },
              { id: 'light', label: '淺色', icon: Sun },
              { id: 'system', label: '系統', icon: MonitorSmartphone },
            ] as { id: ThemeMode; label: string; icon: typeof Moon }[]
          ).map((opt) => {
            const Icon = opt.icon
            const active = settings.themeMode === opt.id
            return (
              <button
                key={opt.id}
                type="button"
                data-testid={`theme-${opt.id}`}
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  void updateSettings({ themeMode: opt.id })
                }}
                className={`tap-target flex flex-col items-center justify-center gap-1 rounded-2xl py-3 text-sm font-bold border-2 transition-colors ${
                  active
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF]'
                    : 'border-transparent bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-300'
                }`}
              >
                <Icon className="h-4 w-4 shrink-0" />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Font & Defaults */}
      <section className="card-apple p-4 space-y-4">
        <div className="space-y-2">
          <div className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
            <Type className="h-4 w-4 shrink-0 text-[#007AFF] dark:text-[#0A84FF]" />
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
                    ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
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
                    ? 'bg-black dark:bg-white text-white dark:text-black'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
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

      {/* Backup & Data */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 text-sm font-bold text-black dark:text-white">
            <Database className="h-4 w-4 shrink-0 text-[#248A3D] dark:text-[#30D158]" />
            <span>備份與資料</span>
          </div>
          <span
            data-testid="pwa-sw-status"
            className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums"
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
            className="tap-target flex items-center justify-center gap-2 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-4 py-3 text-sm font-bold text-white"
          >
            <Download className="h-4 w-4 shrink-0" />
            <span>匯出 JSON</span>
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-full bg-black dark:bg-white px-4 py-3 text-sm font-bold text-white dark:text-black"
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
            className="tap-target flex items-center justify-center gap-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-xs font-bold text-black dark:text-white"
          >
            <Sparkles className="h-4 w-4 shrink-0" />
            <span>示範資料</span>
          </button>

          <button
            type="button"
            id="settings-clear-all"
            onClick={() => setClearConfirmOpen(true)}
            className="tap-target flex items-center justify-center gap-1.5 rounded-full bg-[#FF3B30]/14 dark:bg-[#FF453A]/20 px-4 py-3 text-xs font-bold text-[#FF3B30] dark:text-[#FF453A]"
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
          className="tap-target w-full flex items-center justify-center gap-1.5 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-xs font-bold text-[#007AFF] dark:text-[#64D2FF]"
        >
          <RefreshCw className="h-4 w-4 shrink-0" />
          <span>套用新規則重算全部舊紀錄</span>
        </button>
      </section>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="清除全部資料？"
        description={`將刪除 ${examCount} 份模考與 ${wrongCount} 筆錯題，無法復原。`}
        confirmLabel="清除"
        danger
        requireDoubleConfirm
        secondConfirmPrompt="再次確認：確定永久清除全部本機資料？"
        onConfirm={handleClearAll}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}
