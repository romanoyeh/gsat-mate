/**
 * Math answer normalization and comparison engine for GSAT Math A / Math B fill-in questions.
 *
 * Supports:
 * - Integers, positive/negative signs (+5, -3), plus-minus (±3)
 * - Decimals (2.5, -0.75)
 * - Fractions (1/2, -3/4, 2/4 equivalent to 1/2 when equivalentMode = true)
 * - Quadratic radicals (√3, -2√5, √12 == 2√3, 1/√2 == √2/2)
 * - Safe deterministic fallback with manual confirmation (`needs_manual`) when ambiguous
 */

export type MathCompareVerdict = 'correct' | 'wrong' | 'unanswered' | 'needs_manual'

export interface MathCompareResult {
  verdict: MathCompareVerdict
  note?: string
  normalizedUser: string
  normalizedCorrect: string
}

interface Rational {
  num: bigint
  den: bigint // always > 0
}

interface QuadraticRadical {
  plusMinus: boolean
  coeff: Rational // rational multiplier, sign lives here unless plusMinus=true (then coeff >= 0)
  radicand: bigint // square-free integer >= 1 (1 means purely rational)
}

function absBigInt(n: bigint): bigint {
  return n < 0n ? -n : n
}

function gcdBigInt(a: bigint, b: bigint): bigint {
  let x = absBigInt(a)
  let y = absBigInt(b)
  while (y !== 0n) {
    const t = x % y
    x = y
    y = t
  }
  return x === 0n ? 1n : x
}

function reduceRational(num: bigint, den: bigint): Rational {
  if (den === 0n) {
    throw new Error('Division by zero')
  }
  let n = num
  let d = den
  if (d < 0n) {
    n = -n
    d = -d
  }
  if (n === 0n) {
    return { num: 0n, den: 1n }
  }
  const g = gcdBigInt(n, d)
  return { num: n / g, den: d / g }
}

function mulRational(a: Rational, b: Rational): Rational {
  return reduceRational(a.num * b.num, a.den * b.den)
}

function divRational(a: Rational, b: Rational): Rational {
  return reduceRational(a.num * b.den, a.den * b.num)
}

function simplifySquareRootInt(n: bigint): { outside: bigint; inside: bigint } {
  if (n < 0n) {
    throw new Error('Negative radicand')
  }
  if (n === 0n) {
    return { outside: 0n, inside: 1n }
  }
  let outside = 1n
  let inside = n
  let factor = 2n
  while (factor * factor <= inside && factor <= 100000n) {
    while (inside % (factor * factor) === 0n) {
      outside *= factor
      inside /= factor * factor
    }
    factor += factor === 2n ? 1n : 2n
  }
  return { outside, inside }
}

/**
 * Normalize Unicode symbols and whitespace to a clean canonical math string.
 */
export function sanitizeMathString(raw: string): string {
  if (!raw) return ''
  let s = raw.trim()
  // Fullwidth digits & symbols to ASCII / canonical unicode
  s = s.replace(/[０-９]/g, (ch) => String.fromCharCode(ch.charCodeAt(0) - 0xfee0))
  s = s
    .replace(/[−–—－]/g, '-')
    .replace(/[＋]/g, '+')
    .replace(/[／÷]/g, '/')
    .replace(/[×·＊]/g, '*')
    .replace(/[．。]/g, '.')
    .replace(/[（]/g, '(')
    .replace(/[）]/g, ')')
    .replace(/\+-|-\+|＋－/g, '±')
    .replace(/\s+/g, '')
  return s
}

/**
 * Parse a purely numeric string (integer or decimal, optional sign) into an exact Rational.
 */
function parseDecimalToRational(str: string): Rational | null {
  const m = str.match(/^([+-])?(?:(\d+)(?:\.(\d*))?|\.(\d+))$/)
  if (!m) return null
  const sign = m[1] === '-' ? -1n : 1n
  const intPart = m[2] ?? '0'
  const fracPart = m[3] ?? m[4] ?? ''
  if (fracPart.length === 0) {
    return reduceRational(sign * BigInt(intPart), 1n)
  }
  const scale = 10n ** BigInt(fracPart.length)
  const combined = BigInt(intPart) * scale + BigInt(fracPart)
  return reduceRational(sign * combined, scale)
}

function stripOuterParens(s: string): string {
  let out = s
  while (out.startsWith('(') && out.endsWith(')')) {
    let depth = 0
    let wrapsWhole = true
    for (let i = 0; i < out.length; i += 1) {
      if (out[i] === '(') depth += 1
      else if (out[i] === ')') depth -= 1
      if (depth === 0 && i < out.length - 1) {
        wrapsWhole = false
        break
      }
    }
    if (wrapsWhole) {
      out = out.slice(1, -1)
    } else {
      break
    }
  }
  return out
}

