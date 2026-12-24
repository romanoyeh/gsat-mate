import {
  AlertCircle,
  ArrowLeft,
  ArrowRight,
  BookOpenCheck,
  Check,
  CheckCircle2,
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
import { triggerHaptic } from '../utils/haptics'

interface ExamResultPageProps {
  exam: ExamRecord
  settings: AppSettings
  onBackHome: () => void
  onEditAnswers: () => void
  onEditAnswerKey: () => void
  onGoWrongBank: () => void
}

type ResultFilter = 'all' | 'wrong' | 'flagged' | 'manual'

export function ExamResultPage({
  exam,
  settings,
  onBackHome,
  onEditAnswers,
  onEditAnswerKey,
  onGoWrongBank,
}: ExamResultPageProps) {
  const [filter, setFilter] = useState<ResultFilter>('all')
  const [reviewViewMode, setReviewViewMode] = useState<'list' | 'sheet'>('list')
  const [sheetActiveQId, setSheetActiveQId] = useState<string | null>(null)
  const [renameOpen, setRenameOpen] = useState(false)
  const [deleteTarget, setDeleteTarget] = useState<QuestionConfig | null>(null)
  const [editingAnswerQId, setEditingAnswerQId] = useState<string | null>(null)
  const [editingDeductionQId, setEditingDeductionQId] = useState<string | null>(null)
  const [addingManual, setAddingManual] = useState(false)
  const [newManualLabel, setNewManualLabel] = useState('')
  const [newManualMax, setNewManualMax] = useState(10)
  const [newManualMaxDraft, setNewManualMaxDraft] = useState('10')
  const [maxDrafts, setMaxDrafts] = useState<Record<string, string>>({})
  const [deductionDrafts, setDeductionDrafts] = useState<Record<string, string>>({})
  const summary = exam.summary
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
    const label = newManualLabel.trim() || '手寫／非選擇題'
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

  // Separate-session 國寫 (default 50 pts) combined score: 國綜 (scaled to 50) + 國寫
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
    if (!sheetActiveQId || deleteTarget || renameOpen) return
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setSheetActiveQId(null)
    }
    window.addEventListener('keydown', onKeyDown)
    return () => window.removeEventListener('keydown', onKeyDown)
  }, [sheetActiveQId, deleteTarget, renameOpen])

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
              label: '正確',
              cls: 'bg-[#34C77B]/18 text-[#34C77B]',
              Icon: CheckCircle2,
            },
            partial: {
              label: `部分得分 (+${res?.earnedPoints ?? 0})`,
              cls: 'bg-[#F5B82E]/18 text-[#F5B82E]',
              Icon: HelpCircle,
            },
            wrong: {
              label: '錯誤',
              cls: 'bg-[#EA4335]/18 text-[#EA4335]',
              Icon: XCircle,
            },
            unanswered: {
              label: '未作答',
              cls: 'bg-[#F5B82E]/18 text-[#F5B82E]',
              Icon: MinusCircle,
            },
            needs_manual: {
              label: '需人工確認',
              cls: 'bg-[#7B61FF]/20 text-[#9B87FF]',
              Icon: AlertCircle,
            },
            excluded: {
              label: q.type === 'handwritten_skip' ? '紙本手寫（不計分）' : '無解答（不計分）',
              cls: 'bg-neutral-200/80 dark:bg-[#2C2C2E] text-neutral-600 dark:text-[#AEAEB2]',
              Icon: MinusCircle,
            },
          }[verdict]

          const BadgeIcon = badgeMap.Icon

          return (
            <article
              key={q.id}
              className={`${inModal ? "rounded-2xl bg-[#1C1C1E] border border-white/10" : "card-apple"} p-4 space-y-3 ${
                q.flagged ? 'ring-1 ring-[#F5B82E]/50' : ''
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0 flex-wrap">
                  <span className="text-lg font-extrabold text-black dark:text-white tabular-nums shrink-0">
                    第 {q.number} 題
                  </span>
                  {q.flagged && (
                    <span className="shrink-0 inline-flex items-center gap-1 rounded-full bg-[#F5B82E]/18 px-2 py-0.5 text-[11px] font-bold text-[#F5B82E]">
                      <Flag className="h-3 w-3 fill-current shrink-0" />
                      <span>當時標記</span>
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
                      aria-label={q.flagged ? `取消標記第 ${q.number} 題` : `標記第 ${q.number} 題`}
                      aria-pressed={q.flagged}
                      onClick={() => {
                        triggerHaptic(settings.hapticFeedback)
                        void toggleQuestionFlag(exam.id, q.id)
                      }}
                      className={`flex h-9 w-9 shrink-0 items-center justify-center rounded-xl border transition-colors ${
                        q.flagged
                          ? 'border-[#F5B82E]/50 bg-[#F5B82E]/18 text-[#F5B82E]'
                          : 'border-white/10 bg-[#1C1C1E] text-zinc-400 hover:text-white'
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
                        aria-label={`修改第 ${q.number} 題作答`}
                        className="text-left rounded-xl -m-1.5 p-1.5 transition-colors hover:bg-white/6"
                      >
                        <div className="flex items-center gap-1 text-xs font-semibold text-[#8E8E93]">
                          <span>你的答案</span>
                          <Pencil className="h-3 w-3 shrink-0 text-white/70" />
                          <span className="text-[11px] font-bold text-white/80">
                            {isEditingAnswer ? '收起' : '改作答'}
                          </span>
                        </div>
                        <div className="mt-0.5 font-bold text-white break-all">
                          {formatAnswerDisplay(q.userAnswer, q)}
                        </div>
                      </button>
                      <div className="border-l border-white/10 pl-3">
                        <div className="text-xs font-semibold text-[#8E8E93]">
                          標準答案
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
                            修改第 {q.number} 題當時作答（點選後自動重算）
                          </span>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              setEditingAnswerQId(null)
                            }}
                            className="rounded-lg bg-white/12 px-2.5 py-1 text-xs font-bold text-white"
                          >
                            完成
                          </button>
                        </div>
                        {q.type === 'math_fill' ? (
                          <MathKeypad
                            subFields={
                              q.subFields ?? [{ id: 'main', label: `第 ${q.number} 題` }]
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
                          實得 {earnedPts} / {maxPts} 分
                        </span>
                        {currentDeduction > 0 && (
                          <span className="rounded-md bg-[#EA4335]/18 px-1.5 py-0.5 text-[#EA4335]">
                            扣 {currentDeduction} 分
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
                        <span>{isEditing ? '收起' : hasCustomDeduction ? '已調扣分' : '改扣分'}</span>
                      </button>
                    </div>

                    {isEditing && (
                      <div className="animate-question-in rounded-2xl bg-[#2C2C2E] p-3 space-y-3">
                        {/* Deduction Stepper */}
                        <div className="space-y-1.5">
                          <div className="flex items-center justify-between text-xs font-bold">
                            <span className="text-[#AEAEB2]">
                              本題扣分（0 ～ {maxPts} 分）
                            </span>
                            <span className="text-white tabular-nums">
                              實得 {earnedPts} 分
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
                              aria-label={`第 ${q.number} 題扣分`}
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

                        {/* Quick 1-Tap Deduction Presets */}
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              clearDeductionDraft()
                              void updateQuestionScoring(exam.id, q.id, { manualDeduction: 0 })
                            }}
                            className={`tap-target rounded-xl py-2 text-xs font-bold border ${
                              currentDeduction === 0
                                ? 'border-[#34C77B] bg-[#34C77B]/20 text-[#34C77B]'
                                : 'border-white/10 bg-[#1C1C1E] text-zinc-200'
                            }`}
                          >
                            扣 0（全對）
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
                            className={`tap-target rounded-xl py-2 text-xs font-bold border ${
                              currentDeduction === halfDeduction && halfDeduction > 0
                                ? 'border-[#F5B82E] bg-[#F5B82E]/20 text-[#F5B82E]'
                                : 'border-white/10 bg-[#1C1C1E] text-zinc-200'
                            }`}
                          >
                            扣一半
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              triggerHaptic(settings.hapticFeedback)
                              clearDeductionDraft()
                              void updateQuestionScoring(exam.id, q.id, { manualDeduction: maxPts })
                            }}
                            className={`tap-target rounded-xl py-2 text-xs font-bold border ${
                              currentDeduction === maxPts
                                ? 'border-[#EA4335] bg-[#EA4335]/20 text-[#EA4335]'
                                : 'border-white/10 bg-[#1C1C1E] text-zinc-200'
                            }`}
                          >
                            全扣（0 分）
                          </button>
                        </div>

                        {/* Question Weight + Reset Row */}
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-white/10">
                          <div className="flex items-center gap-1.5 shrink-0">
                            <span className="text-xs font-bold text-[#8E8E93] whitespace-nowrap">
                              配分
                            </span>
                            <button
                              type="button"
                              aria-label="減少配分"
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
                              {maxPts} 分
                            </span>
                            <button
                              type="button"
                              aria-label="增加配分"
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
                                <span>還原</span>
                              </button>
                            )}
                            {canDeleteQuestionFromExam(exam, q.id) && (
                              <button
                                type="button"
                                onClick={() => {
                                  triggerHaptic(settings.hapticFeedback)
                                  setDeleteTarget(q)
                                }}
                                className="inline-flex shrink-0 items-center gap-1 rounded-xl bg-[#EA4335]/18 px-2.5 py-2 text-xs font-bold text-[#EA4335] whitespace-nowrap"
                              >
                                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                                <span>刪除此題</span>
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
                    className="inline-flex items-center gap-1 rounded-xl bg-[#EA4335]/18 px-3 py-1.5 text-xs font-bold text-[#EA4335]"
                  >
                    <Trash2 className="h-3.5 w-3.5 shrink-0" />
                    <span>刪除此題</span>
                  </button>
                </div>
              )}

              {(verdict === 'needs_manual' || res?.manualOverride) && verdict !== 'excluded' && (
                <div className="grid grid-cols-2 gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'correct')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'correct'
                        ? 'border-[#34C77B] bg-[#34C77B] text-black'
                        : 'border-[#34C77B]/35 bg-[#34C77B]/16 text-[#34C77B]'
                    }`}
                  >
                    <Check className="h-4 w-4 shrink-0" />
                    <span>判定正確</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => handleManualOverride(q.id, 'wrong')}
                    className={`tap-target flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-sm font-bold border-2 ${
                      res?.manualOverride === 'wrong'
                        ? 'border-[#EA4335] bg-[#EA4335] text-white'
                        : 'border-[#EA4335]/35 bg-[#EA4335]/16 text-[#EA4335]'
                    }`}
                  >
                    <X className="h-4 w-4 shrink-0" />
                    <span>判定錯誤</span>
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
          onClick={onBackHome}
          aria-label="返回首頁"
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
          aria-label="重新命名題本"
          className="min-w-0 flex-1 flex flex-col items-center justify-center rounded-xl px-2 py-1 hover:bg-black/5 dark:hover:bg-white/5"
        >
          <span className="text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">批改報告</span>
          <span className="inline-flex max-w-full items-center gap-1 text-base font-extrabold text-black dark:text-white">
            <span className="truncate">{exam.title}</span>
            <Pencil className="h-3.5 w-3.5 shrink-0 text-neutral-400 dark:text-[#8E8E93]" />
          </span>
        </button>
        <button
          type="button"
          onClick={onEditAnswerKey}
          className="tap-target shrink-0 inline-flex items-center gap-1.5 rounded-full bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 px-3.5 py-2 text-xs font-bold text-black dark:text-white"
        >
          <Edit3 className="h-3.5 w-3.5 shrink-0" />
          <span>改解答</span>
        </button>
      </header>

      {/* Main Score Hero Card */}
      {summary && (
        <section className="card-apple p-5 space-y-4">
          <div className="flex items-center justify-between">
            <span className={`rounded-full px-3 py-1 text-xs font-bold ${subjectMeta.pillClass}`}>
              {subjectMeta.name}
            </span>
            <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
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
                  <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                    比例換算（滿分 128）
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span
                      data-testid="science-scaled-score"
                      className="text-4xl font-extrabold text-black dark:text-white"
                    >
                      {summary.scaledScore}
                    </span>
                    <span className="text-base font-bold text-neutral-400 dark:text-[#8E8E93]">
                      / 128
                    </span>
                  </div>
                  <div className="mt-1 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                    原始 {summary.earnedPoints} / {summary.maxPoints} 分（實計{' '}
                    {summary.scoredQuestions} 題）
                  </div>
                </>
              ) : (
                <>
                  <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                    總得分
                  </div>
                  <div className="mt-0.5 flex items-baseline gap-1.5 tabular-nums">
                    <span className="text-4xl font-extrabold text-black dark:text-white">
                      {summary.earnedPoints}
                    </span>
                    <span className="text-base font-bold text-neutral-400 dark:text-[#8E8E93]">
                      / {summary.maxPoints}
                    </span>
                  </div>
                </>
              )}
              {(summary.manualMaxPoints ?? 0) > 0 && (
                <div className="mt-1 text-xs font-semibold text-white tabular-nums">
                  選擇 {summary.objectiveEarnedPoints ?? 0}/{summary.objectiveMaxPoints ?? 0} ＋ 手寫{' '}
                  {summary.manualEarnedPoints ?? 0}/{summary.manualMaxPoints}
                </div>
              )}
            </div>
            <div className="text-right">
              <div className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">
                完全答對率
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
                <div className="mt-1 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] tabular-nums">
                  不計分 {summary.excludedQuestions} 題
                </div>
              )}
            </div>
          </div>

          {chineseCombinedScore !== null && (
            <div className="rounded-2xl bg-[#F28B30]/14 border border-[#F28B30]/35 px-3.5 py-2.5 flex items-center justify-between text-xs font-bold">
              <span className="text-[#F28B30]">
                國文合算（國綜×0.5 ＋ 國寫）
              </span>
              <span className="text-base font-extrabold text-white tabular-nums">
                {chineseCombinedScore} / {chineseCombinedMax}
              </span>
            </div>
          )}

          {/* Metrics Grid */}
          <div className="grid grid-cols-3 sm:grid-cols-5 gap-2 pt-3 border-t border-black/6 dark:border-white/10 text-center">
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5">
              <div className="text-lg font-extrabold text-black dark:text-white tabular-nums">
                {summary.scoredQuestions}
              </div>
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-[#8E8E93]">
                計分總題
              </div>
            </div>
            <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-2.5">
              <div className="text-lg font-extrabold text-black dark:text-white tabular-nums">
                {summary.answeredCount}
              </div>
              <div className="text-[11px] font-semibold text-neutral-500 dark:text-[#8E8E93]">
                已作答
              </div>
            </div>
            <div className="rounded-2xl bg-[#34C77B]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#34C77B] tabular-nums">
                {summary.correctCount}
              </div>
              <div className="text-[11px] font-semibold text-[#34C77B]">
                答對
              </div>
            </div>
            <div className="rounded-2xl bg-[#EA4335]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#EA4335] tabular-nums">
                {summary.wrongCount + summary.partialCount}
              </div>
              <div className="text-[11px] font-semibold text-[#EA4335]">
                錯題/部分
              </div>
            </div>
            <div className="rounded-2xl bg-[#F5B82E]/16 p-2.5">
              <div className="text-lg font-extrabold text-[#F5B82E] tabular-nums">
                {summary.unansweredCount}
              </div>
              <div className="text-[11px] font-semibold text-[#F5B82E]">
                未作答
              </div>
            </div>
          </div>

          {/* Live Re-grade Rule Toggles */}
          <div className="flex flex-wrap gap-2 pt-1">
            <button
              type="button"
              onClick={handleToggleScoringMode}
              className="tap-target rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-neutral-800 dark:text-neutral-200"
            >
              多選規則：{exam.multiChoiceScoringMode === 'all_or_nothing' ? '全對給分' : '學測比例計分'}
            </button>
            {isMath && (
              <button
                type="button"
                onClick={handleToggleMathEquivalent}
                className="tap-target rounded-xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-neutral-800 dark:text-neutral-200"
              >
                數學等值比對：{exam.mathEquivalentMode ? '開啟 (2/4 = 1/2)' : '關閉（嚴格）'}
              </button>
            )}
          </div>

          <div className="grid grid-cols-2 gap-2 pt-1 border-t border-white/10">
            <button
              type="button"
              id="result-edit-answers-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                onEditAnswers()
              }}
              className="tap-target inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#1C1C1E] border border-white/12 px-3 py-2.5 text-xs font-bold text-white"
            >
              <Pencil className="h-3.5 w-3.5 shrink-0" />
              <span>整份改作答</span>
            </button>
            <button
              type="button"
              id="result-edit-key-btn"
              onClick={() => {
                triggerHaptic(settings.hapticFeedback)
                onEditAnswerKey()
              }}
              className="tap-target inline-flex items-center justify-center gap-1.5 rounded-xl bg-[#7B61FF]/16 border border-[#7B61FF]/40 px-3 py-2.5 text-xs font-bold text-[#9B87FF]"
            >
              <Edit3 className="h-3.5 w-3.5 shrink-0" />
              <span>整份改解答</span>
            </button>
          </div>
        </section>
      )}

      {/* Manual Score Input Card (Handwritten / Essay / Translation) */}
      <section className="card-apple p-4 space-y-3" aria-label="手寫與作文翻譯分數">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <PenLine className="h-4 w-4 text-[#C49A6C] shrink-0" />
            <h2 className="text-sm font-extrabold text-black dark:text-white truncate">
              手寫／作文／翻譯分數
            </h2>
          </div>
          <button
            type="button"
            onClick={() => {
              triggerHaptic(settings.hapticFeedback)
              setAddingManual((v) => !v)
            }}
            className="tap-target shrink-0 inline-flex items-center gap-1 rounded-full bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3 py-1.5 text-xs font-bold text-neutral-700 dark:text-neutral-200"
          >
            <Plus className="h-3.5 w-3.5 shrink-0" />
            <span>新增項目</span>
          </button>
        </div>

        {addingManual && (
          <div className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 space-y-2.5">
            <input
              type="text"
              value={newManualLabel}
              onChange={(e) => setNewManualLabel(e.target.value)}
              placeholder="項目名稱（例如：手寫題、翻譯、作文）"
              className="w-full rounded-xl border border-black/10 dark:border-white/10 bg-white dark:bg-[#1C1C1E] px-3 py-2.5 text-sm font-semibold text-black dark:text-white outline-none"
            />
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5">
                <span className="text-xs font-bold text-neutral-500 dark:text-[#8E8E93]">總分</span>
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
                  aria-label="新增項目總分"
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
                加入
              </button>
            </div>
          </div>
        )}

        {manualItems.length === 0 ? (
          <p className="text-xs text-neutral-500 dark:text-[#8E8E93]">
            此範本無預設手寫配分；若這份考卷有非選擇題，點右上角「新增項目」即可輸入得分。
          </p>
        ) : (
          <div className="space-y-2.5">
            {manualItems.map((item) => {
              const hasValue = item.earnedPoints !== null
              return (
                <div
                  key={item.id}
                  className="rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] p-3 space-y-2.5"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="min-w-0">
                      <div className="text-sm font-extrabold text-black dark:text-white truncate">
                        {item.label}
                      </div>
                    </div>
                    <div className="flex items-center gap-1.5 shrink-0">
                      {hasValue ? (
                        <button
                          type="button"
                          onClick={() => handleClearManualScore(item.id)}
                          className="rounded-full bg-black/8 dark:bg-white/12 px-2.5 py-1 text-[11px] font-bold text-neutral-600 dark:text-[#AEAEB2]"
                        >
                          清除
                        </button>
                      ) : (
                        <span className="text-[11px] font-semibold text-neutral-400 dark:text-[#8E8E93]">
                          未輸入不計分
                        </span>
                      )}
                      {item.id.startsWith('man_') && (
                        <button
                          type="button"
                          onClick={() => handleRemoveManualItem(item.id)}
                          aria-label="刪除項目"
                          className="rounded-full p-1 text-neutral-400 hover:text-[#EA4335]"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Editable Max Points (總分) row */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-[#8E8E93]">
                      <span>滿分（總分）</span>
                      <span className="tabular-nums">{item.maxPoints} 分</span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleAdjustManualMax(item.id, -5)}
                        aria-label={`${item.label}總分減 5`}
                        className="tap-target rounded-xl bg-white/75 dark:bg-[#1C1C1E]/80 border border-black/8 dark:border-white/10 text-xs font-extrabold text-neutral-700 dark:text-neutral-200"
                      >
                        −5
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustManualMax(item.id, -1)}
                        aria-label={`${item.label}總分減 1`}
                        className="tap-target rounded-xl bg-white/75 dark:bg-[#1C1C1E]/80 border border-black/8 dark:border-white/10 text-xs font-extrabold text-neutral-700 dark:text-neutral-200"
                      >
                        −1
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="1"
                        min={0.5}
                        max={128}
                        aria-label={`${item.label}總分`}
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
                        className="w-full min-w-0 rounded-xl border border-black/10 dark:border-white/12 bg-white dark:bg-[#1C1C1E] text-center font-extrabold tabular-nums text-black dark:text-white outline-none focus:border-white"
                      />
                      <button
                        type="button"
                        onClick={() => handleAdjustManualMax(item.id, 1)}
                        aria-label={`${item.label}總分加 1`}
                        className="tap-target rounded-xl bg-white/75 dark:bg-[#1C1C1E]/80 border border-black/8 dark:border-white/10 text-xs font-extrabold text-neutral-700 dark:text-neutral-200"
                      >
                        +1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleAdjustManualMax(item.id, 5)}
                        aria-label={`${item.label}總分加 5`}
                        className="tap-target rounded-xl bg-white/75 dark:bg-[#1C1C1E]/80 border border-black/8 dark:border-white/10 text-xs font-extrabold text-neutral-700 dark:text-neutral-200"
                      >
                        +5
                      </button>
                    </div>
                  </div>

                  {/* Large single-hand stepper + direct decimal input for earned score */}
                  <div className="space-y-1">
                    <div className="flex items-center justify-between text-[11px] font-bold text-neutral-500 dark:text-[#8E8E93]">
                      <span>實得成績</span>
                      <span className="tabular-nums">
                        {hasValue ? `${item.earnedPoints} / ${item.maxPoints} 分` : '尚未輸入'}
                      </span>
                    </div>
                    <div className="grid grid-cols-5 gap-1.5">
                      <button
                        type="button"
                        onClick={() => handleStepManualScore(item.id, -1)}
                        className="tap-target rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-xs font-extrabold text-black dark:text-white"
                      >
                        −1
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepManualScore(item.id, -0.5)}
                        className="tap-target rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-xs font-extrabold text-black dark:text-white"
                      >
                        −0.5
                      </button>
                      <input
                        type="number"
                        inputMode="decimal"
                        step="0.5"
                        min={0}
                        max={item.maxPoints}
                        aria-label={`${item.label}得分`}
                        value={item.earnedPoints === null ? '' : item.earnedPoints}
                        onChange={(e) => void handleInputManualScore(item.id, e.target.value)}
                        placeholder="未填"
                        className={`w-full min-w-0 rounded-xl border text-center font-extrabold tabular-nums outline-none ${
                          hasValue
                            ? 'border-white bg-white/14 text-white'
                            : 'border-black/10 dark:border-white/12 bg-white dark:bg-[#1C1C1E] text-black dark:text-white'
                        }`}
                      />
                      <button
                        type="button"
                        onClick={() => handleStepManualScore(item.id, 0.5)}
                        className="tap-target rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-xs font-extrabold text-black dark:text-white"
                      >
                        +0.5
                      </button>
                      <button
                        type="button"
                        onClick={() => handleStepManualScore(item.id, 1)}
                        className="tap-target rounded-xl bg-white dark:bg-[#1C1C1E] border border-black/8 dark:border-white/10 text-xs font-extrabold text-black dark:text-white"
                      >
                        +1
                      </button>
                    </div>
                  </div>
                </div>
              )
            })}
          </div>
        )}
      </section>

      {/* Manual Confirmation Banner */}
      {summary && summary.needsManualCount > 0 && (
        <div className="rounded-2xl border border-white/30 bg-white/10 px-4 py-3 flex items-center gap-2.5 text-sm font-bold text-black dark:text-white">
          <AlertCircle className="h-5 w-5 text-white shrink-0" />
          <span>有 {summary.needsManualCount} 題待人工確認</span>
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
          listLabel="逐題明細"
          sheetLabel="答案卡"
        />
        {reviewViewMode === 'sheet' && (
          <span className="text-[11px] font-bold text-[#8E9297] text-right leading-tight">
            點題號看詳情・改作答
          </span>
        )}
      </div>

      {/* Filter Tabs */}
      <div className={`grid gap-2 ${manualCount > 0 ? 'grid-cols-2 sm:grid-cols-4' : 'grid-cols-3'}`}>
        {(
          [
            { id: 'all' as const, label: `全部 (${exam.questions.length})`, isFlag: false },
            { id: 'wrong' as const, label: `錯題 (${wrongTotalCount})`, isFlag: false },
            { id: 'flagged' as const, label: `標記 (${flaggedCount})`, isFlag: true },
            ...(manualCount > 0
              ? [{ id: 'manual' as const, label: `待確認 (${manualCount})`, isFlag: false }]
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
              className={`tap-target inline-flex items-center justify-center gap-1 rounded-2xl px-2 py-2.5 text-xs font-bold border transition-colors ${
                isActive
                  ? tab.isFlag
                    ? 'border-[#F5B82E] bg-[#F5B82E] text-black'
                    : 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                  : tab.isFlag && flaggedCount > 0
                    ? 'border-[#F5B82E]/40 bg-[#F5B82E]/14 text-[#F5B82E]'
                    : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-[#AEAEB2]'
              }`}
            >
              {tab.isFlag && (
                <Flag className={`h-3.5 w-3.5 shrink-0 ${isActive || flaggedCount > 0 ? 'fill-current' : ''}`} />
              )}
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>


      {reviewViewMode === 'sheet' ? (
        <section className="space-y-3" aria-label="批改答案卡">
          <ReviewAnswerSheetLegend variant="exam_result" hasNeedsManual={manualCount > 0} />
          {filter !== 'all' && visibleQuestions.length === 0 && (
            <div className="rounded-2xl bg-[#111111] border border-white/10 px-4 py-2.5 text-center text-xs font-bold text-[#8E9297]">
              目前篩選沒有符合的題目，以下保留完整答案卡供對照
            </div>
          )}
          <ReviewAnswerSheet
            tiles={sheetTiles}
            activeTileId={sheetActiveQId}
            onSelectTile={openSheetQuestion}
            ariaLabel="批改答案卡"
          />
        </section>
      ) : (
      /* Question-by-Question Grading List */
      <section className="space-y-2.5" aria-label="逐題批改明細">
        {visibleQuestions.length === 0 ? (
          <div className="card-apple p-8 text-center space-y-2">
            {filter === 'flagged' ? (
              <>
                <Flag className="h-8 w-8 mx-auto text-neutral-400 dark:text-[#8E8E93]" />
                <p className="text-base font-bold text-black dark:text-white">
                  這份考卷沒有標記待檢查的題目
                </p>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-8 w-8 mx-auto text-[#34C77B]" />
                <p className="text-base font-bold text-black dark:text-white">
                  這個分類目前沒有題目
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
            onClick={onBackHome}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-[#E5E5EA] dark:bg-[#2C2C2E] py-3.5 text-base font-bold text-black dark:text-white"
          >
            <Home className="h-5 w-5 shrink-0" />
            <span>回首頁</span>
          </button>
          <button
            type="button"
            onClick={onGoWrongBank}
            className="tap-target flex items-center justify-center gap-2 rounded-2xl bg-white py-3.5 text-base font-bold text-black"
          >
            <BookOpenCheck className="h-5 w-5 shrink-0" />
            <span>錯題紀錄</span>
          </button>
        </div>
      </div>

      <RenameDialog
        open={renameOpen}
        title="重新命名模考／題本"
        label="名稱（例如：刷霸 8）"
        initialValue={exam.title}
        helperText="錯題本會自動同步更新名稱與歸類。"
        onConfirm={async (nextTitle) => {
          await renameExam(exam.id, nextTitle)
          setRenameOpen(false)
        }}
        onCancel={() => setRenameOpen(false)}
      />

      <ConfirmDialog
        open={Boolean(deleteTarget)}
        title={`刪除第 ${deleteTarget?.number ?? ''} 題？`}
        description="刪除後會從這份考卷移除此題，並自動重算總分與正確率，同時移除對應的錯題紀錄。"
        confirmLabel="確定刪除"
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
            aria-label={`第 ${sheetActiveQuestion.number} 題復盤詳情`}
            onClick={() => setSheetActiveQId(null)}
          >
            <div
              className="animate-sheet-in w-full max-w-lg max-h-[88dvh] flex flex-col overflow-hidden rounded-[28px] bg-[#111111] border border-white/14 shadow-2xl"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-5 pt-4 pb-3 border-b border-white/10">
                <div className="min-w-0">
                  <div className="text-xs font-bold text-[#8E9297] tabular-nums">
                    答案卡詳情（{sheetActiveIndex + 1} / {exam.questions.length}）
                  </div>
                  <h2 className="truncate text-base font-extrabold text-[#F4F4F6]">
                    第 {sheetActiveQuestion.number} 題
                  </h2>
                </div>
                <button
                  type="button"
                  aria-label="關閉題目詳情"
                  onClick={() => setSheetActiveQId(null)}
                  className="tap-target flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#2C2C2E] text-white"
                >
                  <X className="h-5 w-5 shrink-0" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
                {renderQuestionCard(sheetActiveQuestion, true)}
              </div>

              <div className={`shrink-0 grid gap-2 px-4 pt-3 pb-3 border-t border-white/10 safe-pb ${wrongTotalCount > 0 ? "grid-cols-3" : "grid-cols-2"}`}>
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
                  <span>上一題</span>
                </button>
                {wrongTotalCount > 0 && (
                  <button
                    type="button"
                    onClick={jumpToNextWrongInSheet}
                    className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#EA4335] px-2 py-3 text-xs font-extrabold text-white whitespace-nowrap"
                  >
                    <span>下一錯題</span>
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
                  className="tap-target flex items-center justify-center gap-1 rounded-2xl bg-[#F4F4F6] px-2 py-3 text-xs font-bold text-black disabled:opacity-35 whitespace-nowrap"
                >
                  <span>下一題</span>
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
