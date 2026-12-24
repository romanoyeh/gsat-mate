import type {
  ExamTemplate,
  MathSubField,
  OptionStyle,
  QuestionConfig,
  QuestionType,
  SubjectId,
  SubjectMeta,
} from '../types/exam'

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'] as const
export const OPTION_NUMBERS = ['1', '2', '3', '4', '5', '6', '7', '8', '9', '10', '11', '12'] as const

export function getOptionStyleForSubject(subject: SubjectId): OptionStyle {
  return subject === 'mathA' || subject === 'mathB' ? 'numeric' : 'alpha'
}

export function getOptionLabels(count: number, style: OptionStyle = 'alpha'): string[] {
  const source = style === 'numeric' ? OPTION_NUMBERS : OPTION_LETTERS
  const clamped = Math.max(2, Math.min(source.length, count))
  return source.slice(0, clamped) as unknown as string[]
}

export const SUBJECTS: Record<SubjectId, SubjectMeta> = {
  chinese: {
    id: 'chinese',
    name: '國文（國綜）',
    shortName: '國綜',
    subtitle: '單選 A–D / 多選 A–E / 混合題選擇',
    defaultDurationMin: 90,
    accentColor: '#F28B30',
    softBg: 'rgba(242, 139, 48, 0.14)',
    badgeText: '#F28B30',
    pillClass: 'bg-[#F28B30]/16 text-[#F28B30] border border-[#F28B30]/35',
    paperNote: '國寫作文與閱讀手寫簡答留於紙本作答，手機僅記錄選擇題。',
  },
  english: {
    id: 'english',
    name: '英文',
    shortName: '英文',
    subtitle: '詞彙 / 綜合 / 文意選填 A–J / 篇章 A–E / 閱讀',
    defaultDurationMin: 100,
    accentColor: '#3B96F3',
    softBg: 'rgba(59, 150, 243, 0.14)',
    badgeText: '#3B96F3',
    pillClass: 'bg-[#3B96F3]/16 text-[#3B96F3] border border-[#3B96F3]/35',
    paperNote: '中譯英、英文作文與手寫填空保留於紙本，手機專注客觀選擇題。',
  },
  mathA: {
    id: 'mathA',
    name: '數學 A',
    shortName: '數 A',
    subtitle: '單選 1–5 / 多選 1–5 / 數字選填（分數、根號）',
    defaultDurationMin: 100,
    accentColor: '#7B61FF',
    softBg: 'rgba(123, 97, 255, 0.14)',
    badgeText: '#7B61FF',
    pillClass: 'bg-[#7B61FF]/16 text-[#9B87FF] border border-[#7B61FF]/35',
    paperNote: '非選擇題（列式、證明、作圖）請留紙本作答，手機處理單選、多選與選填。',
  },
  mathB: {
    id: 'mathB',
    name: '數學 B',
    shortName: '數 B',
    subtitle: '單選 1–5 / 多選 1–5 / 數字選填（分數、根號）',
    defaultDurationMin: 100,
    accentColor: '#E5489A',
    softBg: 'rgba(229, 72, 154, 0.14)',
    badgeText: '#E5489A',
    pillClass: 'bg-[#E5489A]/16 text-[#F068B0] border border-[#E5489A]/35',
    paperNote: '非選擇題（列式、證明、作圖）請留紙本作答，手機處理單選、多選與選填。',
  },
  science: {
    id: 'science',
    name: '自然',
    shortName: '自然',
    subtitle: '單多選混排（逐題一鍵切換單／多選、A–F 與紙本手寫）',
    defaultDurationMin: 110,
    accentColor: '#2CC597',
    softBg: 'rgba(44, 197, 151, 0.14)',
    badgeText: '#2CC597',
    pillClass: 'bg-[#2CC597]/16 text-[#2CC597] border border-[#2CC597]/35',
    paperNote:
      '學測自然第 1–36 題為單選與多選混排、第貳部分為混合題組；作答與對答案時，每一題皆可直接一鍵切換「單選／多選／紙本手寫」與選項數量。',
  },
}

export const SUBJECT_LIST: SubjectMeta[] = [
  SUBJECTS.chinese,
  SUBJECTS.english,
  SUBJECTS.mathA,
  SUBJECTS.mathB,
  SUBJECTS.science,
]