/**
 * Parse a simple radical monomial like:
 * 5, -3, 2.5, √3, -2√5, (3√2), √(12), ±√3
 */
function parseRadicalAtom(raw: string): QuadraticRadical | null {
  let s = stripOuterParens(raw)
  if (!s) return null

  let plusMinus = false
  let sign = 1n
  if (s.startsWith('±')) {
    plusMinus = true
    s = s.slice(1)
  } else if (s.startsWith('-')) {
    sign = -1n
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }

  s = stripOuterParens(s)
  if (!s) return null

  // Pure rational number
  if (!s.includes('√')) {
    const r = parseDecimalToRational(s)
    if (!r) return null
    const coeff = plusMinus
      ? { num: absBigInt(r.num), den: r.den }
      : reduceRational(sign * r.num, r.den)
    return { plusMinus, coeff, radicand: 1n }
  }

  // Single √ form: [coeff][*]√(num) or [coeff]√num
  const sqrtIdx = s.indexOf('√')
  if (s.indexOf('√', sqrtIdx + 1) !== -1) {
    return null // multiple √ in one atom
  }

  let prefix = s.slice(0, sqrtIdx)
  let radicandStr = s.slice(sqrtIdx + 1)

  if (prefix.endsWith('*')) {
    prefix = prefix.slice(0, -1)
  }
  radicandStr = stripOuterParens(radicandStr)
  if (!radicandStr) return null

  let coeffRad: Rational = { num: 1n, den: 1n }
  if (prefix.length > 0) {
    const parsedPrefix = parseDecimalToRational(stripOuterParens(prefix))
    if (!parsedPrefix) return null
    coeffRad = parsedPrefix
  }

  // Radicand can be an integer or decimal/fraction like √(9/4) or √2.25
  let radRational: Rational | null = null
  if (radicandStr.includes('/')) {
    const parts = radicandStr.split('/')
    if (parts.length !== 2) return null
    const rn = parseDecimalToRational(stripOuterParens(parts[0]))
    const rd = parseDecimalToRational(stripOuterParens(parts[1]))
    if (!rn || !rd || rd.num === 0n) return null
    radRational = divRational(rn, rd)
  } else {
    radRational = parseDecimalToRational(radicandStr)
  }

  if (!radRational || radRational.num < 0n) return null
  if (radRational.num === 0n) {
    return { plusMinus: false, coeff: { num: 0n, den: 1n }, radicand: 1n }
  }

  // √(a/b) = √(a*b) / b
  const prod = radRational.num * radRational.den
  const { outside, inside } = simplifySquareRootInt(prod)
  const sqrtFactor = reduceRational(outside, radRational.den)
  let totalCoeff = mulRational(coeffRad, sqrtFactor)

  if (plusMinus) {
    totalCoeff = { num: absBigInt(totalCoeff.num), den: totalCoeff.den }
  } else {
    totalCoeff = reduceRational(sign * totalCoeff.num, totalCoeff.den)
  }

  return {
    plusMinus,
    coeff: totalCoeff,
    radicand: totalCoeff.num === 0n ? 1n : inside,
  }
}

/**
 * Parse a fraction or monomial of quadratic radicals:
 * e.g. -3/4, 2/4, (2√3)/4, 1/√2, -√12/6, ±3/2
 */
export function parseQuadraticRadical(raw: string): QuadraticRadical | null {
  const s = sanitizeMathString(raw)
  if (!s) return null

  // Find top-level single '/' (outside parens)
  let depth = 0
  let slashIndex = -1
  let slashCount = 0
  for (let i = 0; i < s.length; i += 1) {
    const ch = s[i]
    if (ch === '(') depth += 1
    else if (ch === ')') depth -= 1
    else if (ch === '/' && depth === 0) {
      slashIndex = i
      slashCount += 1
    }
  }

  if (depth !== 0) return null

  if (slashCount === 0) {
    return parseRadicalAtom(s)
  }

  if (slashCount > 1) {
    return null
  }

  let left = s.slice(0, slashIndex)
  const right = s.slice(slashIndex + 1)
  if (!left || !right) return null

  let plusMinus = false
  if (left.startsWith('±')) {
    plusMinus = true
    left = left.slice(1)
  }

  const numAtom = parseRadicalAtom(left)
  const denAtom = parseRadicalAtom(right)
  if (!numAtom || !denAtom) return null
  if (denAtom.coeff.num === 0n) return null

  const combinedPlusMinus = plusMinus || numAtom.plusMinus || denAtom.plusMinus

  // (c1 √r1) / (c2 √r2) = (c1 / (c2 * r2)) * √(r1 * r2)
  const { outside, inside } = simplifySquareRootInt(numAtom.radicand * denAtom.radicand)
  const rawCoeff = divRational(
    mulRational(numAtom.coeff, { num: outside, den: 1n }),
    mulRational(denAtom.coeff, { num: denAtom.radicand, den: 1n }),
  )

  const coeff = combinedPlusMinus
    ? { num: absBigInt(rawCoeff.num), den: rawCoeff.den }
    : rawCoeff

  return {
    plusMinus: coeff.num === 0n ? false : combinedPlusMinus,
    coeff,
    radicand: coeff.num === 0n ? 1n : inside,
  }
}

