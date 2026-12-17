# GSAT Mate — 台灣學測模考數位答案卡 PWA

**紙本考卷作答 × 手機單手記卡 × 快速對答案 × 自動批改與錯題整理（100% 本機離線可用）**

GSAT Mate 專為台灣學測考生設計，以**大考中心 115 學年度官方試題與答題卷規範**為核心依據。針對手部操作不便或想大幅減少輸入負擔的使用者，所有介面均採大型觸控按鈕（≥ 48×48 CSS px）、低打字設計與單手操作邏輯；無需帳號登入、無需後端與付費 API，所有資料完全儲存於裝置本機 IndexedDB，支援部署至 GitHub Pages 並離線運作。

---

## 核心特色

- **五科專屬答案卡（依 115 學年度官方架構設計）**
  - **國文（國綜）**：單選題（A–D、A–E）、多選題（A–E）、混合題組選擇題；國寫與文字手寫留於紙本。
  - **英文**：詞彙／綜合／閱讀（A–D）、文意選填與選項配對（支援至 **A–L 共 12 選項**）、**115 新制五選四篇章結構（A–E）**；中譯英與作文留於紙本。
  - **數學 A / 數學 B**：
    - 單選題與多選題（即時顯示組合如 `A + C + E`）。
    - **專屬數學數字選填系統**：支援多欄位子題（如 `13-1`、`13-2`、`13-3`），提供三種模式一鍵切換：
      1. **數學鍵盤模式**：`0–9`、`+`、`−`、`±`、`.`、`/`、`√`、`(`、`)`、刪除、清除。
      2. **分數模式（分子／分母分離輸入）**：分開點選分子與分母格，輕鬆輸入 `-3/4`、`√3/2`、`±5/2`。
      3. **官方劃記模式**：模擬大考中心數學答題卷 `0–9`、`−`、`±` 劃記格。
    - **數學答案正規化比對引擎**：
      - 啟用等值判斷時，`1/2` = `2/4` = `0.5`、`-2√5` = `-√20`、`1/√2` = `√2/2`。
      - 嚴格區分正負號（`-3` ≠ `3`）與正負號（`±3` ≠ `3`）。
      - 遇複雜根式或無法可靠判定之格式時，絕不誤判答錯，自動進入**人工確認模式**（一鍵「判定正確」或「判定錯誤」）。
    - 非選擇題（列式、證明、作圖）標記為「紙本手寫」自動略過。
  - **自然**：單選題、多選題（支援 A–D、A–E、A–F）、混合題組選擇題；手寫繪圖與計算說明題自動標記略過，不納入客觀題扣分。
- **雙模式作答介面**：**單題作答模式**（大按鈕、點擊即時存檔、待檢查標記、計時器）＋ **整頁答案卡模式**（顏色＋圖示＋文字狀態一目了然，單手快速跳題）。
- **快速輸入標準答案模式**：獨立對答案介面，單選點完自動跳下一題、多選與數學選填確認即跳下一題，支援即時比對預覽與防誤觸「開始批改」確認。
- **自動批改與彈性計分**：支援自訂每題配分、多選題「全對給分」與「學測倒扣比例計分」即時切換。
- **錯題紀錄本與再練習**：自動保留來源模考名稱、科目、日期、原本答案與標準答案；支援「全部／只看數學／只看自然」篩選、**原地再次練習**、標記已訂正與移除標記。
- **成績統計**：簡潔 KPI 卡片、各科正確率總覽與 Recharts 歷次正確率折線圖。
- **本機資料安全（IndexedDB / Dexie.js）**：點擊即存、重開／重整不遺失、JSON 完整匯出／匯入還原、清除資料二次確認。
- **完整 PWA 離線能力**：支援 iOS Safari 與 Android Chrome 安裝至主畫面（Standalone 全螢幕），含 iPhone 安全區域與三段字體放大（標準／較大／特大）。

---

## 技術架構

- **Frontend**: React 19 + TypeScript + Vite 8 + Tailwind CSS v4
- **Local Database**: IndexedDB via `dexie` + `dexie-react-hooks`
- **PWA / Offline**: `vite-plugin-pwa` (Workbox `generateSW`, precache + offline fallback + `manifest.webmanifest`)
- **Charts & Icons**: `recharts` + `lucide-react`
- **Testing**: `vitest` + `fake-indexeddb` + `oxlint`

