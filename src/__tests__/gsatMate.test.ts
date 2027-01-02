import 'fake-indexeddb/auto'
import { beforeEach, describe, expect, it } from 'vitest'
import {
  createQuestion,
  createUid,
  EXAM_TEMPLATES,
  getDefaultManualScores,
  getOptionLabels,
} from '../data/subjects'
import {
  appendQuestionToExam,
  canDeleteQuestionFromExam,
  clearAllData,
  createExam,
  db,
  DEFAULT_SETTINGS,
  deleteExam,
  deleteQuestionFromExam,
  exportAllDataAsJson,
  gradeAndPersistExam,
  importDataFromJson,
  seedSampleVerificationData,
  setManualGradeOverride,
  toggleQuestionFlag,
  updateExamManualScores,
  updateQuestionConfigInExam,
  updateQuestionCorrectAnswer,
  updateQuestionScoring,
  updateQuestionUserAnswer,
  updateWrongQuestion,
} from '../db/database'
import {
  computeOutboundDiffs,
  reconcileExamsSnapshot,
  reconcileSettingsSnapshot,
  reconcileWrongsSnapshot,
  serializeExamDoc,
  serializeSettingsDoc,
  serializeWrongDoc,
} from '../cloud/syncMerge'
import type { DeletedRecord, ExamRecord, WrongQuestionRecord } from '../types/exam'
import {
  buildExamResultSheetTiles,
  buildWrongBookSheetTiles,
  computeCeecMultiPoints,
  formatCompactAnswer,
  gradeExam,
  isQuestionAnswerComplete,
} from '../utils/gradingEngine'
import { compareMathAnswers, joinFractionInput, splitFractionInput } from '../utils/mathEngine'
import {
  computeSubjectRecommendations,
  toggleTargetSubject,
} from '../utils/studyRecommendation'

describe('Math Normalization & Comparison Engine', () => {
  it('distinguishes positive, negative, and plus-minus signs strictly', () => {
    expect(compareMathAnswers('-3', '3', true).verdict).toBe('wrong')
    expect(compareMathAnswers('3', '-3', true).verdict).toBe('wrong')
    expect(compareMathAnswers('-3', '−3', true).verdict).toBe('correct')
    expect(compareMathAnswers('+5', '5', true).verdict).toBe('correct')
    expect(compareMathAnswers('±3', '±3', true).verdict).toBe('correct')
    expect(compareMathAnswers('±3', '3', true).verdict).toBe('wrong')
    expect(compareMathAnswers('±3', '-3', true).verdict).toBe('wrong')
  })

  it('compares equivalent fractions and decimals accurately', () => {
    expect(compareMathAnswers('2/4', '1/2', true).verdict).toBe('correct')
    expect(compareMathAnswers('0.5', '1/2', true).verdict).toBe('correct')
    expect(compareMathAnswers('2.5', '5/2', true).verdict).toBe('correct')
    expect(compareMathAnswers('-3/4', '-0.75', true).verdict).toBe('correct')
    expect(compareMathAnswers('-6/8', '-3/4', true).verdict).toBe('correct')
    expect(compareMathAnswers('3/2', '1.5', true).verdict).toBe('correct')
    // Strict mode distinguishes unreduced fractions
    expect(compareMathAnswers('2/4', '1/2', false).verdict).toBe('wrong')
    expect(compareMathAnswers('1/2', '1/2', false).verdict).toBe('correct')
  })

  it('normalizes and compares quadratic radicals cleanly', () => {
    expect(compareMathAnswers('√3', '√3', true).verdict).toBe('correct')
    expect(compareMathAnswers('-2√5', '-√20', true).verdict).toBe('correct')
    expect(compareMathAnswers('√12', '2√3', true).verdict).toBe('correct')
    expect(compareMathAnswers('1/√2', '√2/2', true).verdict).toBe('correct')
    expect(compareMathAnswers('(2√3)/4', '√3/2', true).verdict).toBe('correct')
    expect(compareMathAnswers('√3', '-√3', true).verdict).toBe('wrong')
  })

  it('falls back to manual confirmation for complex symbolic expressions without false wrong', () => {
    const res = compareMathAnswers('(1+√2)/2', '0.5+√2/2', true)
    expect(res.verdict).toBe('needs_manual')
    expect(compareMathAnswers('', '1/2', true).verdict).toBe('unanswered')
  })

  it('splits and joins fraction inputs accurately', () => {
    expect(splitFractionInput('-3/4')).toEqual({ sign: '-', numerator: '3', denominator: '4' })
    expect(splitFractionInput('±5/2')).toEqual({ sign: '±', numerator: '5', denominator: '2' })
    expect(joinFractionInput('-', '3', '4')).toBe('-3/4')
    expect(joinFractionInput('±', '√3', '2')).toBe('±√3/2')
  })
})