export function formatCanonicalRadical(q: QuadraticRadical): string {
  if (q.coeff.num === 0n) return '0'
  const signStr = q.plusMinus ? '±' : q.coeff.num < 0n ? '-' : ''
  const absNum = absBigInt(q.coeff.num)
  const den = q.coeff.den

  if (q.radicand === 1n) {
    return den === 1n ? `${signStr}${absNum}` : `${signStr}${absNum}/${den}`
  }

  const numPart = absNum === 1n ? `√${q.radicand}` : `${absNum}√${q.radicand}`
  return den === 1n ? `${signStr}${numPart}` : `${signStr}${numPart}/${den}`
}

/**
 * Safe recursive-descent numeric evaluator (NO eval/Function) for detecting
 * likely-equivalent compound expressions like (1+√2)/2 vs 1/2+√2/2.
 */
function safeEvaluateNumeric(raw: string): number | null {
  const s = sanitizeMathString(raw)
  if (!s || s.includes('±')) return null
  let pos = 0

  const peek = () => s[pos] ?? ''
  const consume = () => s[pos++] ?? ''

  function parseExpression(): number | null {
    let left = parseTerm()
    if (left === null) return null
    while (peek() === '+' || peek() === '-') {
      const op = consume()
      const right = parseTerm()
      if (right === null) return null
      left = op === '+' ? left + right : left - right
    }
    return left
  }

  function parseTerm(): number | null {
    let left = parseFactor()
    if (left === null) return null
    while (true) {
      const ch = peek()
      if (ch === '*' || ch === '/') {
        const op = consume()
        const right = parseFactor()
        if (right === null) return null
        if (op === '/') {
          if (Math.abs(right) < 1e-15) return null
          left /= right
        } else {
          left *= right
        }
      } else if (ch === '√' || ch === '(') {
        // Implicit multiplication, e.g. 2√3 or 2(1+√3)
        const right = parseFactor()
        if (right === null) return null
        left *= right
      } else {
        break
      }
    }
    return left
  }

  function parseFactor(): number | null {
    const ch = peek()
    if (ch === '+') {
      consume()
      return parseFactor()
    }
    if (ch === '-') {
      consume()
      const val = parseFactor()
      return val === null ? null : -val
    }
    if (ch === '√') {
      consume()
      const val = parseFactor()
      if (val === null || val < 0) return null
      return Math.sqrt(val)
    }
    if (ch === '(') {
      consume()
      const val = parseExpression()
      if (val === null || peek() !== ')') return null
      consume()
      return val
    }
    const start = pos
    let dotCount = 0
    while (/\d/.test(peek()) || peek() === '.') {
      if (peek() === '.') dotCount += 1
      consume()
    }
    if (pos === start || dotCount > 1) return null
    const num = Number(s.slice(start, pos))
    return Number.isFinite(num) ? num : null
  }

  const result = parseExpression()
  if (result === null || pos !== s.length || !Number.isFinite(result)) {
    return null
  }
  return result
}

/**
 * Compare a student's math fill-in answer with the standard answer.
 */
