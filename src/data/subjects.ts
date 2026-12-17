import type {
  ExamTemplate,
  MathSubField,
  QuestionConfig,
  QuestionType,
  SubjectId,
  SubjectMeta,
} from '../types/exam'

export const OPTION_LETTERS = ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'J', 'K', 'L'] as const

export function getOptionLabels(count: number): string[] {
  const clamped = Math.max(2, Math.min(OPTION_LETTERS.length, count))
  return OPTION_LETTERS.slice(0, clamped) as unknown as string[]
}

export const SUBJECTS: Record<SubjectId, SubjectMeta> = {
  chinese: {
    id: 'chinese',
    name: '國文（國綜）',
    shortName: '國綜',
    subtitle: '單選 A–D / 多選 A–E / 混合題選擇',
    defaultDurationMin: 90,
    accentColor: '#FF9F0A',
    softBg: '#FFF7ED',
    badgeText: '#9A3412',
    pillClass: 'bg-orange-100 text-orange-800 dark:bg-orange-500/20 dark:text-orange-300',
    paperNote: '國寫作文與閱讀手寫簡答留於紙本作答，手機僅記錄選擇題。',
  },
  english: {
    id: 'english',
    name: '英文',
    shortName: '英文',
    subtitle: '詞彙 / 綜合 / 文意選填 A–J / 篇章結構 / 閱讀',
    defaultDurationMin: 100,
    accentColor: '#38BDF8',
    softBg: '#F0F9FF',
    badgeText: '#075985',
    pillClass: 'bg-sky-100 text-sky-800 dark:bg-sky-500/20 dark:text-sky-300',
    paperNote: '中譯英、英文作文與手寫填空保留於紙本，手機專注客觀選擇題。',
  },
  mathA: {
    id: 'mathA',
    name: '數學 A',
    shortName: '數 A',
    subtitle: '單選 / 多選 / 數字選填（含多欄位、分數、根號）',
    defaultDurationMin: 100,
    accentColor: '#0A84FF',
    softBg: '#EFF6FF',
    badgeText: '#1D4ED8',
    pillClass: 'bg-blue-100 text-blue-800 dark:bg-[#0A84FF]/20 dark:text-[#64D2FF]',
    paperNote: '非選擇題（列式、證明、作圖）請留紙本作答，手機處理單選、多選與選填。',
  },
  mathB: {
    id: 'mathB',
    name: '數學 B',
    shortName: '數 B',
    subtitle: '單選 / 多選 / 數字選填（含多欄位、分數、根號）',
    defaultDurationMin: 100,
    accentColor: '#5E5CE6',
    softBg: '#EEF2FF',
    badgeText: '#3730A3',
    pillClass: 'bg-indigo-100 text-indigo-800 dark:bg-indigo-500/25 dark:text-indigo-300',
    paperNote: '非選擇題（列式、證明、作圖）請留紙本作答，手機處理單選、多選與選填。',
  },
  science: {
    id: 'science',
    name: '自然',
    shortName: '自然',
    subtitle: '單多選混排（逐題一鍵切換單／多選、A–F 與紙本手寫）',
    defaultDurationMin: 110,
    accentColor: '#30D158',
    softBg: '#ECFDF5',
    badgeText: '#065F46',
    pillClass: 'bg-emerald-100 text-emerald-800 dark:bg-[#30D158]/20 dark:text-[#30D158]',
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
      : [{ id: 'main', label: `第 ${params.number} 題` }]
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
    name: '115 學測國綜官方架構（33 選擇題 + 混合題）',
    description: '單選 1–24（A–D, 2分）、多選 25–31（A–E, 4分）、混合題組選擇 32, 34（A–D, 2分），手寫題自動略過。',
    durationMin: 90,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 24, 'single', 4, 2, '一、單選題'),
      ...buildRangeQuestions(25, 31, 'multi', 5, 4, '二、多選題'),
      createQuestion({ number: '32', type: 'single', optionCount: 4, points: 2, section: '第貳部分、混合題', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '33', type: 'handwritten_skip', section: '第貳部分、混合題（紙本手寫）', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '34', type: 'single', optionCount: 4, points: 2, section: '第貳部分、混合題', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '35', type: 'handwritten_skip', section: '第貳部分、混合題（紙本手寫）', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '36', type: 'handwritten_skip', section: '第貳部分、混合題（紙本手寫）', isSubQuestion: true, parentNumber: '混合題組' }),
    ],
  },
  {
    id: 'chinese_quick_20',
    subject: 'chinese',
    name: '國綜快速練習卷（20 題）',
    description: '單選 1–15（A–D, 2分）、多選 16–20（A–E, 4分），適合分回練習。',
    durationMin: 45,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 15, 'single', 4, 2, '一、單選題'),
      ...buildRangeQuestions(16, 20, 'multi', 5, 4, '二、多選題'),
    ],
  },

  // ============ 英文 ============
  {
    id: 'english_115_official',
    subject: 'english',
    name: '115 學測英文官方架構（第 1–46 題 + 混合選擇）',
    description: '詞彙 1–10(A–D)、綜合 11–20(A–D)、文意選填 21–30(A–J)、115 新制篇章結構 31–34(A–E)、閱讀 35–46(A–D) 與混合選擇題。',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 10, 'single', 4, 1, '一、詞彙題'),
      ...buildRangeQuestions(11, 20, 'single', 4, 1, '二、綜合測驗'),
      ...buildRangeQuestions(21, 30, 'single', 10, 1, '三、文意選填 (A–J)'),
      ...buildRangeQuestions(31, 34, 'single', 5, 2, '四、篇章結構 (115 新制五選四)'),
      ...buildRangeQuestions(35, 46, 'single', 4, 2, '五、閱讀測驗'),
      createQuestion({ number: '47', type: 'single', optionCount: 6, points: 2, section: '第貳部分、混合題選擇', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '48', type: 'handwritten_skip', section: '第貳部分、混合題（紙本填空）', isSubQuestion: true, parentNumber: '混合題組' }),
      createQuestion({ number: '49', type: 'multi', optionCount: 6, points: 2, section: '第貳部分、混合題選擇', isSubQuestion: true, parentNumber: '混合題組' }),
    ],
  },
  {
    id: 'english_matching_al',
    subject: 'english',
    name: '英文模考含 A–L 配對題（30 題）',
    description: '單選 1–18（A–D）＋ 選項配對 19–30（A–L，12 個選項）。',
    durationMin: 60,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 18, 'single', 4, 1, '一般選擇題 (A–D)'),
      ...buildRangeQuestions(19, 30, 'single', 12, 1, '文意選填 / 配對題 (A–L)'),
    ],
  },

  // ============ 數學 A ============
  {
    id: 'mathA_115_official',
    subject: 'mathA',
    name: '115 學測數學 A 官方架構（第 1–20 題）',
    description: '單選 1–6（5分）、多選 7–12（5分）、選填 13–17（含多欄位子題，5分）、混合題選擇/選填（18 單選、19–20 留紙本）。',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 6, 'single', 5, 5, '一、單選題'),
      ...buildRangeQuestions(7, 12, 'multi', 5, 5, '二、多選題'),
      createQuestion({
        number: '13',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '13-1', label: '13-1' },
          { id: '13-2', label: '13-2' },
        ],
      }),
      createQuestion({
        number: '14',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [{ id: '14-1', label: '14' }],
      }),
      createQuestion({
        number: '15',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '15-1', label: '15-1' },
          { id: '15-2', label: '15-2' },
          { id: '15-3', label: '15-3' },
        ],
      }),
      createQuestion({
        number: '16',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [{ id: '16-1', label: '16' }],
      }),
      createQuestion({
        number: '17',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '17-1', label: '17-1' },
          { id: '17-2', label: '17-2' },
        ],
      }),
      createQuestion({
        number: '18',
        type: 'single',
        optionCount: 5,
        points: 3,
        section: '第貳部分、混合題',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
      createQuestion({
        number: '19',
        type: 'handwritten_skip',
        section: '第貳部分、混合題（紙本計算）',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
      createQuestion({
        number: '20',
        type: 'handwritten_skip',
        section: '第貳部分、混合題（紙本證明）',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
    ],
  },

  // ============ 數學 B ============
  {
    id: 'mathB_115_official',
    subject: 'mathB',
    name: '115 學測數學 B 官方架構（第 1–20 題）',
    description: '單選 1–7（5分）、多選 8–12（5分）、選填 13–17（含多欄位子題，5分）、混合題選擇 18 與紙本非選 19–20。',
    durationMin: 100,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 7, 'single', 5, 5, '一、單選題'),
      ...buildRangeQuestions(8, 12, 'multi', 5, 5, '二、多選題'),
      createQuestion({
        number: '13',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '13-1', label: '13-1' },
          { id: '13-2', label: '13-2' },
        ],
      }),
      createQuestion({
        number: '14',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [{ id: '14-1', label: '14' }],
      }),
      createQuestion({
        number: '15',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '15-1', label: '15-1' },
          { id: '15-2', label: '15-2' },
        ],
      }),
      createQuestion({
        number: '16',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [{ id: '16-1', label: '16' }],
      }),
      createQuestion({
        number: '17',
        type: 'math_fill',
        points: 5,
        section: '三、選填題',
        subFields: [
          { id: '17-1', label: '17-1' },
          { id: '17-2', label: '17-2' },
          { id: '17-3', label: '17-3' },
        ],
      }),
      createQuestion({
        number: '18',
        type: 'single',
        optionCount: 5,
        points: 3,
        section: '第貳部分、混合題',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
      createQuestion({
        number: '19',
        type: 'handwritten_skip',
        section: '第貳部分、混合題（紙本計算）',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
      createQuestion({
        number: '20',
        type: 'handwritten_skip',
        section: '第貳部分、混合題（紙本說明）',
        isSubQuestion: true,
        parentNumber: '混合題組',
      }),
    ],
  },

  // ============ 自然 ============
  {
    id: 'science_115_official',
    subject: 'science',
    name: '115 學測自然官方架構（共 56 題・單多選混排）',
    description:
      '依 115 學測自然架構：第 1–36 題（每題 2 分，單選與多選混排）＋ 第貳部分混合題 37–56 題。每份考卷單／多選與手寫位置不同，作答時每題均可直接一鍵切換單選、多選、A–D/E/F 或紙本手寫。',
    durationMin: 110,
    buildQuestions: () => [
      ...buildRangeQuestions(
        1,
        36,
        'single',
        5,
        2,
        '第壹部分、選擇題（單／多選混排，可逐題一鍵切換）',
      ),
      ...buildRangeQuestions(
        37,
        56,
        'single',
        5,
        2,
        '第貳部分、混合題組（可逐題切換單／多選或紙本手寫）',
      ).map((q) => ({ ...q, isSubQuestion: true, parentNumber: '第貳部分混合題' })),
    ],
  },
  {
    id: 'science_quick_20',
    subject: 'science',
    name: '自然分回練習卷（20 題・單多選自由切換）',
    description: '第 1–20 題（預設 A–E，每題 2 分），作答與對答案時可隨時逐題切換單選、多選或 A–F。',
    durationMin: 45,
    buildQuestions: () => [
      ...buildRangeQuestions(1, 20, 'single', 5, 2, '自然選擇題（可逐題切換單／多選）'),
    ],
  },
]

export function getTemplatesForSubject(subject: SubjectId): ExamTemplate[] {
  return EXAM_TEMPLATES.filter((t) => t.subject === subject)
}
