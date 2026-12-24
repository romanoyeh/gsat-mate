import type {
  AnswerValue,
  ExamRecord,
  ExamSummary,
  ManualScoreItem,
  MultiChoiceScoringMode,
  QuestionConfig,
  QuestionGradeResult,
  SubjectId,
  WrongQuestionRecord,
} from '../types/exam'
import { compareMathAnswers, sanitizeMathString } from './mathEngine'

export function inferWorkbookMeta(
  title: string,
  explicitBookName?: string,
  explicitRoundNumber?: number,
): { bookName: string; roundNumber?: number; roundLabel?: string } {
  if (explicitBookName && explicitBookName.trim().length > 0) {
    const cleanBook = explicitBookName.trim()
    return {
      bookName: cleanBook,
      roundNumber: explicitRoundNumber,
      roundLabel: explicitRoundNumber !== undefined ? `第 ${explicitRoundNumber} 回` : undefined,
    }
  }
  const trimmed = title.trim()
  const explicitRoundMatch = trimmed.match(/^(.+?)\s*第\s*(\d+)\s*回$/)
  if (explicitRoundMatch) {
    const book = explicitRoundMatch[1].trim()
    const num = Number.parseInt(explicitRoundMatch[2], 10)
    if (book.length > 0 && !Number.isNaN(num)) {
      return { bookName: book, roundNumber: num, roundLabel: `第 ${num} 回` }
    }
  }
  const trailingNumMatch = trimmed.match(/^(.+?)(?:\s+|[-_#]+)(\d{1,2})$/)
  if (trailingNumMatch) {
    const book = trailingNumMatch[1].trim()
    const num = Number.parseInt(trailingNumMatch[2], 10)
    if (book.length > 0 && !Number.isNaN(num) && num >= 1 && num <= 50) {
      return { bookName: book, roundNumber: num, roundLabel: `第 ${num} 回` }
    }
  }
  return { bookName: trimmed || '未命名題本' }
}

export function isAnswerFilled(answer: AnswerValue | null | undefined): boolean {
  if (!answer) return false
  if (answer.kind === 'single') {
    return answer.choice.trim().length > 0
  }
  if (answer.kind === 'multi') {
    return answer.choices.length > 0
  }
  if (answer.kind === 'math_fill') {
    return Object.values(answer.fields).some((v) => sanitizeMathString(v).length > 0)
  }
  return false
}

export function isQuestionAnswerComplete(
  answer: AnswerValue | null | undefined,
  question: Pick<QuestionConfig, 'type' | 'subFields'>,
): boolean {
  if (!answer || !isAnswerFilled(answer)) return false
  if (
    question.type === 'math_fill' &&
    answer.kind === 'math_fill' &&
    question.subFields &&
    question.subFields.length > 1
  ) {
    return question.subFields.every((sf) => sanitizeMathString(answer.fields[sf.id] ?? '').length > 0)
  }
  return true
}

export function formatAnswerDisplay(
  answer: AnswerValue | null | undefined,
  question?: Pick<QuestionConfig, 'subFields' | 'type'>,
): string {
  if (!answer || !isAnswerFilled(answer)) return '未作答'
  if (answer.kind === 'single') return answer.choice
  if (answer.kind === 'multi') {
    return [...answer.choices]
      .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }))
      .join(' + ')
  }
  if (answer.kind === 'math_fill') {
    const subFields = question?.subFields
    if (subFields && subFields.length > 1) {
      return subFields
        .map((sf) => `${sf.label}: ${answer.fields[sf.id]?.trim() || '—'}`)
        .join(' ｜ ')
    }
    const firstKey = subFields?.[0]?.id ?? Object.keys(answer.fields)[0]
    return (firstKey ? answer.fields[firstKey]?.trim() : '') || '未作答'
  }
  return '未作答'
}

/**
 * Evaluate CEEC partial credit for a multiple-choice question:
 * Let N = optionCount (typically 5), K = number of mismatched options (missed correct or wrong selected).
 * Official CEEC formula: max(0, ((N - 2*K) / N) * points)
 * Example (N=5, points=5): K=0 -> 5, K=1 -> 3, K=2 -> 1, K>=3 -> 0
 * Example (N=5, points=4): K=0 -> 4, K=1 -> 2.4, K=2 -> 0.8, K>=3 -> 0
 * Example (N=5, points=2): K=0 -> 2, K=1 -> 1.2, K=2 -> 0.4, K>=3 -> 0
 */