describe('Subject-Specific Grading: Chinese, English, Math A/B, Science', () => {
  it('A. Chinese: supports A-D single, A-E single/multi, and skips handwritten', () => {
    expect(getOptionLabels(4)).toEqual(['A', 'B', 'C', 'D'])
    expect(getOptionLabels(5)).toEqual(['A', 'B', 'C', 'D', 'E'])

    const exam: ExamRecord = {
      id: createUid('zh'),
      subject: 'chinese',
      title: '國綜測試',
      examDate: '2026-01-18',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 5400,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [
        {
          ...createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 }),
          userAnswer: { kind: 'single', choice: 'D' },
          correctAnswer: { kind: 'single', choice: 'D' },
        },
        {
          ...createQuestion({ number: '2', type: 'single', optionCount: 5, points: 2 }),
          userAnswer: { kind: 'single', choice: 'E' },
          correctAnswer: { kind: 'single', choice: 'E' },
        },
        {
          ...createQuestion({ number: '3', type: 'multi', optionCount: 5, points: 4 }),
          userAnswer: { kind: 'multi', choices: ['A', 'C', 'E'] },
          correctAnswer: { kind: 'multi', choices: ['A', 'C', 'E'] },
        },
        createQuestion({ number: '4', type: 'handwritten_skip' }),
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    const graded = gradeExam(exam)
    expect(graded.summary?.scoredQuestions).toBe(3)
    expect(graded.summary?.excludedQuestions).toBe(1)
    expect(graded.summary?.earnedPoints).toBe(8)
    expect(graded.summary?.maxPoints).toBe(8)
    expect(graded.summary?.accuracy).toBe(100)
  })

  it('B. English: supports A-D single and A-L 12-option matching', () => {
    expect(getOptionLabels(12)).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
      'H',
      'I',
      'J',
      'K',
      'L',
    ])

    const exam: ExamRecord = {
      id: createUid('en'),
      subject: 'english',
      title: '英文 A-L 配對測試',
      examDate: '2026-01-18',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [
        {
          ...createQuestion({ number: '1', type: 'single', optionCount: 4, points: 1 }),
          userAnswer: { kind: 'single', choice: 'B' },
          correctAnswer: { kind: 'single', choice: 'B' },
        },
        {
          ...createQuestion({ number: '21', type: 'single', optionCount: 12, points: 1 }),
          userAnswer: { kind: 'single', choice: 'L' },
          correctAnswer: { kind: 'single', choice: 'L' },
        },
        {
          ...createQuestion({ number: '22', type: 'single', optionCount: 12, points: 1 }),
          userAnswer: null, // Unanswered must NOT be marked correct
          correctAnswer: { kind: 'single', choice: 'K' },
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    const graded = gradeExam(exam)
    expect(graded.summary?.correctCount).toBe(2)
    expect(graded.summary?.unansweredCount).toBe(1)
    expect(graded.summary?.earnedPoints).toBe(2)
  })

  it('C. Math A/B: supports CEEC partial multi-choice & multi-field fill-in', () => {
    // N=5, points=5, 1 mismatch -> 3 points; 2 mismatches -> 1 point; 3 mismatches -> 0
    expect(computeCeecMultiPoints(['A', 'C'], ['A', 'C', 'E'], 5, 5)).toBe(3)
    expect(computeCeecMultiPoints(['A', 'B'], ['A', 'C', 'E'], 5, 5)).toBe(0)
    expect(computeCeecMultiPoints(['A', 'B', 'C', 'E'], ['A', 'C', 'E'], 5, 5)).toBe(3)

    const exam: ExamRecord = {
      id: createUid('ma'),
      subject: 'mathA',
      title: '數學 A 多欄位與根號測試',
      examDate: '2026-01-17',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 6000,
      elapsedSec: 1200,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: [
        {
          ...createQuestion({ number: '1', type: 'single', optionCount: 5, points: 5 }),
          userAnswer: { kind: 'single', choice: 'A' },
          correctAnswer: { kind: 'single', choice: 'A' },
        },
        {
          ...createQuestion({ number: '7', type: 'multi', optionCount: 5, points: 5 }),
          userAnswer: { kind: 'multi', choices: ['A', 'C'] },
          correctAnswer: { kind: 'multi', choices: ['A', 'C', 'E'] },
        },
        {
          ...createQuestion({
            number: '13',
            type: 'math_fill',
            points: 5,
            subFields: [
              { id: '13-1', label: '13-1' },
              { id: '13-2', label: '13-2' },
              { id: '13-3', label: '13-3' },
            ],
          }),
          userAnswer: {
            kind: 'math_fill',
            fields: { '13-1': '-3', '13-2': '2/4', '13-3': '-2√5' },
          },
          correctAnswer: {
            kind: 'math_fill',
            fields: { '13-1': '-3', '13-2': '1/2', '13-3': '-√20' },
          },
        },
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    const graded = gradeExam(exam)
    expect(graded.questions[0].gradeResult?.verdict).toBe('correct')
    expect(graded.questions[1].gradeResult?.verdict).toBe('partial')
    expect(graded.questions[1].gradeResult?.earnedPoints).toBe(3)
    expect(graded.questions[2].gradeResult?.verdict).toBe('correct')
    expect(graded.summary?.earnedPoints).toBe(13)
    expect(graded.summary?.maxPoints).toBe(15)
  })

  it('D. Science: supports A-F choices and ignores handwritten mixed sub-questions', () => {
    const exam: ExamRecord = {
      id: createUid('sc'),
      subject: 'science',
      title: '自然混合題測試',
      examDate: '2026-01-17',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [
        {
          ...createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 }),
          userAnswer: { kind: 'single', choice: 'C' },
          correctAnswer: { kind: 'single', choice: 'C' },
        },
        {
          ...createQuestion({ number: '39', type: 'multi', optionCount: 6, points: 2 }),
          userAnswer: { kind: 'multi', choices: ['A', 'D', 'F'] },
          correctAnswer: { kind: 'multi', choices: ['A', 'D', 'F'] },
        },
        createQuestion({ number: '40', type: 'handwritten_skip', section: '手寫繪圖' }),
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    const graded = gradeExam(exam)
    expect(graded.summary?.scoredQuestions).toBe(2)
    expect(graded.summary?.excludedQuestions).toBe(1)
    expect(graded.questions[2].gradeResult?.verdict).toBe('excluded')
    expect(graded.summary?.earnedPoints).toBe(4)
  })

  it('has valid built-in 115 GSAT templates for all 5 subjects', () => {
    const subjectsCovered = new Set(EXAM_TEMPLATES.map((t) => t.subject))
    expect([...subjectsCovered].sort()).toEqual(['chinese', 'english', 'mathA', 'mathB', 'science'])
    for (const tmpl of EXAM_TEMPLATES) {
      expect(tmpl.buildQuestions().length).toBeGreaterThan(0)
    }
  })
})

describe('IndexedDB (Dexie) Persistence, Wrong Bank & JSON Backup/Restore', () => {
  beforeEach(async () => {
    await clearAllData()
  })

  it('auto-saves answers, resumes progress, grades, tracks wrong questions with exam context, and supports manual override', async () => {
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 5 })
    const q2 = createQuestion({
      number: '13',
      type: 'math_fill',
      points: 5,
      subFields: [{ id: '13-1', label: '13-1' }],
    })

    const exam: ExamRecord = {
      id: 'exam_e2e_1',
      subject: 'mathB',
      title: '115 數B 全國模考',
      examDate: '2026-01-19',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 6000,
      elapsedSec: 300,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    await createExam(exam)
    // Simulate answering Q1 and Q2 (Q2 has compound radical needing manual check)
    await updateQuestionUserAnswer('exam_e2e_1', q1.id, { kind: 'single', choice: 'A' }, 1)
    await updateQuestionUserAnswer(
      'exam_e2e_1',
      q2.id,
      { kind: 'math_fill', fields: { '13-1': '(1+√2)/2' } },
      1,
    )

    // Re-read from IndexedDB (simulating closing & reopening app)
    const resumed = await db.exams.get('exam_e2e_1')
    expect(resumed?.currentQuestionIndex).toBe(1)
    expect(resumed?.questions[0].userAnswer).toEqual({ kind: 'single', choice: 'A' })

    // Enter standard answers (Q1 wrong, Q2 needs manual confirmation)
    await updateQuestionCorrectAnswer('exam_e2e_1', q1.id, { kind: 'single', choice: 'C' })
    await updateQuestionCorrectAnswer('exam_e2e_1', q2.id, {
      kind: 'math_fill',
      fields: { '13-1': '0.5+√2/2' },
    })

    const graded = await gradeAndPersistExam('exam_e2e_1')
    expect(graded?.summary?.wrongCount).toBe(1)
    expect(graded?.summary?.needsManualCount).toBe(1)

    // Verify wrong question preserves source exam metadata
    const wrongs = await db.wrongQuestions.toArray()
    expect(wrongs).toHaveLength(1)
    expect(wrongs[0].examTitle).toBe('115 數B 全國模考')
    expect(wrongs[0].examDate).toBe('2026-01-19')
    expect(wrongs[0].subject).toBe('mathB')

    // Manual confirmation marks Q2 correct
    const afterOverride = await setManualGradeOverride('exam_e2e_1', q2.id, 'correct')
    expect(afterOverride?.summary?.correctCount).toBe(1)
    expect(afterOverride?.summary?.earnedPoints).toBe(5)

    // Mark wrong question corrected
    await updateWrongQuestion(wrongs[0].id, { corrected: true })
    const updatedWrong = await db.wrongQuestions.get(wrongs[0].id)
    expect(updatedWrong?.corrected).toBe(true)
  })

  it('exports full JSON backup, clears DB, and restores cleanly', async () => {
    const seededCount = await seedSampleVerificationData()
    expect(seededCount).toBe(4)

    const examsBefore = await db.exams.toArray()
    const wrongsBefore = await db.wrongQuestions.toArray()
    expect(examsBefore).toHaveLength(4)
    expect(wrongsBefore.length).toBeGreaterThan(0)

    const exportedJson = await exportAllDataAsJson()
    await clearAllData()
    expect(await db.exams.count()).toBe(0)
    expect(await db.wrongQuestions.count()).toBe(0)

    const imported = await importDataFromJson(exportedJson, 'replace')
    expect(imported.examsImported).toBe(4)
    expect(imported.wrongsImported).toBe(wrongsBefore.length)
    expect(await db.exams.count()).toBe(4)
    expect(await db.wrongQuestions.count()).toBe(wrongsBefore.length)
  })

  it('supports live Science single <-> multi <-> handwritten switching without losing answers and appends extra questions', async () => {
    const scienceTmpl = EXAM_TEMPLATES.find((t) => t.id === 'science_115_official')!
    const questions = scienceTmpl.buildQuestions()
    expect(questions).toHaveLength(56) // 115 GSAT official Science total = 56 questions

    const exam: ExamRecord = {
      id: 'exam_science_dynamic',
      subject: 'science',
      title: '115 自然混排實測',
      examDate: '2026-01-17',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 6600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    await createExam(exam)

    // Student answers Q3 as single 'A', then notices paper says "應選2項" -> switches to multi!
    const q3 = questions[2]
    await updateQuestionUserAnswer(exam.id, q3.id, { kind: 'single', choice: 'A' }, 2)
    const afterSwitch = await updateQuestionConfigInExam(exam.id, q3.id, {
      type: 'multi',
      optionCount: 6,
    })
    expect(afterSwitch?.questions[2].type).toBe('multi')
    expect(afterSwitch?.questions[2].optionCount).toBe(6)
    // Existing choice 'A' must be preserved as ['A']!
    expect(afterSwitch?.questions[2].userAnswer).toEqual({ kind: 'multi', choices: ['A'] })

    // Student adds 'F' -> ['A', 'F'] and enters correct answer ['A', 'F']
    await updateQuestionUserAnswer(exam.id, q3.id, { kind: 'multi', choices: ['A', 'F'] }, 2)
    await updateQuestionCorrectAnswer(exam.id, q3.id, { kind: 'multi', choices: ['A', 'F'] })

    // Student marks Q40 as handwritten_skip mid-exam
    const q40 = questions[39]
    await updateQuestionConfigInExam(exam.id, q40.id, { type: 'handwritten_skip' })

    // Paper happens to have 57 questions -> append Q57
    const afterAppend = await appendQuestionToExam(exam.id)
    expect(afterAppend?.questions).toHaveLength(57)
    expect(afterAppend?.questions[56].number).toBe('57')

    const graded = await gradeAndPersistExam(exam.id)
    expect(graded?.questions[2].gradeResult?.verdict).toBe('correct')
    expect(graded?.questions[2].gradeResult?.earnedPoints).toBe(2)
    expect(graded?.questions[39].gradeResult?.verdict).toBe('excluded')
  })
})

describe('115 GSAT Official Option Labels & Persistent Screen-Off Timer', () => {
  it('uses numeric 1–5 options for Math A/B and alphabetic A–L for Chinese/English/Science', async () => {
    const { getOptionLabels, getOptionStyleForSubject } = await import('../data/subjects')

    expect(getOptionStyleForSubject('mathA')).toBe('numeric')
    expect(getOptionStyleForSubject('mathB')).toBe('numeric')
    expect(getOptionStyleForSubject('chinese')).toBe('alpha')
    expect(getOptionStyleForSubject('english')).toBe('alpha')
    expect(getOptionStyleForSubject('science')).toBe('alpha')

    expect(getOptionLabels(5, getOptionStyleForSubject('mathA'))).toEqual([
      '1',
      '2',
      '3',
      '4',
      '5',
    ])
    expect(getOptionLabels(4, getOptionStyleForSubject('chinese'))).toEqual(['A', 'B', 'C', 'D'])
    expect(getOptionLabels(10, getOptionStyleForSubject('english'))).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
      'G',
      'H',
      'I',
      'J',
    ])
    expect(getOptionLabels(6, getOptionStyleForSubject('science'))).toEqual([
      'A',
      'B',
      'C',
      'D',
      'E',
      'F',
    ])
  })

  it('preserves numeric 1–5 answers when toggling single/multi on Math A and computes screen-off timer elapsed seconds', async () => {
    const { computeExamElapsedSec, saveExam, updateExamTimerState } = await import('../db/database')

    const exam: ExamRecord = {
      id: createUid('test_math_num'),
      subject: 'mathA',
      title: '115 數 A 數字選項與背景計時測試',
      examDate: '2026-12-18',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 6000,
      elapsedSec: 120,
      timerRunningSince: 1_000_000,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: [
        createQuestion({ number: '1', type: 'single', optionCount: 5, points: 5 }),
      ],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    await saveExam(exam)
    // Simulate 300 seconds (5 minutes) passing while screen is off or tab reloaded
    expect(computeExamElapsedSec(exam, 1_300_000)).toBe(420)

    // Verify numeric choice '3' survives single -> multi toggle
    const q1 = exam.questions[0]
    await updateQuestionUserAnswer(exam.id, q1.id, { kind: 'single', choice: '3' }, 0)
    const toggled = await updateQuestionConfigInExam(exam.id, q1.id, { type: 'multi' })
    expect(toggled?.questions[0].userAnswer).toEqual({ kind: 'multi', choices: ['3'] })

    // Verify atomic timer state update doesn't clobber answers
    await updateExamTimerState(exam.id, { elapsedSec: 420, timerRunningSince: null })
    const reloaded = await db.exams.get(exam.id)
    expect(reloaded?.elapsedSec).toBe(420)
    expect(reloaded?.timerRunningSince).toBeNull()
    expect(reloaded?.questions[0].userAnswer).toEqual({ kind: 'multi', choices: ['3'] })
  })

  it('starts Math A/B fill-in questions with 1 flexible field and supports live sub-field resizing without losing answers', async () => {
    const { buildMathSubFields, getTemplatesForSubject } = await import('../data/subjects')
    const { saveExam } = await import('../db/database')

    const mathAQs = getTemplatesForSubject('mathA')[0].buildQuestions()
    const fillQs = mathAQs.filter((q) => q.type === 'math_fill')
    expect(fillQs.length).toBeGreaterThanOrEqual(5)
    for (const fq of fillQs) {
      expect(fq.subFields).toHaveLength(1)
    }

    const q13 = fillQs[0]
    const exam: ExamRecord = {
      id: createUid('test_math_blanks'),
      subject: 'mathA',
      title: '數學選填動態欄數測試',
      examDate: '2026-12-18',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: [q13],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await saveExam(exam)

    // Enter answer in field 1 ('-3'), then expand to 3 fields -> field 1 stays '-3'
    await updateQuestionUserAnswer(exam.id, q13.id, { kind: 'math_fill', fields: { '13-1': '-3' } }, 0)
    const expanded = await updateQuestionConfigInExam(exam.id, q13.id, {
      subFields: buildMathSubFields('13', 3),
    })
    expect(expanded?.questions[0].subFields).toHaveLength(3)
    expect(expanded?.questions[0].userAnswer).toEqual({
      kind: 'math_fill',
      fields: { '13-1': '-3' },
    })

    // Fill all 3 fields, then shrink to 2 fields -> 13-1 & 13-2 kept, 13-3 pruned cleanly
    await updateQuestionUserAnswer(
      exam.id,
      q13.id,
      { kind: 'math_fill', fields: { '13-1': '-3', '13-2': '2/4', '13-3': '9' } },
      0,
    )
    const shrunk = await updateQuestionConfigInExam(exam.id, q13.id, {
      subFields: buildMathSubFields('13', 2),
    })
    expect(shrunk?.questions[0].subFields).toHaveLength(2)
    expect(shrunk?.questions[0].userAnswer).toEqual({
      kind: 'math_fill',
      fields: { '13-1': '-3', '13-2': '2/4' },
    })

    await updateQuestionCorrectAnswer(exam.id, q13.id, {
      kind: 'math_fill',
      fields: { '13-1': '-3', '13-2': '1/2' },
    })
    const graded = await gradeAndPersistExam(exam.id)
    expect(graded?.questions[0].gradeResult?.verdict).toBe('correct')
  })

  it('excludes missing-answer-key questions on 68-Q legacy Science exam and computes proportional 128-point score', async () => {
    const { getTemplatesForSubject } = await import('../data/subjects')
    const { saveExam } = await import('../db/database')

    const legacyTemplate = getTemplatesForSubject('science').find(
      (t) => t.id === 'science_legacy_68',
    )
    expect(legacyTemplate).toBeDefined()

    const questions = legacyTemplate!.buildQuestions()
    expect(questions).toHaveLength(68)

    // Only 49 of 68 questions exist in current syllabus (Q1..Q49 have standard answers, Q50..Q68 have none)
    // Student gets 39 right, 8 wrong, 2 unanswered among the 49 valid questions
    for (let i = 0; i < 49; i += 1) {
      questions[i].correctAnswer = { kind: 'single', choice: 'A' }
      if (i < 39) {
        questions[i].userAnswer = { kind: 'single', choice: 'A' }
      } else if (i < 47) {
        questions[i].userAnswer = { kind: 'single', choice: 'B' }
      }
      // i = 47, 48 left unanswered by student
    }

    const exam: ExamRecord = {
      id: createUid('test_sci_68'),
      subject: 'science',
      title: '刷霸 第 3 回',
      bookName: '刷霸',
      roundNumber: 3,
      examDate: '2026-12-19',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 110 * 60,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions,
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }

    await saveExam(exam)
    const graded = await gradeAndPersistExam(exam.id)

    expect(graded?.summary?.totalQuestions).toBe(68)
    expect(graded?.summary?.scoredQuestions).toBe(49)
    expect(graded?.summary?.excludedQuestions).toBe(19)
    expect(graded?.summary?.correctCount).toBe(39)
    expect(graded?.summary?.wrongCount).toBe(8)
    expect(graded?.summary?.unansweredCount).toBe(2)
    expect(graded?.summary?.earnedPoints).toBe(78)
    expect(graded?.summary?.maxPoints).toBe(98)
    // Proportional 128-point score: (78 / (49 * 2)) * 128 = 101.877... -> 101.9
    expect(graded?.summary?.scaledMaxPoints).toBe(128)
    expect(graded?.summary?.scaledScore).toBe(101.9)

    // Only the 10 real wrong/unanswered questions enter wrong bank (NOT the 19 out-of-syllabus ones)
    const wrongs = await db.wrongQuestions.where('examId').equals(exam.id).toArray()
    expect(wrongs).toHaveLength(10)
    expect(wrongs[0].bookName).toBe('刷霸')
    expect(wrongs[0].roundNumber).toBe(3)
  })

  it('infers workbook name and round number from both legacy titles and custom presets', async () => {
    const { inferWorkbookMeta } = await import('../utils/gradingEngine')
    const { getSettings, updateSettings } = await import('../db/database')

    expect(inferWorkbookMeta('刷霸 8')).toEqual({
      bookName: '刷霸',
      roundNumber: 8,
      roundLabel: '第 8 回',
    })
    expect(inferWorkbookMeta('刷霸 第 9 回')).toEqual({
      bookName: '刷霸',
      roundNumber: 9,
      roundLabel: '第 9 回',
    })
    expect(inferWorkbookMeta('北區模擬考')).toEqual({
      bookName: '北區模擬考',
    })

    await updateSettings({ customTitlePresets: ['刷霸', '大滿貫'] })
    const saved = await getSettings()
    expect(saved.customTitlePresets).toEqual(['刷霸', '大滿貫'])
  })

  it('auto-upgrades already-graded legacy Science exams with new exclusion, 128-pt scaling, and workbook metadata while preserving corrected flags', async () => {
    const { saveExam, syncAndRegradeExistingExams } = await import('../db/database')

    // Simulate an old pre-upgrade graded 4-question Science exam where Q3 & Q4 had NO standard answer
    // and were previously saved as "unanswered" + dumped into wrongQuestions, with no scaledScore
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }
    q1.gradeResult = { verdict: 'correct', earnedPoints: 2, maxPoints: 2 }

    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 5, points: 2 })
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }
    q2.gradeResult = { verdict: 'wrong', earnedPoints: 0, maxPoints: 2 }

    const q3 = createQuestion({ number: '3', type: 'single', optionCount: 5, points: 2 })
    q3.gradeResult = { verdict: 'unanswered', earnedPoints: 0, maxPoints: 2 }

    const legacyExam: ExamRecord = {
      id: createUid('legacy_sci'),
      subject: 'science',
      title: '刷霸 2',
      examDate: '2026-12-10',
      status: 'graded',
      timerEnabled: true,
      timerDurationSec: 6600,
      elapsedSec: 3000,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2, q3],
      summary: {
        totalQuestions: 3,
        scoredQuestions: 3,
        excludedQuestions: 0,
        answeredCount: 2,
        correctCount: 1,
        partialCount: 0,
        wrongCount: 1,
        unansweredCount: 1,
        needsManualCount: 0,
        accuracy: 33.3,
        earnedPoints: 2,
        maxPoints: 6,
      },
      createdAt: 1000,
      updatedAt: 2000,
      gradedAt: 2000,
    }

    await saveExam(legacyExam)
    await db.wrongQuestions.bulkPut([
      {
        id: `${legacyExam.id}_${q2.id}`,
        examId: legacyExam.id,
        questionId: q2.id,
        subject: 'science',
        examTitle: '刷霸 2',
        examDate: '2026-12-10',
        questionNumber: '2',
        questionType: 'single',
        optionCount: 5,
        userAnswer: q2.userAnswer,
        correctAnswer: q2.correctAnswer,
        corrected: true, // User already corrected Q2!
        removed: false,
        createdAt: 2000,
        updatedAt: 2000,
      },
      {
        id: `${legacyExam.id}_${q3.id}`,
        examId: legacyExam.id,
        questionId: q3.id,
        subject: 'science',
        examTitle: '刷霸 2',
        examDate: '2026-12-10',
        questionNumber: '3',
        questionType: 'single',
        optionCount: 5,
        userAnswer: null,
        correctAnswer: null,
        corrected: false,
        removed: false,
        createdAt: 2000,
        updatedAt: 2000,
      },
    ])

    const updatedCount = await syncAndRegradeExistingExams()
    expect(updatedCount).toBeGreaterThanOrEqual(1)

    const upgraded = await db.exams.get(legacyExam.id)
    expect(upgraded?.bookName).toBe('刷霸')
    expect(upgraded?.roundNumber).toBe(2)
    expect(upgraded?.summary?.scoredQuestions).toBe(2)
    expect(upgraded?.summary?.excludedQuestions).toBe(1)
    expect(upgraded?.summary?.earnedPoints).toBe(2)
    expect(upgraded?.summary?.maxPoints).toBe(4)
    expect(upgraded?.summary?.scaledScore).toBe(64)
    expect(upgraded?.summary?.scaledMaxPoints).toBe(128)

    // Ghost wrong Q3 removed, real wrong Q2 kept with corrected=true and bookName='刷霸'
    const wrongs = await db.wrongQuestions.where('examId').equals(legacyExam.id).toArray()
    expect(wrongs).toHaveLength(1)
    expect(wrongs[0].questionNumber).toBe('2')
    expect(wrongs[0].corrected).toBe(true)
    expect(wrongs[0].bookName).toBe('刷霸')
    expect(wrongs[0].roundNumber).toBe(2)
  })

  it('verifies 10-year GSAT template point totals and manual handwritten/essay/translation score calculation', async () => {
    const objSum = (id: string) => {
      const t = EXAM_TEMPLATES.find((tmpl) => tmpl.id === id)!
      expect(t).toBeDefined()
      return t
        .buildQuestions()
        .filter((q) => q.includeInScore && q.type !== 'handwritten_skip')
        .reduce((s, q) => s + q.points, 0)
    }
    const manSum = (subject: ExamRecord['subject'], id: string) =>
      getDefaultManualScores(subject, id)
        .filter((m) => m.includeInTotal !== false)
        .reduce((s, m) => s + m.maxPoints, 0)

    // 111-115 & 106-110 official full-score checks
    expect(objSum('chinese_115_official') + manSum('chinese', 'chinese_115_official')).toBe(100)
    expect(objSum('chinese_legacy_42')).toBe(100)
    expect(objSum('english_115_official') + manSum('english', 'english_115_official')).toBe(100)
    expect(objSum('english_legacy_56') + manSum('english', 'english_legacy_56')).toBe(100)
    expect(objSum('mathA_115_official') + manSum('mathA', 'mathA_115_official')).toBe(100)
    expect(objSum('mathB_115_official') + manSum('mathB', 'mathB_115_official')).toBe(100)
    expect(objSum('mathA_legacy_20')).toBe(100)
    expect(objSum('mathB_legacy_20')).toBe(100)

    // Manual score entry on graded English exam
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }

    const exam: ExamRecord = {
      id: createUid('exam'),
      subject: 'english',
      title: '115 英文模考',
      examDate: '2026-12-19',
      status: 'in_progress',
      templateId: 'english_115_official',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: [q1],
      manualScores: getDefaultManualScores('english', 'english_115_official'),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(exam)
    const graded = await gradeAndPersistExam(exam.id)
    // Unentered manual scores (null) must NOT inflate maxPoints
    expect(graded?.summary?.earnedPoints).toBe(2)
    expect(graded?.summary?.maxPoints).toBe(2)
    expect(graded?.summary?.manualMaxPoints).toBe(0)

    // Enter 中譯英 6.5/8 and 英文作文 16/20, leave 混合非選 null
    const updatedManual = getDefaultManualScores('english', 'english_115_official').map((m) =>
      m.id === 'en_translation'
        ? { ...m, earnedPoints: 6.5 }
        : m.id === 'en_essay'
          ? { ...m, earnedPoints: 16 }
          : m,
    )
    const afterManual = await updateExamManualScores(exam.id, updatedManual)
    expect(afterManual?.summary?.objectiveEarnedPoints).toBe(2)
    expect(afterManual?.summary?.objectiveMaxPoints).toBe(2)
    expect(afterManual?.summary?.manualEarnedPoints).toBe(22.5)
    expect(afterManual?.summary?.manualMaxPoints).toBe(28)
    expect(afterManual?.summary?.earnedPoints).toBe(24.5)
    expect(afterManual?.summary?.maxPoints).toBe(30)
  })

  it('supports per-question custom deduction, point weight adjustment, wrong-bank sync, and reset to auto', async () => {
    const q1 = createQuestion({ number: '25', type: 'multi', optionCount: 5, points: 4 })
    q1.userAnswer = { kind: 'multi', choices: ['A', 'B'] }
    q1.correctAnswer = { kind: 'multi', choices: ['A', 'C', 'D'] } // 0 pts auto (3 wrong options)

    const exam: ExamRecord = {
      id: createUid('exam'),
      subject: 'chinese',
      title: '115 國綜模考',
      examDate: '2026-12-19',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 5400,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(exam)
    const initial = await gradeAndPersistExam(exam.id)
    expect(initial?.questions[0].gradeResult?.verdict).toBe('wrong')
    expect(initial?.summary?.earnedPoints).toBe(0)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(1)

    // Custom deduction: deduct 1.5 out of 4 -> 2.5 earned (partial)
    const afterPartial = await updateQuestionScoring(exam.id, q1.id, { manualDeduction: 1.5 })
    expect(afterPartial?.questions[0].gradeResult?.verdict).toBe('partial')
    expect(afterPartial?.questions[0].gradeResult?.earnedPoints).toBe(2.5)
    expect(afterPartial?.questions[0].gradeResult?.manualDeduction).toBe(1.5)
    expect(afterPartial?.summary?.earnedPoints).toBe(2.5)

    // Persists through re-grade
    const regraded = await gradeAndPersistExam(exam.id)
    expect(regraded?.questions[0].gradeResult?.earnedPoints).toBe(2.5)
    expect(regraded?.questions[0].gradeResult?.manualDeduction).toBe(1.5)

    // Change weight to 5 with same deduction 1.5 -> 3.5 earned
    const afterWeight = await updateQuestionScoring(exam.id, q1.id, { points: 5 })
    expect(afterWeight?.questions[0].points).toBe(5)
    expect(afterWeight?.questions[0].gradeResult?.earnedPoints).toBe(3.5)
    expect(afterWeight?.summary?.maxPoints).toBe(5)

    // Deduct 0 -> full marks & removed from wrong bank
    const afterFull = await updateQuestionScoring(exam.id, q1.id, { manualDeduction: 0 })
    expect(afterFull?.questions[0].gradeResult?.verdict).toBe('correct')
    expect(afterFull?.questions[0].gradeResult?.earnedPoints).toBe(5)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(0)

    // Reset to automatic grading -> back to wrong & re-added to wrong bank
    const afterReset = await updateQuestionScoring(exam.id, q1.id, { manualDeduction: null })
    expect(afterReset?.questions[0].gradeResult?.verdict).toBe('wrong')
    expect(afterReset?.questions[0].gradeResult?.manualDeduction).toBeUndefined()
    expect(afterReset?.summary?.earnedPoints).toBe(0)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(1)

    // Editing the standard answer key clears stale manualDeduction so the new key takes effect
    await updateQuestionScoring(exam.id, q1.id, { manualDeduction: 0 })
    await updateQuestionCorrectAnswer(exam.id, q1.id, { kind: 'multi', choices: ['A', 'E'] })
    const afterKeyFix = await gradeAndPersistExam(exam.id)
    expect(afterKeyFix?.questions[0].gradeResult?.manualDeduction).toBeUndefined()
    expect(afterKeyFix?.questions[0].gradeResult?.verdict).toBe('wrong')

    // Legacy Math (1..13, A..G = 20 questions) appends question #21 matching UI button
    const legacyMathTmpl = EXAM_TEMPLATES.find((t) => t.id === 'mathA_legacy_20')!
    const legacyMathExam: ExamRecord = {
      id: createUid('exam'),
      subject: 'mathA',
      title: '108 學測數學',
      examDate: '2026-12-19',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: legacyMathTmpl.buildQuestions(),
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(legacyMathExam)
    const appended = await appendQuestionToExam(legacyMathExam.id)
    expect(appended?.questions[appended.questions.length - 1].number).toBe('21')
  })

  it('deletes questions safely before and after grading, syncs wrong bank and Science 128-pt scaling, and guards last question', async () => {
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 })
    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 5, points: 2 })
    const q3 = createQuestion({ number: '3', type: 'single', optionCount: 5, points: 2 })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }
    q3.userAnswer = { kind: 'single', choice: 'D' }
    q3.correctAnswer = { kind: 'single', choice: 'D' }

    const exam: ExamRecord = {
      id: createUid('exam_del'),
      subject: 'science',
      title: '自然刪題測試',
      examDate: '2026-12-20',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 0,
      currentQuestionIndex: 2, // pointing at last question q3
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2, q3],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(exam)

    // 1. Delete last question while in_progress -> clamps currentQuestionIndex from 2 to 1
    const afterInProgressDel = await deleteQuestionFromExam(exam.id, q3.id)
    expect(afterInProgressDel?.questions.map((q) => q.number)).toEqual(['1', '2'])
    expect(afterInProgressDel?.currentQuestionIndex).toBe(1)

    // 2. Grade exam: q1 right (2/2), q2 wrong (0/2) -> 2/4 = 50% -> Science scaled 64/128, 1 wrong record
    const graded = await gradeAndPersistExam(exam.id)
    expect(graded?.summary?.earnedPoints).toBe(2)
    expect(graded?.summary?.maxPoints).toBe(4)
    expect(graded?.summary?.scaledScore).toBe(64)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(1)

    // 3. Delete wrong question q2 after grading -> summary recomputed (2/2 = 100%, scaled 128) & wrong record deleted
    const afterGradedDel = await deleteQuestionFromExam(exam.id, q2.id)
    expect(afterGradedDel?.questions.map((q) => q.number)).toEqual(['1'])
    expect(afterGradedDel?.summary?.scoredQuestions).toBe(1)
    expect(afterGradedDel?.summary?.earnedPoints).toBe(2)
    expect(afterGradedDel?.summary?.maxPoints).toBe(2)
    expect(afterGradedDel?.summary?.accuracy).toBe(100)
    expect(afterGradedDel?.summary?.scaledScore).toBe(128)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(0)

    // 4. Attempting to delete the last remaining question is safely blocked
    const afterBlockedDel = await deleteQuestionFromExam(exam.id, q1.id)
    expect(afterBlockedDel?.questions).toHaveLength(1)
    expect(afterBlockedDel?.questions[0].id).toBe(q1.id)
  })

  it('auto re-grades, clears stale manual overrides, and syncs wrong bank when editing userAnswer after grading', async () => {
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 4, points: 2 })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }

    const exam: ExamRecord = {
      id: createUid('exam_edit_post'),
      subject: 'science',
      title: '批改後改作答測試',
      examDate: '2026-12-24',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 1200,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(exam)
    const graded = await gradeAndPersistExam(exam.id)
    expect(graded?.summary?.earnedPoints).toBe(2)
    expect(graded?.summary?.maxPoints).toBe(4)
    expect(graded?.summary?.scaledScore).toBe(64)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(1)

    // Apply a manual deduction on q2, then change q2's recorded userAnswer from B -> C (now correct!)
    await updateQuestionScoring(exam.id, q2.id, { manualDeduction: 1 })
    const fixed = await updateQuestionUserAnswer(exam.id, q2.id, { kind: 'single', choice: 'C' })
    expect(fixed?.status).toBe('graded')
    expect(fixed?.questions[1].userAnswer).toEqual({ kind: 'single', choice: 'C' })
    expect(fixed?.questions[1].gradeResult?.manualDeduction).toBeUndefined()
    expect(fixed?.questions[1].gradeResult?.verdict).toBe('correct')
    expect(fixed?.summary?.earnedPoints).toBe(4)
    expect(fixed?.summary?.accuracy).toBe(100)
    expect(fixed?.summary?.scaledScore).toBe(128)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(0)

    // Now change q1's recorded userAnswer from A -> D (now wrong!)
    const reverted = await updateQuestionUserAnswer(exam.id, q1.id, { kind: 'single', choice: 'D' })
    expect(reverted?.questions[0].gradeResult?.verdict).toBe('wrong')
    expect(reverted?.summary?.earnedPoints).toBe(2)
    expect(reverted?.summary?.accuracy).toBe(50)
    expect(reverted?.summary?.scaledScore).toBe(64)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(1)
  })

  it('keeps graded summary and wrong bank immediately synced on key/config/flag/append edits, guards last gradable question, and handles fraction/incomplete math edge cases', async () => {
    // 1. Fraction denominator-first input & stray operator guards
    expect(joinFractionInput('', '', '4')).toBe('/4')
    expect(splitFractionInput('/4')).toEqual({ sign: '', numerator: '', denominator: '4' })
    expect(compareMathAnswers('-', '-3', true).verdict).toBe('wrong')
    expect(compareMathAnswers('√', '√3', true).verdict).toBe('wrong')
    expect(compareMathAnswers('/4', '1/4', true).verdict).toBe('wrong')
    expect(compareMathAnswers('3/', '3/4', true).verdict).toBe('wrong')

    // 2. Multi-field completeness helper
    const multiFillQ = createQuestion({
      number: '13',
      type: 'math_fill',
      points: 5,
      subFields: [
        { id: '13-1', label: '13-1' },
        { id: '13-2', label: '13-2' },
      ],
    })
    expect(
      isQuestionAnswerComplete({ kind: 'math_fill', fields: { '13-1': '-3' } }, multiFillQ),
    ).toBe(false)
    expect(
      isQuestionAnswerComplete(
        { kind: 'math_fill', fields: { '13-1': '-3', '13-2': '1/2' } },
        multiFillQ,
      ),
    ).toBe(true)

    // 3. Post-grading sync for updateQuestionCorrectAnswer, updateQuestionConfigInExam, toggleQuestionFlag, appendQuestionToExam
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 })
    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 5, points: 2 })
    const hw = createQuestion({ number: '3', type: 'handwritten_skip' })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }

    const exam: ExamRecord = {
      id: createUid('exam_audit_sync'),
      subject: 'science',
      title: '自然同步與保護測試',
      examDate: '2026-12-24',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 500,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2, hw],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    await createExam(exam)
    await gradeAndPersistExam(exam.id)

    // Toggle flag after grading immediately updates wrongQuestions
    await toggleQuestionFlag(exam.id, q2.id)
    const wrongAfterFlag = await db.wrongQuestions.get(`${exam.id}_${q2.id}`)
    expect(wrongAfterFlag?.flagged).toBe(true)

    // Edit answer key on graded exam immediately re-grades & removes wrong record
    const afterKey = await updateQuestionCorrectAnswer(exam.id, q2.id, { kind: 'single', choice: 'B' })
    expect(afterKey?.summary?.earnedPoints).toBe(4)
    expect(afterKey?.summary?.accuracy).toBe(100)
    expect(await db.wrongQuestions.where('examId').equals(exam.id).count()).toBe(0)

    // Change config (points) on graded exam immediately re-grades & clears stale manualDeduction
    await updateQuestionScoring(exam.id, q1.id, { manualDeduction: 1 })
    const afterConfig = await updateQuestionConfigInExam(exam.id, q1.id, { points: 4 })
    expect(afterConfig?.questions[0].points).toBe(4)
    expect(afterConfig?.questions[0].gradeResult?.manualDeduction).toBeUndefined()
    expect(afterConfig?.summary?.maxPoints).toBe(6)
    expect(afterConfig?.summary?.earnedPoints).toBe(6)

    // Append question to graded exam immediately updates totalQuestions & excludedQuestions
    const afterAppend = await appendQuestionToExam(exam.id, '4')
    expect(afterAppend?.summary?.totalQuestions).toBe(4)
    expect(afterAppend?.summary?.excludedQuestions).toBe(2)

    // Deleting a non-gradable handwritten question is allowed, while deleting last gradable question is blocked
    const gradablesNow = afterAppend!.questions.filter(
      (q) => q.includeInScore && q.type !== 'handwritten_skip',
    )
    expect(gradablesNow).toHaveLength(3)
    expect(canDeleteQuestionFromExam(afterAppend!, hw.id)).toBe(true)
    const appendedQ = afterAppend!.questions.find((q) => q.number === '4')!
    await deleteQuestionFromExam(exam.id, appendedQ.id)
    const afterDelQ2 = await deleteQuestionFromExam(exam.id, q2.id)
    expect(canDeleteQuestionFromExam(afterDelQ2!, q1.id)).toBe(false)
    const blocked = await deleteQuestionFromExam(exam.id, q1.id)
    expect(blocked?.questions.some((q) => q.id === q1.id)).toBe(true)

    // 4. Science 128-pt proportional scaling with excluded objective questions + manual non-choice score (32 max)
    const sciQ1 = createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 })
    const sciQ2 = createQuestion({ number: '2', type: 'single', optionCount: 5, points: 2 })
    sciQ1.userAnswer = { kind: 'single', choice: 'A' }
    sciQ1.correctAnswer = { kind: 'single', choice: 'A' }
    sciQ2.userAnswer = { kind: 'single', choice: 'B' }
    sciQ2.correctAnswer = { kind: 'single', choice: 'C' }
    const sciExam: ExamRecord = {
      id: createUid('exam_sci_scale_manual'),
      subject: 'science',
      title: '自然非選合算換算測試',
      examDate: '2026-12-24',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [sciQ1, sciQ2],
      manualScores: [{ id: 'sci_nonchoice', label: '非選', maxPoints: 32, earnedPoints: 20 }],
      createdAt: Date.now(),
      updatedAt: Date.now(),
    }
    const sciGraded = gradeExam(sciExam)
    // Objective: 2/4 = 50% scaled to (128 - 32 = 96) => 48. Plus manual 20 => 68.0 / 128
    expect(sciGraded.summary?.scaledScore).toBe(68)
    expect(sciGraded.summary?.scaledMaxPoints).toBe(128)
  })
})

