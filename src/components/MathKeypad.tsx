import { Delete, Divide, Grid3X3, Keyboard, Minus, Plus, RotateCcw } from 'lucide-react'
import { useState } from 'react'
import type { AnswerValue, MathInputMode, MathSubField } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'
import { joinFractionInput, sanitizeMathString, splitFractionInput } from '../utils/mathEngine'

interface MathKeypadProps {
  subFields: MathSubField[]
  value: AnswerValue | null
  onChange: (next: AnswerValue | null) => void
  onChangeSubFieldCount?: (nextCount: number) => void
  defaultMode?: MathInputMode
  hapticEnabled?: boolean
}

const CEEC_BUBBLE_TOKENS = ['0', '1', '2', '3', '4', '5', '6', '7', '8', '9', '-', '±'] as const

export function MathKeypad({
  subFields,
  value,
  onChange,
  onChangeSubFieldCount,
  defaultMode = 'keypad',
  hapticEnabled = true,
}: MathKeypadProps) {
  const fields: MathSubField[] =
    subFields.length > 0 ? subFields : [{ id: 'main', label: 'Answer' }]

  const [selectedFieldId, setSelectedFieldId] = useState<string>(fields[0].id)
  const [inputMode, setInputMode] = useState<MathInputMode>(defaultMode)
  const [fractionFocus, setFractionFocus] = useState<'num' | 'den'>('num')
  const [bubbleCols, setBubbleCols] = useState<number>(3)
  const [bubbleSlotsByField, setBubbleSlotsByField] = useState<Record<string, string[]>>({})

  const activeFieldId = fields.some((f) => f.id === selectedFieldId)
    ? selectedFieldId
    : fields[0].id

  const currentMap: Record<string, string> =
    value?.kind === 'math_fill' ? { ...value.fields } : {}
  const activeValue = currentMap[activeFieldId] ?? ''

  const updateActiveField = (nextVal: string) => {
    const nextMap = { ...currentMap, [activeFieldId]: nextVal }
    const hasAny = Object.values(nextMap).some((v) => sanitizeMathString(v).length > 0)
    onChange(hasAny ? { kind: 'math_fill', fields: nextMap } : null)
  }

  const appendToken = (token: string) => {
    triggerHaptic(hapticEnabled)
    if (inputMode === 'fraction') {
      const parts = splitFractionInput(activeValue)
      if (token === '-' || token === '±') {
        const nextSign = parts.sign === token ? '' : token
        updateActiveField(joinFractionInput(nextSign, parts.numerator, parts.denominator))
        return
      }
      if (token === '+') {
        updateActiveField(joinFractionInput('', parts.numerator, parts.denominator))
        return
      }
      if (token === '/') {
        setFractionFocus((prev) => (prev === 'num' ? 'den' : 'num'))
        return
      }
      if (fractionFocus === 'num') {
        updateActiveField(joinFractionInput(parts.sign, parts.numerator + token, parts.denominator))
      } else {
        updateActiveField(joinFractionInput(parts.sign, parts.numerator, parts.denominator + token))
      }
      return
    }

    updateActiveField(activeValue + token)
  }

  const handleBackspace = () => {
    triggerHaptic(hapticEnabled)
    if (inputMode === 'fraction') {
      const parts = splitFractionInput(activeValue)
      if (fractionFocus === 'den') {
        if (parts.denominator.length > 0) {
          updateActiveField(
            joinFractionInput(parts.sign, parts.numerator, parts.denominator.slice(0, -1)),
          )
        } else {
          setFractionFocus('num')
        }
      } else if (parts.numerator.length > 0) {
        updateActiveField(
          joinFractionInput(parts.sign, parts.numerator.slice(0, -1), parts.denominator),
        )
      } else if (parts.sign) {
        updateActiveField(joinFractionInput('', '', parts.denominator))
      }
      return
    }
    updateActiveField(activeValue.slice(0, -1))
  }

  const handleClear = () => {
    triggerHaptic(hapticEnabled)
    setBubbleSlotsByField((prev) => ({ ...prev, [activeFieldId]: [] }))
    updateActiveField('')
  }

  const sanitizedActive = sanitizeMathString(activeValue)
  const cachedSlots = bubbleSlotsByField[activeFieldId]
  const baseSlots =
    cachedSlots && cachedSlots.join('') === sanitizedActive
      ? cachedSlots
      : [...sanitizedActive]
  const effectiveCols = Math.max(bubbleCols, Math.min(8, Math.max(1, baseSlots.length)))

  const handleBubbleTap = (colIdx: number, token: string) => {
    triggerHaptic(hapticEnabled)
    const nextSlots: string[] = Array.from({ length: effectiveCols }, (_, i) => baseSlots[i] ?? '')
    nextSlots[colIdx] = nextSlots[colIdx] === token ? '' : token
    setBubbleSlotsByField((prev) => ({ ...prev, [activeFieldId]: nextSlots }))
    updateActiveField(nextSlots.join(''))
  }

  const fractionParts = splitFractionInput(activeValue)

  return (
    <div className="space-y-3.5">
      {/* Dynamic Sub-Field Count Selector (1 / 2 quick select + 3–6 stepper) */}
      {onChangeSubFieldCount && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-3.5 py-2">
          <span className="text-xs font-bold text-neutral-600 dark:text-[#AEAEB2] shrink-0">
            Blanks
          </span>
          <div className="flex items-center gap-1.5 shrink-0">
            {([1, 2] as const).map((cnt) => {
              const active = fields.length === cnt
              return (
                <button
                  key={cnt}
                  type="button"
                  data-testid={`math-blank-preset-${cnt}`}
                  aria-pressed={active}
                  onClick={() => {
                    triggerHaptic(hapticEnabled)
                    if (fields.length !== cnt) {
                      onChangeSubFieldCount(cnt)
                    }
                  }}
                  className={`min-h-[36px] px-3 rounded-xl text-xs font-extrabold transition-colors whitespace-nowrap ${
                    active
                      ? 'bg-[#F4F4F6] text-[#09090B]'
                      : 'bg-white/8 text-[#D4D4D8] hover:bg-white/14'
                  }`}
                >
                  {cnt} {cnt === 1 ? 'Blank' : 'Blanks'}
                </button>
              )
            })}
            <button
              type="button"
              aria-label="Decrease blank count"
              disabled={fields.length <= 1}
              onClick={() => {
                triggerHaptic(hapticEnabled)
                onChangeSubFieldCount(Math.max(1, fields.length - 1))
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-[#1C1C1E] text-black dark:text-white disabled:opacity-35"
            >
              <Minus className="h-4 w-4 shrink-0" />
            </button>
            {fields.length > 2 && (
              <span
                data-testid="math-subfield-count"
                className="min-w-[24px] text-center text-sm font-extrabold text-black dark:text-white tabular-nums"
              >
                {fields.length}
              </span>
            )}
            <button
              type="button"
              aria-label="Increase blank count"
              disabled={fields.length >= 6}
              onClick={() => {
                triggerHaptic(hapticEnabled)
                onChangeSubFieldCount(Math.min(6, fields.length + 1))
              }}
              className="flex h-9 w-9 shrink-0 items-center justify-center rounded-xl bg-white dark:bg-[#1C1C1E] text-black dark:text-white disabled:opacity-35"
            >
              <Plus className="h-4 w-4 shrink-0" />
            </button>
          </div>
        </div>
      )}

      {/* Multi-field sub-question selector */}
      {fields.length > 1 && (
        <div className="grid grid-cols-2 sm:grid-cols-3 gap-2">
          {fields.map((field) => {
            const isActive = field.id === activeFieldId
            const fVal = currentMap[field.id]?.trim()
            return (
              <button
                key={field.id}
                type="button"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setSelectedFieldId(field.id)
                }}
                className={`tap-target flex flex-col items-center justify-center rounded-2xl border-2 px-3 py-2.5 transition-colors ${
                  isActive
                    ? 'border-white bg-white/14 text-white'
                    : 'border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                <span className="text-xs font-semibold opacity-80">{field.label}</span>
                <span className="mt-0.5 text-lg font-bold tabular-nums min-h-[26px]">
                  {fVal || '—'}
                </span>
              </button>
            )
          })}
        </div>
      )}

      {/* Segmented Control */}
      <div
        className="grid grid-cols-3 gap-1 rounded-[16px] bg-[#1C1C1E] border border-white/10 p-1"
        role="tablist"
        aria-label="Math input mode"
      >
        {(
          [
            { id: 'keypad', label: 'Keypad', icon: Keyboard },
            { id: 'fraction', label: 'Fraction', icon: Divide },
            { id: 'bubble', label: 'Bubble', icon: Grid3X3 },
          ] as const
        ).map((tab) => {
          const Icon = tab.icon
          const active = inputMode === tab.id
          return (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={active}
              onClick={() => {
                triggerHaptic(hapticEnabled)
                setInputMode(tab.id)
              }}
              className={`tap-target flex items-center justify-center gap-1 rounded-xl px-1.5 py-2 text-xs sm:text-sm font-bold whitespace-nowrap transition-all ${
                active
                  ? 'bg-white text-black shadow-xs'
                  : 'text-zinc-400 hover:text-white'
              }`}
            >
              <Icon className="h-4 w-4 shrink-0" />
              <span>{tab.label}</span>
            </button>
          )
        })}
      </div>

      {/* Answer Display Box */}
      {inputMode !== 'fraction' ? (
        <div className="rounded-2xl border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#141416] px-4 py-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            {fields.length > 1 && (
              <div className="text-xs font-semibold text-neutral-400 dark:text-[#8E8E93]">
                {fields.find((f) => f.id === activeFieldId)?.label}
              </div>
            )}
            <div
              className="mt-0.5 text-3xl font-bold tracking-wide text-black dark:text-white tabular-nums break-all min-h-[38px]"
              data-testid="math-display-value"
            >
              {activeValue || (
                <span className="text-neutral-400 dark:text-[#636366] text-2xl font-normal">—</span>
              )}
            </div>
          </div>
          {activeValue && (
            <button
              type="button"
              onClick={handleClear}
              aria-label="Clear"
              className="tap-target shrink-0 rounded-full bg-white dark:bg-[#2C2C2E] px-3.5 py-2 text-xs font-bold text-neutral-700 dark:text-white"
            >
              Clear
            </button>
          )}
        </div>
      ) : (
        <div className="rounded-2xl border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#141416] p-4 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">Sign</span>
            <div className="flex gap-1.5">
              {(
                [
                  { val: '', label: '+' },
                  { val: '-', label: '−' },
                  { val: '±', label: '±' },
                ] as const
              ).map((s) => (
                <button
                  key={s.label}
                  type="button"
                  onClick={() => {
                    triggerHaptic(hapticEnabled)
                    updateActiveField(
                      joinFractionInput(s.val, fractionParts.numerator, fractionParts.denominator),
                    )
                  }}
                  className={`tap-target rounded-xl px-3.5 py-1.5 text-base font-bold border ${
                    fractionParts.sign === s.val
                      ? 'border-white bg-white text-black'
                      : 'border-black/8 dark:border-white/10 bg-white dark:bg-[#2C2C2E] text-neutral-700 dark:text-white'
                  }`}
                >
                  {s.label}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-center gap-4 py-1">
            {fractionParts.sign && (
              <span className="text-3xl font-bold text-white">
                {fractionParts.sign}
              </span>
            )}
            <div className="flex flex-col items-center gap-2 w-48">
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setFractionFocus('num')
                }}
                className={`tap-target w-full rounded-xl border-2 px-4 py-2.5 text-center text-2xl font-bold tabular-nums transition-colors ${
                  fractionFocus === 'num'
                    ? 'border-white bg-white/14 text-white'
                    : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {fractionParts.numerator || (
                  <span className="text-sm font-normal text-neutral-400 dark:text-[#8E8E93]">
                    Num
                  </span>
                )}
              </button>
              <div className="h-[3px] w-full rounded-full bg-black dark:bg-white/80" />
              <button
                type="button"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setFractionFocus('den')
                }}
                className={`tap-target w-full rounded-xl border-2 px-4 py-2.5 text-center text-2xl font-bold tabular-nums transition-colors ${
                  fractionFocus === 'den'
                    ? 'border-white bg-white/14 text-white'
                    : 'border-black/10 dark:border-white/10 bg-white dark:bg-[#2C2C2E] text-neutral-700 dark:text-neutral-200'
                }`}
              >
                {fractionParts.denominator || (
                  <span className="text-sm font-normal text-neutral-400 dark:text-[#8E8E93]">
                    Den
                  </span>
                )}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Input Interface Body */}
      {inputMode === 'bubble' ? (
        <div className="rounded-2xl border border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#141416] p-3.5 space-y-3">
          <div className="flex items-center justify-between gap-2">
            <span className="text-sm font-bold text-black dark:text-white">Bubble Sheet</span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                aria-label="Decrease columns"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setBubbleCols((c) => Math.max(1, c - 1))
                }}
                className="tap-target rounded-xl border border-black/8 dark:border-white/10 bg-white dark:bg-[#2C2C2E] px-2.5 text-neutral-700 dark:text-white"
              >
                <Minus className="h-4 w-4 mx-auto shrink-0" />
              </button>
              <span className="text-sm font-bold text-neutral-700 dark:text-neutral-200 px-1 tabular-nums">
                {effectiveCols} cols
              </span>
              <button
                type="button"
                aria-label="Increase columns"
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  setBubbleCols((c) => Math.min(8, c + 1))
                }}
                className="tap-target rounded-xl border border-black/8 dark:border-white/10 bg-white dark:bg-[#2C2C2E] px-2.5 text-neutral-700 dark:text-white"
              >
                <Plus className="h-4 w-4 mx-auto shrink-0" />
              </button>
            </div>
          </div>

          <div className="space-y-2.5">
            {Array.from({ length: effectiveCols }, (_, colIdx) => {
              const selectedToken = baseSlots[colIdx] ?? ''
              return (
                <div
                  key={colIdx}
                  className="rounded-2xl bg-[#18181D] p-3"
                >
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-xs font-bold text-neutral-600 dark:text-[#AEAEB2]">
                      Slot {colIdx + 1}
                    </span>
                    <span className="text-xs font-bold text-white">
                      {selectedToken ? `Selected: ${selectedToken}` : 'Empty'}
                    </span>
                  </div>
                  <div className="grid grid-cols-4 sm:grid-cols-6 gap-2">
                    {CEEC_BUBBLE_TOKENS.map((tok) => {
                      const active = selectedToken === tok
                      return (
                        <button
                          key={tok}
                          type="button"
                          onClick={() => handleBubbleTap(colIdx, tok)}
                          aria-label={`Slot ${colIdx + 1} value ${tok}`}
                          className={`tap-target rounded-full text-base font-bold border-2 transition-colors ${
                            active
                              ? 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black'
                              : 'border-neutral-300 border-white/20 bg-transparent text-neutral-800 dark:text-neutral-200 hover:border-neutral-400 dark:hover:border-neutral-300'
                          }`}
                        >
                          {tok === '-' ? '−' : tok}
                        </button>
                      )
                    })}
                  </div>
                </div>
              )
            })}
          </div>
        </div>
      ) : (
        <div className="space-y-2">
          <div className="grid grid-cols-6 gap-2">
            {[
              { label: '+', token: '+' },
              { label: '−', token: '-' },
              { label: '±', token: '±' },
              { label: '√', token: '√' },
              { label: '(', token: '(' },
              { label: ')', token: ')' },
            ].map((btn) => (
              <button
                key={btn.token}
                type="button"
                onClick={() => appendToken(btn.token)}
                className="tap-target rounded-2xl bg-[#E5E5EA] dark:bg-[#3A3A3C] text-xl font-bold text-black dark:text-white transition-colors"
              >
                {btn.label}
              </button>
            ))}
          </div>

          <div className="grid grid-cols-4 gap-2">
            {['7', '8', '9'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="tap-target min-h-[56px] rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-2xl font-bold text-black dark:text-white"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={handleBackspace}
              aria-label="Backspace"
              className="tap-target min-h-[56px] flex items-center justify-center gap-1 rounded-2xl bg-[#F5B82E]/[0.16] text-[#FBBF24] font-bold"
            >
              <Delete className="h-5 w-5 shrink-0" />
              <span className="text-sm">Del</span>
            </button>

            {['4', '5', '6'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="tap-target min-h-[56px] rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-2xl font-bold text-black dark:text-white"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('/')}
              aria-label="Fraction slash"
              className="tap-target min-h-[56px] rounded-2xl bg-white/14 text-base font-bold text-white"
            >
              {inputMode === 'fraction' ? 'Num/Den' : '/ Frac'}
            </button>

            {['1', '2', '3'].map((d) => (
              <button
                key={d}
                type="button"
                onClick={() => appendToken(d)}
                className="tap-target min-h-[56px] rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-2xl font-bold text-black dark:text-white"
              >
                {d}
              </button>
            ))}
            <button
              type="button"
              onClick={() => appendToken('.')}
              aria-label="Decimal point"
              className="tap-target min-h-[56px] rounded-2xl bg-[#E5E5EA] dark:bg-[#3A3A3C] text-2xl font-bold text-black dark:text-white"
            >
              .
            </button>

            <button
              type="button"
              onClick={() => appendToken('0')}
              className="tap-target col-span-2 min-h-[56px] rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] text-2xl font-bold text-black dark:text-white"
            >
              0
            </button>
            <button
              type="button"
              onClick={handleClear}
              className="tap-target col-span-2 min-h-[56px] flex items-center justify-center gap-1.5 rounded-2xl bg-[#E5E5EA] dark:bg-[#3A3A3C] text-sm font-bold text-neutral-800 dark:text-neutral-200"
            >
              <RotateCcw className="h-4 w-4 shrink-0" />
              <span>Clear Field</span>
            </button>
          </div>
        </div>
      )}
    </div>
  )
}