export function computeCeecMultiPoints(
  userChoices: string[],
  correctChoices: string[],
  optionCount: number,
  maxPoints: number,
): number {
  const userSet = new Set(userChoices)
  const correctSet = new Set(correctChoices)
  let mismatches = 0
  for (const c of correctSet) {
    if (!userSet.has(c)) mismatches += 1
  }
  for (const u of userSet) {
    if (!correctSet.has(u)) mismatches += 1
  }
  if (mismatches === 0) return maxPoints
  const n = Math.max(2, optionCount)
  const ratio = (n - 2 * mismatches) / n
  if (ratio <= 0) return 0
  return Math.round(ratio * maxPoints * 100) / 100
}

export function gradeQuestion(
  question: QuestionConfig,
  options: {
    multiChoiceScoringMode: MultiChoiceScoringMode
    mathEquivalentMode: boolean
  },
): QuestionGradeResult {
  if (!question.includeInScore || question.type === 'handwritten_skip') {
    return {
      verdict: 'excluded',
      earnedPoints: 0,
      maxPoints: 0,
      note: '紙本手寫題／不納入成績統計',
    }
  }

  const maxPoints = question.points

  // Respect existing manual exclusion override
  if (question.gradeResult?.manualOverride === 'excluded') {
    return {
      ...question.gradeResult,
      verdict: 'excluded',
      earnedPoints: 0,
      maxPoints: 0,
      note: '人工標記：不計分（超綱／略過）',
    }
  }

  // Respect custom per-question deduction if user adjusted it
  if (
    question.gradeResult?.manualDeduction !== undefined &&
    Number.isFinite(question.gradeResult.manualDeduction)
  ) {
    const deduction = Math.max(
      0,
      Math.min(maxPoints, Math.round(question.gradeResult.manualDeduction * 100) / 100),
    )
    const earned = Math.round((maxPoints - deduction) * 100) / 100
    const verdict = deduction === 0 ? 'correct' : earned > 0 ? 'partial' : 'wrong'
    return {
      ...question.gradeResult,
      verdict,
      earnedPoints: earned,
      maxPoints,
      manualDeduction: deduction,
      note:
        deduction === 0
          ? `手動調整：扣 0 分（實得 ${earned} / ${maxPoints} 分）`
          : `手動調整：扣 ${deduction} 分（實得 ${earned} / ${maxPoints} 分）`,
    }
  }

  // Respect existing manual override if user confirmed it
  if (question.gradeResult?.manualOverride) {
    const isCorrect = question.gradeResult.manualOverride === 'correct'
    return {
      ...question.gradeResult,
      verdict: isCorrect ? 'correct' : 'wrong',
      earnedPoints: isCorrect ? maxPoints : 0,
      maxPoints,
      note: isCorrect ? '人工確認：判定正確' : '人工確認：判定錯誤',
    }
  }

  // If no standard answer key was entered (e.g. out-of-syllabus question in older 68-Q Science papers),
  // treat the question as non-existent and exclude it from denominator, accuracy, and wrong bank.
  if (!isAnswerFilled(question.correctAnswer)) {
    return {
      verdict: 'excluded',
      earnedPoints: 0,
      maxPoints: 0,
      note: '無標準答案（視為超綱／不存在，不計分）',
    }
  }

  // Unanswered can NEVER be marked correct when a standard answer exists
  if (!isAnswerFilled(question.userAnswer)) {
    return {
      verdict: 'unanswered',
      earnedPoints: 0,
      maxPoints,
    }
  }

  // 1. Single choice
  if (question.type === 'single') {
    const uChoice =
      question.userAnswer?.kind === 'single'
        ? question.userAnswer.choice
        : question.userAnswer?.kind === 'multi' && question.userAnswer.choices.length === 1
          ? question.userAnswer.choices[0]
          : null
    const cChoice =
      question.correctAnswer?.kind === 'single'
        ? question.correctAnswer.choice
        : question.correctAnswer?.kind === 'multi' && question.correctAnswer.choices.length === 1
          ? question.correctAnswer.choices[0]
          : null
    if (uChoice && cChoice) {
      const isMatch = uChoice === cChoice
      return {
        verdict: isMatch ? 'correct' : 'wrong',
        earnedPoints: isMatch ? maxPoints : 0,
        maxPoints,
      }
    }
  }

  // 2. Multi choice
  if (question.type === 'multi') {
    const uList =
      question.userAnswer?.kind === 'multi'
        ? question.userAnswer.choices
        : question.userAnswer?.kind === 'single' && question.userAnswer.choice
          ? [question.userAnswer.choice]
          : null
    const cList =
      question.correctAnswer?.kind === 'multi'
        ? question.correctAnswer.choices
        : question.correctAnswer?.kind === 'single' && question.correctAnswer.choice
          ? [question.correctAnswer.choice]
          : null

    if (uList && cList) {
      const uSorted = [...new Set(uList)].sort()
      const cSorted = [...new Set(cList)].sort()
      const exactMatch =
        uSorted.length === cSorted.length && uSorted.every((val, i) => val === cSorted[i])

      if (exactMatch) {
        return {
          verdict: 'correct',
          earnedPoints: maxPoints,
          maxPoints,
        }
      }

      if (options.multiChoiceScoringMode === 'ceec_partial') {
        const partial = computeCeecMultiPoints(
          uSorted,
          cSorted,
          question.optionCount || 5,
          maxPoints,
        )
        if (partial > 0) {
          return {
            verdict: 'partial',
            earnedPoints: partial,
            maxPoints,
            note: `學測多選比例計分：得 ${partial} / ${maxPoints} 分`,
          }
        }
      }

      return {
        verdict: 'wrong',
        earnedPoints: 0,
        maxPoints,
      }
    }
  }

  // 3. Math fill-in (single or multi-field)
  if (
    question.type === 'math_fill' &&
    question.userAnswer?.kind === 'math_fill' &&
    question.correctAnswer?.kind === 'math_fill'
  ) {
    const fields =
      question.subFields && question.subFields.length > 0
        ? question.subFields
        : [{ id: 'main', label: question.number }]

    const fieldResults: Record<string, 'correct' | 'wrong' | 'unanswered' | 'needs_manual'> = {}
    const notes: string[] = []
    let hasWrong = false
    let hasUnanswered = false
    let hasNeedsManual = false

    for (const field of fields) {
      const uVal = question.userAnswer.fields[field.id] ?? ''
      const cVal = question.correctAnswer.fields[field.id] ?? ''
      const cmp = compareMathAnswers(uVal, cVal, options.mathEquivalentMode)
      fieldResults[field.id] = cmp.verdict
      if (cmp.note) {
        notes.push(fields.length > 1 ? `${field.label}: ${cmp.note}` : cmp.note)
      }
      if (cmp.verdict === 'wrong') hasWrong = true
      if (cmp.verdict === 'unanswered') hasUnanswered = true
      if (cmp.verdict === 'needs_manual') hasNeedsManual = true
    }

    if (hasWrong) {
      return {
        verdict: 'wrong',
        earnedPoints: 0,
        maxPoints,
        fieldResults,
        note: notes.join('；') || undefined,
      }
    }

    if (hasUnanswered) {
      // Partial blank fields in a multi-field fill-in are wrong (CEEC: all slots must be correct)
      return {
        verdict: 'wrong',
        earnedPoints: 0,
        maxPoints,
        fieldResults,
        note: '部分子欄位未填答',
      }
    }

    if (hasNeedsManual) {
      return {
        verdict: 'needs_manual',
        earnedPoints: 0,
        maxPoints,
        fieldResults,
        note: notes.join('；') || '請人工確認答案是否相符',
      }
    }

    return {
      verdict: 'correct',
      earnedPoints: maxPoints,
      maxPoints,
      fieldResults,
      note: notes.join('；') || undefined,
    }
  }

  return {
    verdict: 'wrong',
    earnedPoints: 0,
    maxPoints,
  }
}