describe('Review Answer Sheet Formatter & Tile Builders', () => {
  it('formats compact tile answers for single, multi alpha/numeric, math fill, and unanswered', () => {
    expect(formatCompactAnswer(null)).toBe('—')
    expect(formatCompactAnswer({ kind: 'single', choice: 'B' })).toBe('B')
    expect(formatCompactAnswer({ kind: 'multi', choices: ['E', 'A', 'C'] })).toBe('ACE')
    expect(formatCompactAnswer({ kind: 'multi', choices: ['5', '1', '3'] })).toBe('1·3·5')
    expect(formatCompactAnswer({ kind: 'multi', choices: ['A', '10'] })).toBe('10·A')
    expect(
      formatCompactAnswer(
        { kind: 'math_fill', fields: { main: '-3/4' } },
        { type: 'math_fill', subFields: [{ id: 'main', label: '13' }] },
      ),
    ).toBe('-3/4')
    expect(
      formatCompactAnswer(
        { kind: 'math_fill', fields: { '13-1': '2', '13-2': '' } },
        {
          type: 'math_fill',
          subFields: [
            { id: '13-1', label: '13-1' },
            { id: '13-2', label: '13-2' },
          ],
        },
      ),
    ).toBe('2,—')
  })

  it('builds ExamResult sheet tiles covering all verdicts, flags, and filter dimming without dropping tiles', () => {
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1.gradeResult = { verdict: 'correct', earnedPoints: 2, maxPoints: 2 }
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }

    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 4, points: 2 })
    q2.flagged = true
    q2.gradeResult = { verdict: 'wrong', earnedPoints: 0, maxPoints: 2 }
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }

    const q3 = createQuestion({ number: '3', type: 'multi', optionCount: 5, points: 4 })
    q3.gradeResult = { verdict: 'partial', earnedPoints: 2.4, maxPoints: 4 }
    q3.userAnswer = { kind: 'multi', choices: ['A', 'C'] }
    q3.correctAnswer = { kind: 'multi', choices: ['A', 'C', 'E'] }

    const q4 = createQuestion({ number: '4', type: 'single', optionCount: 4, points: 2 })
    q4.gradeResult = { verdict: 'unanswered', earnedPoints: 0, maxPoints: 2 }
    q4.userAnswer = null
    q4.correctAnswer = { kind: 'single', choice: 'D' }

    const q5 = createQuestion({ number: '5', type: 'math_fill', points: 5 })
    q5.gradeResult = { verdict: 'needs_manual', earnedPoints: 0, maxPoints: 5 }
    q5.userAnswer = { kind: 'math_fill', fields: { '5-1': '(1+√2)/2' } }
    q5.correctAnswer = { kind: 'math_fill', fields: { '5-1': '0.5+√2/2' } }

    const q6 = createQuestion({ number: '6', type: 'handwritten_skip', points: 0 })
    q6.gradeResult = { verdict: 'excluded', earnedPoints: 0, maxPoints: 0 }

    const exam: ExamRecord = {
      id: 'exam_sheet_1',
      subject: 'science',
      title: '復盤答案卡測試',
      examDate: '2026-12-24',
      status: 'graded',
      timerEnabled: false,
      timerDurationSec: 3600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'ceec_partial',
      mathEquivalentMode: true,
      questions: [q1, q2, q3, q4, q5, q6],
      createdAt: 1,
      updatedAt: 1,
    }

    const allTiles = buildExamResultSheetTiles(exam, 'all')
    expect(allTiles).toHaveLength(6)
    expect(allTiles.map((t) => t.state)).toEqual([
      'correct',
      'wrong',
      'partial',
      'unanswered',
      'needs_manual',
      'excluded',
    ])
    expect(allTiles[0].subLabel).toBe('✓ A')
    expect(allTiles[1].subLabel).toBe('B→C')
    expect(allTiles[1].flagged).toBe(true)
    expect(allTiles[2].isMulti).toBe(true)
    expect(allTiles[2].subLabel).toBe('AC→ACE')
    expect(allTiles[3].subLabel).toBe('—→D')
    expect(allTiles[4].subLabel).toBe('? (1+√2)/2')
    expect(allTiles[5].subLabel).toBe('手寫')
    expect(allTiles.every((t) => !t.dimmed)).toBe(true)

    const wrongDimmed = buildExamResultSheetTiles(exam, 'wrong')
    expect(wrongDimmed).toHaveLength(6)
    expect(wrongDimmed.map((t) => t.dimmed)).toEqual([true, false, false, false, true, true])

    const flagDimmed = buildExamResultSheetTiles(exam, 'flagged')
    expect(flagDimmed.map((t) => t.dimmed)).toEqual([true, false, true, true, true, true])

    const manualDimmed = buildExamResultSheetTiles(exam, 'manual')
    expect(manualDimmed.map((t) => t.dimmed)).toEqual([true, true, true, true, false, true])
  })

  it('builds WrongBook sheet tiles with full exam context and orphan fallback', () => {
    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1.gradeResult = { verdict: 'correct', earnedPoints: 2, maxPoints: 2 }
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'A' }

    const q2 = createQuestion({ number: '2', type: 'single', optionCount: 4, points: 2 })
    q2.gradeResult = { verdict: 'wrong', earnedPoints: 0, maxPoints: 2 }
    q2.userAnswer = { kind: 'single', choice: 'B' }
    q2.correctAnswer = { kind: 'single', choice: 'C' }

    const q3 = createQuestion({ number: '3', type: 'single', optionCount: 4, points: 2 })
    q3.gradeResult = { verdict: 'wrong', earnedPoints: 0, maxPoints: 2 }
    q3.userAnswer = { kind: 'single', choice: 'D' }
    q3.correctAnswer = { kind: 'single', choice: 'A' }

    const q4 = createQuestion({ number: '4', type: 'handwritten_skip', points: 0 })
    q4.gradeResult = { verdict: 'excluded', earnedPoints: 0, maxPoints: 0 }

    const exam: ExamRecord = {
      id: 'exam_wb_1',
      subject: 'english',
      title: '刷霸 第 1 回',
      examDate: '2026-12-24',
      status: 'graded',
      timerEnabled: false,
      timerDurationSec: 3600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1, q2, q3, q4],
      createdAt: 1,
      updatedAt: 1,
    }

    const wrongItems: WrongQuestionRecord[] = [
      {
        id: 'w2',
        examId: exam.id,
        questionId: q2.id,
        subject: 'english',
        examTitle: exam.title,
        examDate: exam.examDate,
        questionNumber: '2',
        questionType: 'single',
        optionCount: 4,
        userAnswer: { kind: 'single', choice: 'B' },
        correctAnswer: { kind: 'single', choice: 'C' },
        flagged: true,
        corrected: false,
        removed: false,
        createdAt: 1,
        updatedAt: 1,
      },
      {
        id: 'w3',
        examId: exam.id,
        questionId: q3.id,
        subject: 'english',
        examTitle: exam.title,
        examDate: exam.examDate,
        questionNumber: '3',
        questionType: 'single',
        optionCount: 4,
        userAnswer: { kind: 'single', choice: 'D' },
        correctAnswer: { kind: 'single', choice: 'A' },
        flagged: false,
        corrected: true,
        removed: false,
        createdAt: 1,
        updatedAt: 1,
      },
    ]

    const fullTiles = buildWrongBookSheetTiles({
      exam,
      wrongItems,
      flaggedOnly: false,
      showCorrected: false,
    })
    expect(fullTiles).toHaveLength(4)
    expect(fullTiles.map((t) => t.state)).toEqual([
      'originally_ok',
      'wrong',
      'corrected',
      'excluded',
    ])
    expect(fullTiles[1].flagged).toBe(true)
    expect(fullTiles[1].dimmed).toBe(false)
    // Corrected tile dimmed when showCorrected is false
    expect(fullTiles[2].dimmed).toBe(true)
    expect(fullTiles[2].subLabel).toBe('✓訂 A')

    const flaggedTiles = buildWrongBookSheetTiles({
      exam,
      wrongItems,
      flaggedOnly: true,
      showCorrected: true,
    })
    expect(flaggedTiles.map((t) => t.dimmed)).toEqual([true, false, true, true])

    // Orphan fallback when exam is null
    const orphanTiles = buildWrongBookSheetTiles({
      exam: null,
      wrongItems,
      flaggedOnly: false,
      showCorrected: false,
    })
    expect(orphanTiles).toHaveLength(1)
    expect(orphanTiles[0].number).toBe('2')
    expect(orphanTiles[0].state).toBe('wrong')
  })
})

