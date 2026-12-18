import type { AnswerValue, QuestionType } from '../types/exam'
import { sanitizeMathString } from './mathEngine'

export type VoiceAction =
  | { kind: 'answer'; value: AnswerValue; display: string }
  | { kind: 'next' }
  | { kind: 'prev' }
  | { kind: 'flag' }
  | { kind: 'clear' }
  | { kind: 'set_type'; questionType: QuestionType }

const ZH_DIGIT_MAP: Record<string, number> = {
  零: 0,
  〇: 0,
  一: 1,
  壹: 1,
  二: 2,
  兩: 2,
  貳: 2,
  三: 3,
  參: 3,
  四: 4,
  肆: 4,
  五: 5,
  伍: 5,
  六: 6,
  陸: 6,
  七: 7,
  柒: 7,
  八: 8,
  捌: 8,
  九: 9,
  玖: 9,
}

function parseChineseInteger(segment: string): string {
  const trimmed = segment.trim()
  if (!trimmed) return ''
  if (/^\d+$/.test(trimmed)) return trimmed

  // Handle decimal like 二點五 or 0點75
  if (trimmed.includes('點') || trimmed.includes('.')) {
    const [intPart, decPart] = trimmed.split(/[點.]/)
    const parsedInt = intPart ? parseChineseInteger(intPart) : '0'
    const parsedDec = [...(decPart ?? '')]
      .map((ch) => (ch in ZH_DIGIT_MAP ? String(ZH_DIGIT_MAP[ch]) : /\d/.test(ch) ? ch : ''))
      .join('')
    if (!parsedDec) return parsedInt
    return `${parsedInt}.${parsedDec}`
  }

  // Handle Chinese tens/hundreds e.g. 十二 -> 12, 二十五 -> 25, 一百零三 -> 103
  if (/^[零〇一壹二兩貳三參四肆五伍六陸七柒八捌九玖十拾百佰]+$/.test(trimmed)) {
    if (!trimmed.includes('十') && !trimmed.includes('拾') && !trimmed.includes('百') && !trimmed.includes('佰')) {
      return [...trimmed].map((ch) => String(ZH_DIGIT_MAP[ch] ?? '')).join('')
    }
    let total = 0
    let current = 0
    for (const ch of trimmed) {
      if (ch === '百' || ch === '佰') {
        total += (current || 1) * 100
        current = 0
      } else if (ch === '十' || ch === '拾') {
        total += (current || 1) * 10
        current = 0
      } else if (ch in ZH_DIGIT_MAP) {
        current = ZH_DIGIT_MAP[ch]
      }
    }
    total += current
    return String(total)
  }

  return trimmed
}

function parseChineseMathTerm(raw: string): string {
  let s = raw.trim()
  if (!s) return ''

  let sign = ''
  if (s.startsWith('正負') || s.startsWith('±')) {
    sign = '±'
    s = s.replace(/^(正負|±)/, '').trim()
  } else if (s.startsWith('負') || s.startsWith('-') || s.startsWith('−')) {
    sign = '-'
    s = s.replace(/^(負|-|−)/, '').trim()
  } else if (s.startsWith('正') || s.startsWith('+')) {
    sign = '+'
    s = s.replace(/^(正|\+)/, '').trim()
  }

  // Handle "根號" e.g. 二根號五 -> 2√5, 根號三 -> √3
  if (s.includes('根號') || s.includes('√')) {
    const [before, after] = s.split(/根號|√/)
    const coeff = before ? parseChineseInteger(before) : ''
    const rad = after ? parseChineseInteger(after) : ''
    if (!rad) return ''
    return `${sign}${coeff}√${rad}`
  }

  const num = parseChineseInteger(s)
  if (!num) return ''
  return `${sign}${num}`
}

/**
 * Convert spoken Mandarin / numeric math text (e.g. "負四分之三", "二點五", "負二根號五", "正負三")
 * into clean canonical math fill-in syntax.
 */