export function gradeExam(exam: ExamRecord): ExamRecord {
  const gradedQuestions: QuestionConfig[] = exam.questions.map((q) => {
    const gradeResult = gradeQuestion(q, {
      multiChoiceScoringMode: exam.multiChoiceScoringMode,
      mathEquivalentMode: exam.mathEquivalentMode,
    })
    return {
      ...q,
      status: gradeResult.verdict === 'excluded' ? q.status : 'graded',
      gradeResult,
    }
  })

  const summary = computeExamSummary(gradedQuestions, exam.subject, exam.manualScores)

  return {
    ...exam,
    status: 'graded',
    questions: gradedQuestions,
    summary,
    gradedAt: exam.gradedAt ?? Date.now(),
    updatedAt: Date.now(),
  }
}

export function computeExamSummary(
  questions: QuestionConfig[],
  subject?: SubjectId,
  manualScores?: ManualScoreItem[],
): ExamSummary {
  let scoredQuestions = 0
  let excludedQuestions = 0
  let answeredCount = 0
  let correctCount = 0
  let partialCount = 0
  let wrongCount = 0
  let unansweredCount = 0
  let needsManualCount = 0
  let objectiveEarned = 0
  let objectiveMax = 0

  for (const q of questions) {
    if (
      !q.includeInScore ||
      q.type === 'handwritten_skip' ||
      q.gradeResult?.verdict === 'excluded'
    ) {
      excludedQuestions += 1
      continue
    }
    scoredQuestions += 1
    objectiveMax += q.points
    if (isAnswerFilled(q.userAnswer)) {
      answeredCount += 1
    }
    const res = q.gradeResult
    if (!res) continue
    objectiveEarned += res.earnedPoints
    switch (res.verdict) {
      case 'correct':
        correctCount += 1
        break
      case 'partial':
        partialCount += 1
        break
      case 'wrong':
        wrongCount += 1
        break
      case 'unanswered':
        unansweredCount += 1
        break
      case 'needs_manual':
        needsManualCount += 1
        break
      default:
        break
    }
  }

  let manualEarned = 0
  let manualMax = 0
  for (const item of manualScores ?? []) {
    if (item.includeInTotal === false) continue
    if (item.earnedPoints === null || !Number.isFinite(item.earnedPoints)) continue
    const safeMax = Math.max(0, Number(item.maxPoints) || 0)
    const clampedEarned = Math.max(0, Math.min(safeMax, item.earnedPoints))
    manualEarned += clampedEarned
    manualMax += safeMax
  }

  const roundedObjEarned = Math.round(objectiveEarned * 100) / 100
  const roundedObjMax = Math.round(objectiveMax * 100) / 100
  const roundedManualEarned = Math.round(manualEarned * 100) / 100
  const roundedManualMax = Math.round(manualMax * 100) / 100
  const roundedEarned = Math.round((roundedObjEarned + roundedManualEarned) * 100) / 100
  const roundedMax = Math.round((roundedObjMax + roundedManualMax) * 100) / 100
  const accuracy =
    scoredQuestions > 0 ? Math.round((correctCount / scoredQuestions) * 1000) / 10 : 0

  // For GSAT Science (full score 128), compute proportional 128-point score.
  // When manual non-choice scores are entered (< 128), keep manual scores exact and scale only the objective share to (128 - manualMax).
  const isScienceScaled = subject === 'science' && roundedMax > 0
  const scaledMaxPoints = isScienceScaled ? 128 : undefined
  const scaledScore = isScienceScaled
    ? roundedManualMax > 0 && roundedManualMax < 128 && roundedObjMax > 0
      ? Math.round(
          ((roundedObjEarned / roundedObjMax) * (128 - roundedManualMax) + roundedManualEarned) *
            10,
        ) / 10
      : Math.round((roundedEarned / roundedMax) * 128 * 10) / 10
    : undefined

  return {
    totalQuestions: questions.length,
    scoredQuestions,
    excludedQuestions,
    answeredCount,
    correctCount,
    partialCount,
    wrongCount,
    unansweredCount,
    needsManualCount,
    accuracy,
    earnedPoints: roundedEarned,
    maxPoints: roundedMax,
    objectiveEarnedPoints: roundedObjEarned,
    objectiveMaxPoints: roundedObjMax,
    manualEarnedPoints: roundedManualEarned,
    manualMaxPoints: roundedManualMax,
    scaledScore,
    scaledMaxPoints,
  }
}