describe('Cloud Sync Merge, Tombstones & Immutability', () => {
  beforeEach(async () => {
    await clearAllData()
    await db.deletedRecords.clear()
  })

  it('merges exams via Last-Write-Wins and preserves immutable createdAt on cloud updates', () => {
    const baseExam: ExamRecord = {
      id: 'exam_sync_1',
      subject: 'science',
      title: '115 自然模考',
      examDate: '2026-12-20',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6600,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [createQuestion({ number: '1', type: 'single', optionCount: 5, points: 2 })],
      createdAt: 1000,
      updatedAt: 2000,
    }
    const remoteNewerExam: ExamRecord = { ...baseExam, title: '115 自然模考（雲端更新）', updatedAt: 5000 }
    const remoteDoc = serializeExamDoc('uid_1', remoteNewerExam)

    const merged = reconcileExamsSnapshot([remoteDoc], [baseExam], [])
    expect(merged.toPut).toHaveLength(1)
    expect(merged.toPut[0].title).toBe('115 自然模考（雲端更新）')
    expect(merged.toPut[0].updatedAt).toBe(5000)

    // When local updates after remote, immutable createdAt must stay tied to remoteMeta.createdAt
    const localNewerExam: ExamRecord = { ...remoteNewerExam, createdAt: 9999, updatedAt: 8000 }
    const diffs = computeOutboundDiffs({
      uid: 'uid_1',
      localExams: [localNewerExam],
      localWrongs: [],
      localSettings: DEFAULT_SETTINGS,
      localTombstones: [],
      remoteExamMap: new Map([
        [
          remoteDoc.recordId,
          {
            docId: 'uid_1__exam_sync_1',
            recordId: remoteDoc.recordId,
            subject: 'science',
            deleted: false,
            createdAt: 1000,
            updatedAt: 5000,
          },
        ],
      ]),
      remoteWrongMap: new Map(),
      remoteSettingsMeta: null,
    })
    expect(diffs).toHaveLength(1)
    expect(diffs[0].collection).toBe('cloudExams')
    expect((diffs[0].data as { createdAt: number; updatedAt: number }).createdAt).toBe(1000)
    expect((diffs[0].data as { createdAt: number; updatedAt: number }).updatedAt).toBe(8000)
  })

  it('prevents deleted records from resurrecting unless explicitly restored', () => {
    const exam: ExamRecord = {
      id: 'exam_del_1',
      subject: 'english',
      title: '115 英文模考',
      examDate: '2026-12-20',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [createQuestion({ number: '1', type: 'single', optionCount: 4, points: 1 })],
      createdAt: 1000,
      updatedAt: 2000,
    }
    const remoteActive = serializeExamDoc('uid_1', exam)
    const tomb: DeletedRecord = {
      id: exam.id,
      kind: 'exam',
      subject: exam.subject,
      createdAt: 1000,
      deletedAt: 3000,
    }

    // Normal sync ignores older remote active record when local tombstone is newer
    const normalRes = reconcileExamsSnapshot([remoteActive], [], [tomb])
    expect(normalRes.toPut).toHaveLength(0)

    // Outbound diff pushes tombstone to cloud
    const outbound = computeOutboundDiffs({
      uid: 'uid_1',
      localExams: [],
      localWrongs: [],
      localSettings: DEFAULT_SETTINGS,
      localTombstones: [tomb],
      remoteExamMap: new Map([
        [
          remoteActive.recordId,
          {
            docId: 'uid_1__exam_del_1',
            recordId: remoteActive.recordId,
            subject: 'english',
            deleted: false,
            createdAt: 1000,
            updatedAt: 2000,
          },
        ],
      ]),
      remoteWrongMap: new Map(),
      remoteSettingsMeta: null,
    })
    expect(outbound).toHaveLength(1)
    expect((outbound[0].data as { deleted: boolean; payloadJson: string }).deleted).toBe(true)
    expect((outbound[0].data as { deleted: boolean; payloadJson: string }).payloadJson).toBe('{}')

    // Explicit restore mode brings back non-deleted cloud exam and clears local tombstone
    const restoreRes = reconcileExamsSnapshot([remoteActive], [], [tomb], { restoreMode: true })
    expect(restoreRes.toPut).toHaveLength(1)
    expect(restoreRes.clearTombstoneIds).toEqual([exam.id])

    // Remote tombstone deletes older local exam
    const remoteTomb = { ...remoteActive, deleted: true, updatedAt: 4000, payloadJson: '{}' }
    const deleteRes = reconcileExamsSnapshot([remoteTomb], [exam], [])
    expect(deleteRes.toDeleteIds).toEqual([exam.id])
    expect(deleteRes.putTombstones).toHaveLength(1)
  })

  it('yields untouched default settings to cloud settings and syncs wrong-question tombstones', async () => {
    const cloudSettings = { ...DEFAULT_SETTINGS, fontScale: 'large' as const, updatedAt: 5000 }
    const remoteSettings = serializeSettingsDoc('uid_1', cloudSettings)
    const nextSettings = reconcileSettingsSnapshot(remoteSettings, DEFAULT_SETTINGS)
    expect(nextSettings?.fontScale).toBe('large')
    expect(nextSettings?.updatedAt).toBe(5000)

    const wrong: WrongQuestionRecord = {
      id: 'exam_w_1_q1',
      examId: 'exam_w_1',
      questionId: 'q1',
      subject: 'mathA',
      examTitle: '115 數 A',
      examDate: '2026-12-20',
      questionNumber: '1',
      questionType: 'single',
      optionCount: 5,
      userAnswer: { kind: 'single', choice: '1' },
      correctAnswer: { kind: 'single', choice: '2' },
      corrected: false,
      removed: false,
      createdAt: 1000,
      updatedAt: 2000,
    }
    const remoteWrong = serializeWrongDoc('uid_1', { ...wrong, corrected: true, updatedAt: 4000 })
    const wrongRes = reconcileWrongsSnapshot([remoteWrong], [wrong], [])
    expect(wrongRes.toPut).toHaveLength(1)
    expect(wrongRes.toPut[0].corrected).toBe(true)

    // Dexie deleteExam writes tombstones for both the exam and its wrong questions
    const seededExam: ExamRecord = {
      id: 'exam_w_1',
      subject: 'mathA',
      title: '115 數 A',
      examDate: '2026-12-20',
      status: 'graded',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [createQuestion({ number: '1', type: 'single', optionCount: 5, points: 5 })],
      createdAt: 1000,
      updatedAt: 2000,
    }
    await createExam(seededExam)
    await db.wrongQuestions.put(wrong)
    await deleteExam(seededExam.id)

    const tombstones = await db.deletedRecords.toArray()
    expect(tombstones.map((t) => `${t.kind}:${t.id}`).sort()).toEqual([
      'exam:exam_w_1',
      'wrong:exam_w_1_q1',
    ])
  })
})