export function parseSpokenMath(raw: string): string | null {
  let cleaned = raw
    .trim()
    .replace(/\s+/g, '')
    .replace(/答案是|填|等於|為/g, '')

  if (!cleaned) return null

  // Direct math string already (e.g. "-3/4", "2.5", "±5", "√3")
  const sanitized = sanitizeMathString(cleaned)
  if (/^[+-±]?(?:\d+(?:\.\d+)?|√\d+|\d+√\d+)(?:\/(?:\d+(?:\.\d+)?|√\d+|\d+√\d+))?$/.test(sanitized)) {
    return sanitized
  }

  // Extract leading sign before fraction e.g. "負四分之三" -> sign='-', "四分之三"
  let outerSign = ''
  if (cleaned.startsWith('正負') || cleaned.startsWith('±')) {
    outerSign = '±'
    cleaned = cleaned.replace(/^(正負|±)/, '')
  } else if (cleaned.startsWith('負') || cleaned.startsWith('-') || cleaned.startsWith('−')) {
    outerSign = '-'
    cleaned = cleaned.replace(/^(負|-|−)/, '')
  } else if (cleaned.startsWith('正') || cleaned.startsWith('+')) {
    outerSign = '+'
    cleaned = cleaned.replace(/^(正|\+)/, '')
  }

  // Chinese fraction: "<den>分之<num>" e.g. "二分之一" -> 1/2, "二分之根號三" -> √3/2
  if (cleaned.includes('分之')) {
    const [denRaw, numRaw] = cleaned.split('分之')
    const den = parseChineseMathTerm(denRaw)
    const num = parseChineseMathTerm(numRaw)
    if (den && num) {
      return `${outerSign}${num}/${den}`
    }
  }

  const term = parseChineseMathTerm(cleaned)
  if (term && /^[+-±]?[\d.√]+$/.test(term)) {
    return `${outerSign}${term}`
  }

  return null
}

/**
 * Parse spoken transcript into an exam action or answer value.
 */
export function parseSpokenCommand(
  transcript: string,
  questionType: QuestionType,
  optionCount: number,
  activeMathFieldId = 'main',
): VoiceAction | null {
  const text = transcript.trim()
  if (!text) return null
  const lower = text.toLowerCase()

  // Navigation & utility commands
  if (/下一題|下一個|往後|next/.test(lower)) return { kind: 'next' }
  if (/上一題|上一個|往前|prev|back/.test(lower)) return { kind: 'prev' }
  if (/標記|待檢查|flag/.test(lower)) return { kind: 'flag' }
  if (/清除|清空|重填|重選|clear/.test(lower)) return { kind: 'clear' }
  if (/切換?多選|改多選|^多選$/.test(lower)) return { kind: 'set_type', questionType: 'multi' }
  if (/切換?單選|改單選|^單選$/.test(lower)) return { kind: 'set_type', questionType: 'single' }
  if (/紙本|手寫|略過/.test(lower)) return { kind: 'set_type', questionType: 'handwritten_skip' }

  if (questionType === 'handwritten_skip') return null

  if (questionType === 'math_fill') {
    const parsed = parseSpokenMath(text)
    if (!parsed) return null
    return {
      kind: 'answer',
      value: { kind: 'math_fill', fields: { [activeMathFieldId]: parsed } },
      display: parsed,
    }
  }

  // Choice extraction (A..L bounded by optionCount)
  const validLetters = Array.from(
    { length: Math.max(2, Math.min(12, optionCount)) },
    (_, i) => String.fromCharCode(65 + i),
  )
  const validSet = new Set(validLetters)

  // Normalize common Taiwanese Mandarin homophones for A-E when isolated
  const normalized = text
    .toUpperCase()
    .replace(/甲/g, ' A ')
    .replace(/乙/g, ' B ')
    .replace(/丙/g, ' C ')
    .replace(/丁/g, ' D ')
    .replace(/戊/g, ' E ')
    .replace(/欸|ㄟ/g, ' A ')
    .replace(/[，,、跟和與加+]/g, ' ')

  const found: string[] = []
  const matches = normalized.match(/[A-L]/g) ?? []
  for (const letter of matches) {
    if (validSet.has(letter)) {
      found.push(letter)
    }
  }

  // Fallback for "選 1" .. "選 5"
  if (found.length === 0) {
    const numMatches = text.match(/[1-6一二三四五六]/g) ?? []
    const idxMap: Record<string, number> = {
      '1': 0,
      一: 0,
      '2': 1,
      二: 1,
      '3': 2,
      三: 2,
      '4': 3,
      四: 3,
      '5': 4,
      五: 4,
      '6': 5,
      六: 5,
    }
    for (const tok of numMatches) {
      const idx = idxMap[tok]
      if (idx !== undefined && idx < validLetters.length) {
        found.push(validLetters[idx])
      }
    }
  }

  if (found.length === 0) return null

  if (questionType === 'single') {
    const choice = found[found.length - 1]
    return {
      kind: 'answer',
      value: { kind: 'single', choice },
      display: choice,
    }
  }

  const uniqueSorted = [...new Set(found)].sort()
  return {
    kind: 'answer',
    value: { kind: 'multi', choices: uniqueSorted },
    display: uniqueSorted.join(' + '),
  }
}
