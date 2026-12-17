import {
  ArrowLeft,
  CheckCircle2,
  Database,
  Download,
  Smartphone,
  Sparkles,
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
import type { AppSettings, FontScale, MathInputMode } from '../types/exam'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'

interface SettingsPageProps {
  settings: AppSettings
  examCount: number
  wrongCount: number
  onBack: () => void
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
    <div className="mx-auto w-full max-w-xl px-4 pb-24 pt-3 safe-pt space-y-5">
      <header className="flex items-center gap-3">
        <button
          type="button"
          onClick={onBack}
          aria-label="返回首頁"
          className="tap-target flex h-11 w-11 items-center justify-center rounded-2xl bg-white border border-slate-200 text-slate-700"
        >
          <ArrowLeft className="h-5 w-5" />
        </button>
        <div>
          <h1 className="text-xl font-extrabold text-slate-900">設定與資料備份</h1>
          <p className="text-xs text-slate-500">無障礙操作調整、本機儲存與離線安裝</p>
        </div>
      </header>

      {statusMessage && (
        <div
          role="status"
          className={`rounded-2xl p-4 text-sm font-bold flex items-center gap-2 ${
            statusMessage.type === 'ok'
              ? 'bg-emerald-50 border border-emerald-200 text-emerald-800'
              : 'bg-rose-50 border border-rose-200 text-rose-700'
          }`}
        >
          <CheckCircle2 className="h-5 w-5 shrink-0" />
          <span>{statusMessage.text}</span>
        </div>
      )}

      {/* Accessibility & Display */}
      <section className="card-apple p-4 space-y-4">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Type className="h-5 w-5 text-[#007AFF]" />
          字體大小與操作偏好
        </div>

        <div className="space-y-2">
          <div className="text-xs font-semibold text-slate-500">介面字體縮放（即時生效）</div>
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
                    ? 'border-[#007AFF] bg-[#007AFF] text-white'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        <div className="space-y-2 pt-2 border-t border-slate-100">
          <div className="text-xs font-semibold text-slate-500">數學選填預設鍵盤模式</div>
          <div className="grid grid-cols-3 gap-2">
            {(
              [
                { id: 'keypad', label: '數學鍵盤' },
                { id: 'fraction', label: '分子/分母' },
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
                    ? 'border-slate-900 bg-slate-900 text-white'
                    : 'border-slate-200 bg-white text-slate-700'
                }`}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </div>

        {/* Toggle Rows */}
        <div className="space-y-3 pt-2 border-t border-slate-100">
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
            <div key={row.title} className="flex items-center justify-between gap-3">
              <div>
                <div className="text-sm font-bold text-slate-800">{row.title}</div>
                <div className="text-xs text-slate-500">{row.desc}</div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={row.active}
                onClick={row.onToggle}
                className={`tap-target shrink-0 rounded-full px-4 py-2 text-xs font-bold transition-colors ${
                  row.active ? 'bg-[#007AFF] text-white' : 'bg-slate-200 text-slate-600'
                }`}
              >
                {row.active ? '開啟' : '關閉'}
              </button>
            </div>
          ))}
        </div>
      </section>

      {/* IndexedDB Backup & Restore */}
      <section className="card-apple p-4 space-y-3.5">
        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2 text-base font-bold text-slate-900">
            <Database className="h-5 w-5 text-emerald-600" />
            本機資料與備份（IndexedDB）
          </div>
          <span className="text-xs font-semibold text-slate-500">
            {examCount} 模考・{wrongCount} 錯題
          </span>
        </div>

        <p className="text-xs leading-relaxed text-slate-600">
          所有資料完全儲存在您的手機本機 IndexedDB，不需網路、不上傳雲端。建議定期匯出 JSON 備份檔保存於 iCloud Drive 或 Google 雲端硬碟。
        </p>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
          <button
            type="button"
            id="settings-export-json"
            onClick={handleExport}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#007AFF] px-4 py-3.5 text-sm font-bold text-white"
          >
            <Download className="h-4 w-4" />
            匯出備份 (JSON)
          </button>

          <button
            type="button"
            id="settings-import-json"
            onClick={() => fileInputRef.current?.click()}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-slate-900 px-4 py-3.5 text-sm font-bold text-white"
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
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-slate-100 px-4 py-3 text-sm font-bold text-slate-800 hover:bg-slate-200"
          >
            <Sparkles className="h-4 w-4" />
            載入 115 示範測試資料
          </button>

          <button
            type="button"
            id="settings-clear-all"
            onClick={() => setClearConfirmOpen(true)}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-rose-50 border border-rose-200 px-4 py-3 text-sm font-bold text-rose-700 hover:bg-rose-100"
          >
            <Trash2 className="h-4 w-4" />
            清除全部本機資料
          </button>
        </div>
      </section>

      {/* PWA Install & Offline Status Info */}
      <section className="card-apple p-4 space-y-2.5">
        <div className="flex items-center gap-2 text-base font-bold text-slate-900">
          <Smartphone className="h-5 w-5 text-slate-700" />
          安裝到主畫面與離線狀態
        </div>
        <div className="flex flex-wrap gap-2 text-xs">
          <span className="rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
            顯示模式：{isStandalone ? '已安裝獨立 App（Standalone）' : '瀏覽器分頁'}
          </span>
          <span className="rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-700">
            持久儲存：{storagePersisted === true ? '已保護' : '瀏覽器標準管理'}
          </span>
          <span
            data-testid="pwa-sw-status"
            className={`rounded-full px-3 py-1 font-bold ${
              swInfo.active
                ? 'bg-emerald-50 text-emerald-800 border border-emerald-200'
                : 'bg-slate-100 text-slate-600'
            }`}
          >
            離線快取：{swInfo.active ? `已啟用（${swInfo.cacheCount} 個檔案）` : '待啟用'}
          </span>
          {swInfo.scope && (
            <span className="rounded-full bg-slate-100 px-3 py-1 font-bold text-slate-600 break-all">
              SW Scope：{swInfo.scope}
            </span>
          )}
        </div>
        <ul className="text-xs leading-relaxed text-slate-600 list-disc pl-5 space-y-1">
          <li>
            <strong>iPhone / iPad (Safari)</strong>：點擊下方「分享」圖示 → 選擇「加入主畫面」→
            點右上角「新增」，即可全螢幕離線使用。
          </li>
          <li>
            <strong>Android (Chrome)</strong>：點擊右上角「⋮」選單 → 選擇「安裝應用程式」或「加到主畫面」。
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