describe('Daily Subject Recommendation Engine', () => {
  const makeExam = (overrides: Partial<ExamRecord>): ExamRecord => ({
    id: createUid('rec'),
    subject: 'chinese',
    title: '測試模考',
    examDate: '2026-12-20',
    status: 'graded',
    timerEnabled: false,
    timerDurationSec: 5400,
    elapsedSec: 0,
    currentQuestionIndex: 0,
    multiChoiceScoringMode: 'all_or_nothing',
    mathEquivalentMode: true,
    questions: [createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })],
    createdAt: Date.UTC(2026, 11, 20, 4, 0, 0),
    updatedAt: Date.UTC(2026, 11, 20, 5, 0, 0),
    gradedAt: Date.UTC(2026, 11, 20, 5, 0, 0),
    ...overrides,
  })

  it('prioritizes never-practiced subjects first, then longest-untouched subjects', () => {
    const todayStr = '2026-12-30'
    const exams: ExamRecord[] = [
      makeExam({
        subject: 'chinese',
        examDate: '2026-12-24',
        createdAt: Date.UTC(2026, 11, 24, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 24, 5, 0, 0),
      }),
      makeExam({
        subject: 'english',
        examDate: '2026-12-28',
        createdAt: Date.UTC(2026, 11, 28, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 28, 5, 0, 0),
      }),
      makeExam({
        subject: 'mathA',
        examDate: '2026-12-29',
        createdAt: Date.UTC(2026, 11, 29, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 29, 5, 0, 0),
      }),
      makeExam({
        subject: 'science',
        examDate: '2026-12-30',
        createdAt: Date.UTC(2026, 11, 30, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
      }),
    ]

    const rec = computeSubjectRecommendations({ exams, todayStr })
    expect(rec.primary.subject).toBe('mathB')
    expect(rec.primary.daysSinceLastTouch).toBeNull()
    expect(rec.rankedTargets.map((s) => s.subject)).toEqual([
      'mathB',
      'chinese',
      'english',
      'mathA',
      'science',
    ])
    expect(rec.allSubjectStats.chinese.daysSinceLastTouch).toBe(6)
    expect(rec.allSubjectStats.chinese.freshnessLevel).toBe('overdue')
    expect(rec.allSubjectStats.english.shortAgeLabel).toBe('2天')
    expect(rec.allSubjectStats.mathA.shortAgeLabel).toBe('昨天')
    expect(rec.allSubjectStats.science.shortAgeLabel).toBe('今天')
    expect(rec.touchedTodaySubjects).toEqual(['science'])
    expect(rec.allTargetsTouchedToday).toBe(false)
  })

  it('excludes non-target subjects and prevents removing the last remaining subject', () => {
    const todayStr = '2026-12-30'
    const exams: ExamRecord[] = [
      makeExam({
        subject: 'chinese',
        examDate: '2026-12-25',
        createdAt: Date.UTC(2026, 11, 25, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 25, 5, 0, 0),
      }),
      makeExam({
        subject: 'english',
        examDate: '2026-12-28',
        createdAt: Date.UTC(2026, 11, 28, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 28, 5, 0, 0),
      }),
    ]

    const stemTargets = toggleTargetSubject(undefined, 'mathB')
    expect(stemTargets).not.toContain('mathB')
    expect(toggleTargetSubject(['science'], 'science')).toEqual(['science'])

    const rec = computeSubjectRecommendations({
      exams,
      targetSubjects: ['chinese', 'english'],
      todayStr,
    })
    expect(rec.primary.subject).toBe('chinese')
    expect(rec.rankedTargets).toHaveLength(2)
  })

  it('uses examDate on graded old exams even if gradedAt/updatedAt are today, while counting in-progress updates today', () => {
    const todayStr = '2026-12-30'
    const oldGradedRenamedOrBackfilledToday = makeExam({
      subject: 'chinese',
      status: 'graded',
      examDate: '2026-12-20',
      createdAt: Date.UTC(2026, 11, 30, 4, 0, 0),
      gradedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
      updatedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
    })
    const activeExamAnsweredToday = makeExam({
      subject: 'mathA',
      status: 'in_progress',
      examDate: '2026-12-20',
      createdAt: Date.UTC(2026, 11, 20, 4, 0, 0),
      gradedAt: undefined,
      updatedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
    })

    const rec = computeSubjectRecommendations({
      exams: [oldGradedRenamedOrBackfilledToday, activeExamAnsweredToday],
      targetSubjects: ['chinese', 'mathA'],
      todayStr,
    })
    expect(rec.allSubjectStats.chinese.daysSinceLastTouch).toBe(10)
    expect(rec.allSubjectStats.mathA.daysSinceLastTouch).toBe(0)
    expect(rec.primary.subject).toBe('chinese')
  })

  it('detects when all target subjects have been touched today', () => {
    const todayStr = '2026-12-30'
    const exams: ExamRecord[] = [
      makeExam({
        subject: 'mathA',
        examDate: todayStr,
        createdAt: Date.UTC(2026, 11, 30, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
      }),
      makeExam({
        subject: 'science',
        examDate: todayStr,
        createdAt: Date.UTC(2026, 11, 30, 4, 0, 0),
        gradedAt: Date.UTC(2026, 11, 30, 5, 0, 0),
      }),
    ]

    const rec = computeSubjectRecommendations({
      exams,
      targetSubjects: ['mathA', 'science'],
      todayStr,
    })
    expect(rec.allTargetsTouchedToday).toBe(true)
    expect(rec.primary.detailReason).toBe('今日皆已練 ✓')
  })
})