### 專案目錄結構

```text
gsat-mate/
├── .github/workflows/deploy.yml   # GitHub Actions 自動測試與 GitHub Pages 部署
├── public/icons/                  # PWA 192 / 512 / maskable / Apple Touch Icon
├── src/
│   ├── __tests__/gsatMate.test.ts # 單元與 IndexedDB 整合測試（涵蓋五科、數學引擎與備份）
│   ├── components/
│   │   ├── AnswerChoicePad.tsx    # 大型單選／多選按鈕盤（支援 A–D 至 A–L）
│   │   ├── ConfirmDialog.tsx      # 大按鈕確認對話框（支援二次確認）
│   │   └── MathKeypad.tsx         # 數學專用鍵盤／分數分離模式／大考官方劃記卡
│   ├── data/subjects.ts           # 115 學測五科設定與預設題型範本
│   ├── db/database.ts             # Dexie IndexedDB 資料庫、備份匯出匯入與示範資料
│   ├── pages/
│   │   ├── HomePage.tsx           # 首頁（開始新模考、繼續上次、功能卡片、離線狀態）
│   │   ├── CreateExamPage.tsx     # 快速建考（115 範本＋逐題與批次自訂器）
│   │   ├── ExamTakingPage.tsx     # 單題作答＋整頁答案卡雙模式
│   │   ├── AnswerKeyPage.tsx      # 獨立快速標準答案輸入模式
│   │   ├── ExamResultPage.tsx     # 自動批改報告與人工確認模式
│   │   ├── HistoryPage.tsx        # 歷史模考管理
│   │   ├── WrongQuestionsPage.tsx # 錯題本與錯題再練習
│   │   ├── StatisticsPage.tsx     # 各科正確率與趨勢折線圖
│   │   └── SettingsPage.tsx       # 字體縮放、評分預設、JSON 備份與 PWA 狀態
│   ├── types/exam.ts              # 完整 TypeScript 資料型別定義
│   ├── utils/
│   │   ├── gradingEngine.ts       # 自動批改、學測多選比例計分與錯題抽取引擎
│   │   ├── mathEngine.ts          # 精確有理數／二次根式正規化與安全比對引擎
│   │   └── haptics.ts             # 觸控震動與時間格式化工具
│   ├── App.tsx                    # Hash 離線安全路由與全域狀態管理
│   ├── main.tsx                   # PWA Service Worker 註冊與掛載
│   └── index.css                  # Apple 風格設計系統、安全區域與動態字體縮放
├── index.html                     # iOS Safari PWA Meta Tags 與安全區域設定
├── vite.config.ts                 # 動態子路徑 base、PWA Manifest 與 Workbox 設定
└── package.json
```

---

## 本機開發與測試

```bash
# 安裝套件
npm install

# 啟動開發伺服器
npm run dev

# 執行單元與 IndexedDB 整合測試（12 項測試）
npm test

# 執行靜態程式碼檢查
npm run lint

# 建置 GitHub Pages 正式版（預設 base: /gsat-mate/）
npm run build

# 預覽正式版（含 Service Worker，路徑為 http://localhost:4173/gsat-mate/）
npm run preview
```

---

## GitHub Pages 部署說明

本專案已內建 [`.github/workflows/deploy.yml`](.github/workflows/deploy.yml) 自動部署流程，並處理好 GitHub Pages 子路徑（`/<repo-name>/`）的資源路徑、Manifest `start_url`/`scope` 以及 Service Worker scope。

1. 將此專案推送至 GitHub Repository（預設分支為 `main`）。
2. 前往 GitHub Repository 的 **Settings → Pages**。
3. 在 **Build and deployment → Source** 選擇 **GitHub Actions**。
4. 推送至 `main` 分支（或手動觸發 Actions Workflow）後，GitHub Actions 會自動執行：
   - `npm ci`
   - `npm test`（驗證全部測試通過）
   - `VITE_BASE_PATH=/<repository-name>/ npm run build`
   - 上傳 `dist/` 並部署至 `https://<username>.github.io/<repository-name>/`