/**
 * Extract wrong / unanswered / partial questions from a graded exam into WrongQuestionRecord list.
 */
export function extractWrongQuestionsFromExam(
  exam: ExamRecord,
  existingMap?: Map<string, WrongQuestionRecord>,
): WrongQuestionRecord[] {
  const now = Date.now()
  const records: WrongQuestionRecord[] = []
  const workbook = inferWorkbookMeta(exam.title, exam.bookName, exam.roundNumber)

  for (const q of exam.questions) {
    if (!q.includeInScore || q.type === 'handwritten_skip') continue
    const verdict = q.gradeResult?.verdict
    if (verdict === 'wrong' || verdict === 'unanswered' || verdict === 'partial') {
      const id = `${exam.id}_${q.id}`
      const existing = existingMap?.get(id)
      records.push({
        id,
        examId: exam.id,
        questionId: q.id,
        subject: exam.subject,
        examTitle: exam.title,
        bookName: workbook.bookName,
        roundNumber: workbook.roundNumber,
        examDate: exam.examDate,
        questionNumber: q.number,
        section: q.section,
        questionType: q.type,
        optionCount: q.optionCount,
        subFields: q.subFields,
        userAnswer: q.userAnswer,
        correctAnswer: q.correctAnswer,
        flagged: Boolean(q.flagged),
        corrected: existing?.corrected ?? false,
        removed: existing?.removed ?? false,
        practiceHistory: existing?.practiceHistory ?? [],
        note: existing?.note,
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      })
    }
  }

  return records
}