describe('Workbook naming and round number preservation', () => {
  it('parses diverse Taiwanese workbook round formats without false positives', async () => {
    const { inferWorkbookMeta } = await import('../utils/gradingEngine')

    const expected: Array<[string, { bookName: string; roundNumber?: number; roundLabel?: string }]> = [
      ['刷霸8', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 8', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸8回', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 8回', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 第 9 回', { bookName: '刷霸', roundNumber: 9, roundLabel: '第 9 回' }],
      ['刷霸(8)', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸（第8回）', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 第一回', { bookName: '刷霸', roundNumber: 1, roundLabel: '第 1 回' }],
      ['刷霸 R8', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 Round 8', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸#8', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['刷霸 ８', { bookName: '刷霸', roundNumber: 8, roundLabel: '第 8 回' }],
      ['關鍵60天3', { bookName: '關鍵60天', roundNumber: 3, roundLabel: '第 3 回' }],
      ['關鍵60天', { bookName: '關鍵60天' }],
      ['決勝八回', { bookName: '決勝八回' }],
      ['歷屆 114', { bookName: '歷屆 114' }],
    ]

    for (const [input, out] of expected) {
      expect(inferWorkbookMeta(input), input).toEqual(out)
    }
  })

  it('recovers round numbers when explicit bookName or explicit roundNumber is partially set', async () => {
    const { inferWorkbookMeta, resolveExamTitleAndWorkbook } = await import(
      '../utils/gradingEngine'
    )

    expect(inferWorkbookMeta('刷霸 8', '刷霸', undefined)).toEqual({
      bookName: '刷霸',
      roundNumber: 8,
      roundLabel: '第 8 回',
    })
    expect(inferWorkbookMeta('對話式', undefined, 5)).toEqual({
      bookName: '對話式',
      roundNumber: 5,
      roundLabel: '第 5 回',
    })

    // Preset + typed round
    expect(
      resolveExamTitleAndWorkbook({
        rawTitle: '刷霸 8',
        selectedBook: '刷霸',
        roundNumber: null,
        fallbackBookName: '115 學測 數學 A 模擬考',
      }),
    ).toEqual({
      finalTitle: '刷霸 8',
      bookName: '刷霸',
      roundNumber: 8,
    })

    // Selected round + custom book name
    expect(
      resolveExamTitleAndWorkbook({
        rawTitle: '對話式',
        selectedBook: null,
        roundNumber: 5,
        fallbackBookName: '115 學測 數學 A 模擬考',
      }),
    ).toEqual({
      finalTitle: '對話式 第 5 回',
      bookName: '對話式',
      roundNumber: 5,
    })

    // Empty title + selected round
    expect(
      resolveExamTitleAndWorkbook({
        rawTitle: '   ',
        selectedBook: null,
        roundNumber: 12,
        fallbackBookName: '115 學測 英文 模擬考',
      }),
    ).toEqual({
      finalTitle: '115 學測 英文 模擬考 第 12 回',
      bookName: '115 學測 英文 模擬考',
      roundNumber: 12,
    })

    // Title round overrides stale picker round
    expect(
      resolveExamTitleAndWorkbook({
        rawTitle: '刷霸 9',
        selectedBook: '刷霸',
        roundNumber: 3,
        fallbackBookName: '115 學測 數學 A 模擬考',
      }),
    ).toEqual({
      finalTitle: '刷霸 9',
      bookName: '刷霸',
      roundNumber: 9,
    })
  })

  it('auto-heals mis-saved exam and wrong question metadata via syncAndRegradeExistingExams', async () => {
    const { saveExam, syncAndRegradeExistingExams } = await import('../db/database')

    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1.userAnswer = { kind: 'single', choice: 'A' }
    q1.correctAnswer = { kind: 'single', choice: 'B' }
    q1.gradeResult = { verdict: 'wrong', earnedPoints: 0, maxPoints: 2 }

    const exam: ExamRecord = {
      id: createUid('heal_wb'),
      subject: 'english',
      title: '刷霸8',
      bookName: '刷霸8',
      roundNumber: undefined,
      examDate: '2026-12-30',
      status: 'graded',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1],
      summary: {
        totalQuestions: 1,
        scoredQuestions: 1,
        excludedQuestions: 0,
        answeredCount: 1,
        correctCount: 0,
        partialCount: 0,
        wrongCount: 1,
        unansweredCount: 0,
        needsManualCount: 0,
        accuracy: 0,
        earnedPoints: 0,
        maxPoints: 2,
      },
      createdAt: 1000,
      updatedAt: 2000,
      gradedAt: 2000,
    }
    await saveExam(exam)
    await db.wrongQuestions.put({
      id: `${exam.id}_${q1.id}`,
      examId: exam.id,
      questionId: q1.id,
      subject: 'english',
      examTitle: '刷霸8',
      bookName: '刷霸8',
      roundNumber: undefined,
      examDate: '2026-12-30',
      questionNumber: '1',
      questionType: 'single',
      optionCount: 4,
      userAnswer: q1.userAnswer,
      correctAnswer: q1.correctAnswer,
      corrected: false,
      removed: false,
      createdAt: 2000,
      updatedAt: 2000,
    })

    const count = await syncAndRegradeExistingExams()
    expect(count).toBeGreaterThanOrEqual(1)

    const healedExam = await db.exams.get(exam.id)
    expect(healedExam?.bookName).toBe('刷霸')
    expect(healedExam?.roundNumber).toBe(8)

    const healedWrong = await db.wrongQuestions.get(`${exam.id}_${q1.id}`)
    expect(healedWrong?.bookName).toBe('刷霸')
    expect(healedWrong?.roundNumber).toBe(8)
  })

  it('extracts round numbers on renameExam and single un-rounded renameWorkbook', async () => {
    const { renameExam, renameWorkbook, saveExam } = await import('../db/database')

    const q1 = createQuestion({ number: '1', type: 'single', optionCount: 5, points: 5 })
    q1.userAnswer = { kind: 'single', choice: '1' }
    q1.correctAnswer = { kind: 'single', choice: '2' }
    const exam: ExamRecord = {
      id: createUid('rename_wb'),
      subject: 'mathA',
      title: '115 學測 數學 A 模擬考',
      bookName: '115 學測 數學 A 模擬考',
      roundNumber: undefined,
      examDate: '2026-12-31',
      status: 'in_progress',
      timerEnabled: false,
      timerDurationSec: 6000,
      elapsedSec: 0,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1],
      createdAt: 1000,
      updatedAt: 2000,
    }
    await saveExam(exam)
    await gradeAndPersistExam(exam.id)

    await renameWorkbook('mathA', '115 學測 數學 A 模擬考', '刷霸 3')
    let afterWb = await db.exams.get(exam.id)
    expect(afterWb?.title).toBe('刷霸 3')
    expect(afterWb?.bookName).toBe('刷霸')
    expect(afterWb?.roundNumber).toBe(3)

    let wrong = await db.wrongQuestions.get(`${exam.id}_${q1.id}`)
    expect(wrong?.bookName).toBe('刷霸')
    expect(wrong?.roundNumber).toBe(3)

    await renameExam(exam.id, '刷霸8回')
    afterWb = await db.exams.get(exam.id)
    expect(afterWb?.bookName).toBe('刷霸')
    expect(afterWb?.roundNumber).toBe(8)

    wrong = await db.wrongQuestions.get(`${exam.id}_${q1.id}`)
    expect(wrong?.bookName).toBe('刷霸')
    expect(wrong?.roundNumber).toBe(8)

    await renameExam(exam.id, '刷霸12')
    afterWb = await db.exams.get(exam.id)
    expect(afterWb?.bookName).toBe('刷霸')
    expect(afterWb?.roundNumber).toBe(12)
  })
})