> 註：App 採用 Hash 路由（`#/...`）搭配 Workbox `navigateFallback: 'index.html'`，因此在 GitHub Pages 子路徑或離線模式下重新整理任何頁面皆不會出現 404。

---

## 手機安裝 PWA（離線使用）指南

### iPhone / iPad（iOS Safari）
1. 使用 **Safari** 開啟部署後的網址（例如 `https://<username>.github.io/gsat-mate/`）。
2. 首次開啟等待約 1–2 秒，確認頂部出現「已完成離線快取」提示（或於「設定」頁確認顯示 `離線快取：已啟用`）。
3. 點擊 Safari 下方工具列的 **「分享」圖示**（方框加上箭頭）。
4. 往下滑選擇 **「加入主畫面」** → 點擊右上角 **「新增」**。
5. 之後直接從桌面圖示開啟，即為全螢幕獨立 App，**開啟飛航模式亦可完整作答、輸入標準答案、批改、看錯題與匯出 JSON**。

### Android（Chrome）
1. 使用 **Chrome** 開啟部署網址。
2. 點擊網址列安裝提示，或點右上角 **「⋮」選單 →「安裝應用程式」／「加到主畫面」**。
3. 安裝後即可從主畫面離線啟動。

---

## 測試結果摘要

### 自動化單元與 IndexedDB 整合測試（`npm test`）
- **12 / 12 測試全數通過**（`vitest` + `fake-indexeddb`），`oxlint` 0 錯誤 0 警告：
  - 國綜 A–D / A–E 單選、多選與紙本手寫略過。
  - 英文 A–D 單選、A–L 12 選項配對與未作答不得誤判答對。
  - 數學 A/B 單選、多選（全對制 & 學測比例扣分制）、正數（`+5`）、負數（`-3` vs `3`）、正負號（`±3`）、小數（`2.5`）、等值分數（`2/4` = `1/2`）、根號（`-2√5` = `-√20`、`1/√2` = `√2/2`）、複合根式人工確認 fallback（`needs_manual`）與多欄位選填（`13-1`, `13-2`, `13-3`）。
  - 自然單選、多選（含 A–F）、混合題組選擇題與手寫題忽略。
  - IndexedDB 立即自動保存、模擬關閉重開恢復進度、錯題保留來源考試上下文、JSON 匯出 → 清空 → 匯入完整還原。

### 行動版實機視窗（390×844）與 PWA 驗證
- 以正式建置 `dist/` 於 `/gsat-mate/` 子路徑實測：
  - **0 console errors、0 page errors**，無水平捲軸溢出。
  - **Service Worker 正常啟用**：`SW Scope: .../gsat-mate/`，Workbox 預快取所有核心 JS/CSS/HTML/Icons。
  - **跨重整持久化驗證**：實際點選單選、多選（`A + C + E`）與數學選填（`13-1: -3`、`13-2: 2/4`）後執行完整重新整理，IndexedDB 完整恢復所有答案與題號進度。
  - 完整驗證快速標準答案輸入（單選自動跳題）、自動批改、錯題篩選（只看數學／只看自然）、Recharts 折線圖、字體縮放與二次確認清除流程。

---

## 已知限制與後續改善建議

1. **iOS Safari 儲存空間回收機制**：iOS 若長時間（超過 7 天）未開啟同一 PWA，且未「加入主畫面」，Safari 可能自動清除網站快取。建議務必「加入主畫面」並定期使用設定頁的 **「匯出備份 (JSON)」** 功能保存於 iCloud Drive。
2. **複雜符號數學式**：目前自動精確比對涵蓋所有整數、負數、正負號、小數、分數及單項二次根式（含分母有理化與簡化）；遇到多項複合根式（如 `(1+√2)/2` 與 `0.5+√2/2`）時會自動觸發**人工確認模式**，避免誤判。後續可進一步擴充二次無理數域 $\mathbb{Q}(\sqrt{d})$ 多項式化簡。
3. **跨裝置同步**：依無伺服器／無雲端隱私原則，目前跨裝置轉移透過 JSON 匯出與匯入完成；未來可視需求增加 QR Code 單份考卷分享或本機匯出 PDF 成績單。
4. **語音輔助輸入**：針對手部極度不便的使用者，未來可探索離線裝置端語音快捷（例如念出題號與選項）作為輔助模式。