export function getGradableQuestions(questions: QuestionConfig[]): QuestionConfig[] {
  return questions.filter((q) => q.includeInScore && q.type !== 'handwritten_skip')
}

export type ReviewSheetTileState =
  | 'correct'
  | 'originally_ok'
  | 'corrected'
  | 'wrong'
  | 'partial'
  | 'unanswered'
  | 'needs_manual'
  | 'excluded'

export interface ReviewSheetTileItem {
  id: string
  number: string
  isMulti?: boolean
  flagged?: boolean
  state: ReviewSheetTileState
  subLabel: string
  dimmed?: boolean
  ariaLabel: string
}

export function formatCompactAnswer(
  answer: AnswerValue | null | undefined,
  question?: Pick<QuestionConfig, 'subFields' | 'type'>,
): string {
  if (!answer || !isAnswerFilled(answer)) return '—'
  if (answer.kind === 'single') {
    return answer.choice.trim() || '—'
  }
  if (answer.kind === 'multi') {
    const sorted = [...answer.choices].sort((a, b) =>
      a.localeCompare(b, undefined, { numeric: true }),
    )
    const useSeparator =
      sorted.some((c) => c.length > 1) || sorted.every((c) => /^\d+$/.test(c))
    return sorted.join(useSeparator ? '·' : '')
  }
  if (answer.kind === 'math_fill') {
    const subFields = question?.subFields
    if (subFields && subFields.length > 1) {
      return subFields
        .map((sf) => answer.fields[sf.id]?.trim() || '—')
        .join(',')
    }
    const firstKey = subFields?.[0]?.id ?? Object.keys(answer.fields)[0]
    return (firstKey ? answer.fields[firstKey]?.trim() : '') || '—'
  }
  return '—'
}

export function buildExamResultSheetTiles(
  exam: ExamRecord,
  filter: 'all' | 'wrong' | 'flagged' | 'manual',
): ReviewSheetTileItem[] {
  return exam.questions.map((q) => {
    const verdict = q.gradeResult?.verdict ?? 'unanswered'
    const userCompact = formatCompactAnswer(q.userAnswer, q)
    const correctCompact = formatCompactAnswer(q.correctAnswer, q)

    let state: ReviewSheetTileState = 'unanswered'
    let subLabel = `—→${correctCompact}`
    let statusText = '未作答'

    if (verdict === 'correct') {
      state = 'correct'
      subLabel = `✓ ${userCompact}`
      statusText = '正確'
    } else if (verdict === 'wrong') {
      state = 'wrong'
      subLabel = `${userCompact}→${correctCompact}`
      statusText = '錯誤'
    } else if (verdict === 'partial') {
      state = 'partial'
      subLabel = `${userCompact}→${correctCompact}`
      statusText = '部分得分'
    } else if (verdict === 'unanswered') {
      state = 'unanswered'
      subLabel = `—→${correctCompact}`
      statusText = '未作答'
    } else if (verdict === 'needs_manual') {
      state = 'needs_manual'
      subLabel = `? ${userCompact}`
      statusText = '待人工確認'
    } else if (verdict === 'excluded') {
      state = 'excluded'
      subLabel = q.type === 'handwritten_skip' ? '手寫' : '不計'
      statusText = q.type === 'handwritten_skip' ? '紙本手寫不計分' : '無解答不計分'
    }

    let dimmed = false
    if (filter === 'wrong') {
      dimmed = !(verdict === 'wrong' || verdict === 'partial' || verdict === 'unanswered')
    } else if (filter === 'flagged') {
      dimmed = !q.flagged
    } else if (filter === 'manual') {
      dimmed = verdict !== 'needs_manual'
    }

    return {
      id: q.id,
      number: q.number,
      isMulti: q.type === 'multi',
      flagged: q.flagged,
      state,
      subLabel,
      dimmed,
      ariaLabel: `第 ${q.number} 題，${statusText}${q.flagged ? '，已標記' : ''}`,
    }
  })
}

