import type { PlannerState } from './planner'

export type SubjectId = 'chinese' | 'english' | 'mathA' | 'mathB' | 'science'

export type QuestionType = 'single' | 'multi' | 'math_fill' | 'handwritten_skip'

export type QuestionStatus = 'unanswered' | 'answered' | 'flagged' | 'graded'

export type ExamStatus = 'in_progress' | 'answer_key_input' | 'graded'

export type MultiChoiceScoringMode = 'all_or_nothing' | 'ceec_partial'

export type MathInputMode = 'keypad' | 'fraction' | 'bubble'

export type FontScale = 'normal' | 'large' | 'xlarge'

export type ThemeMode = 'system' | 'light' | 'dark'

export type GradeVerdict =
  | 'correct'
  | 'partial'
  | 'wrong'
  | 'unanswered'
  | 'needs_manual'
  | 'excluded'

export interface MathSubField {
  id: string
  label: string // e.g., "13-1", "13-2", "主答案"
}

export type AnswerValue =
  | { kind: 'single'; choice: string }
  | { kind: 'multi'; choices: string[] }
  | { kind: 'math_fill'; fields: Record<string, string> }

export interface QuestionGradeResult {
  verdict: GradeVerdict
  earnedPoints: number
  maxPoints: number
  manualOverride?: 'correct' | 'wrong' | 'excluded'
  manualDeduction?: number // Custom points deducted on this single question (0..maxPoints)
  note?: string
  fieldResults?: Record<string, 'correct' | 'wrong' | 'unanswered' | 'needs_manual'>
}

export interface QuestionConfig {
  id: string
  number: string // e.g. "1", "13", "32-1"
  section?: string // e.g. "一、單選題", "混合題選擇"
  type: QuestionType
  optionCount: number // 4=A~D, 5=A~E, 6=A~F, 10=A~J, 12=A~L
  isMulti: boolean
  isNumericFill: boolean
  isSubQuestion: boolean
  parentNumber?: string
  subFields?: MathSubField[]
  points: number
  includeInScore: boolean
  userAnswer: AnswerValue | null
  correctAnswer: AnswerValue | null
  flagged: boolean
  status: QuestionStatus
  gradeResult?: QuestionGradeResult
}

export interface ManualScoreItem {
  id: string
  label: string // e.g. "混合題非選", "中譯英", "英文作文", "國寫（作文）"
  maxPoints: number
  earnedPoints: number | null // null = 尚未輸入（不計入總分與分母）
  includeInTotal?: boolean // default true; false for separate-session scores like 國寫 (50 分)
}

export interface ExamSummary {
  totalQuestions: number
  scoredQuestions: number
  excludedQuestions: number
  answeredCount: number
  correctCount: number
  partialCount: number
  wrongCount: number
  unansweredCount: number
  needsManualCount: number
  accuracy: number // 0 - 100
  earnedPoints: number
  maxPoints: number
  objectiveEarnedPoints?: number
  objectiveMaxPoints?: number
  manualEarnedPoints?: number
  manualMaxPoints?: number
  scaledScore?: number // Proportional score on standard scale (e.g. Science out of 128)
  scaledMaxPoints?: number // e.g. 128 for Science
}

export type OptionStyle = 'alpha' | 'numeric'

export interface ExamRecord {
  id: string
  subject: SubjectId
  title: string
  bookName?: string // Workbook / series name for grouping wrong questions (e.g. "刷霸")
  roundNumber?: number // Optional round number (e.g. 1, 2, 8)
  examDate: string // YYYY-MM-DD
  status: ExamStatus
  templateId?: string
  timerEnabled: boolean
  timerDurationSec: number
  elapsedSec: number
  timerRunningSince?: number | null
  overtimeUnlocked?: boolean
  currentQuestionIndex: number
  multiChoiceScoringMode: MultiChoiceScoringMode
  mathEquivalentMode: boolean
  questions: QuestionConfig[]
  manualScores?: ManualScoreItem[]
  summary?: ExamSummary
  createdAt: number
  updatedAt: number
  gradedAt?: number
}

export interface WrongQuestionRecord {
  id: string // `${examId}_${questionId}`
  examId: string
  questionId: string
  subject: SubjectId
  examTitle: string
  bookName?: string
  roundNumber?: number
  examDate: string
  questionNumber: string
  section?: string
  questionType: QuestionType
  optionCount: number
  subFields?: MathSubField[]
  userAnswer: AnswerValue | null
  correctAnswer: AnswerValue | null
  flagged?: boolean
  corrected: boolean
  removed: boolean
  note?: string
  createdAt: number
  updatedAt: number
}

export interface AppSettings {
  id: 'default'
  themeMode: ThemeMode
  fontScale: FontScale
  defaultMathInputMode: MathInputMode
  mathEquivalentDefault: boolean
  multiChoiceScoringDefault: MultiChoiceScoringMode
  autoAdvanceAnswerKey: boolean
  hapticFeedback: boolean
  oneHandedLayout: boolean
  customTitlePresets?: string[]
  targetSubjects?: SubjectId[]
  planner?: PlannerState
  updatedAt?: number
}

export interface DeletedRecord {
  id: string
  kind: 'exam' | 'wrong'
  examId?: string
  subject?: SubjectId
  createdAt: number
  deletedAt: number
}

export interface BackupPayload {
  version: 1
  app: 'gsat-mate'
  exportedAt: string
  exams: ExamRecord[]
  wrongQuestions: WrongQuestionRecord[]
  settings: AppSettings
}

export interface SubjectMeta {
  id: SubjectId
  name: string
  shortName: string
  subtitle: string
  defaultDurationMin: number
  accentColor: string
  softBg: string
  badgeText: string
  pillClass: string
  paperNote: string
}

export interface ExamTemplate {
  id: string
  subject: SubjectId
  name: string
  description: string
  durationMin: number
  buildQuestions: () => QuestionConfig[]
}
