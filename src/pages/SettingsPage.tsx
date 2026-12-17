import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  MonitorSmartphone,
  Moon,
  Smartphone,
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
  const [isStandalone] = useState(() =>
    typeof window !== 'undefined'
      ? window.matchMedia('(display-mode: standalone)').matches ||
        (window.navigator as Navigator & { standalone?: boolean }).standalone === true
      : false,
  )
  const [storagePersisted, setStoragePersisted] = useState<boolean | null>(null)
  const [swInfo, setSwInfo] = useState<{ active: boolean; scope: string; cacheCount: number }>({
    active: false,
    scope: '',
    cacheCount: 0,
  })

  useEffect(() => {
    if (navigator.storage?.persisted) {
      navigator.storage
        .persisted()
        .then((v) => setStoragePersisted(v))
        .catch(() => setStoragePersisted(null))
    }

    const inspectPwa = async () => {
      try {
        let active = false
        let scope = ''
        if ('serviceWorker' in navigator) {
          const regs = await navigator.serviceWorker.getRegistrations()
          const reg = regs.find((r) => r.active) ?? regs[0]
          if (reg) {
            active = Boolean(reg.active)
            scope = reg.scope
          }
        }
        let cacheCount = 0
        if ('caches' in window) {
          const keys = await caches.keys()
          for (const key of keys) {
            const cache = await caches.open(key)
            const entries = await cache.keys()
            cacheCount += entries.length
          }
        }
        setSwInfo({ active, scope, cacheCount })
      } catch {
        // Ignore in restricted environments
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
      showToast('ok', `已成功匯出備份檔（含 ${examCount} 份模考、${wrongCount} 筆錯題）`)
    } catch (err) {
      showToast('err', `匯出失敗：${err instanceof Error ? err.message : '未知錯誤'}`)
    }
  }

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    try {
      const text = await file.text()
      const res = await importDataFromJson(text, 'merge')
      showToast(
        'ok',
        `匯入成功！已還原／合併 ${res.examsImported} 份模考與 ${res.wrongsImported} 筆錯題。`,
      )
    } catch (err) {
      showToast('err', err instanceof Error ? err.message : '匯入失敗，請確認檔案格式。')
    }
  }

  const handleLoadDemo = async () => {
    triggerHaptic(settings.hapticFeedback)
    const count = await seedSampleVerificationData()
    showToast('ok', `已載入 ${count} 份 115 學測各科示範紀錄（國綜、英文、數A、自然）。`)
  }

  const handleClearAll = async () => {
    await clearAllData()
    setClearConfirmOpen(false)
    showToast('ok', '已清除本機所有模考與錯題資料。')
  }

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-28 pt-3 safe-pt space-y-5">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回首頁"
          className="tap-target flex h-11 w-11 items-center justify-center rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-black dark:text-white"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-2xl font-extrabold tracking-tight text-black dark:text-white">
            設定與備份
          </h1>
          <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">
            iPhone 深色外觀、字體縮放與本機資料管理
          </p>
        </div>
      </header>

      {statusMessage && (
        <div
          role="status"
          className={`rounded-2xl p-4 text-sm font-bold flex items-center gap-2 ${
            statusMessage.type === 'ok'
              ? 'bg-[#34C759]/14 dark:bg-[#30D158]/20 border border-[#30D158]/30 text-[#248A3D] dark:text-[#30D158]'
              : 'bg-[#FF3B30]/12 dark:bg-[#FF453A]/20 border border-[#FF453A]/30 text-[#FF3B30] dark:text-[#FF453A]'
          }`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* iPhone Appearance Mode (Dark / Light / System) */}
      <section className="card-apple p-4 space-y-3">
        <div className="flex items-center gap-2 text-base font-bold text-black dark:text-white">
          <Moon className="h-5 w-5 text-[#007AFF] dark:text-[#0A84FF]" />
          外觀顯示模式（iPhone 風格）
        </div>
        <div className="grid grid-cols-3 gap-2">
          {(
            [
              { id: 'dark', label: '深色', icon: Moon },
              { id: 'light', label: '淺色', icon: Sun },
              { id: 'system', label: '跟隨系統', icon: MonitorSmartphone },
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
                className={`tap-target flex flex-col items-center justify-center gap-1.5 rounded-2xl py-3 text-sm font-bold border-2 transition-all ${
                  active
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF]'
                    : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-300'
                }`}
              >
                <Icon className="h-5 w-5" />
                <span>{opt.label}</span>
              </button>
            )
          })}
        </div>
      </section>

      {/* Accessibility & Display */}
      <section className="card-apple p-4 space-y-4">
        <div className="flex items-center gap-2 text-base font-bold text-black dark:text-white">
          <Type className="h-5 w-5 text-[#007AFF] dark:text-[#0A84FF]" />
          字體大小與操作偏好
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
            介面字體縮放（即時生效）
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
                className={`tap-target rounded-2xl py-3 text-base font-bold border-2 ${
                  settings.fontScale === opt.id
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                    : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-3 border-t border-black/6 dark:border-white/10">
          <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
            數學選填預設鍵盤模式
          </div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'keypad', label: '數學鍵盤' },
                { id: 'fraction', label: '分數模式' },
                { id: 'bubble', label: '官方劃記' },
              ] as { id: MathInputMode; label: string }[]
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  void updateSettings({ defaultMathInputMode: opt.id })
                }}
                className={`tap-target rounded-2xl py-2.5 text-sm font-bold border-2 ${
                  settings.defaultMathInputMode === opt.id
                    ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                    : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Authentic iPhone Toggle Switch Rows */}
        <div className="divide-y divide-black/6 dark:divide-white/10 pt-2 border-t border-black/6 dark:border-white/10">
          {[
            {
              title: '單選輸入解答後自動跳下一題',
              desc: '快速對答案時不需一直按「下一題」',
              active: settings.autoAdvanceAnswerKey,
              onToggle: () =>
                void updateSettings({ autoAdvanceAnswerKey: !settings.autoAdvanceAnswerKey }),
            },
            {
              title: '數學答案預設啟用等值比對',
              desc: '1/2 與 2/4、0.5 自動視為相同，-3 與 3 嚴格區分',
              active: settings.mathEquivalentDefault,
              onToggle: () =>
                void updateSettings({ mathEquivalentDefault: !settings.mathEquivalentDefault }),
            },
            {
              title: '多選題預設採用學測比例計分',
              desc: '關閉時為「全對才給分」，開啟為大考中心倒扣比例制',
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
              title: '按鍵輕微震動回饋',
              desc: 'Android 裝置支援觸控震動確認',
              active: settings.hapticFeedback,
              onToggle: () => void updateSettings({ hapticFeedback: !settings.hapticFeedback }),
            },
          ].map((row) => (
            <div key={row.title} className="flex items-center justify-between gap-3 py-3 first:pt-2 last:pb-0">
              <div>
                <div className="text-sm font-bold text-black dark:text-white">{row.title}</div>
                <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">{row.desc}</div>
              </div>
              <IosToggleSwitch
                checked={row.active}
                label={row.title}
                onChange={row.onToggle}
              />
            </div>
          ))}
        </div>
      </section>

      {/* IndexedDB Backup & Restore */}
      <section className="card-apple p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-black dark:text-white">
            <Database className="h-5 w-5 text-[#248A3D] dark:text-[#30D158]" />
            本機資料與備份（IndexedDB）
          </div>
          <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
            {examCount} 模考・{wrongCount} 錯題
          </span>
        </div>

        <p className="text-xs leading-relaxed text-neutral-600 dark:text-[#AEAEB2]">
          所有資料完全儲存在您的手機本機 IndexedDB，不需網路、不上傳雲端。建議定期匯出 JSON 備份檔保存於 iCloud Drive 或 Google 雲端硬碟。
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            id="settings-export-json"
            onClick={handleExport}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#007AFF] dark:bg-[#0A84FF] px-4 py-3.5 text-sm font-bold text-white"
          >
            <Download className="h-4 w-4" />
            匯出備份 (JSON)
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-black dark:bg-white px-4 py-3.5 text-sm font-bold text-white dark:text-black"
          >
            <Upload className="h-4 w-4" />
            匯入還原 (JSON)
          </button>
          <input
            ref={fileInputRef}
            type="file"
            accept="application/json,.json"
            onChange={handleFileChange}
            className="hidden"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
          <button
            type="button"
            onClick={handleLoadDemo}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-sm font-bold text-black dark:text-white"
          >
            <Sparkles className="h-4 w-4" />
            載入 115 示範測試資料
          </button>

          <button
            type="button"
            id="settings-clear-all"
            onClick={() => setClearConfirmOpen(true)}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#FF3B30]/12 dark:bg-[#FF453A]/18 border border-[#FF453A]/30 px-4 py-3 text-sm font-bold text-[#FF3B30] dark:text-[#FF453A]"
          >
            <Trash2 className="h-4 w-4" />
            清除全部本機資料
          </button>
        </div>
      </section>

      {/* PWA Install & Offline Status Info */}
      <section className="card-apple p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-base font-bold text-black dark:text-white">
          <Smartphone className="h-5 w-5 text-neutral-700 dark:text-[#AEAEB2]" />
          安裝到主畫面與離線狀態
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1 font-bold text-neutral-700 dark:text-neutral-200">
            顯示模式：{isStandalone ? '已安裝獨立 App（Standalone）' : '瀏覽器分頁'}
          </span>
          <span className="rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1 font-bold text-neutral-700 dark:text-neutral-200">
            持久儲存：{storagePersisted === true ? '已保護' : '瀏覽器標準管理'}
          </span>
          <span
            data-testid="pwa-sw-status"
            className={`rounded-full px-3 py-1 font-bold ${
              swInfo.active
                ? 'bg-[#34C759]/14 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158]'
                : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#8E8E93]'
            }`}
          >
            離線快取：{swInfo.active ? `已啟用（${swInfo.cacheCount} 個檔案）` : '待啟用'}
          </span>
          {swInfo.scope && (
            <span className="rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1 font-bold text-neutral-600 dark:text-[#AEAEB2] break-all">
              SW Scope：{swInfo.scope}
            </span>
          )}
        </div>
        <ul className="text-xs leading-relaxed text-neutral-600 dark:text-[#AEAEB2] list-disc pl-5 space-y-1">
          <li>
            <strong className="text-black dark:text-white">iPhone / iPad (Safari)</strong>
            ：點擊下方「分享」圖示 → 選擇「加入主畫面」→ 點右上角「新增」，即可全螢幕離線使用。
          </li>
          <li>
            <strong className="text-black dark:text-white">Android (Chrome)</strong>
            ：點擊右上角「⋮」選單 → 選擇「安裝應用程式」或「加到主畫面」。
          </li>
          <li>第一次連網載入完成後，開啟飛航模式仍可正常記卡、對答案、批改與匯出資料。</li>
        </ul>
      </section>

      <ConfirmDialog
        open={clearConfirmOpen}
        title="確定要清除所有本機資料？"
        description={`這將永久刪除目前裝置上的 ${examCount} 份模考紀錄與 ${wrongCount} 筆錯題紀錄。建議先執行「匯出備份 (JSON)」。`}
        confirmLabel="清除全部資料"
        danger
        requireDoubleConfirm
        secondConfirmPrompt="這是第二次確認：清除後所有未匯出的模考成績與錯題將無法復原，確定要立即清空嗎？"
        onConfirm={handleClearAll}
        onCancel={() => setClearConfirmOpen(false)}
      />
    </div>
  )
}