export function buildWrongBookSheetTiles(params: {
  exam?: ExamRecord | null
  wrongItems: WrongQuestionRecord[]
  flaggedOnly?: boolean
  showCorrected?: boolean
}): ReviewSheetTileItem[] {
  const { exam, wrongItems, flaggedOnly = false, showCorrected = true } = params

  if (exam) {
    const byId = new Map<string, WrongQuestionRecord>()
    const byNum = new Map<string, WrongQuestionRecord>()
    for (const w of wrongItems) {
      byId.set(w.questionId, w)
      byNum.set(w.questionNumber, w)
    }

    return exam.questions.map((q) => {
      const wrongItem = byId.get(q.id) ?? byNum.get(q.number)
      const isExcluded =
        q.type === 'handwritten_skip' || q.gradeResult?.verdict === 'excluded'
      const flagged = Boolean(wrongItem?.flagged ?? q.flagged)

      let state: ReviewSheetTileState = 'originally_ok'
      let subLabel = `✓ ${formatCompactAnswer(q.userAnswer, q)}`
      let statusText = '原本答對'

      if (isExcluded) {
        state = 'excluded'
        subLabel = q.type === 'handwritten_skip' ? '手寫' : '不計'
        statusText = q.type === 'handwritten_skip' ? '紙本手寫不計分' : '無解答不計分'
      } else if (wrongItem) {
        const userCompact = formatCompactAnswer(wrongItem.userAnswer, q)
        const correctCompact = formatCompactAnswer(wrongItem.correctAnswer, q)
        if (wrongItem.corrected) {
          state = 'corrected'
          subLabel = `✓訂 ${correctCompact}`
          statusText = '已訂正'
        } else if (q.gradeResult?.verdict === 'partial') {
          state = 'partial'
          subLabel = `${userCompact}→${correctCompact}`
          statusText = '部分得分・待訂正'
        } else if (!isAnswerFilled(wrongItem.userAnswer)) {
          state = 'unanswered'
          subLabel = `—→${correctCompact}`
          statusText = '未作答・待訂正'
        } else {
          state = 'wrong'
          subLabel = `${userCompact}→${correctCompact}`
          statusText = '待訂正'
        }
      } else if (q.gradeResult?.verdict === 'needs_manual') {
        state = 'needs_manual'
        subLabel = `? ${formatCompactAnswer(q.userAnswer, q)}`
        statusText = '待人工確認'
      }

      const dimmed = flaggedOnly
        ? !flagged
        : !showCorrected && Boolean(wrongItem?.corrected)

      return {
        id: q.id,
        number: q.number,
        isMulti: q.type === 'multi',
        flagged,
        state,
        subLabel,
        dimmed,
        ariaLabel: `第 ${q.number} 題，${statusText}${flagged ? '，已標記' : ''}`,
      }
    })
  }

  // Fallback for orphan wrong questions without a matching ExamRecord
  return wrongItems
    .filter((w) => showCorrected || !w.corrected)
    .sort((a, b) =>
      a.questionNumber.localeCompare(b.questionNumber, undefined, { numeric: true }),
    )
    .map((item) => {
      const syntheticQ = { subFields: item.subFields, type: item.questionType }
      const userCompact = formatCompactAnswer(item.userAnswer, syntheticQ)
      const correctCompact = formatCompactAnswer(item.correctAnswer, syntheticQ)
      const flagged = Boolean(item.flagged)

      let state: ReviewSheetTileState = 'wrong'
      let subLabel = `${userCompact}→${correctCompact}`
      let statusText = '待訂正'

      if (item.corrected) {
        state = 'corrected'
        subLabel = `✓訂 ${correctCompact}`
        statusText = '已訂正'
      } else if (!isAnswerFilled(item.userAnswer)) {
        state = 'unanswered'
        subLabel = `—→${correctCompact}`
        statusText = '未作答・待訂正'
      }

      return {
        id: item.questionId,
        number: item.questionNumber,
        isMulti: item.questionType === 'multi',
        flagged,
        state,
        subLabel,
        dimmed: flaggedOnly && !flagged,
        ariaLabel: `第 ${item.questionNumber} 題，${statusText}${flagged ? '，已標記' : ''}`,
      }
    })
}