let idCounter = 0
export function createUid(prefix = 'q'): string {
  idCounter += 1
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return `${prefix}_${crypto.randomUUID().slice(0, 8)}_${idCounter}`
  }
  return `${prefix}_${Date.now().toString(36)}_${idCounter}_${Math.random().toString(36).slice(2, 6)}`
}

export function buildMathSubFields(questionNumber: string, count: number): MathSubField[] {
  const clamped = Math.max(1, Math.min(6, Math.floor(count)))
  return Array.from({ length: clamped }, (_, i) => ({
    id: `${questionNumber}-${i + 1}`,
    label: clamped === 1 ? questionNumber : `${questionNumber}-${i + 1}`,
  }))
}

export function createQuestion(params: {
  number: string
  type: QuestionType
  optionCount?: number
  points?: number
  section?: string
  isSubQuestion?: boolean
  parentNumber?: string
  subFields?: MathSubField[]
  includeInScore?: boolean
}): QuestionConfig {
  const isHandwritten = params.type === 'handwritten_skip'
  const isMulti = params.type === 'multi'
  const isNumericFill = params.type === 'math_fill'
  const defaultFields: MathSubField[] | undefined = isNumericFill
    ? params.subFields && params.subFields.length > 0
      ? params.subFields
      : buildMathSubFields(params.number, 1)
    : undefined

  return {
    id: createUid('q'),
    number: params.number,
    section: params.section,
    type: params.type,
    optionCount: isNumericFill || isHandwritten ? 0 : (params.optionCount ?? (isMulti ? 5 : 4)),
    isMulti,
    isNumericFill,
    isSubQuestion: Boolean(params.isSubQuestion),
    parentNumber: params.parentNumber,
    subFields: defaultFields,
    points: isHandwritten ? 0 : (params.points ?? 2),
    includeInScore: params.includeInScore ?? !isHandwritten,
    userAnswer: null,
    correctAnswer: null,
    flagged: false,
    status: 'unanswered',
  }
}

export function buildRangeQuestions(
  start: number,
  end: number,
  type: QuestionType,
  optionCount: number,
  points: number,
  section: string,
): QuestionConfig[] {
  const result: QuestionConfig[] = []
  for (let n = start; n <= end; n += 1) {
    result.push(
      createQuestion({
        number: String(n),
        type,
        optionCount,
        points,
        section,
      }),
    )
  }
  return result
}