export function compareMathAnswers(
  userRaw: string | undefined | null,
  correctRaw: string | undefined | null,
  equivalentMode = true,
): MathCompareResult {
  const userNorm = sanitizeMathString(userRaw ?? '')
  const correctNorm = sanitizeMathString(correctRaw ?? '')

  if (!userNorm) {
    return {
      verdict: 'unanswered',
      normalizedUser: '',
      normalizedCorrect: correctNorm,
    }
  }

  if (!correctNorm) {
    return {
      verdict: 'needs_manual',
      note: '尚未設定標準答案',
      normalizedUser: userNorm,
      normalizedCorrect: '',
    }
  }

  // Exact sanitized string match (always correct in both strict and equivalent modes)
  if (userNorm === correctNorm) {
    return {
      verdict: 'correct',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  // Allow leading '+' equivalence on positive integers/decimals/fractions (e.g. +5 === 5)
  const stripPlus = (v: string) => (v.startsWith('+') ? v.slice(1) : v)
  if (stripPlus(userNorm) === stripPlus(correctNorm)) {
    return {
      verdict: 'correct',
      note: '正號省略等值判定正確',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  // Incomplete stray symbols (e.g. lone '-', '+', '±', '√', '/') are wrong, not manual confirmation
  if (!/[\da-zA-Zπ]/.test(userNorm)) {
    return {
      verdict: 'wrong',
      note: '作答未輸入完整數字',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  // Incomplete fraction missing numerator or denominator (e.g. '/4' or '3/')
  if (userNorm.startsWith('/') || userNorm.endsWith('/')) {
    return {
      verdict: 'wrong',
      note: '分數未輸入完整',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  if (!equivalentMode) {
    // Strict mode: check if numerically equivalent to warn / offer manual check instead of silently failing complex radicals
    const uRad = parseQuadraticRadical(userNorm)
    const cRad = parseQuadraticRadical(correctNorm)
    if (
      uRad &&
      cRad &&
      uRad.plusMinus === cRad.plusMinus &&
      uRad.radicand === cRad.radicand &&
      uRad.coeff.num === cRad.coeff.num &&
      uRad.coeff.den === cRad.coeff.den
    ) {
      return {
        verdict: 'wrong',
        note: '嚴格比對模式：數值等值但格式不同（可於設定開啟等值比對）',
        normalizedUser: userNorm,
        normalizedCorrect: correctNorm,
      }
    }
    return {
      verdict: 'wrong',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  // Equivalent mode: exact algebraic comparison of rationals & quadratic radicals
  const uRad = parseQuadraticRadical(userNorm)
  const cRad = parseQuadraticRadical(correctNorm)

  if (uRad && cRad) {
    const isEqual =
      uRad.plusMinus === cRad.plusMinus &&
      uRad.radicand === cRad.radicand &&
      uRad.coeff.num === cRad.coeff.num &&
      uRad.coeff.den === cRad.coeff.den

    if (isEqual) {
      return {
        verdict: 'correct',
        note: `等值判定正確（標準化：${formatCanonicalRadical(cRad)}）`,
        normalizedUser: formatCanonicalRadical(uRad),
        normalizedCorrect: formatCanonicalRadical(cRad),
      }
    }
    return {
      verdict: 'wrong',
      normalizedUser: formatCanonicalRadical(uRad),
      normalizedCorrect: formatCanonicalRadical(cRad),
    }
  }

  // Fallback for compound/symbolic radical expressions (e.g., (1+√2)/2 vs 1/2+√2/2 or nested √)
  const uHasPlusMinus = userNorm.includes('±')
  const cHasPlusMinus = correctNorm.includes('±')
  if (uHasPlusMinus !== cHasPlusMinus) {
    return {
      verdict: 'wrong',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  const uVal = safeEvaluateNumeric(userNorm)
  const cVal = safeEvaluateNumeric(correctNorm)

  if (uVal !== null && cVal !== null) {
    if (Math.abs(uVal - cVal) < 1e-9) {
      return {
        verdict: 'needs_manual',
        note: '複合算式數值近似相同，建議人工確認格式是否符合題意',
        normalizedUser: userNorm,
        normalizedCorrect: correctNorm,
      }
    }
    return {
      verdict: 'wrong',
      normalizedUser: userNorm,
      normalizedCorrect: correctNorm,
    }
  }

  // Unparseable symbolic answer -> never wrongly penalize; ask user for 1-tap manual confirmation
  return {
    verdict: 'needs_manual',
    note: '含特殊符號或複合根式，請人工確認答案是否正確',
    normalizedUser: userNorm,
    normalizedCorrect: correctNorm,
  }
}

/**
 * Helper to split a fraction string into numerator and denominator for the fraction input UI.
 */
export function splitFractionInput(raw: string): {
  sign: '' | '-' | '±'
  numerator: string
  denominator: string
} {
  let s = sanitizeMathString(raw)
  let sign: '' | '-' | '±' = ''
  if (s.startsWith('±')) {
    sign = '±'
    s = s.slice(1)
  } else if (s.startsWith('-')) {
    sign = '-'
    s = s.slice(1)
  } else if (s.startsWith('+')) {
    s = s.slice(1)
  }

  const slashIdx = s.indexOf('/')
  if (slashIdx === -1) {
    return { sign, numerator: s, denominator: '' }
  }
  return {
    sign,
    numerator: s.slice(0, slashIdx),
    denominator: s.slice(slashIdx + 1),
  }
}

export function joinFractionInput(
  sign: '' | '-' | '±',
  numerator: string,
  denominator: string,
): string {
  const num = numerator.trim()
  const den = denominator.trim()
  if (!num && !den) return sign
  if (!den) return `${sign}${num}`
  return `${sign}${num}/${den}`
}
