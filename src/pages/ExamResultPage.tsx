import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
  Clock,
  Edit3,
  Flag,
  HelpCircle,
  Home,
  MinusCircle,
  Pencil,
  PenLine,
  Plus,
  RotateCcw,
  SlidersHorizontal,
  Trash2,
  X,
  XCircle,
} from 'lucide-react'
import { useEffect, useState } from 'react'
import { createPortal } from 'react-dom'
import { AnswerChoicePad } from '../components/AnswerChoicePad'
import { ConfirmDialog } from '../components/ConfirmDialog'
import { EditExamTimeDialog } from '../components/EditExamTimeDialog'
import { MathKeypad } from '../components/MathKeypad'
import { RenameDialog } from '../components/RenameDialog'
import {
  ReviewAnswerSheet,
  ReviewAnswerSheetLegend,
  ReviewViewModeToggle,
} from '../components/ReviewAnswerSheet'
import {
  buildMathSubFields,
  createUid,
  getDefaultManualScores,
  getOptionStyleForSubject,
  SUBJECTS,
} from '../data/subjects'
import {
  canDeleteQuestionFromExam,
  deleteQuestionFromExam,
  gradeAndPersistExam,
  renameExam,
  saveExam,
  setManualGradeOverride,
  toggleQuestionFlag,
  updateExamManualScores,
  updateExamTimeSpent,
  updateQuestionConfigInExam,
  updateQuestionScoring,
  updateQuestionUserAnswer,
} from '../db/database'
import type {
  AppSettings,
  ExamRecord,
  ManualScoreItem,
  MultiChoiceScoringMode,
  QuestionConfig,
} from '../types/exam'
import { buildExamResultSheetTiles, formatAnswerDisplay } from '../utils/gradingEngine'
import { describeExamTimeSpent, triggerHaptic } from '../utils/haptics'

interface ExamResultPageProps {
  exam: ExamRecord
  settings: AppSettings
  onBack: () => void
  onBackHome: () => void
  canGoBackToPrevious?: boolean
  onEditAnswers: () => void
  onEditAnswerKey: () => void
  onGoWrongBank: () => void
}

type ResultFilter = 'all' | 'wrong' | 'flagged' | 'manual'