export const EXAM_TEMPLATES: ExamTemplate[] = [
  // ============ 國文（國綜） ============
  {
    id: 'chinese_115_official',
    subject: 'chinese',
    name: '113–115 國綜（36 題＋手寫）',
    description: '單選 1–24 (48分)・多選 25–31 (28分)・混合 32–36 (選擇4＋手寫20)',
    durationMin: 90,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 24, 'single', 4, 2, '單選'),
      ...buildRangeQuestions(25, 31, 'multi', 5, 4, '多選'),
      createQuestion({ number: '32', type: 'single', optionCount: 4, points: 2, section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '33', type: 'handwritten_skip', section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '34', type: 'single', optionCount: 4, points: 2, section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '35', type: 'handwritten_skip', section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '36', type: 'handwritten_skip', section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
    ],
  },
  {
    id: 'chinese_legacy_42',
    subject: 'chinese',
    name: '107–110 舊制國選（42 題）',
    description: '單選 1–34 (68分)・多選 35–42 (32分)・無混合題，滿分 100',
    durationMin: 80,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 34, 'single', 4, 2, '單選'),
      ...buildRangeQuestions(35, 42, 'multi', 5, 4, '多選'),
    ],
  },
  {
    id: 'chinese_quick_20',
    subject: 'chinese',
    name: '國綜練習（20 題）',
    description: '單選 1–15・多選 16–20',
    durationMin: 45,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 15, 'single', 4, 2, '單選'),
      ...buildRangeQuestions(16, 20, 'multi', 5, 4, '多選'),
    ],
  },

  // ============ 英文 ============
  {
    id: 'english_115_official',
    subject: 'english',
    name: '111–115 英文（49 題＋翻譯作文）',
    description: '選擇 62＋混合 10 (選4/非選6)＋中譯英 8＋作文 20＝100 分',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 10, 'single', 4, 1, '詞彙'),
      ...buildRangeQuestions(11, 20, 'single', 4, 1, '綜合'),
      ...buildRangeQuestions(21, 30, 'single', 10, 1, '文意選填'),
      ...buildRangeQuestions(31, 34, 'single', 5, 2, '篇章結構'),
      ...buildRangeQuestions(35, 46, 'single', 4, 2, '閱讀'),
      createQuestion({ number: '47', type: 'single', optionCount: 6, points: 2, section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '48', type: 'handwritten_skip', section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
      createQuestion({ number: '49', type: 'multi', optionCount: 6, points: 2, section: '混合題', isSubQuestion: true, parentNumber: '混合題' }),
    ],
  },
  {
    id: 'english_legacy_56',
    subject: 'english',
    name: '106–110 舊制英文（56 題＋翻譯作文）',
    description: '詞彙 15・綜合 15・選填 10・閱讀 16 (72分)＋中譯英 8＋作文 20',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 15, 'single', 4, 1, '詞彙'),
      ...buildRangeQuestions(16, 30, 'single', 4, 1, '綜合'),
      ...buildRangeQuestions(31, 40, 'single', 10, 1, '文意選填'),
      ...buildRangeQuestions(41, 56, 'single', 4, 2, '閱讀'),
    ],
  },
  {
    id: 'english_matching_al',
    subject: 'english',
    name: '英文配對 A–L（30 題）',
    description: '單選 1–18 (A–D)・配對 19–30 (A–L)',
    durationMin: 60,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 18, 'single', 4, 1, '單選'),
      ...buildRangeQuestions(19, 30, 'single', 12, 1, '配對 A–L'),
    ],
  },

  // ============ 數學 A ============
  {
    id: 'mathA_115_official',
    subject: 'mathA',
    name: '111–115 數學 A（20 題＋非選）',
    description: '單選 1–6 (30)・多選 7–12 (30)・選填 13–17 (25)・混合 18–20 (15)',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 6, 'single', 5, 5, '單選'),
      ...buildRangeQuestions(7, 12, 'multi', 5, 5, '多選'),
      ...buildRangeQuestions(13, 17, 'math_fill', 0, 5, '選填'),
      createQuestion({
        number: '18',
        type: 'single',
        optionCount: 5,
        points: 3,
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
      createQuestion({
        number: '19',
        type: 'handwritten_skip',
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
      createQuestion({
        number: '20',
        type: 'handwritten_skip',
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
    ],
  },
  {
    id: 'mathA_legacy_20',
    subject: 'mathA',
    name: '106–110 舊制數學（20 題全選填）',
    description: '單選 1–7 (35)・多選 8–13 (30)・選填 A–G (35)＝100 分',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 7, 'single', 5, 5, '單選'),
      ...buildRangeQuestions(8, 13, 'multi', 5, 5, '多選'),
      ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((letter) =>
        createQuestion({
          number: letter,
          type: 'math_fill',
          optionCount: 0,
          points: 5,
          section: '選填',
        }),
      ),
    ],
  },

  // ============ 數學 B ============
  {
    id: 'mathB_115_official',
    subject: 'mathB',
    name: '111–115 數學 B（20 題＋非選）',
    description: '單選 1–7 (35)・多選 8–12 (25)・選填 13–17 (25)・混合 18–20 (15)',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 7, 'single', 5, 5, '單選'),
      ...buildRangeQuestions(8, 12, 'multi', 5, 5, '多選'),
      ...buildRangeQuestions(13, 17, 'math_fill', 0, 5, '選填'),
      createQuestion({
        number: '18',
        type: 'single',
        optionCount: 5,
        points: 3,
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
      createQuestion({
        number: '19',
        type: 'handwritten_skip',
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
      createQuestion({
        number: '20',
        type: 'handwritten_skip',
        section: '混合題',
        isSubQuestion: true,
        parentNumber: '混合題',
      }),
    ],
  },
  {
    id: 'mathB_legacy_20',
    subject: 'mathB',
    name: '106–110 舊制數學（20 題全選填）',
    description: '單選 1–7 (35)・多選 8–13 (30)・選填 A–G (35)＝100 分',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 7, 'single', 5, 5, '單選'),
      ...buildRangeQuestions(8, 13, 'multi', 5, 5, '多選'),
      ...['A', 'B', 'C', 'D', 'E', 'F', 'G'].map((letter) =>
        createQuestion({
          number: letter,
          type: 'math_fill',
          optionCount: 0,
          points: 5,
          section: '選填',
        }),
      ),
    ],
  },

  // ============ 自然 ============
  {
    id: 'science_115_official',
    subject: 'science',
    name: '111–115 自然（56 題＋非選 32 分）',
    description: '選擇 1–36 (72分)・混合 37–56 (選擇 24＋非選 32)＝滿分 128',
    durationMin: 110,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 36, 'single', 5, 2, '第壹部分'),
      ...buildRangeQuestions(37, 56, 'single', 5, 2, '第貳部分').map((q) => ({
        ...q,
        isSubQuestion: true,
        parentNumber: '第貳部分',
      })),
    ],
  },
  {
    id: 'science_legacy_68',
    subject: 'science',
    name: '106–110 舊制自然（68 題）',
    description: '1–68 題・未填詳解自動排除，依比例換算滿分 128 分',
    durationMin: 110,
    buildQuestions: () => [...buildRangeQuestions(1, 68, 'single', 5, 2, '選擇題')],
  },
  {
    id: 'science_quick_20',
    subject: 'science',
    name: '自然練習（20 題）',
    description: '1–20 題・單多選自由切換',
    durationMin: 45,
    buildQuestions: () => [...buildRangeQuestions(1, 20, 'single', 5, 2, '選擇題')],
  },
]