describe('Exam timer force-stop, overtime, and time-spent formatting', () => {
  it('formats durations compactly and describes exam time spent states', async () => {
    const { describeExamTimeSpent, formatDurationCompact } = await import('../utils/haptics')

    expect(formatDurationCompact(0)).toBe('0s')
    expect(formatDurationCompact(45)).toBe('45s')
    expect(formatDurationCompact(60)).toBe('1m')
    expect(formatDurationCompact(3200)).toBe('53m 20s')
    expect(formatDurationCompact(6485)).toBe('108m 05s')
    expect(formatDurationCompact(14400)).toBe('4h')
    expect(formatDurationCompact(15000)).toBe('4h 10m')

    const untimed = describeExamTimeSpent({
      timerEnabled: false,
      timerDurationSec: 5400,
      elapsedSec: 0,
      timerRunningSince: null,
      status: 'graded',
    })
    expect(untimed.hasTime).toBe(false)
    expect(untimed.durationLabel).toBe('Untimed')
    expect(untimed.compactBadgeLabel).toBe('Untimed')
    expect(untimed.isOvertime).toBe(false)
    expect(untimed.isTimeUpStop).toBe(false)

    const stopped = describeExamTimeSpent(
      {
        timerEnabled: true,
        timerDurationSec: 600,
        elapsedSec: 590,
        timerRunningSince: 1_000_000,
        overtimeUnlocked: false,
        status: 'in_progress',
      },
      1_060_000,
    )
    expect(stopped.hasTime).toBe(true)
    expect(stopped.elapsedSec).toBe(600)
    expect(stopped.isTimeUpStop).toBe(true)
    expect(stopped.isOvertime).toBe(false)
    expect(stopped.durationLabel).toBe('10m')
    expect(stopped.limitLabel).toBe('10m')
    expect(stopped.overtimeLabel).toBeNull()

    const overtime = describeExamTimeSpent(
      {
        timerEnabled: true,
        timerDurationSec: 600,
        elapsedSec: 600,
        timerRunningSince: 1_000_000,
        overtimeUnlocked: true,
        status: 'in_progress',
      },
      1_125_000,
    )
    expect(overtime.hasTime).toBe(true)
    expect(overtime.elapsedSec).toBe(725)
    expect(overtime.overtimeSec).toBe(125)
    expect(overtime.isOvertime).toBe(true)
    expect(overtime.isTimeUpStop).toBe(false)
    expect(overtime.durationLabel).toBe('12m 05s')
    expect(overtime.overtimeLabel).toBe('+2m 05s OT')
    expect(overtime.compactBadgeLabel).toBe('12m 05s (+2m 05s OT)')
  })

  it('clamps computeExamElapsedSec at limit until overtimeUnlocked is true and preserves legacy overtime records', async () => {
    const { computeExamElapsedSec } = await import('../utils/haptics')

    expect(
      computeExamElapsedSec(
        {
          timerEnabled: true,
          timerDurationSec: 3600,
          elapsedSec: 3500,
          timerRunningSince: 1_000_000,
          overtimeUnlocked: false,
          status: 'in_progress',
        },
        1_500_000,
      ),
    ).toBe(3600)

    expect(
      computeExamElapsedSec(
        {
          timerEnabled: true,
          timerDurationSec: 3600,
          elapsedSec: 3600,
          timerRunningSince: 1_000_000,
          overtimeUnlocked: true,
          status: 'in_progress',
        },
        1_180_000,
      ),
    ).toBe(3780)

    expect(
      computeExamElapsedSec(
        {
          timerEnabled: true,
          timerDurationSec: 3600,
          elapsedSec: 3900,
          timerRunningSince: 1_000_000,
          status: 'in_progress',
        },
        1_060_000,
      ),
    ).toBe(3960)

    expect(
      computeExamElapsedSec(
        {
          timerEnabled: true,
          timerDurationSec: 3600,
          elapsedSec: 3420,
          timerRunningSince: 1_000_000,
          overtimeUnlocked: true,
          status: 'graded',
        },
        9_000_000,
      ),
    ).toBe(3420)
  })

  it('persists overtimeUnlocked and settles both force-stopped and overtime exams during grading', async () => {
    const { gradeAndPersistExam, saveExam, updateExamTimerState } = await import('../db/database')

    const now = Date.now()
    const q1Stopped = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1Stopped.userAnswer = { kind: 'single', choice: 'A' }
    q1Stopped.correctAnswer = { kind: 'single', choice: 'A' }

    const stoppedExam: ExamRecord = {
      id: createUid('test_timer_stop'),
      subject: 'chinese',
      title: 'Timer Stop Test',
      examDate: '2027-01-01',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 60,
      elapsedSec: 55,
      timerRunningSince: now - 30_000,
      overtimeUnlocked: false,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1Stopped],
      createdAt: now,
      updatedAt: now,
    }
    await saveExam(stoppedExam)
    const gradedStopped = await gradeAndPersistExam(stoppedExam.id)
    expect(gradedStopped?.elapsedSec).toBe(60)
    expect(gradedStopped?.timerRunningSince).toBeNull()

    const q1Ot = createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })
    q1Ot.userAnswer = { kind: 'single', choice: 'B' }
    q1Ot.correctAnswer = { kind: 'single', choice: 'B' }

    const otExam: ExamRecord = {
      id: createUid('test_timer_ot'),
      subject: 'english',
      title: 'Timer OT Test',
      examDate: '2027-01-01',
      status: 'in_progress',
      timerEnabled: true,
      timerDurationSec: 60,
      elapsedSec: 60,
      timerRunningSince: null,
      overtimeUnlocked: false,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [q1Ot],
      createdAt: now,
      updatedAt: now,
    }
    await saveExam(otExam)
    await updateExamTimerState(otExam.id, {
      elapsedSec: 60,
      timerRunningSince: now - 15_000,
      overtimeUnlocked: true,
    })
    const unlocked = await db.exams.get(otExam.id)
    expect(unlocked?.overtimeUnlocked).toBe(true)

    const gradedOt = await gradeAndPersistExam(otExam.id)
    expect(gradedOt?.overtimeUnlocked).toBe(true)
    expect(gradedOt?.timerRunningSince).toBeNull()
    expect(gradedOt?.elapsedSec ?? 0).toBeGreaterThanOrEqual(74)
  })
})

