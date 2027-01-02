import {
  ArrowLeft,
  Check,
  ChevronDown,
  ChevronUp,
  Clock,
  Minus,
  Pencil,
  Plus,
  SlidersHorizontal,
  Trash2,
  X,
} from 'lucide-react'
import { useState } from 'react'
import {
  buildMathSubFields,
  createQuestion,
  createUid,
  getDefaultManualScores,
  getTemplatesForSubject,
  SUBJECT_LIST,
  SUBJECTS,
} from '../data/subjects'
import { DEFAULT_TITLE_PRESETS, updateSettings } from '../db/database'
import type {
  AppSettings,
  ExamRecord,
  MultiChoiceScoringMode,
  QuestionConfig,
  QuestionType,
  SubjectId,
} from '../types/exam'
import {
  getGradableQuestions,
  parseWorkbookTitle,
  resolveExamTitleAndWorkbook,
} from '../utils/gradingEngine'
import { getTodayDateString, triggerHaptic } from '../utils/haptics'
import type { DailyRecommendationResult } from '../utils/studyRecommendation'

interface CreateExamPageProps {
  settings: AppSettings
  initialSubject?: SubjectId
  recommendation?: DailyRecommendationResult
  onBack: () => void
  onCreated: (exam: ExamRecord) => Promise<void>
}

const DURATION_OPTIONS = [50, 80, 90, 100, 110]
const OPTION_COUNT_CHOICES = [4, 5, 6, 10, 12]
const QUICK_ROUNDS = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12, 13, 14] as const

function composeExamTitle(
  bookName: string | null,
  roundNumber: number | null,
  subject: SubjectId,
): string {
  const base = bookName?.trim() || `115 學測 ${SUBJECTS[subject].name} 模擬考`
  return roundNumber !== null ? `${base} 第 ${roundNumber} 回` : base
}

function isAutoSubjectBaseBook(bookName: string, sub: SubjectId): boolean {
  const clean = bookName.trim()
  return (
    clean === '' ||
    clean === '未命名題本' ||
    clean === `115 學測 ${SUBJECTS[sub].name} 模擬考` ||
    clean === `${SUBJECTS[sub].name} 模擬考`
  )
}