export function getTemplatesForSubject(subject: SubjectId): ExamTemplate[] {
  return EXAM_TEMPLATES.filter((t) => t.subject === subject)
}

export function getDefaultManualScores(
  subject: SubjectId,
  templateId?: string,
): import('../types/exam').ManualScoreItem[] {
  if (subject === 'chinese') {
    if (templateId === 'chinese_legacy_42') {
      return [
        {
          id: 'ch_writing',
          label: '國寫（知性＋情意，另計 50 分）',
          maxPoints: 50,
          earnedPoints: null,
          includeInTotal: false,
        },
      ]
    }
    return [
      {
        id: 'ch_mixed_nonchoice',
        label: '混合題非選擇題（手寫）',
        maxPoints: 20,
        earnedPoints: null,
        includeInTotal: true,
      },
      {
        id: 'ch_writing',
        label: '國寫（知性＋情意，另計 50 分）',
        maxPoints: 50,
        earnedPoints: null,
        includeInTotal: false,
      },
    ]
  }

  if (subject === 'english') {
    if (templateId === 'english_legacy_56') {
      return [
        {
          id: 'en_translation',
          label: '中譯英',
          maxPoints: 8,
          earnedPoints: null,
          includeInTotal: true,
        },
        {
          id: 'en_essay',
          label: '英文作文',
          maxPoints: 20,
          earnedPoints: null,
          includeInTotal: true,
        },
      ]
    }
    return [
      {
        id: 'en_mixed_nonchoice',
        label: '混合題非選擇題（填空／簡答）',
        maxPoints: 6,
        earnedPoints: null,
        includeInTotal: true,
      },
      {
        id: 'en_translation',
        label: '中譯英',
        maxPoints: 8,
        earnedPoints: null,
        includeInTotal: true,
      },
      {
        id: 'en_essay',
        label: '英文作文',
        maxPoints: 20,
        earnedPoints: null,
        includeInTotal: true,
      },
    ]
  }

  if (subject === 'mathA' || subject === 'mathB') {
    if (templateId === 'mathA_legacy_20' || templateId === 'mathB_legacy_20') {
      return []
    }
    return [
      {
        id: 'math_nonchoice',
        label: '混合題非選擇題（手寫／作圖）',
        maxPoints: 12,
        earnedPoints: null,
        includeInTotal: true,
      },
    ]
  }

  if (subject === 'science') {
    if (templateId === 'science_legacy_68') {
      return []
    }
    return [
      {
        id: 'sci_nonchoice',
        label: '第貳部分非選擇題（手寫／作圖）',
        maxPoints: 32,
        earnedPoints: null,
        includeInTotal: true,
      },
    ]
  }

  return []
}
