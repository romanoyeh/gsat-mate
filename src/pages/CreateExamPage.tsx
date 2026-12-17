import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Minus,
  Plus,
  SlidersHorizontal,
  Trash2,
} from 'lucide-react'
import { useState } from 'react'
import {
  createQuestion,
  createUid,
  getTemplatesForSubject,
  SUBJECT_LIST,
  SUBJECTS,
} from '../data/subjects'
import type {
  AppSettings,
  ExamRecord,
  MultiChoiceScoringMode,
  QuestionConfig,
  QuestionType,
  SubjectId,
} from '../types/exam'
import { getGradableQuestions } from '../utils/gradingEngine'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'

interface CreateExamPageProps {
  settings: AppSettings
  onBack: () => void
  onCreated: (exam: ExamRecord) => Promise<void>
}

const TITLE_PRESETS = ['115 學測模擬考', '全國模擬考', '北區模擬考', '歷屆學測試題', '學校段考／週考']
const DURATION_OPTIONS = [50, 80, 90, 100, 110]
const OPTION_COUNT_CHOICES = [4, 5, 6, 10, 12]

export function CreateExamPage({ settings, onBack, onCreated }: CreateExamPageProps) {
  const [subject, setSubject] = useState<SubjectId>('mathA')
  const initialTemplates = getTemplatesForSubject('mathA')
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(initialTemplates[0].id)
  const [title, setTitle] = useState<string>(`115 學測 ${SUBJECTS.mathA.name} 模擬考`)
  const [examDate, setExamDate] = useState<string>(getTodayDateString())
  const [timerEnabled, setTimerEnabled] = useState<boolean>(true)
  const [durationMin, setDurationMin] = useState<number>(SUBJECTS.mathA.defaultDurationMin)
  const [multiChoiceScoringMode, setMultiChoiceScoringMode] = useState<MultiChoiceScoringMode>(
    settings.multiChoiceScoringDefault,
  )
  const [mathEquivalentMode, setMathEquivalentMode] = useState<boolean>(
    settings.mathEquivalentDefault,
  )
  const [questions, setQuestions] = useState<QuestionConfig[]>(() =>
    initialTemplates[0].buildQuestions(),
  )
  const [showEditor, setShowEditor] = useState<boolean>(false)
  const [batchType, setBatchType] = useState<QuestionType>('single')
  const [batchCount, setBatchCount] = useState<number>(5)
  const [batchOptionCount, setBatchOptionCount] = useState<number>(4)
  const [batchPoints, setBatchPoints] = useState<number>(2)
  const [submitting, setSubmitting] = useState<boolean>(false)

  const handleSelectSubject = (nextSubject: SubjectId) => {
    triggerHaptic(settings.hapticFeedback)
    setSubject(nextSubject)
    const templates = getTemplatesForSubject(nextSubject)
    const first = templates[0]
    setSelectedTemplateId(first.id)
    setQuestions(first.buildQuestions())
    setDurationMin(first.durationMin)
    setTitle(`115 學測 ${SUBJECTS[nextSubject].name} 模擬考`)
    if (nextSubject === 'mathA' || nextSubject === 'mathB') {
      setBatchType('math_fill')
      setBatchPoints(5)
    } else if (nextSubject === 'english') {
      setBatchType('single')
      setBatchOptionCount(4)
      setBatchPoints(1)
    } else {
      setBatchType('single')
      setBatchOptionCount(5)
      setBatchPoints(2)
    }
  }

  const handleSelectTemplate = (templateId: string) => {
    triggerHaptic(settings.hapticFeedback)
    const tmpl = getTemplatesForSubject(subject).find((t) => t.id === templateId)
    if (!tmpl) return
    setSelectedTemplateId(tmpl.id)
    setQuestions(tmpl.buildQuestions())
    setDurationMin(tmpl.durationMin)
  }

  const handleBatchAdd = () => {
    triggerHaptic(settings.hapticFeedback)
    const numericNumbers = questions
      .map((q) => Number.parseInt(q.number, 10))
      .filter((n) => !Number.isNaN(n))
    const startNum = numericNumbers.length > 0 ? Math.max(...numericNumbers) + 1 : 1
    const added: QuestionConfig[] = []
    for (let i = 0; i < batchCount; i += 1) {
      const numStr = String(startNum + i)
      added.push(
        createQuestion({
          number: numStr,
          type: batchType,
          optionCount: batchOptionCount,
          points: batchType === 'handwritten_skip' ? 0 : batchPoints,
          section:
            batchType === 'single'
              ? '自訂單選題'
              : batchType === 'multi'
                ? '自訂多選題'
                : batchType === 'math_fill'
                  ? '自訂選填題'
                  : '紙本手寫題（略過）',
        }),
      )
    }
    setQuestions((prev) => [...prev, ...added])
  }

  const updateQuestionAt = (id: string, patch: Partial<QuestionConfig>) => {
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q
        const nextType = patch.type ?? q.type
        const next: QuestionConfig = {
          ...q,
          ...patch,
          isMulti: nextType === 'multi',
          isNumericFill: nextType === 'math_fill',
          includeInScore:
            patch.includeInScore !== undefined
              ? patch.includeInScore
              : nextType === 'handwritten_skip'
                ? false
                : q.includeInScore,
        }
        if (nextType === 'math_fill' && (!next.subFields || next.subFields.length === 0)) {
          next.subFields = [{ id: `${next.number}-1`, label: next.number }]
        }
        if ((nextType === 'single' || nextType === 'multi') && next.optionCount < 2) {
          next.optionCount = nextType === 'multi' ? 5 : 4
        }
        return next
      }),
    )
  }

  const adjustSubFieldCount = (q: QuestionConfig, delta: number) => {
    const current = q.subFields ?? [{ id: `${q.number}-1`, label: q.number }]
    const target = Math.max(1, Math.min(4, current.length + delta))
    const nextFields = Array.from({ length: target }, (_, i) => ({
      id: `${q.number}-${i + 1}`,
      label: target === 1 ? q.number : `${q.number}-${i + 1}`,
    }))
    updateQuestionAt(q.id, { subFields: nextFields, isSubQuestion: target > 1 })
  }

  const removeQuestion = (id: string) => {
    triggerHaptic(settings.hapticFeedback)
    setQuestions((prev) => prev.filter((q) => q.id !== id))
  }

  const handleCreate = async () => {
    const gradable = getGradableQuestions(questions)
    if (gradable.length === 0 || submitting) return
    setSubmitting(true)
    triggerHaptic(settings.hapticFeedback)
    const now = Date.now()
    const exam: ExamRecord = {
      id: createUid('exam'),
      subject,
      title: title.trim() || `${SUBJECTS[subject].name} 模擬考`,
      examDate,
      status: 'in_progress',
      templateId: selectedTemplateId,
      timerEnabled,
      timerDurationSec: durationMin * 60,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode,
      mathEquivalentMode,
      questions,
      createdAt: now,
      updatedAt: now,
    }
    await onCreated(exam)
  }

  const templates = getTemplatesForSubject(subject)
  const subjectMeta = SUBJECTS[subject]
  const scoredCount = getGradableQuestions(questions).length
  const totalPoints = questions
    .filter((q) => q.includeInScore && q.type !== 'handwritten_skip')
    .reduce((acc, q) => acc + q.points, 0)
  const isMathSubject = subject === 'mathA' || subject === 'mathB'

  return (
    <div className="mx-auto w-full max-w-xl px-4 pb-32 pt-3 safe-pt space-y-5">
      {/* Top Bar */}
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
          <h1 className="text-xl font-extrabold tracking-tight text-black dark:text-white">
            建立新模考
          </h1>
          <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">
            選好科目與範本即可一鍵開考，免繁複打字
          </p>
        </div>
      </header>

      {/* Step 1: Subject Selection */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
          1. 選擇科目
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {SUBJECT_LIST.map((s) => {
            const active = s.id === subject
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => handleSelectSubject(s.id)}
                className={`tap-target rounded-[20px] p-3.5 text-left border-2 transition-all ${
                  active
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/10 dark:bg-[#0A84FF]/16'
                    : 'border-black/6 dark:border-white/8 bg-white dark:bg-[#1C1C1E] hover:opacity-95'
                }`}
              >
                <div className="flex items-center justify-between gap-1">
                  <span className="text-base font-extrabold text-black dark:text-white">
                    {s.name}
                  </span>
                  {active && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#007AFF] dark:bg-[#0A84FF] text-white">
                      <Check className="h-3.5 w-3.5 stroke-[3]" />
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs text-neutral-500 dark:text-[#8E8E93] line-clamp-2">
                  {s.subtitle}
                </p>
              </button>
            )
          })}
        </div>
        <div className="rounded-2xl bg-neutral-200/60 dark:bg-[#1C1C1E] border border-black/5 dark:border-white/8 px-4 py-2.5 text-xs text-neutral-600 dark:text-[#AEAEB2] leading-relaxed">
          📝 {subjectMeta.paperNote}
        </div>
      </section>

      {/* Step 2: Fast Template Selection */}
      <section className="space-y-2.5">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
          2. 選擇題型範本（快速建立）
        </h2>
        <div className="space-y-2.5">
          {templates.map((tmpl) => {
            const active = selectedTemplateId === tmpl.id
            return (
              <button
                key={tmpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tmpl.id)}
                className={`tap-target w-full rounded-[20px] p-4 text-left border-2 transition-all ${
                  active
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-white dark:bg-[#1C1C1E]'
                    : 'border-black/6 dark:border-white/8 bg-white/80 dark:bg-[#1C1C1E]/70'
                }`}
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="text-base font-bold text-black dark:text-white">{tmpl.name}</div>
                  {active && (
                    <span className="shrink-0 rounded-full bg-[#007AFF] dark:bg-[#0A84FF] px-2.5 py-0.5 text-xs font-bold text-white">
                      已選用
                    </span>
                  )}
                </div>
                <p className="mt-1 text-xs leading-relaxed text-neutral-500 dark:text-[#8E8E93]">
                  {tmpl.description}
                </p>
              </button>
            )
          })}
        </div>
      </section>

      {/* Step 3: Exam Info */}
      <section className="card-apple p-4 space-y-4">
        <h2 className="text-sm font-bold text-black dark:text-white">3. 考試資訊與計時</h2>

        <div className="space-y-2">
          <label
            htmlFor="exam-title-input"
            className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]"
          >
            考試名稱（可點擊下方標籤快速帶入）
          </label>
          <div className="flex flex-wrap gap-1.5">
            {TITLE_PRESETS.map((preset) => (
              <button
                key={preset}
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setTitle(`${preset}（${subjectMeta.shortName}）`)
                }}
                className="rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1.5 text-xs font-semibold text-neutral-700 dark:text-neutral-200 hover:opacity-85 min-h-[36px]"
              >
                {preset}
              </button>
            ))}
          </div>
          <input
            id="exam-title-input"
            type="text"
            value={title}
            onChange={(e) => setTitle(e.target.value)}
            placeholder="例如：115 全國模考 數學 A"
            className="w-full rounded-2xl border border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-base font-semibold text-black dark:text-white focus:border-[#007AFF] dark:focus:border-[#0A84FF] focus:outline-none"
          />
        </div>

        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          <div className="space-y-1.5">
            <label
              htmlFor="exam-date-input"
              className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]"
            >
              考試日期
            </label>
            <input
              id="exam-date-input"
              type="date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="w-full rounded-2xl border border-black/10 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-3 text-base font-semibold text-black dark:text-white"
            />
          </div>

          <div className="space-y-1.5">
            <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] block">
              啟用計時器
            </span>
            <button
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setTimerEnabled((v) => !v)
              }}
              className={`tap-target w-full rounded-2xl border-2 px-4 py-2.5 text-sm font-bold flex items-center justify-between ${
                timerEnabled
                  ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/10 dark:bg-[#0A84FF]/18 text-[#007AFF] dark:text-[#64D2FF]'
                  : 'border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#8E8E93]'
              }`}
            >
              <span className="flex items-center gap-2">
                <Clock className="h-4 w-4" />
                {timerEnabled ? `計時 ${durationMin} 分鐘` : '不計時（自由作答）'}
              </span>
              <span>{timerEnabled ? '開啟' : '關閉'}</span>
            </button>
          </div>
        </div>

        {timerEnabled && (
          <div className="flex flex-wrap gap-2">
            {DURATION_OPTIONS.map((min) => (
              <button
                key={min}
                type="button"
                onClick={() => {
                  triggerHaptic(settings.hapticFeedback)
                  setDurationMin(min)
                }}
                className={`tap-target rounded-xl px-3.5 py-2 text-sm font-bold border ${
                  durationMin === min
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                    : 'border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {min} 分
              </button>
            ))}
          </div>
        )}

        {/* Scoring options */}
        <div className="pt-3 border-t border-black/6 dark:border-white/10 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <div>
              <div className="text-sm font-bold text-black dark:text-white">多選題計分方式</div>
              <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                預設全對才給分，可切換大考中心扣分制
              </div>
            </div>
            <button
              type="button"
              onClick={() =>
                setMultiChoiceScoringMode((m) =>
                  m === 'all_or_nothing' ? 'ceec_partial' : 'all_or_nothing',
                )
              }
              className="tap-target rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-black dark:text-white"
            >
              {multiChoiceScoringMode === 'all_or_nothing' ? '全對給分' : '學測比例計分'}
            </button>
          </div>

          {isMathSubject && (
            <div className="flex items-center justify-between gap-2">
              <div>
                <div className="text-sm font-bold text-black dark:text-white">數學等值答案比對</div>
                <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                  例如 2/4 與 1/2、0.5 視為相同
                </div>
              </div>
              <button
                type="button"
                onClick={() => setMathEquivalentMode((v) => !v)}
                className={`tap-target rounded-xl px-3.5 py-2 text-xs font-bold ${
                  mathEquivalentMode
                    ? 'bg-[#34C759]/15 dark:bg-[#30D158]/20 text-[#248A3D] dark:text-[#30D158] border border-[#30D158]/30'
                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#8E8E93]'
                }`}
              >
                {mathEquivalentMode ? '已開啟' : '嚴格比對'}
              </button>
            </div>
          )}
        </div>
      </section>

      {/* Step 4: Collapsible Custom Question Configurator */}
      <section className="card-apple overflow-hidden">
        <button
          type="button"
          onClick={() => setShowEditor((v) => !v)}
          className="tap-target w-full p-4 flex items-center justify-between text-left"
        >
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-white">
              <SlidersHorizontal className="h-5 w-5" />
            </div>
            <div>
              <div className="text-base font-bold text-black dark:text-white">
                自訂題目、選項數與配分（選填）
              </div>
              <div className="text-xs text-neutral-500 dark:text-[#8E8E93]">
                目前共 {questions.length} 題（計分 {scoredCount} 題，總分 {totalPoints} 分）
              </div>
            </div>
          </div>
          {showEditor ? (
            <ChevronUp className="h-5 w-5 text-neutral-500 dark:text-[#8E8E93]" />
          ) : (
            <ChevronDown className="h-5 w-5 text-neutral-500 dark:text-[#8E8E93]" />
          )}
        </button>

        {showEditor && (
          <div className="border-t border-black/6 dark:border-white/10 p-4 space-y-4 bg-[#F2F2F7]/70 dark:bg-black/40">
            {/* Batch Add Controls */}
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-3.5 border border-black/6 dark:border-white/10 space-y-3">
              <div className="text-sm font-bold text-black dark:text-white">批次新增題目</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'single', label: '單選題' },
                    { id: 'multi', label: '多選題' },
                    ...(isMathSubject ? [{ id: 'math_fill', label: '數學選填' }] : []),
                    { id: 'handwritten_skip', label: '紙本手寫（略過）' },
                  ] as { id: QuestionType; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBatchType(t.id)}
                    className={`tap-target rounded-xl px-3 py-2 text-xs font-bold border ${
                      batchType === t.id
                        ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/12 dark:bg-[#0A84FF]/20 text-[#007AFF] dark:text-[#64D2FF]'
                        : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">題數</span>
                  <button
                    type="button"
                    onClick={() => setBatchCount((c) => Math.max(1, c - 1))}
                    className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <span className="w-7 text-center text-sm font-bold tabular-nums text-black dark:text-white">
                    {batchCount}
                  </span>
                  <button
                    type="button"
                    onClick={() => setBatchCount((c) => Math.min(50, c + 1))}
                    className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                {(batchType === 'single' || batchType === 'multi') && (
                  <div className="flex items-center gap-1">
                    <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">選項</span>
                    {OPTION_COUNT_CHOICES.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBatchOptionCount(n)}
                        className={`h-9 px-2.5 rounded-lg font-bold ${
                          batchOptionCount === n
                            ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                            : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                        }`}
                      >
                        {n}
                      </button>
                    ))}
                  </div>
                )}

                {batchType !== 'handwritten_skip' && (
                  <div className="flex items-center gap-1.5">
                    <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">配分</span>
                    <button
                      type="button"
                      onClick={() => setBatchPoints((p) => Math.max(1, p - 1))}
                      className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                    >
                      <Minus className="h-4 w-4" />
                    </button>
                    <span className="w-6 text-center text-sm font-bold tabular-nums text-black dark:text-white">
                      {batchPoints}
                    </span>
                    <button
                      type="button"
                      onClick={() => setBatchPoints((p) => Math.min(20, p + 1))}
                      className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                    >
                      <Plus className="h-4 w-4" />
                    </button>
                  </div>
                )}
              </div>

              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={handleBatchAdd}
                  className="tap-target flex-1 rounded-xl bg-black dark:bg-white py-2.5 text-sm font-bold text-white dark:text-black"
                >
                  ＋ 加入 {batchCount} 題
                </button>
                <button
                  type="button"
                  onClick={() => setQuestions([])}
                  className="tap-target rounded-xl bg-[#FF3B30]/12 dark:bg-[#FF453A]/20 px-3.5 py-2.5 text-xs font-bold text-[#FF3B30] dark:text-[#FF453A]"
                >
                  清空重配
                </button>
              </div>
            </div>

            {/* Per-Question List */}
            <div className="space-y-2 max-h-[380px] overflow-y-auto pr-1">
              {questions.map((q) => (
                <div
                  key={q.id}
                  className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-3 border border-black/6 dark:border-white/10 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1 text-sm font-extrabold text-black dark:text-white tabular-nums">
                        第 {q.number} 題
                      </span>
                      <select
                        aria-label={`第 ${q.number} 題題型`}
                        value={q.type}
                        onChange={(e) =>
                          updateQuestionAt(q.id, { type: e.target.value as QuestionType })
                        }
                        className="rounded-xl border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2.5 py-1.5 text-xs font-bold text-black dark:text-white"
                      >
                        <option value="single">單選題</option>
                        <option value="multi">多選題</option>
                        <option value="math_fill">數學選填</option>
                        <option value="handwritten_skip">紙本手寫（不計分）</option>
                      </select>
                    </div>
                    <button
                      type="button"
                      aria-label={`刪除第 ${q.number} 題`}
                      onClick={() => removeQuestion(q.id)}
                      className="h-9 w-9 rounded-xl bg-[#FF3B30]/12 dark:bg-[#FF453A]/20 text-[#FF3B30] dark:text-[#FF453A] flex items-center justify-center"
                    >
                      <Trash2 className="h-4 w-4" />
                    </button>
                  </div>

                  {q.type !== 'handwritten_skip' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {(q.type === 'single' || q.type === 'multi') && (
                        <div className="flex items-center gap-1">
                          <span className="text-neutral-500 dark:text-[#8E8E93]">選項數:</span>
                          {OPTION_COUNT_CHOICES.map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => updateQuestionAt(q.id, { optionCount: cnt })}
                              className={`h-8 px-2 rounded-lg font-bold ${
                                q.optionCount === cnt
                                  ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                                  : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300'
                              }`}
                            >
                              {cnt}
                            </button>
                          ))}
                        </div>
                      )}

                      {q.type === 'math_fill' && (
                        <div className="flex items-center gap-1.5">
                          <span className="text-neutral-500 dark:text-[#8E8E93]">子欄位數:</span>
                          <button
                            type="button"
                            onClick={() => adjustSubFieldCount(q, -1)}
                            className="h-8 w-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-bold text-black dark:text-white"
                          >
                            −
                          </button>
                          <span className="font-bold text-black dark:text-white tabular-nums">
                            {q.subFields?.length ?? 1} 欄
                          </span>
                          <button
                            type="button"
                            onClick={() => adjustSubFieldCount(q, 1)}
                            className="h-8 w-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-bold text-black dark:text-white"
                          >
                            ＋
                          </button>
                        </div>
                      )}

                      <div className="flex items-center gap-1.5">
                        <span className="text-neutral-500 dark:text-[#8E8E93]">配分:</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestionAt(q.id, { points: Math.max(0, q.points - 1) })
                          }
                          className="h-8 w-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-bold text-black dark:text-white"
                        >
                          −
                        </button>
                        <span className="w-6 text-center font-bold tabular-nums text-black dark:text-white">
                          {q.points}
                        </span>
                        <button
                          type="button"
                          onClick={() => updateQuestionAt(q.id, { points: q.points + 1 })}
                          className="h-8 w-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-bold text-black dark:text-white"
                        >
                          ＋
                        </button>
                      </div>
                    </div>
                  )}
                </div>
              ))}
            </div>
          </div>
        )}
      </section>

      {/* Sticky Bottom Launch Bar */}
      <div className="ios-glass-bar fixed inset-x-0 bottom-0 z-30 px-4 pt-3 safe-bottom-nav">
        <div className="mx-auto max-w-xl flex items-center gap-3">
          <div className="hidden sm:block text-xs text-neutral-500 dark:text-[#8E8E93]">
            <div className="font-bold text-black dark:text-white">計分 {scoredCount} 題</div>
            <div>總配分 {totalPoints} 分</div>
          </div>
          <button
            type="button"
            id="create-exam-submit"
            disabled={scoredCount === 0 || submitting}
            onClick={handleCreate}
            className="tap-target ios-hero-blue flex-1 rounded-2xl px-6 py-4 text-lg font-bold text-white disabled:opacity-40 transition-all"
          >
            {submitting ? '建立中…' : `建立並開始作答（${scoredCount} 題）`}
          </button>
        </div>
      </div>
    </div>
  )
}