export function CreateExamPage({
  settings,
  initialSubject,
  recommendation,
  onBack,
  onCreated,
}: CreateExamPageProps) {
  const startSubject: SubjectId = initialSubject ?? 'mathA'
  const initialTemplates = getTemplatesForSubject(startSubject)
  const [subject, setSubject] = useState<SubjectId>(startSubject)
  const [selectedTemplateId, setSelectedTemplateId] = useState<string>(initialTemplates[0].id)
  const [selectedBook, setSelectedBook] = useState<string | null>(null)
  const [roundNumber, setRoundNumber] = useState<number | null>(null)
  const [title, setTitle] = useState<string>(`115 學測 ${SUBJECTS[startSubject].name} 模擬考`)
  const [editingPresets, setEditingPresets] = useState<boolean>(false)
  const [newPresetText, setNewPresetText] = useState<string>('')
  const [examDate, setExamDate] = useState<string>(getTodayDateString())
  const [timerEnabled, setTimerEnabled] = useState<boolean>(true)
  const [durationMin, setDurationMin] = useState<number>(initialTemplates[0].durationMin)
  const [durationDraft, setDurationDraft] = useState<string>(String(initialTemplates[0].durationMin))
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
  const [batchType, setBatchType] = useState<QuestionType>(
    startSubject === 'mathA' || startSubject === 'mathB' ? 'math_fill' : 'single',
  )
  const [batchStartNumber, setBatchStartNumber] = useState<string>('')
  const [batchCount, setBatchCount] = useState<number>(1)
  const [batchOptionCount, setBatchOptionCount] = useState<number>(
    startSubject === 'english' ? 4 : 5,
  )
  const [batchPoints, setBatchPoints] = useState<number>(
    startSubject === 'mathA' || startSubject === 'mathB'
      ? 5
      : startSubject === 'english'
        ? 1
        : 2,
  )
  const [submitting, setSubmitting] = useState<boolean>(false)

  const defaultNextNumber = (() => {
    const numericNumbers = questions
      .map((q) => Number.parseInt(q.number, 10))
      .filter((n) => !Number.isNaN(n))
    const maxNumeric = numericNumbers.length > 0 ? Math.max(...numericNumbers) : 0
    return Math.max(questions.length + 1, maxNumeric + 1)
  })()

  const effectiveStartLabel = batchStartNumber.trim() || String(defaultNextNumber)

  const buildBatchNumberSequence = (startRaw: string, count: number): string[] => {
    const clean = startRaw.trim() || String(defaultNextNumber)
    if (count <= 1) return [clean]

    if (/^\d+$/.test(clean)) {
      const base = Number.parseInt(clean, 10)
      return Array.from({ length: count }, (_, i) => String(base + i))
    }

    const subMatch = clean.match(/^(.+-)(\d+)$/)
    if (subMatch) {
      const prefix = subMatch[1]
      const base = Number.parseInt(subMatch[2], 10)
      return Array.from({ length: count }, (_, i) => `${prefix}${base + i}`)
    }

    return Array.from({ length: count }, (_, i) => `${clean}-${i + 1}`)
  }

  const titlePresets =
    settings.customTitlePresets && settings.customTitlePresets.length > 0
      ? settings.customTitlePresets
      : DEFAULT_TITLE_PRESETS

  const handleSelectSubject = (nextSubject: SubjectId) => {
    triggerHaptic(settings.hapticFeedback)
    setSubject(nextSubject)
    const templates = getTemplatesForSubject(nextSubject)
    const first = templates[0]
    setSelectedTemplateId(first.id)
    setQuestions(first.buildQuestions())
    setBatchStartNumber('')
    setDurationMin(first.durationMin)
    setDurationDraft(String(first.durationMin))
    const currentBook =
      selectedBook ?? (title.trim() ? parseWorkbookTitle(title).bookName : '')
    if (selectedBook !== null) {
      setTitle(composeExamTitle(selectedBook, roundNumber, nextSubject))
    } else if (isAutoSubjectBaseBook(currentBook, subject)) {
      setTitle(composeExamTitle(null, roundNumber, nextSubject))
    }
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

  const handleSelectBookPreset = (preset: string) => {
    triggerHaptic(settings.hapticFeedback)
    if (selectedBook === preset) {
      setSelectedBook(null)
      setTitle(composeExamTitle(null, roundNumber, subject))
    } else {
      setSelectedBook(preset)
      setTitle(composeExamTitle(preset, roundNumber, subject))
    }
  }

  const handleSelectRound = (nextRound: number | null) => {
    triggerHaptic(settings.hapticFeedback)
    const clamped =
      nextRound === null
        ? null
        : Math.max(1, Math.min(99, Math.floor(nextRound)))
    setRoundNumber(clamped)
    const baseBook =
      selectedBook ?? (title.trim() ? parseWorkbookTitle(title).bookName : null)
    setTitle(composeExamTitle(baseBook, clamped, subject))
  }

  const handleAddPreset = async () => {
    const clean = newPresetText.trim()
    if (!clean) return
    triggerHaptic(settings.hapticFeedback)
    const parsed = parseWorkbookTitle(clean)
    const bookToSave = parsed.bookName
    const nextList = [bookToSave, ...titlePresets.filter((p) => p !== bookToSave)]
    await updateSettings({ customTitlePresets: nextList })
    const effectiveRound = parsed.roundNumber ?? roundNumber
    setNewPresetText('')
    setSelectedBook(bookToSave)
    setRoundNumber(effectiveRound)
    setTitle(composeExamTitle(bookToSave, effectiveRound, subject))
  }

  const handleRemovePreset = async (preset: string) => {
    triggerHaptic(settings.hapticFeedback)
    const nextList = titlePresets.filter((p) => p !== preset)
    await updateSettings({
      customTitlePresets: nextList.length > 0 ? nextList : DEFAULT_TITLE_PRESETS,
    })
    if (selectedBook === preset) {
      setSelectedBook(null)
    }
  }

  const handleSelectTemplate = (templateId: string) => {
    triggerHaptic(settings.hapticFeedback)
    const tmpl = getTemplatesForSubject(subject).find((t) => t.id === templateId)
    if (!tmpl) return
    setSelectedTemplateId(tmpl.id)
    setQuestions(tmpl.buildQuestions())
    setBatchStartNumber('')
    setDurationMin(tmpl.durationMin)
    setDurationDraft(String(tmpl.durationMin))
  }

  const handleBatchAdd = () => {
    triggerHaptic(settings.hapticFeedback)
    const numbers = buildBatchNumberSequence(effectiveStartLabel, batchCount)
    const added: QuestionConfig[] = numbers.map((numStr) =>
      createQuestion({
        number: numStr,
        type: batchType,
        optionCount: batchOptionCount,
        points: batchType === 'handwritten_skip' ? 0 : batchPoints,
        section:
          batchType === 'single'
            ? 'Custom Single'
            : batchType === 'multi'
              ? 'Custom Multi'
              : batchType === 'math_fill'
                ? 'Custom Fill-in'
                : 'Written (Skipped)',
      }),
    )
    const hadCustomStart = batchStartNumber.trim().length > 0
    setQuestions((prev) => {
      const merged = [...prev, ...added]
      if (hadCustomStart) {
        merged.sort((a, b) => a.number.localeCompare(b.number, undefined, { numeric: true }))
      }
      return merged
    })
    setBatchStartNumber('')
  }

  const updateQuestionAt = (id: string, patch: Partial<QuestionConfig>) => {
    const defaultPts =
      subject === 'mathA' || subject === 'mathB' ? 5 : subject === 'english' ? 1 : 2
    setQuestions((prev) =>
      prev.map((q) => {
        if (q.id !== id) return q
        const nextType = patch.type ?? q.type
        const leavingHandwritten = q.type === 'handwritten_skip' && nextType !== 'handwritten_skip'
        const next: QuestionConfig = {
          ...q,
          ...patch,
          isMulti: nextType === 'multi',
          isNumericFill: nextType === 'math_fill',
          points:
            patch.points !== undefined
              ? patch.points
              : nextType === 'handwritten_skip'
                ? 0
                : leavingHandwritten && q.points <= 0
                  ? defaultPts
                  : q.points,
          includeInScore:
            patch.includeInScore !== undefined
              ? patch.includeInScore
              : nextType === 'handwritten_skip'
                ? false
                : leavingHandwritten
                  ? true
                  : q.includeInScore,
        }
        if (
          nextType === 'math_fill' &&
          patch.number !== undefined &&
          patch.number.trim().length > 0 &&
          patch.subFields === undefined
        ) {
          next.subFields = buildMathSubFields(patch.number.trim(), next.subFields?.length ?? 1)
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
    const current = q.subFields ?? buildMathSubFields(q.number, 1)
    const target = Math.max(1, Math.min(6, current.length + delta))
    updateQuestionAt(q.id, {
      subFields: buildMathSubFields(q.number, target),
      isSubQuestion: target > 1,
    })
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
    const resolved = resolveExamTitleAndWorkbook({
      rawTitle: title,
      selectedBook,
      roundNumber,
      fallbackBookName: `115 學測 ${SUBJECTS[subject].name} 模擬考`,
    })
    const sanitizedQuestions = questions.map((q, i) => {
      const cleanNumber = q.number.trim() || String(i + 1)
      if (cleanNumber === q.number) return q
      return {
        ...q,
        number: cleanNumber,
        ...(q.type === 'math_fill'
          ? { subFields: buildMathSubFields(cleanNumber, q.subFields?.length ?? 1) }
          : {}),
      }
    })
    const exam: ExamRecord = {
      id: createUid('exam'),
      subject,
      title: resolved.finalTitle,
      bookName: resolved.bookName,
      roundNumber: resolved.roundNumber,
      examDate,
      status: 'in_progress',
      templateId: selectedTemplateId,
      timerEnabled,
      timerDurationSec: durationMin * 60,
      elapsedSec: 0,
      overtimeUnlocked: false,
      currentQuestionIndex: 0,
      multiChoiceScoringMode,
      mathEquivalentMode,
      questions: sanitizedQuestions,
      manualScores: getDefaultManualScores(subject, selectedTemplateId),
      createdAt: now,
      updatedAt: now,
    }
    await onCreated(exam)
  }

  const templates = getTemplatesForSubject(subject)
  const scoredCount = getGradableQuestions(questions).length
  const totalPoints = questions
    .filter((q) => q.includeInScore && q.type !== 'handwritten_skip')
    .reduce((acc, q) => acc + q.points, 0)
  const isMathSubject = subject === 'mathA' || subject === 'mathB'

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      <div className="app-scroll-pane">
        <div className="mx-auto w-full max-w-xl px-4 pb-6 pt-3 safe-pt space-y-5">
      {/* Top Bar */}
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
          New Exam
        </h1>
      </header>

      {/* Step 1: Subject Selection */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
          Subject
        </h2>
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
          {SUBJECT_LIST.map((s) => {
            const active = s.id === subject
            const stat = recommendation?.allSubjectStats[s.id]
            const isPrimaryRec =
              Boolean(recommendation) &&
              s.id === recommendation?.primary.subject &&
              !recommendation?.allTargetsTouchedToday
            return (
              <button
                key={s.id}
                type="button"
                onClick={() => handleSelectSubject(s.id)}
                className={`tap-target rounded-[20px] p-3.5 text-left transition-all ${
                  active
                    ? 'bg-[#1D1D24] ring-1 ring-white/75 text-[#F4F4F6]'
                    : 'bg-[#131316] text-[#D4D4D8] hover:bg-[#19191E]'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <span className="inline-flex items-center gap-2 min-w-0">
                    <span
                      className="h-2.5 w-2.5 shrink-0 rounded-full"
                      style={{ backgroundColor: s.accentColor }}
                    />
                    <span className="text-[15px] font-extrabold truncate">{s.name}</span>
                  </span>
                  {active && (
                    <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-[#F4F4F6] text-[#09090B]">
                      <Check className="h-3.5 w-3.5 shrink-0 stroke-[3]" />
                    </span>
                  )}
                </div>
                {stat && (
                  <div className="mt-1 pl-[18px] text-[11px] font-semibold truncate">
                    {isPrimaryRec ? (
                      <span className="text-[#FBBF24]">
                        Pick ·{' '}
                        {stat.daysSinceLastTouch === null
                          ? 'New'
                          : `${stat.daysSinceLastTouch}d`}
                      </span>
                    ) : stat.freshnessLevel === 'today' ? (
                      <span className="text-[#4ADE80]">Today ✓</span>
                    ) : stat.daysSinceLastTouch === null ? (
                      <span className="text-[#8E9297]">New</span>
                    ) : stat.freshnessLevel === 'overdue' ? (
                      <span className="text-[#FBBF24]">{stat.daysSinceLastTouch}d</span>
                    ) : (
                      <span className="text-[#8E9297]">
                        {stat.daysSinceLastTouch === 1
                          ? '1d ago'
                          : `${stat.daysSinceLastTouch}d ago`}
                      </span>
                    )}
                  </div>
                )}
              </button>
            )
          })}
        </div>
      </section>

      {/* Step 2: Fast Template Selection */}
      <section className="space-y-2">
        <h2 className="text-xs font-bold uppercase tracking-wider text-neutral-500 dark:text-[#8E8E93] px-1">
          Template
        </h2>
        <div className="space-y-2">
          {templates.map((tmpl) => {
            const active = selectedTemplateId === tmpl.id
            return (
              <button
                key={tmpl.id}
                type="button"
                onClick={() => handleSelectTemplate(tmpl.id)}
                className={`tap-target w-full rounded-[18px] p-3.5 text-left transition-all ${
                  active
                    ? 'bg-[#1D1D24] ring-1 ring-white/75'
                    : 'bg-[#131316] hover:bg-[#19191E]'
                }`}
              >
                <div className="text-base font-bold text-[#F4F4F6]">{tmpl.name}</div>
                <p className="mt-0.5 text-xs text-[#8E9297]">
                  {tmpl.description}
                </p>
              </button>
            )
          })}
        </div>
      </section>

      {/* Step 3: Exam Info */}
      <section className="card-apple p-4 space-y-3.5">
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E9297]">
              Workbook
            </span>
            <button
              type="button"
              onClick={async () => {
                triggerHaptic(settings.hapticFeedback)
                if (editingPresets && newPresetText.trim()) {
                  await handleAddPreset()
                }
                setEditingPresets((v) => !v)
              }}
              className={`inline-flex items-center gap-1 rounded-full px-3 py-1 text-xs font-bold ${
                editingPresets
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'bg-[#18181D] text-[#A1A1AA]'
              }`}
            >
              <Pencil className="h-3 w-3 shrink-0" />
              <span>{editingPresets ? 'Done' : 'Edit'}</span>
            </button>
          </div>

          <div className="flex flex-wrap gap-1.5">
            {titlePresets.map((preset) => {
              const active = selectedBook === preset
              return (
                <div
                  key={preset}
                  className={`inline-flex items-center rounded-full transition-colors ${
                    active && !editingPresets
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#18181D] text-[#D4D4D8]'
                  }`}
                >
                  <button
                    type="button"
                    onClick={() =>
                      editingPresets ? void handleRemovePreset(preset) : handleSelectBookPreset(preset)
                    }
                    className="inline-flex items-center gap-1.5 px-3.5 py-2 text-xs font-bold min-h-[38px]"
                  >
                    <span>{preset}</span>
                    {editingPresets && (
                      <X className="h-3.5 w-3.5 shrink-0 text-[#EA4335]" />
                    )}
                  </button>
                </div>
              )
            })}
          </div>

          {editingPresets && (
            <div className="flex items-center gap-2 pt-1">
              <input
                type="text"
                aria-label="New workbook preset"
                value={newPresetText}
                onChange={(e) => setNewPresetText(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    e.preventDefault()
                    void handleAddPreset()
                  }
                }}
                placeholder="Workbook name"
                className="min-w-0 flex-1 rounded-xl bg-[#18181D] px-3.5 py-2.5 text-base font-semibold text-[#F4F4F6] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              <button
                type="button"
                disabled={!newPresetText.trim()}
                onClick={() => void handleAddPreset()}
                className="tap-target shrink-0 inline-flex items-center gap-1 rounded-xl bg-[#F4F4F6] px-4 py-2.5 text-xs font-bold text-[#09090B] disabled:opacity-40"
              >
                <Plus className="h-4 w-4 shrink-0" />
                <span>Add</span>
              </button>
            </div>
          )}
        </div>

        {/* 1-Tap Round Picker + Direct Numeric Input */}
        <div className="space-y-2 pt-3 border-t border-white/[0.06]">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-bold uppercase tracking-wider text-[#8E9297]">
              Round
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Decrease round"
                disabled={roundNumber === null}
                onClick={() =>
                  handleSelectRound(roundNumber !== null && roundNumber > 1 ? roundNumber - 1 : null)
                }
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#18181D] text-[#F4F4F6] disabled:opacity-35"
              >
                <Minus className="h-3.5 w-3.5 shrink-0" />
              </button>
              <input
                id="exam-round-input"
                type="text"
                inputMode="numeric"
                aria-label="Round number"
                placeholder="#"
                value={roundNumber !== null ? String(roundNumber) : ''}
                onChange={(e) => {
                  const normalized = e.target.value
                    .replace(/[\uff10-\uff19]/g, (ch) =>
                      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
                    )
                    .replace(/\D/g, '')
                  if (!normalized) {
                    handleSelectRound(null)
                    return
                  }
                  const num = Number.parseInt(normalized, 10)
                  if (!Number.isNaN(num)) {
                    handleSelectRound(Math.min(99, Math.max(1, num)))
                  }
                }}
                className="h-8 w-14 rounded-lg bg-[#18181D] text-center text-base font-extrabold tabular-nums text-[#F4F4F6] placeholder:text-[#71717A] focus:outline-none focus:ring-1 focus:ring-white/30"
              />
              <button
                type="button"
                aria-label="Increase round"
                onClick={() =>
                  handleSelectRound(roundNumber === null ? 1 : Math.min(99, roundNumber + 1))
                }
                className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#18181D] text-[#F4F4F6]"
              >
                <Plus className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </div>

          <div className="no-scrollbar flex gap-1.5 overflow-x-auto pb-0.5">
            <button
              type="button"
              onClick={() => handleSelectRound(null)}
              className={`shrink-0 min-w-[44px] min-h-[40px] rounded-xl px-2.5 text-xs font-bold transition-colors ${
                roundNumber === null
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'bg-[#18181D] text-[#A1A1AA]'
              }`}
            >
              None
            </button>
            {roundNumber !== null && roundNumber > 14 && (
              <button
                type="button"
                onClick={() => handleSelectRound(roundNumber)}
                className="shrink-0 min-w-[44px] min-h-[40px] rounded-xl px-2.5 text-sm font-extrabold tabular-nums transition-colors bg-[#F4F4F6] text-[#09090B]"
              >
                {roundNumber}
              </button>
            )}
            {QUICK_ROUNDS.map((num) => (
              <button
                key={num}
                type="button"
                onClick={() => handleSelectRound(num)}
                className={`shrink-0 min-w-[44px] min-h-[40px] rounded-xl px-2 text-sm font-extrabold tabular-nums transition-colors ${
                  roundNumber === num
                    ? 'bg-[#F4F4F6] text-[#09090B]'
                    : 'bg-[#18181D] text-[#D4D4D8]'
                }`}
              >
                {num}
              </button>
            ))}
          </div>
        </div>

        <input
          id="exam-title-input"
          type="text"
          aria-label="Exam title"
          value={title}
          onChange={(e) => {
            const nextTitle = e.target.value
            const prevTrimmed = title.trim()
            const nextTrimmed = nextTitle.trim()
            setTitle(nextTitle)
            if (!nextTrimmed) {
              setSelectedBook(null)
              return
            }
            const prevParsed = prevTrimmed ? parseWorkbookTitle(prevTrimmed) : null
            const nextParsed = parseWorkbookTitle(nextTrimmed)
            setSelectedBook(titlePresets.includes(nextParsed.bookName) ? nextParsed.bookName : null)
            if (nextParsed.roundNumber !== undefined) {
              setRoundNumber(nextParsed.roundNumber)
            } else if (
              prevParsed &&
              prevParsed.roundNumber !== undefined &&
              nextParsed.bookName === prevParsed.bookName
            ) {
              setRoundNumber(null)
            }
          }}
          placeholder="Exam title"
          className="w-full rounded-2xl bg-[#18181D] px-4 py-3 text-base font-semibold text-[#F4F4F6] focus:outline-none focus:ring-1 focus:ring-white/30"
        />

        {(() => {
          const preview = resolveExamTitleAndWorkbook({
            rawTitle: title,
            selectedBook,
            roundNumber,
            fallbackBookName: `115 學測 ${SUBJECTS[subject].name} 模擬考`,
          })
          return (
            <div
              data-testid="resolved-workbook-preview"
              className="flex items-center justify-between gap-2 px-1 text-xs font-semibold"
            >
              <span className="min-w-0 truncate text-[#8E9297]">
                Book: <span className="text-[#D4D4D8]">{preview.bookName}</span>
              </span>
              <span
                className={`shrink-0 rounded-full px-2 py-0.5 tabular-nums ${
                  preview.roundNumber !== undefined
                    ? 'bg-[#3B96F3]/[0.16] text-[#60A5FA]'
                    : 'bg-[#18181D] text-[#71717A]'
                }`}
              >
                {preview.roundNumber !== undefined ? `Round #${preview.roundNumber}` : 'No round'}
              </span>
            </div>
          )
        })()}

        <div className="space-y-2.5">
          <div className="flex items-center justify-between gap-3 rounded-2xl bg-[#18181D] px-4 py-2.5 overflow-hidden">
            <label
              htmlFor="exam-date-input"
              className="shrink-0 text-sm font-bold text-[#A1A1AA]"
            >
              Date
            </label>
            <input
              id="exam-date-input"
              type="date"
              aria-label="Exam date"
              value={examDate}
              onChange={(e) => setExamDate(e.target.value)}
              className="min-w-0 max-w-full appearance-none bg-transparent text-right text-base font-bold text-[#F4F4F6] focus:outline-none"
            />
          </div>

          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setTimerEnabled((v) => !v)
            }}
            className={`tap-target w-full rounded-2xl px-4 py-3 text-sm font-bold flex items-center justify-between gap-2 transition-colors ${
              timerEnabled
                ? 'bg-[#22222B] text-[#F4F4F6]'
                : 'bg-[#18181D] text-[#8E9297]'
            }`}
          >
            <span className="flex items-center gap-2 min-w-0">
              <Clock className="h-4 w-4 shrink-0" />
              <span className="truncate">{timerEnabled ? `Timer ${durationMin} min` : 'Untimed'}</span>
            </span>
          </button>
        </div>

        {timerEnabled && (
          <div className="space-y-2.5">
            <div className="flex flex-wrap gap-1.5">
              {DURATION_OPTIONS.map((min) => (
                <button
                  key={min}
                  type="button"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    setDurationMin(min)
                    setDurationDraft(String(min))
                  }}
                  className={`tap-target flex-1 rounded-xl px-2 py-2 text-xs font-bold ${
                    durationMin === min
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-[#18181D] text-[#D4D4D8]'
                  }`}
                >
                  {min}m
                </button>
              ))}
            </div>

            <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#18181D] px-4 py-2">
              <label
                htmlFor="exam-duration-input"
                className="text-xs font-bold text-[#A1A1AA] shrink-0"
              >
                Custom (min)
              </label>
              <div className="flex items-center gap-1.5 shrink-0">
                <button
                  type="button"
                  aria-label="Decrease timer minutes"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    const next = Math.max(1, durationMin - 5)
                    setDurationMin(next)
                    setDurationDraft(String(next))
                  }}
                  className="tap-target h-9 w-9 rounded-xl bg-[#22222B] flex items-center justify-center text-[#F4F4F6]"
                >
                  <Minus className="h-4 w-4 shrink-0" />
                </button>
                <input
                  id="exam-duration-input"
                  type="text"
                  inputMode="numeric"
                  aria-label="Custom timer minutes"
                  value={durationDraft}
                  onChange={(e) => {
                    const normalized = e.target.value.replace(/[０-９]/g, (ch) =>
                      String.fromCharCode(ch.charCodeAt(0) - 0xfee0),
                    )
                    const digitsOnly = normalized.replace(/[^0-9]/g, '')
                    setDurationDraft(digitsOnly)
                    if (digitsOnly !== '') {
                      const parsed = Number.parseInt(digitsOnly, 10)
                      if (Number.isFinite(parsed) && parsed > 0) {
                        const clamped = Math.max(1, Math.min(300, parsed))
                        setDurationMin(clamped)
                      }
                    }
                  }}
                  onBlur={() => setDurationDraft(String(durationMin))}
                  className="h-9 w-16 rounded-xl bg-[#121216] px-2 text-center text-base font-extrabold tabular-nums text-[#F4F4F6] outline-none ring-1 ring-white/10 focus:ring-white/30"
                />
                <button
                  type="button"
                  aria-label="Increase timer minutes"
                  onClick={() => {
                    triggerHaptic(settings.hapticFeedback)
                    const next = Math.min(300, durationMin + 5)
                    setDurationMin(next)
                    setDurationDraft(String(next))
                  }}
                  className="tap-target h-9 w-9 rounded-xl bg-[#22222B] flex items-center justify-center text-[#F4F4F6]"
                >
                  <Plus className="h-4 w-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Scoring options */}
        <div className="pt-2.5 border-t border-white/[0.06] space-y-2.5">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-[#F4F4F6]">Multi-Choice Scoring</span>
            <button
              type="button"
              onClick={() =>
                setMultiChoiceScoringMode((m) =>
                  m === 'all_or_nothing' ? 'ceec_partial' : 'all_or_nothing',
                )
              }
              className="tap-target rounded-xl bg-[#18181D] px-3.5 py-2 text-xs font-bold text-[#F4F4F6]"
            >
              {multiChoiceScoringMode === 'all_or_nothing' ? 'All or Nothing' : 'CEEC Partial'}
            </button>
          </div>

          {isMathSubject && (
            <div className="flex items-center justify-between gap-2">
              <span className="text-sm font-bold text-[#F4F4F6]">Math Equivalence</span>
              <button
                type="button"
                onClick={() => setMathEquivalentMode((v) => !v)}
                className={`tap-target rounded-xl px-3.5 py-2 text-xs font-bold ${
                  mathEquivalentMode
                    ? 'bg-[#3B96F3]/[0.16] text-[#60A5FA]'
                    : 'bg-[#18181D] text-[#8E9297]'
                }`}
              >
                {mathEquivalentMode ? 'On' : 'Strict'}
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
            <div className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#18181D] text-[#F4F4F6]">
              <SlidersHorizontal className="h-5 w-5 shrink-0" />
            </div>
            <div>
              <div className="text-base font-bold text-[#F4F4F6]">Customize Questions</div>
              <div className="text-xs text-[#8E9297] tabular-nums">
                {scoredCount} Qs · {totalPoints} pts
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
            <div className="rounded-2xl bg-white dark:bg-[#1C1C1E] p-3.5 border border-black/6 dark:border-white/10 space-y-3">
              <div className="text-sm font-bold text-black dark:text-white">Batch Add Questions</div>
              <div className="grid grid-cols-2 gap-2">
                {(
                  [
                    { id: 'single', label: 'Single' },
                    { id: 'multi', label: 'Multi' },
                    ...(isMathSubject ? [{ id: 'math_fill', label: 'Math Fill-in' }] : []),
                    { id: 'handwritten_skip', label: 'Written (Skip)' },
                  ] as { id: QuestionType; label: string }[]
                ).map((t) => (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => setBatchType(t.id)}
                    className={`tap-target rounded-xl px-3 py-2 text-xs font-bold border ${
                      batchType === t.id
                        ? 'border-white bg-white/14 text-white'
                        : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                    }`}
                  >
                    {t.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-3 text-xs">
                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">
                    {batchCount > 1 ? 'Start #' : 'Q#'}
                  </span>
                  <button
                    type="button"
                    aria-label="Decrease start number"
                    onClick={() => {
                      const cur = Number.parseInt(effectiveStartLabel, 10)
                      const next = Number.isNaN(cur) ? Math.max(1, defaultNextNumber - 1) : Math.max(1, cur - 1)
                      setBatchStartNumber(String(next))
                    }}
                    className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                  >
                    <Minus className="h-4 w-4" />
                  </button>
                  <input
                    type="text"
                    aria-label="Custom start number"
                    value={batchStartNumber}
                    onChange={(e) => setBatchStartNumber(e.target.value)}
                    placeholder={String(defaultNextNumber)}
                    className="h-9 w-16 rounded-lg border border-black/10 dark:border-white/12 bg-[#F2F2F7] dark:bg-[#2C2C2E] px-1.5 text-center text-sm font-extrabold tabular-nums text-black dark:text-white outline-none focus:border-white"
                  />
                  <button
                    type="button"
                    aria-label="Increase start number"
                    onClick={() => {
                      const cur = Number.parseInt(effectiveStartLabel, 10)
                      const next = Number.isNaN(cur) ? defaultNextNumber + 1 : cur + 1
                      setBatchStartNumber(String(next))
                    }}
                    className="h-9 w-9 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] flex items-center justify-center text-black dark:text-white"
                  >
                    <Plus className="h-4 w-4" />
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">Count</span>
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
                    <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">Options</span>
                    {OPTION_COUNT_CHOICES.map((n) => (
                      <button
                        key={n}
                        type="button"
                        onClick={() => setBatchOptionCount(n)}
                        className={`h-9 px-2.5 rounded-lg font-bold ${
                          batchOptionCount === n
                            ? 'bg-white text-black'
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
                    <span className="font-semibold text-neutral-600 dark:text-[#AEAEB2]">Pts</span>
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
                  {(() => {
                    const seq = buildBatchNumberSequence(effectiveStartLabel, batchCount)
                    return seq.length === 1
                      ? `+ Add Q${seq[0]}`
                      : `+ Add Q${seq[0]}–${seq[seq.length - 1]} (${seq.length})`
                  })()}
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setQuestions([])
                    setBatchStartNumber('')
                  }}
                  className="tap-target rounded-xl bg-[#EA4335]/[0.14] px-3.5 py-2.5 text-xs font-bold text-[#F87171]"
                >
                  Clear All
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
                    <div className="flex items-center gap-2 min-w-0 flex-1">
                      <label className="shrink-0 inline-flex items-center gap-1 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] px-2 py-1 text-xs font-extrabold text-neutral-600 dark:text-[#AEAEB2]">
                        <span>Q</span>
                        <input
                          type="text"
                          aria-label={`Question ${q.number}`}
                          value={q.number}
                          onChange={(e) =>
                            updateQuestionAt(q.id, { number: e.target.value })
                          }
                          className="w-11 bg-transparent text-center text-sm font-extrabold text-black dark:text-white tabular-nums outline-none"
                        />
                      </label>
                      <div className="relative min-w-0">
                        <select
                          aria-label={`Q${q.number} type`}
                          value={q.type}
                          onChange={(e) =>
                            updateQuestionAt(q.id, { type: e.target.value as QuestionType })
                          }
                          className="min-w-0 max-w-full rounded-xl border border-white/10 bg-[#2C2C2E] pl-2.5 pr-7 py-1.5 text-xs font-bold text-white"
                        >
                          <option value="single" className="bg-[#1C1C1E] text-white">Single</option>
                          <option value="multi" className="bg-[#1C1C1E] text-white">Multi</option>
                          <option value="math_fill" className="bg-[#1C1C1E] text-white">Fill-in</option>
                          <option value="handwritten_skip" className="bg-[#1C1C1E] text-white">Written (Skip)</option>
                        </select>
                        <ChevronDown className="pointer-events-none absolute right-2 top-1/2 h-3.5 w-3.5 -translate-y-1/2 text-zinc-400" />
                      </div>
                    </div>
                    <button
                      type="button"
                      aria-label={`Delete Q${q.number}`}
                      onClick={() => removeQuestion(q.id)}
                      className="h-9 w-9 shrink-0 rounded-xl bg-[#EA4335]/[0.14] text-[#F87171] flex items-center justify-center"
                    >
                      <Trash2 className="h-4 w-4 shrink-0" />
                    </button>
                  </div>

                  {q.type !== 'handwritten_skip' && (
                    <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                      {(q.type === 'single' || q.type === 'multi') && (
                        <div className="flex items-center gap-1">
                          <span className="text-neutral-500 dark:text-[#8E8E93]">Opts:</span>
                          {OPTION_COUNT_CHOICES.map((cnt) => (
                            <button
                              key={cnt}
                              type="button"
                              onClick={() => updateQuestionAt(q.id, { optionCount: cnt })}
                              className={`h-8 px-2 rounded-lg font-bold ${
                                q.optionCount === cnt
                                  ? 'bg-white text-black'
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
                          <span className="text-neutral-500 dark:text-[#8E8E93]">Blanks:</span>
                          {([1, 2] as const).map((cnt) => {
                            const currentLen = q.subFields?.length ?? 1
                            const active = currentLen === cnt
                            return (
                              <button
                                key={cnt}
                                type="button"
                                aria-pressed={active}
                                onClick={() =>
                                  updateQuestionAt(q.id, {
                                    subFields: buildMathSubFields(q.number, cnt),
                                  })
                                }
                                className={`h-8 min-w-[32px] px-2 rounded-lg font-extrabold transition-colors ${
                                  active
                                    ? 'bg-white text-black'
                                    : 'bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-600 dark:text-neutral-300'
                                }`}
                              >
                                {cnt}
                              </button>
                            )
                          })}
                          <button
                            type="button"
                            onClick={() => adjustSubFieldCount(q, -1)}
                            className="h-8 w-8 rounded-lg bg-[#F2F2F7] dark:bg-[#2C2C2E] font-bold text-black dark:text-white"
                          >
                            −
                          </button>
                          {(q.subFields?.length ?? 1) > 2 && (
                            <span className="font-bold text-black dark:text-white tabular-nums">
                              {q.subFields?.length}
                            </span>
                          )}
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
                        <span className="text-neutral-500 dark:text-[#8E8E93]">Pts:</span>
                        <button
                          type="button"
                          onClick={() =>
                            updateQuestionAt(q.id, {
                              points: Math.max(
                                0.5,
                                Math.round((q.points <= 1 ? q.points - 0.5 : q.points - 1) * 10) /
                                  10,
                              ),
                            })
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
        </div>
      </div>

      {/* Bottom Launch Bar */}
      <div className="ios-glass-bar shrink-0 w-full z-30 px-4 pt-2 safe-bottom-nav">
        <div className="mx-auto max-w-xl flex items-center gap-3">
          <div className="hidden sm:block text-xs text-neutral-500 dark:text-[#8E8E93]">
            <div className="font-bold text-black dark:text-white">{scoredCount} Qs</div>
            <div>{totalPoints} pts</div>
          </div>
          <button
            type="button"
            id="create-exam-submit"
            disabled={scoredCount === 0 || submitting}
            onClick={handleCreate}
            className="tap-target ios-hero-blue flex-1 rounded-2xl px-6 py-4 text-lg font-extrabold text-black disabled:opacity-40 transition-all"
          >
            {submitting ? 'Creating...' : `Start Exam (${scoredCount})`}
          </button>
        </div>
      </div>
    </div>
  )
}