describe('Navigation stack and back-to-previous-page logic', () => {
  it('returns to History or Stats when opening a graded exam result and replaces sub-tabs cleanly', async () => {
    const {
      getPreviousRoute,
      popNavStack,
      pushNavRoute,
      switchBottomTabOnStack,
    } = await import('../utils/navHistory')

    let stack = switchBottomTabOnStack([{ page: 'home' }], { page: 'history' }).stack
    stack = pushNavRoute(stack, { page: 'result', examId: 'ex1' }).stack
    expect(getPreviousRoute(stack)).toEqual({ page: 'history' })
    const backToHistory = popNavStack(stack)
    expect(backToHistory.route).toEqual({ page: 'history' })

    // Switching History -> Stats replaces top instead of piling up
    const switched = pushNavRoute(backToHistory.stack, { page: 'stats' })
    expect(switched.usedReplace).toBe(true)
    expect(switched.stack).toEqual([{ page: 'home' }, { page: 'stats' }])

    stack = pushNavRoute(switched.stack, { page: 'result', examId: 'ex2' }).stack
    expect(popNavStack(stack).route).toEqual({ page: 'stats' })
  })

  it('handles in-progress Take, AnswerKey, and grading settlement without looping back through wizard screens', async () => {
    const {
      popNavStack,
      pushNavRoute,
      settleExamResultOnStack,
    } = await import('../utils/navHistory')

    // History -> Take -> Back -> History
    const fromHistoryTake = pushNavRoute([{ page: 'home' }, { page: 'history' }], {
      page: 'take',
      examId: 'inprog',
    }).stack
    expect(popNavStack(fromHistoryTake).route).toEqual({ page: 'history' })

    // History -> Take -> AnswerKey -> Back -> Take -> Back -> History
    let flow = pushNavRoute([{ page: 'home' }, { page: 'history' }], {
      page: 'take',
      examId: 'inprog',
    }).stack
    flow = pushNavRoute(flow, { page: 'answerKey', examId: 'inprog' }).stack
    const backToTake = popNavStack(flow)
    expect(backToTake.route).toEqual({ page: 'take', examId: 'inprog' })
    expect(popNavStack(backToTake.stack).route).toEqual({ page: 'history' })

    // History -> Take -> AnswerKey -> Grade -> Result -> Back -> History
    const settled = settleExamResultOnStack(flow, 'inprog')
    expect(settled.route).toEqual({ page: 'result', examId: 'inprog' })
    expect(popNavStack(settled.stack).route).toEqual({ page: 'history' })

    // History -> Result -> Edit Answers (Take) -> Back -> Result -> Back -> History
    let editFlow = pushNavRoute([{ page: 'home' }, { page: 'history' }], {
      page: 'result',
      examId: 'g1',
    }).stack
    editFlow = pushNavRoute(editFlow, { page: 'take', examId: 'g1' }).stack
    const backToResult = popNavStack(editFlow)
    expect(backToResult.route).toEqual({ page: 'result', examId: 'g1' })
    expect(popNavStack(backToResult.stack).route).toEqual({ page: 'history' })

    // History -> AnswerKey -> Back -> History; Home -> AnswerKey -> Back -> Home
    const fromHistoryKey = pushNavRoute([{ page: 'home' }, { page: 'history' }], {
      page: 'answerKey',
      examId: 'g1',
    }).stack
    expect(popNavStack(fromHistoryKey).route).toEqual({ page: 'history' })

    const fromHomeKey = pushNavRoute([{ page: 'home' }], {
      page: 'answerKey',
      examId: 'g1',
    }).stack
    expect(popNavStack(fromHomeKey).route).toEqual({ page: 'home' })
  })

  it('preserves Wrongs, Schedule add tab, and reload persistence across navigation stack', async () => {
    const {
      createInitialNavStack,
      popNavStack,
      pushNavRoute,
      routeToHash,
      serializeNavStack,
      syncStackOnExternalHashChange,
    } = await import('../utils/navHistory')

    // Wrongs -> Result -> Back -> Wrongs
    const fromWrongs = pushNavRoute([{ page: 'home' }, { page: 'wrongs' }], {
      page: 'result',
      examId: 'ex1',
    }).stack
    expect(popNavStack(fromWrongs).route).toEqual({ page: 'wrongs' })

    // History -> Result -> Wrongs -> Back -> Result -> Back -> History
    let deep = pushNavRoute([{ page: 'home' }, { page: 'history' }], {
      page: 'result',
      examId: 'ex1',
    }).stack
    deep = pushNavRoute(deep, { page: 'wrongs' }).stack
    const step1 = popNavStack(deep)
    expect(step1.route).toEqual({ page: 'result', examId: 'ex1' })
    expect(popNavStack(step1.stack).route).toEqual({ page: 'history' })

    // Schedule (add) -> Settings -> Back -> Schedule (add)
    let sched = pushNavRoute([{ page: 'home' }], { page: 'schedule', tab: 'timetable' }).stack
    sched = pushNavRoute(sched, { page: 'schedule', tab: 'add' }).stack
    expect(sched).toEqual([{ page: 'home' }, { page: 'schedule', tab: 'add' }])
    sched = pushNavRoute(sched, { page: 'settings' }).stack
    expect(popNavStack(sched).route).toEqual({ page: 'schedule', tab: 'add' })

    // Reload persistence via sessionStorage serialization
    const serialized = serializeNavStack(fromWrongs)
    const restored = createInitialNavStack(routeToHash({ page: 'result', examId: 'ex1' }), serialized)
    expect(restored).toEqual(fromWrongs)

    // External browser Back hashchange truncates stack to ancestor
    const synced = syncStackOnExternalHashChange(deep, { page: 'history' })
    expect(synced.isBack).toBe(true)
    expect(synced.stack).toEqual([{ page: 'home' }, { page: 'history' }])
  })
})

describe('Manual post-exam time spent editing', () => {
  it('normalizes full-width digits, clamps manual durations, and builds quick presets', async () => {
    const {
      buildQuickTimePresetMinutes,
      computeManualElapsedSec,
      MAX_MANUAL_EXAM_SEC,
      normalizeDigitsInput,
    } = await import('../utils/haptics')

    expect(normalizeDigitsInput('８５分a')).toBe('85')
    expect(computeManualElapsedSec('８５', '')).toBe(5100)
    expect(computeManualElapsedSec('92', '30')).toBe(5550)
    expect(computeManualElapsedSec('10', '99')).toBe(10 * 60 + 59)
    expect(computeManualElapsedSec('999', '45')).toBe(MAX_MANUAL_EXAM_SEC)
    expect(computeManualElapsedSec('', '')).toBe(0)

    expect(buildQuickTimePresetMinutes(100 * 60)).toEqual([70, 80, 90, 100, 110])
    expect(buildQuickTimePresetMinutes(90 * 60)).toEqual([60, 70, 80, 90, 100])
    expect(buildQuickTimePresetMinutes(110 * 60)).toEqual([80, 90, 100, 110, 120])
    expect(buildQuickTimePresetMinutes(45 * 60)).toEqual([15, 25, 35, 45, 55])
    expect(buildQuickTimePresetMinutes(30 * 60)).toEqual([20, 25, 30, 35, 40])
    expect(buildQuickTimePresetMinutes(10 * 60)).toEqual([15, 30, 45, 60, 90])
  })

  it('updates Untimed exams, toggles overtime cleanly on Timed exams, and marks exams as Untimed', async () => {
    const { saveExam, updateExamTimeSpent } = await import('../db/database')
    const { describeExamTimeSpent } = await import('../utils/haptics')

    const now = Date.now()
    const untimedExam: ExamRecord = {
      id: createUid('test_manual_untimed'),
      subject: 'chinese',
      title: 'Manual Untimed Paper',
      examDate: '2027-01-02',
      status: 'graded',
      timerEnabled: false,
      timerDurationSec: 5400,
      elapsedSec: 0,
      timerRunningSince: null,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [createQuestion({ number: '1', type: 'single', optionCount: 4, points: 2 })],
      createdAt: now,
      updatedAt: now,
    }
    await saveExam(untimedExam)

    const afterSetUntimed = await updateExamTimeSpent(untimedExam.id, { elapsedSec: 5100 })
    expect(afterSetUntimed?.elapsedSec).toBe(5100)
    expect(afterSetUntimed?.timerEnabled).toBe(false)
    expect(afterSetUntimed?.timerRunningSince).toBeNull()
    expect(afterSetUntimed?.overtimeUnlocked).toBe(false)
    const infoUntimed = describeExamTimeSpent(afterSetUntimed!)
    expect(infoUntimed.hasTime).toBe(true)
    expect(infoUntimed.durationLabel).toBe('85m')
    expect(infoUntimed.limitLabel).toBeNull()

    const timedExam: ExamRecord = {
      id: createUid('test_manual_timed'),
      subject: 'english',
      title: 'Manual Timed Paper',
      examDate: '2027-01-02',
      status: 'graded',
      timerEnabled: true,
      timerDurationSec: 6000,
      elapsedSec: 120,
      timerRunningSince: null,
      overtimeUnlocked: false,
      currentQuestionIndex: 0,
      multiChoiceScoringMode: 'all_or_nothing',
      mathEquivalentMode: true,
      questions: [createQuestion({ number: '1', type: 'single', optionCount: 4, points: 1 })],
      createdAt: now,
      updatedAt: now,
    }
    await saveExam(timedExam)

    // Set 105m on 100m exam -> overtimeUnlocked becomes true (+5m OT)
    const afterOt = await updateExamTimeSpent(timedExam.id, { elapsedSec: 6300 })
    expect(afterOt?.elapsedSec).toBe(6300)
    expect(afterOt?.overtimeUnlocked).toBe(true)
    const infoOt = describeExamTimeSpent(afterOt!)
    expect(infoOt.durationLabel).toBe('105m')
    expect(infoOt.overtimeLabel).toBe('+5m OT')

    // Lower to 85m -> overtimeUnlocked resets to false (no OT)
    const afterLower = await updateExamTimeSpent(timedExam.id, { elapsedSec: 5100 })
    expect(afterLower?.elapsedSec).toBe(5100)
    expect(afterLower?.overtimeUnlocked).toBe(false)
    expect(describeExamTimeSpent(afterLower!).isOvertime).toBe(false)

    // Mark as Untimed -> resets timerEnabled, elapsedSec, timerRunningSince, overtimeUnlocked
    const afterCleared = await updateExamTimeSpent(timedExam.id, { untimed: true })
    expect(afterCleared?.timerEnabled).toBe(false)
    expect(afterCleared?.elapsedSec).toBe(0)
    expect(afterCleared?.timerRunningSince).toBeNull()
    expect(afterCleared?.overtimeUnlocked).toBe(false)
    expect(describeExamTimeSpent(afterCleared!).compactBadgeLabel).toBe('Untimed')
  })
})