export function ExamResultPage({
  exam,
  settings,
  onBack,
  onBackHome,
  canGoBackToPrevious = false,
  onEditAnswers,
  onEditAnswerKey,
  onGoWrongBank,
}: ExamResultPageProps) {
  const [filter, setFilter] = useState<ResultFilter>('all')
  const [reviewViewMode, setReviewViewMode] = useState<'list' | 'sheet'>('list')
  const [sheetActiveQId, setSheetActiveQId] = useState<string | null>(null)
  const [renameOpen, setRenameOpen] = useState(false)
  const [editTimeOpen, setEditTimeOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<QuestionConfig | null>(null)
  const [editingAnswerQId, setEditingAnswerQId] = useState<string | null>(null)
  const [editingDeductionQId, setEditingDeductionQId] = useState<string | null>(null)
  const [addingManual, setAddingManual] = useState(false)
  const [newManualLabel, setNewManualLabel] = useState('')
  const [newManualMax, setNewManualMax] = useState(10)
  const [newManualMaxDraft, setNewManualMaxDraft] = useState('10')
  const [maxDrafts, setMaxDrafts] = useState<Record<string, string>>({})
  const [deductionDrafts, setDeductionDrafts] = useState<Record<string, string>>({})
  const [editingMaxItemIds, setEditingMaxItemIds] = useState<Record<string, boolean>>({})
  const summary = exam.summary
  const timeInfo = describeExamTimeSpent(exam)
  const subjectMeta = SUBJECTS[exam.subject]
  const isMath = exam.subject === 'mathA' || exam.subject === 'mathB'
  const flaggedCount = exam.questions.filter((q) => q.flagged).length
  const wrongTotalCount =
    (summary?.wrongCount ?? 0) + (summary?.unansweredCount ?? 0) + (summary?.partialCount ?? 0)
  const manualCount = summary?.needsManualCount ?? 0

  const manualItems: ManualScoreItem[] =
    exam.manualScores ?? getDefaultManualScores(exam.subject, exam.templateId)

  const persistManualItems = async (next: ManualScoreItem[]) => {
    await updateExamManualScores(exam.id, next)
  }

  const handleStepManualScore = async (itemId: string, delta: number) => {
    triggerHaptic(settings.hapticFeedback)
    const next = manualItems.map((item) => {
      if (item.id !== itemId) return item
      const base = item.earnedPoints ?? 0
      const updated = Math.max(0, Math.min(item.maxPoints, Math.round((base + delta) * 10) / 10))
      return { ...item, earnedPoints: updated }
    })
    await persistManualItems(next)
  }

  const handleInputManualScore = async (itemId: string, raw: string) => {
    const trimmed = raw.trim()
    const next = manualItems.map((item) => {
      if (item.id !== itemId) return item
      if (trimmed === '') return { ...item, earnedPoints: null }
      const parsed = Number(trimmed)
      if (!Number.isFinite(parsed)) return item
      const clamped = Math.max(0, Math.min(item.maxPoints, Math.round(parsed * 10) / 10))
      return { ...item, earnedPoints: clamped }
    })
    await persistManualItems(next)
  }

  const handleClearManualScore = async (itemId: string) => {
    triggerHaptic(settings.hapticFeedback)
    const next = manualItems.map((item) =>
      item.id === itemId ? { ...item, earnedPoints: null } : item,
    )
    await persistManualItems(next)
  }

  const handleAdjustManualMax = async (itemId: string, delta: number) => {
    triggerHaptic(settings.hapticFeedback)
    setMaxDrafts((prev) => {
      if (!(itemId in prev)) return prev
      const copy = { ...prev }
      delete copy[itemId]
      return copy
    })
    const next = manualItems.map((item) => {
      if (item.id !== itemId) return item
      const nextMax = Math.max(1, Math.min(128, Math.round((item.maxPoints + delta) * 10) / 10))
      const nextEarned =
        item.earnedPoints !== null ? Math.min(nextMax, item.earnedPoints) : null
      return { ...item, maxPoints: nextMax, earnedPoints: nextEarned }
    })
    await persistManualItems(next)
  }

  const handleInputManualMax = async (itemId: string, raw: string) => {
    setMaxDrafts((prev) => ({ ...prev, [itemId]: raw }))
    const trimmed = raw.trim()
    if (trimmed === '') return
    const parsed = Number(trimmed)
    if (!Number.isFinite(parsed) || parsed <= 0) return
    const clampedMax = Math.max(0.5, Math.min(128, Math.round(parsed * 10) / 10))
    const next = manualItems.map((item) => {
      if (item.id !== itemId) return item
      const nextEarned =
        item.earnedPoints !== null ? Math.min(clampedMax, item.earnedPoints) : null
      return { ...item, maxPoints: clampedMax, earnedPoints: nextEarned }
    })
    await persistManualItems(next)
  }

  const handleAddManualItem = async () => {
    const label = newManualLabel.trim() || 'Written Item'
    triggerHaptic(settings.hapticFeedback)
    const next: ManualScoreItem[] = [
      ...manualItems,
      {
        id: createUid('man'),
        label,
        maxPoints: Math.max(1, Math.min(128, Math.round(newManualMax * 10) / 10)),
        earnedPoints: null,
        includeInTotal: true,
      },
    ]
    await persistManualItems(next)
    setNewManualLabel('')
    setNewManualMax(10)
    setNewManualMaxDraft('10')
    setAddingManual(false)
  }

  const handleRemoveManualItem = async (itemId: string) => {
    triggerHaptic(settings.hapticFeedback)
    const next = manualItems.filter((item) => item.id !== itemId)
    await persistManualItems(next)
  }

  const chineseWritingItem =
    exam.subject === 'chinese'
      ? manualItems.find((i) => i.includeInTotal === false && i.earnedPoints !== null)
      : undefined
  const chineseCombinedMax = chineseWritingItem
    ? Math.round((50 + chineseWritingItem.maxPoints) * 10) / 10
    : 100
  const chineseCombinedScore =
    chineseWritingItem &&
    chineseWritingItem.earnedPoints !== null &&
    summary &&
    summary.maxPoints > 0
      ? Math.round(((summary.earnedPoints / summary.maxPoints) * 50 + chineseWritingItem.earnedPoints) * 10) /
        10
      : null

  const handleToggleScoringMode = async () => {
    triggerHaptic(settings.hapticFeedback)
    const nextMode: MultiChoiceScoringMode =
      exam.multiChoiceScoringMode === 'all_or_nothing' ? 'ceec_partial' : 'all_or_nothing'
    await saveExam({ ...exam, multiChoiceScoringMode: nextMode })
    await gradeAndPersistExam(exam.id)
  }

  const handleToggleMathEquivalent = async () => {
    triggerHaptic(settings.hapticFeedback)
    await saveExam({ ...exam, mathEquivalentMode: !exam.mathEquivalentMode })
    await gradeAndPersistExam(exam.id)
  }

  const handleManualOverride = async (questionId: string, verdict: 'correct' | 'wrong') => {
    triggerHaptic(settings.hapticFeedback)
    await setManualGradeOverride(exam.id, questionId, verdict)
  }

  const visibleQuestions = exam.questions.filter((q) => {
    const v = q.gradeResult?.verdict
    if (filter === 'wrong') {
      return v === 'wrong' || v === 'unanswered' || v === 'partial'
    }
    if (filter === 'flagged') {
      return q.flagged
    }
    if (filter === 'manual') {
      return v === 'needs_manual'
    }
    return true
  })

  const sheetTiles = buildExamResultSheetTiles(exam, filter)
  const sheetActiveIndex = sheetActiveQId
    ? exam.questions.findIndex((q) => q.id === sheetActiveQId)
    : -1
  const sheetActiveQuestion = sheetActiveIndex >= 0 ? exam.questions[sheetActiveIndex] : null

  useEffect(() => {
    if (!sheetActiveQId || deleteTarget || renameOpen || editTimeOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetActiveQId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheetActiveQId, deleteTarget, renameOpen, editTimeOpen])

  const openSheetQuestion = (questionId: string) => {
    triggerHaptic(settings.hapticFeedback)
    setEditingAnswerQId(null)
    setEditingDeductionQId(null)
    setSheetActiveQId(questionId)
  }

  const jumpToNextWrongInSheet = () => {
    if (exam.questions.length === 0 || sheetActiveIndex < 0) return
    for (let offset = 1; offset <= exam.questions.length; offset += 1) {
      const candidate = exam.questions[(sheetActiveIndex + offset) % exam.questions.length]
      const v = candidate.gradeResult?.verdict
      if (v === 'wrong' || v === 'partial' || v === 'unanswered') {
        openSheetQuestion(candidate.id)
        return
      }
    }
  }

  const renderQuestionCard = (q: QuestionConfig, inModal = false) => {
          const res = q.gradeResult
          const verdict = res?.verdict ?? 'unanswered'

          const badgeMap = {
            correct: {
              label: 'Correct',
              cls: 'bg-[#34C77B]/[0.14] text-[#4ADE80]',
              Icon: CheckCircle2,
            },
            partial: {
              label: `Partial (+${res?.earnedPoints ?? 0})`,
              cls: 'bg-[#F5B82E]/[0.15] text-[#FBBF24]',
              Icon: HelpCircle,
            },
            wrong: {
              label: 'Wrong',
              cls: 'bg-[#EA4335]/[0.16] text-[#F87171]',
              Icon: XCircle,
            },
            unanswered: {
              label: 'Blank',
              cls: 'bg-[#F5B82E]/[0.15] text-[#FBBF24]',
              Icon: MinusCircle,
            },
            needs_manual: {
              label: 'Review',
              cls: 'bg-[#3B96F3]/[0.16] text-[#60A5FA]',
              Icon: AlertCircle,
            },
            excluded: {
              label: q.type === 'handwritten_skip' ? 'Written (Excluded)' : 'No Key (Excluded)',
              cls: 'bg-[#1C1C21] text-[#8E9297]',
              Icon: MinusCircle,
            },
          }[verdict]

          const BadgeIcon = badgeMap.Icon

          return (
            <article
              key={q.id}
              className={`${inModal ? 'rounded-2xl bg-[#1C1C21]' : 'card-apple'} p-4 space-y-3`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="text-lg font-extrabold text-black dark:text-white tabular-nums shrink-0">
                    Q{q.number}
                  </span>
                  {q.flagged && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/[0.16] px-2 py-0.5 text-[11px] font-bold text-[#FBBF24]">
                      <Flag className="h-3 w-3 fill-current shrink-0" />
                      <span>Flagged</span>
                    </span>
                  )}
                  {q.section && (
                    <span className="truncate text-xs text-neutral-500 dark:text-[#8E8E93]">
                      {q.section}
                    </span>
                  )}
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {q.type !== 'handwritten_skip' && (
                    <button
                      type="button"
                      aria-label={q.flagged ? `Unflag Q${q.number}` : `Flag Q${q.number}`}
                      aria-pressed={q.flagged}
                      onClick={() => {
                        triggerHaptic(settings.hapticFeedback)
                        void toggleQuestionFlag(exam.id, q.id)
                      }}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl transition-colors ${
                        q.flagged
                          ? 'bg-[#F5B82E]/[0.18] text-[#FBBF24]'
                          : 'bg-[#1C1C21] text-[#8E9297] hover:text-white'
                      }`}
                    >
                      <Flag className={`h-3.5 w-3.5 shrink-0 ${q.flagged ? 'fill-current' : ''}`} />
                    </button>
                  )}
                  <span
                    className={`shrink-0 inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold ${badgeMap.cls}`}
                  >
                    <BadgeIcon className="h-3.5 w-3.5 shrink-0" />
                    <span>{badgeMap.label}</span>
                  </span>
                </div>
              </div>

              {verdict !== 'excluded' && (() => {
                const isEditingAnswer = editingAnswerQId === q.id
                return (
                  <div className="space-y-2.5">
                    <div className="grid grid-cols-2 gap-2.5 rounded-2xl bg-[#1C1C1E] p-3 text-sm">
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          if (isEditingAnswer) {
                            setEditingAnswerQId(null)
                          } else {
                            setEditingAnswerQId(q.id)
                            setEditingDeductionQId(null)
                          }
                        }}
                        aria-expanded={isEditingAnswer}
                        aria-label={`Edit Q${q.number} answer`}
                        className="text-left rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-white/6"
                      >
                        <div className="flex items-center gap-1 text-xs font-semibold text-[#8E8E93]">
                          <span>Yours</span>
                          <Pencil className="h-3 w-3 shrink-0 text-white/70" />
                          <span className="text-[11px] font-bold text-white/80">
                            {isEditingAnswer ? 'Close' : 'Edit'}
                          </span>
                        </div>
                        <div className="mt-0.5 font-bold text-white break-all">
                          {formatAnswerDisplay(q.userAnswer, q)}
                        </div>
                      </button>
                      <div className="border-l border-white/10 pl-3">
                        <div className="text-xs font-semibold text-[#8E8E93]">
                          Key
                        </div>
                        <div className="mt-0.5 font-bold text-[#34C77B] break-all">
                          {formatAnswerDisplay(q.correctAnswer, q)}
                        </div>
                      </div>
                    </div>

                    {isEditingAnswer && (
                      <div className="animate-question-in rounded-2xl border border-white/14 bg-[#111111] p-3.5 space-y-3">
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-bold text-zinc-300">
                            Edit Q{q.number} answer (regrades live)
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              setEditingAnswerQId(null)
                            }}
                            className="rounded-lg bg-white/12 px-2.5 py-1 text-xs font-bold text-white"
                          >
                            Done
                          </button>
                        </div>
                        {q.type === 'math_fill' ? (
                          <MathKeypad
                            subFields={
                              q.subFields ?? [{ id: 'main', label: `Q${q.number}` }]
                            }
                            value={q.userAnswer}
                            onChange={(nextVal) => {
                              void updateQuestionUserAnswer(exam.id, q.id, nextVal)
                            }}
                            onChangeSubFieldCount={(nextCount) => {
                              void updateQuestionConfigInExam(exam.id, q.id, {
                                subFields: buildMathSubFields(q.number, nextCount),
                              })
                            }}
                            defaultMode={settings.defaultMathInputMode}
                            hapticEnabled={settings.hapticFeedback}
                          />
                        ) : (
                          <AnswerChoicePad
                            mode={q.type === 'multi' ? 'multi' : 'single'}
                            optionCount={q.optionCount}
                            optionStyle={getOptionStyleForSubject(exam.subject)}
                            value={q.userAnswer}
                            onChange={(nextVal) => {
                              void updateQuestionUserAnswer(exam.id, q.id, nextVal)
                            }}
                            hapticEnabled={settings.hapticFeedback}
                          />
                        )}
                      </div>
                    )}
                  </div>
                )
              })()}

              {res?.note && (
                <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">{res.note}</p>
              )}

              {verdict !== 'excluded' && (() => {
                const maxPts = q.points
                const earnedPts = res?.earnedPoints ?? 0
                const currentDeduction = Math.max(
                  0,
                  Math.round((maxPts - earnedPts) * 100) / 100,
                )
                const halfDeduction = Math.round((maxPts / 2) * 100) / 100
                const isEditing = editingDeductionQId === q.id
                const hasCustomDeduction = res?.manualDeduction !== undefined
                const clearDeductionDraft = () =>
                  setDeductionDrafts((prev) => {
                    if (!(q.id in prev)) return prev
                    const copy = { ...prev }
                    delete copy[q.id]
                    return copy
                  })

                return (
                  <div className="space-y-2.5">
                    <div className="flex items-center justify-between gap-2 pt-0.5">
                      <div className="flex items-center gap-2 flex-wrap text-xs font-bold tabular-nums">
                        <span className="text-neutral-600 dark:text-[#AEAEB2]">
                          {earnedPts} / {maxPts} pts
                        </span>
                        {currentDeduction > 0 && (
                          <span className="rounded-md bg-[#EA4335]/[0.15] px-2 py-0.5 text-[#F87171]">
                            −{currentDeduction}
                          </span>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          if (isEditing) {
                            setEditingDeductionQId(null)
                          } else {
                            setEditingDeductionQId(q.id)
                            setEditingAnswerQId(null)
                          }
                        }}
                        className={`tap-target shrink-0 inline-flex items-center gap-1 rounded-xl px-3 py-1.5 text-xs font-bold border transition-colors ${
                          isEditing || hasCustomDeduction
                            ? 'border-white bg-white/14 text-white'
                            : 'border-white/10 bg-[#2C2C2E] text-zinc-200'
                        }`}
                      >
                        <SlidersHorizontal className="h-3.5 w-3.5 shrink-0" />
                        <span>{isEditing ? 'Close' : hasCustomDeduction ? 'Adjusted' : 'Adjust'}</span>
                      </button>
                    </div>

                    {isEditing && (
                      <div className="animate-question-in rounded-2xl bg-[#2C2C2E] p-3 space-y-3">
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-[#AEAEB2]">
                              Deduction (0 – {maxPts})
                            </span>
                            <span className="text-white tabular-nums">
                              Earned {earnedPts} pts
                            </span>
                          </div>
                          <div className="grid grid-cols-5 gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  manualDeduction: Math.max(
                                    0,
                                    Math.round((currentDeduction - 1) * 100) / 100,
                                  ),
                                })
                              }}
                              className="tap-target rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              −1
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  manualDeduction: Math.max(
                                    0,
                                    Math.round((currentDeduction - 0.5) * 100) / 100,
                                  ),
                                })
                              }}
                              className="tap-target rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              −0.5
                            </button>
                            <input
                              type="number"
                              inputMode="decimal"
                              step="0.5"
                              min={0}
                              max={maxPts}
                              aria-label={`Q${q.number} deduction`}
                              value={deductionDrafts[q.id] ?? String(currentDeduction)}
                              onChange={(e) => {
                                const raw = e.target.value
                                setDeductionDrafts((prev) => ({ ...prev, [q.id]: raw }))
                                const trimmed = raw.trim()
                                if (trimmed === '') return
                                const parsed = Number(trimmed)
                                if (!Number.isFinite(parsed)) return
                                void updateQuestionScoring(exam.id, q.id, {
                                  manualDeduction: parsed,
                                })
                              }}
                              onBlur={clearDeductionDraft}
                              className="w-full min-w-0 rounded-xl border border-white bg-white/12 text-center font-extrabold tabular-nums text-white outline-none"
                            />
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  manualDeduction: Math.min(
                                    maxPts,
                                    Math.round((currentDeduction + 0.5) * 100) / 100,
                                  ),
                                })
                              }}
                              className="tap-target rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              +0.5
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  manualDeduction: Math.min(
                                    maxPts,
                                    Math.round((currentDeduction + 1) * 100) / 100,
                                  ),
                                })
                              }}
                              className="tap-target rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              +1
                            </button>
                          </div>
                        </div>

                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              clearDeductionDraft()
                              void updateQuestionScoring(exam.id, q.id, { manualDeduction: 0 })
                            }}
                            className={`tap-target rounded-xl py-2 text-xs font-bold ${
                              currentDeduction === 0
                                ? 'bg-[#34C77B] text-black'
                                : 'bg-[#1C1C21] text-[#A1A1AA]'
                            }`}
                          >
                            0 (Full)
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              clearDeductionDraft()
                              void updateQuestionScoring(exam.id, q.id, {
                                manualDeduction: halfDeduction,
                              })
                            }}
                            className={`tap-target rounded-xl py-2 text-xs font-bold ${
                              currentDeduction === halfDeduction && halfDeduction > 0
                                ? 'bg-[#F5B82E] text-black'
                                : 'bg-[#1C1C21] text-[#A1A1AA]'
                            }`}
                          >
                            Half
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              clearDeductionDraft()
                              void updateQuestionScoring(exam.id, q.id, { manualDeduction: maxPts })
                            }}
                            className={`tap-target rounded-xl py-2 text-xs font-bold ${
                              currentDeduction === maxPts
                                ? 'bg-[#EA4335] text-white'
                                : 'bg-[#1C1C21] text-[#A1A1AA]'
                            }`}
                          >
                            Full (0)
                          </button>
                        </div>

                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs font-bold text-[#8E8E93] whitespace-nowrap">
                              Weight
                            </span>
                            <button
                              type="button"
                              aria-label="Decrease weight"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  points: Math.max(0.5, maxPts - 1),
                                })
                              }}
                              className="h-9 w-9 shrink-0 rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              −
                            </button>
                            <span className="min-w-[2.5rem] text-center text-xs font-extrabold tabular-nums text-white whitespace-nowrap">
                              {maxPts} pts
                            </span>
                            <button
                              type="button"
                              aria-label="Increase weight"
                              onClick={() => {
                                triggerHaptic(settings.hapticFeedback)
                                clearDeductionDraft()
                                void updateQuestionScoring(exam.id, q.id, {
                                  points: Math.min(100, maxPts + 1),
                                })
                              }}
                              className="h-9 w-9 shrink-0 rounded-xl bg-[#1C1C1E] border border-white/10 text-xs font-extrabold text-white"
                            >
                              ＋
                            </button>
                          </div>

                          <div className="flex items-center gap-1.5 shrink-0 ml-auto">
                            {(hasCustomDeduction || res?.manualOverride) && (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic(settings.hapticFeedback)
                                  clearDeductionDraft()
                                  void updateQuestionScoring(exam.id, q.id, {
                                    manualDeduction: null,
                                  })
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-white/12 px-2.5 py-2 text-xs font-bold text-zinc-200 whitespace-nowrap"
                              >
                                <RotateCcw className="h-3.5 w-3.5 shrink-0" />
                                <span>Reset</span>
                              </button>
                            )}
                            {canDeleteQuestionFromExam(exam, q.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic(settings.hapticFeedback)
                                  setDeleteTarget(q)
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#EA4335]/[0.15] px-2.5 py-2 text-xs font-bold text-[#F87171] whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                <span>Delete</span>
                              </button>
                            )}
                          </div>
                        </div>
                      </div>
                    )}
                  </div>
                )
              })()}

              {verdict === 'excluded' && canDeleteQuestionFromExam(exam, q.id) && (
                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={() => {
                      triggerHaptic(settings.hapticFeedback)
                      setDeleteTarget(q)
                    }}
                    className="inline-flex items-center gap-1 rounded-xl bg-[#EA4335]/[0.15] px-3 py-1.5 text-xs font-bold text-[#F87171]"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>Delete</span>
                  </button>
                </div>
              )}

              {(verdict === 'needs_manual' || res?.manualOverride) && verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'correct')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold ${
                      res?.manualOverride === 'correct'
                        ? 'bg-[#34C77B] text-black'
                        : 'bg-[#1C1C21] text-[#A1A1AA]'
                    }`}
                  >
                    <Check className="h-4 w-4 shrink-0" />
                    <span>Mark Correct</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'wrong')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold ${
                      res?.manualOverride === 'wrong'
                        ? 'bg-[#EA4335] text-white'
                        : 'bg-[#1C1C21] text-[#A1A1AA]'
                    }`}
                  >
                    <X className="h-4 w-4 shrink-0" />
                    <span>Mark Wrong</span>
                  </button>
                </div>
              )}
            </article>
          )
  }

  return (
    <div className="h-full w-full flex flex-col overflow-hidden">
      <div className="app-scroll-pane">
        <div className="mx-auto w-full max-w-xl px-4 pb-6 pt-3 safe-pt space-y-5">
      {/* Header */}
      <header className="flex items-center justify-between gap-2">
        <button
          type="button"
          id="result-back-btn"
          onClick={onBack}
          aria-label="Back"
          className="ios-btn-circle tap-target flex h-11 w-11 shrink-0 items-center justify-center rounded-full"
        >
          <ArrowLeft className="h-5 w-5 shrink-0" />
        </button>
        <button
          type="button"
          onClick={() => {
            triggerHaptic(settings.hapticFeedback)
            setRenameOpen(true)
          }}
          aria-label="Rename exam"
          className="min-w-0 flex-1 flex items-center justify-center rounded-xl px-2 py-1 hover:bg-white/5"
        >
          <span className="inline-flex max-w-full items-center gap-1.5 text-lg font-extrabold text-[#F4F4F6]">
            <span className="truncate">{exam.title}</span>
            <Pencil className="h-3.5 w-3.5 shrink-0 text-[#8E9297]" />
          </span>
        </button>
        <div className="h-11 w-11 shrink-0" aria-hidden="true" />
      </header>

      {/* Main Score Hero Card */}
      {summary && (
        <section className="card-apple p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${subjectMeta.pillClass}`}>
              {subjectMeta.name}
            </span>
            <span className="text-xs font-semibold text-[#8E9297]">
              {exam.examDate}
            </span>
          </div>

          <div className="grid grid-cols-2 gap-4 items-center">
            <div>
              {exam.subject === 'science' &&
              summary.scaledScore !== undefined &&
              summary.scaledMaxPoints === 128 &&
              summary.maxPoints !== 128 ? (
                <>
                  <div className="text-xs font-semibold text-[#8E9297]">
                    Scaled Score
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span
                      data-testid="science-scaled-score"
                      className="text-4xl font-extrabold text-[#F4F4F6]"
                    >
                      {summary.scaledScore}
                    </span>
                    <span className="text-base font-bold text-[#8E9297]">
                      / 128
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-[#8E9297] tabular-nums">
                    Raw {summary.earnedPoints}/{summary.maxPoints} · {summary.scoredQuestions} Qs
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-[#8E9297]">
                    Score
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-4xl font-extrabold text-[#F4F4F6]">
                      {summary.earnedPoints}
                    </span>
                    <span className="text-base font-bold text-[#8E9297]">
                      / {summary.maxPoints}
                    </span>
                  </div>
                </>
              )}
              {(summary.manualMaxPoints ?? 0) > 0 && (
                <div className="mt-1 text-xs font-semibold text-[#D4D4D8] tabular-nums">
                  Obj {summary.objectiveEarnedPoints ?? 0}/{summary.objectiveMaxPoints ?? 0} · Written{' '}
                  {summary.manualEarnedPoints ?? 0}/{summary.manualMaxPoints}
                </div>
              )}
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-[#8E9297]">
                Accuracy
              </div>
              <div
                className={`mt-0.5 text-4xl font-extrabold tabular-nums ${
                  summary.accuracy >= 80
                    ? 'text-[#34C77B]'
                    : summary.accuracy >= 60
                      ? 'text-[#F4F4F6]'
                      : 'text-[#F5B82E]'
                }`}
              >
                {summary.accuracy}%
              </div>
              {summary.excludedQuestions > 0 && (
                <div className="mt-1 text-xs font-semibold text-[#8E9297] tabular-nums">
                  Excluded {summary.excludedQuestions}
                </div>
              )}
            </div>
          </div>

          {chineseCombinedScore !== null && (
            <div className="rounded-2xl bg-[#F28B30]/[0.14] px-3.5 py-2.5 flex items-center justify-between text-xs font-bold">
              <span className="text-[#FDBA74]">
                國文 Combined
              </span>
              <span className="text-base font-extrabold text-[#F4F4F6] tabular-nums">
                {chineseCombinedScore} / {chineseCombinedMax}
              </span>
            </div>
          )}

          {/* Time Spent Row (tappable to set/edit after exam) */}
          <button
            type="button"
            id="result-edit-time-btn"
            data-testid="result-time-spent"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setEditTimeOpen(true)
            }}
            className="tap-target w-full rounded-2xl bg-[#1C1C21] hover:bg-[#24242B] px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs transition-colors"
          >
            <span className="inline-flex items-center gap-1.5 font-semibold text-[#A1A1AA]">
              <Clock className="h-3.5 w-3.5 shrink-0 text-[#60A5FA]" />
              <span>Time Spent</span>
            </span>
            <span className="flex items-center gap-1.5 tabular-nums flex-wrap justify-end">
              {timeInfo.hasTime ? (
                <>
                  <strong className="text-sm font-extrabold text-[#F4F4F6]">
                    {timeInfo.durationLabel}
                  </strong>
                  {timeInfo.limitLabel && (
                    <span className="font-semibold text-[#8E9297]">/ {timeInfo.limitLabel}</span>
                  )}
                  {timeInfo.overtimeLabel && (
                    <span className="rounded-full bg-[#EA4335]/[0.16] px-2 py-0.5 text-[11px] font-bold text-[#F87171]">
                      {timeInfo.overtimeLabel}
                    </span>
                  )}
                </>
              ) : (
                <span className="font-semibold text-[#8E9297]">Untimed</span>
              )}
              <span className="inline-flex items-center gap-0.5 text-[11px] font-bold text-[#60A5FA] ml-0.5">
                <Pencil className="h-3 w-3 shrink-0" />
                <span>{timeInfo.hasTime && timeInfo.elapsedSec > 0 ? 'Edit' : 'Set'}</span>
              </span>
            </span>
          </button>

          {/* 4-Column Stat Strip */}
          <div className="grid grid-cols-4 gap-2 pt-3 border-t border-white/[0.06] text-center">
            <div className="rounded-2xl bg-[#34C77B]/[0.12] py-2.5 px-1">
              <div className="text-lg font-extrabold text-[#4ADE80] tabular-nums">
                {summary.correctCount}
              </div>
              <div className="text-[11px] font-semibold text-[#4ADE80]/80">
                Correct
              </div>
            </div>
            <div className="rounded-2xl bg-[#EA4335]/[0.13] py-2.5 px-1">
              <div className="text-lg font-extrabold text-[#F87171] tabular-nums">
                {summary.wrongCount + summary.partialCount}
              </div>
              <div className="text-[11px] font-semibold text-[#F87171]/80">
                Wrong
              </div>
            </div>
            <div className="rounded-2xl bg-[#F5B82E]/[0.13] py-2.5 px-1">
              <div className="text-lg font-extrabold text-[#FBBF24] tabular-nums">
                {summary.unansweredCount}
              </div>
              <div className="text-[11px] font-semibold text-[#FBBF24]/80">
                Blank
              </div>
            </div>
            <div className="rounded-2xl bg-[#1C1C21] py-2.5 px-1">
              <div className="text-lg font-extrabold text-[#F4F4F6] tabular-nums">
                {summary.answeredCount}/{summary.scoredQuestions}
              </div>
              <div className="text-[11px] font-semibold text-[#8E9297]">
                Scored
              </div>
            </div>
          </div>

          {/* Live Re-grade Rule Toggles */}
          <div className={`grid gap-2 ${isMath ? 'grid-cols-2' : 'grid-cols-1'}`}>
            <button
              type="button"
              onClick={handleToggleScoringMode}
              className="tap-target rounded-xl bg-[#1C1C21] hover:bg-[#24242B] px-3 py-2.5 text-xs font-semibold text-[#A1A1AA] flex items-center justify-between gap-2"
            >
              <span>Multi Scoring</span>
              <strong className="text-[#F4F4F6] whitespace-nowrap">
                {exam.multiChoiceScoringMode === 'all_or_nothing' ? 'All/None' : 'CEEC'}
              </strong>
            </button>
            {isMath && (
              <button
                type="button"
                onClick={handleToggleMathEquivalent}
                className="tap-target rounded-xl bg-[#1C1C21] hover:bg-[#24242B] px-3 py-2.5 text-xs font-semibold text-[#A1A1AA] flex items-center justify-between gap-2"
              >
                <span>Equivalence</span>
                <strong className="text-[#60A5FA] whitespace-nowrap">
                  {exam.mathEquivalentMode ? 'On' : 'Strict'}
                </strong>
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              id="result-edit-answers-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                onEditAnswers()
              }}
              className="tap-target inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1C1C21] hover:bg-[#24242B] px-3 py-2.5 text-xs font-bold text-[#F4F4F6]"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" />
              <span>Edit Answers</span>
            </button>
            <button
              type="button"
              id="result-edit-key-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                onEditAnswerKey()
              }}
              className="tap-target inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#3B96F3]/[0.15] hover:bg-[#3B96F3]/[0.22] px-3 py-2.5 text-xs font-bold text-[#60A5FA]"
            >
              <Edit3 className="h-3.5 w-3.5 shrink-0" />
              <span>Answer Key</span>
            </button>
          </div>
        </section>
      )}

      {/* Manual Score Input Card */}
      <section className="card-apple p-4 space-y-3" aria-label="Written & essay scores">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PenLine className="h-4 w-4 text-[#C49A6C] shrink-0" />
            <h2 className="text-sm font-extrabold text-[#F4F4F6] truncate">
              Written Scores
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setAddingManual((v) => !v)
            }}
            className="tap-target shrink-0 inline-flex items-center gap-1 rounded-full bg-[#1C1C21] px-3 py-1.5 text-xs font-bold text-[#D4D4D8]"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>Add</span>
          </button>
        </div>

        {addingManual && (
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 space-y-2.5">
            <input
              type="text"
              value={newManualLabel}
              onChange={(e) => setNewManualLabel(e.target.value)}
              placeholder="Label (e.g., Essay, Translation)"
              className="w-full rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1C1C1E] px-3 py-2.5 text-base font-semibold text-black dark:text-white outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">Max</span>
                <button
                  type="button"
                  onClick={() =>
                    setNewManualMax((m) => {
                      const next = Math.max(1, m - 1)
                      setNewManualMaxDraft(String(next))
                      return next
                    })
                  }
                  className="tap-target h-10 w-10 rounded-xl bg-white dark:bg-[#1C1C1E] font-extrabold text-black dark:text-white"
                >
                  −
                </button>
                <input
                  type="number"
                  inputMode="decimal"
                  min={1}
                  max={128}
                  aria-label="New item max score"
                  value={newManualMaxDraft}
                  onChange={(e) => {
                    const raw = e.target.value
                    setNewManualMaxDraft(raw)
                    const parsed = Number(raw)
                    if (raw.trim() !== '' && Number.isFinite(parsed) && parsed > 0) {
                      setNewManualMax(Math.max(1, Math.min(128, Math.round(parsed * 10) / 10)))
                    }
                  }}
                  onBlur={() => setNewManualMaxDraft(String(newManualMax))}
                  className="h-10 w-16 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#1C1C1E] text-center text-sm font-extrabold tabular-nums text-black dark:text-white outline-none focus:border-white"
                />
                <button
                  type="button"
                  onClick={() =>
                    setNewManualMax((m) => {
                      const next = Math.min(128, m + 1)
                      setNewManualMaxDraft(String(next))
                      return next
                    })
                  }
                  className="tap-target h-10 w-10 rounded-xl bg-white dark:bg-[#1C1C1E] font-extrabold text-black dark:text-white"
                >
                  ＋
                </button>
              </div>
              <button
                type="button"
                onClick={handleAddManualItem}
                className="tap-target rounded-xl bg-white px-4 py-2 text-xs font-bold text-black"
              >
                Add
              </button>
            </div>
          </div>
        )}

        {manualItems.length > 0 && (
          <div className="space-y-2.5">
            {manualItems.map((item) => {
              const hasValue = item.earnedPoints !== null
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#1C1C21] p-3.5 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0 flex-1">
                      <div className="text-sm font-bold text-[#F4F4F6] truncate">
                        {item.label}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      <button
                        type="button"
                        aria-expanded={Boolean(editingMaxItemIds[item.id])}
                        onClick={() => {
                          triggerHaptic(settings.hapticFeedback)
                          setEditingMaxItemIds((prev) => ({
                            ...prev,
                            [item.id]: !prev[item.id],
                          }))
                        }}
                        className={`inline-flex items-center gap-1 rounded-lg px-2.5 py-1 text-[11px] font-bold tabular-nums transition-colors ${
                          editingMaxItemIds[item.id]
                            ? 'bg-[#F4F4F6] text-[#09090B]'
                            : 'bg-white/[0.07] text-[#A1A1AA] hover:text-white'
                        }`}
                      >
                        <span>Max {item.maxPoints}</span>
                        <Pencil className="h-2.5 w-2.5 shrink-0" />
                      </button>
                      {hasValue && (
                        <button
                          type="button"
                          onClick={() => handleClearManualScore(item.id)}
                          className="rounded-lg bg-white/[0.07] px-2.5 py-1 text-[11px] font-bold text-[#A1A1AA]"
                        >
                          Clear
                        </button>
                      )}
                      {item.id.startsWith('man_') && (
                        <button
                          type="button"
                          onClick={() => handleRemoveManualItem(item.id)}
                          aria-label="Delete item"
                          className="rounded-lg p-1 text-[#8E9297] hover:text-[#F87171]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {editingMaxItemIds[item.id] && (
                    <div className="animate-question-in space-y-1 pt-1">
                      <div className="flex items-center justify-between text-[11px] font-bold text-[#8E9297]">
                        <span>Max points</span>
                        <span className="tabular-nums">{item.maxPoints} pts</span>
                      </div>
                      <div className="grid grid-cols-5 gap-1.5">
                        <button
                          type="button"
                          onClick={() => handleAdjustManualMax(item.id, -5)}
                          aria-label={`Decrease ${item.label} max by 5`}
                          className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#D4D4D8]"
                        >
                          −5
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustManualMax(item.id, -1)}
                          aria-label={`Decrease ${item.label} max by 1`}
                          className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#D4D4D8]"
                        >
                          −1
                        </button>
                        <input
                          type="number"
                          inputMode="decimal"
                          step="1"
                          min={0.5}
                          max={128}
                          aria-label={`${item.label} max score`}
                          value={maxDrafts[item.id] ?? String(item.maxPoints)}
                          onChange={(e) => void handleInputManualMax(item.id, e.target.value)}
                          onBlur={() =>
                            setMaxDrafts((prev) => {
                              if (!(item.id in prev)) return prev
                              const copy = { ...prev }
                              delete copy[item.id]
                              return copy
                            })
                          }
                          className="w-full min-w-0 rounded-xl bg-[#141417] text-center font-extrabold tabular-nums text-[#F4F4F6] outline-none ring-1 ring-white/10 focus:ring-white/40"
                        />
                        <button
                          type="button"
                          onClick={() => handleAdjustManualMax(item.id, 1)}
                          aria-label={`Increase ${item.label} max by 1`}
                          className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#D4D4D8]"
                        >
                          +1
                        </button>
                        <button
                          type="button"
                          onClick={() => handleAdjustManualMax(item.id, 5)}
                          aria-label={`Increase ${item.label} max by 5`}
                          className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#D4D4D8]"
                        >
                          +5
                        </button>
                      </div>
                    </div>
                  )}

                  <div className="grid grid-cols-5 gap-1.5">
                    <button
                      type="button"
                      onClick={() => handleStepManualScore(item.id, -1)}
                      className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#F4F4F6]"
                    >
                      −1
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepManualScore(item.id, -0.5)}
                      className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#F4F4F6]"
                    >
                      −0.5
                    </button>
                    <input
                      type="number"
                      inputMode="decimal"
                      step="0.5"
                      min={0}
                      max={item.maxPoints}
                      aria-label={`${item.label} score`}
                      value={item.earnedPoints === null ? '' : item.earnedPoints}
                      onChange={(e) => void handleInputManualScore(item.id, e.target.value)}
                      placeholder="—"
                      className={`w-full min-w-0 rounded-xl border text-center font-extrabold tabular-nums outline-none ${
                        hasValue
                          ? 'border-transparent bg-white/[0.12] text-[#F4F4F6]'
                          : 'border-transparent bg-[#141417] text-[#F4F4F6]'
                      }`}
                    />
                    <button
                      type="button"
                      onClick={() => handleStepManualScore(item.id, 0.5)}
                      className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#F4F4F6]"
                    >
                      +0.5
                    </button>
                    <button
                      type="button"
                      onClick={() => handleStepManualScore(item.id, 1)}
                      className="tap-target rounded-xl bg-[#141417] text-xs font-extrabold text-[#F4F4F6]"
                    >
                      +1
                    </button>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {summary && summary.needsManualCount > 0 && (
        <div className="rounded-2xl border border-white/30 bg-white/10 px-4 py-3 flex items-center gap-2.5 text-sm font-bold text-black dark:text-white">
          <AlertCircle className="h-5 w-5 text-white shrink-0" />
          <span>{summary.needsManualCount} question{summary.needsManualCount === 1 ? '' : 's'} need manual review</span>
        </div>
      )}

      {/* View Mode Toggle */}
      <div className="flex items-center justify-between gap-2">
        <ReviewViewModeToggle
          idPrefix="result-view"
          mode={reviewViewMode}
          onChange={(nextMode) => {
            triggerHaptic(settings.hapticFeedback)
            setReviewViewMode(nextMode)
          }}
          listLabel="List"
          sheetLabel="Sheet"
        />
      </div>

      {/* Filter Tabs */}
      <div className={`grid gap-2 ${manualCount > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {(
          [
            { id: 'all' as const, label: `All (${exam.questions.length})`, isFlag: false },
            { id: 'wrong' as const, label: `Wrong (${wrongTotalCount})`, isFlag: false },
            { id: 'flagged' as const, label: `Flag (${flaggedCount})`, isFlag: true },
            ...(manualCount > 0
              ? [{ id: 'manual' as const, label: `Review (${manualCount})`, isFlag: false }]
              : []),
          ] as const
        ).map((tab) => {
          const isActive = filter === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                setFilter(tab.id)
              }}
              className={`tap-target inline-flex items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-xs font-bold transition-colors ${
                isActive
                  ? 'bg-[#F4F4F6] text-[#09090B]'
                  : 'bg-[#16161A] text-[#A1A1AA] hover:text-[#F4F4F6]'
              }`}
            >
              {tab.isFlag && (
                <Flag className={`h-3.5 w-3.5 shrink-0 ${isActive ? 'text-[#09090B] fill-current' : flaggedCount > 0 ? 'text-[#FBBF24] fill-current' : ''}`} />
              )}
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {reviewViewMode === 'sheet' ? (
        <section className="space-y-3" aria-label="Graded answer sheet">
          <ReviewAnswerSheetLegend variant="exam_result" hasNeedsManual={manualCount > 0} />
          {filter !== 'all' && visibleQuestions.length === 0 && (
            <div className="rounded-2xl bg-[#111111] border border-white/10 px-4 py-2.5 text-center text-xs font-bold text-[#8E9297]">
              No matching questions
            </div>
          )}
          <ReviewAnswerSheet
            tiles={sheetTiles}
            activeTileId={sheetActiveQId}
            onSelectTile={openSheetQuestion}
            ariaLabel="Graded answer sheet"
          />
        </section>
      ) : (
      <section className="space-y-2.5" aria-label="Question breakdown">
        {visibleQuestions.length === 0 ? (
          <div className="card-apple p-8 text-center space-y-2">
            {filter === 'flagged' ? (
              <>
                <Flag className="h-8 w-8 mx-auto text-[#8E9297]" />
                <p className="text-base font-bold text-[#F4F4F6]">
                  No flagged questions
                </p>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-8 w-8 mx-auto text-[#34C77B]" />
                <p className="text-base font-bold text-[#F4F4F6]">
                  No questions
                </p>
              </>
            )}
          </div>
        ) : (
          visibleQuestions.map((q) => renderQuestionCard(q, false))
        )}
      </section>
      )}
        </div>
      </div>

      {/* Bottom Action Bar */}
      <div className="ios-glass-bar shrink-0 w-full z-20 px-4 pt-2 safe-bottom-nav">
        <div className="mx-auto max-w-xl grid grid-cols-2 gap-2.5">
          <button
            type="button"
            onClick={canGoBackToPrevious ? onBack : onBackHome}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#2C2C2E] py-3.5 text-base font-bold text-[#F4F4F6]"
          >
            {canGoBackToPrevious ? (
              <>
                <ArrowLeft className="h-5 w-5 shrink-0" />
                <span>Back</span>
              </>
            ) : (
              <>
                <Home className="h-5 w-5 shrink-0" />
                <span>Home</span>
              </>
            )}
          </button>
          <button
            type="button"
            onClick={onGoWrongBank}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#F4F4F6] py-3.5 text-base font-bold text-[#09090B]"
          >
            <BookOpenCheck className="h-5 w-5 shrink-0" />
            <span>Wrongs</span>
          </button>
        </div>
      </div>

      <RenameDialog
        open={renameOpen}
        title="Rename Exam"
        label="Title (e.g. 刷霸 8)"
        initialValue={exam.title}
        helperText="Wrong bank entries and workbook grouping update automatically."
        onConfirm={async (nextTitle) => {
          await renameExam(exam.id, nextTitle)
          setRenameOpen(false)
        }}
        onCancel={() => setRenameOpen(false)}
      />

      <EditExamTimeDialog
        open={editTimeOpen}
        exam={exam}
        hapticEnabled={settings.hapticFeedback}
        onSave={async (res) => {
          await updateExamTimeSpent(exam.id, res)
          setEditTimeOpen(false)
        }}
        onCancel={() => setEditTimeOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`Delete Q${deleteTarget?.number ?? ''}?`}
        description="Removes this question and its wrong entry, then regrades."
        confirmLabel="Delete"
        danger
        onConfirm={async () => {
          if (deleteTarget) {
            await deleteQuestionFromExam(exam.id, deleteTarget.id)
            if (editingDeductionQId === deleteTarget.id) {
              setEditingDeductionQId(null)
            }
            if (editingAnswerQId === deleteTarget.id) {
              setEditingAnswerQId(null)
            }
            if (sheetActiveQId === deleteTarget.id) {
              setSheetActiveQId(null)
            }
          }
          setDeleteTarget(null)
        }}
        onCancel={() => setDeleteTarget(null)}
      />

      {sheetActiveQuestion &&
        createPortal(
          <div
            className="animate-backdrop-in fixed inset-0 z-[90] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-[2px] p-3"
            role="dialog"
            aria-modal="true"
            aria-label={`Q${sheetActiveQuestion.number} review detail`}
            onClick={() => setSheetActiveQId(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-[28px] bg-[#111111] border border-white/14 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/10">
                <div className="min-w-0 flex items-baseline gap-2">
                  <h2 className="truncate text-base font-extrabold text-[#F4F4F6]">
                    Q{sheetActiveQuestion.number}
                  </h2>
                  <span className="text-xs font-bold text-[#8E9297] tabular-nums shrink-0">
                    {sheetActiveIndex + 1} / {exam.questions.length}
                  </span>
                </div>
                <button
                  type="button"
                  aria-label="Close detail"
                  onClick={() => setSheetActiveQId(null)}
                  className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
                >
                  <X className="h-5 w-5 shrink-0" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
                {renderQuestionCard(sheetActiveQuestion, true)}
              </div>

              <div className={`shrink-0 grid gap-2 px-4 pt-3 pb-3 border-t border-white/10 safe-pb ${wrongTotalCount > 0 ? 'grid-cols-3' : 'grid-cols-2'}`}>
                <button
                  type="button"
                  disabled={sheetActiveIndex <= 0}
                  onClick={() => {
                    if (sheetActiveIndex > 0) {
                      openSheetQuestion(exam.questions[sheetActiveIndex - 1].id)
                    }
                  }}
                  className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#2C2C2E] px-2 py-3 text-xs font-bold text-[#F4F4F6] disabled:opacity-35 whitespace-nowrap"
                >
                  <ArrowLeft className="h-4 w-4 shrink-0" />
                  <span>Prev</span>
                </button>
                {wrongTotalCount > 0 && (
                  <button
                    type="button"
                    onClick={jumpToNextWrongInSheet}
                    className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#EA4335] px-2 py-3 text-xs font-extrabold text-white whitespace-nowrap"
                  >
                    <span>Next Wrong</span>
                  </button>
                )}
                <button
                  type="button"
                  disabled={sheetActiveIndex >= exam.questions.length - 1}
                  onClick={() => {
                    if (sheetActiveIndex < exam.questions.length - 1) {
                      openSheetQuestion(exam.questions[sheetActiveIndex + 1].id)
                    }
                  }}
                  className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#F4F4F6] px-2 py-3 text-xs font-bold text-[#09090B] disabled:bg-[#1C1C21] disabled:text-[#F4F4F6] disabled:opacity-30 whitespace-nowrap"
                >
                  <span>Next</span>
                  <ArrowRight className="h-4 w-4 shrink-0" />
                </button>
              </div>
            </div>
          </div>,
          document.body,
        )}
    </div>
  )
}
