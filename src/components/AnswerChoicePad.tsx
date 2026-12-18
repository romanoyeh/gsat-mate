import { Check, Eraser } from 'lucide-react'
import { getOptionLabels } from '../data/subjects'
import type { AnswerValue, OptionStyle } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'

interface AnswerChoicePadProps {
  mode: 'single' | 'multi'
  optionCount: number
  optionStyle?: OptionStyle
  value: AnswerValue | null
  onChange: (next: AnswerValue | null) => void
  hapticEnabled?: boolean
  accentColor?: string
  showClear?: boolean
}

function compareOptionLabels(a: string, b: string): number {
  return a.localeCompare(b, undefined, { numeric: true })
}

export function AnswerChoicePad({
  mode,
  optionCount,
  optionStyle = 'alpha',
  value,
  onChange,
  hapticEnabled = true,
  showClear = true,
}: AnswerChoicePadProps) {
  const options = getOptionLabels(optionCount, optionStyle)
  const selectedSet = new Set<string>(
    mode === 'single'
      ? value?.kind === 'single' && value.choice
        ? [value.choice]
        : []
      : value?.kind === 'multi'
        ? value.choices
        : [],
  )

  const handleToggle = (label: string) => {
    triggerHaptic(hapticEnabled)
    if (mode === 'single') {
      if (selectedSet.has(label)) {
        onChange(null)
      } else {
        onChange({ kind: 'single', choice: label })
      }
      return
    }

    const next = new Set(selectedSet)
    if (next.has(label)) {
      next.delete(label)
    } else {
      next.add(label)
    }
    const sorted = [...next].sort(compareOptionLabels)
    onChange(sorted.length > 0 ? { kind: 'multi', choices: sorted } : null)
  }

  const gridClass =
    optionCount <= 4
      ? 'grid-cols-2 gap-3'
      : optionCount <= 6
        ? 'grid-cols-2 sm:grid-cols-3 gap-3'
        : 'grid-cols-3 sm:grid-cols-4 gap-2.5'

  const buttonHeight = optionCount <= 6 ? 'min-h-[64px] text-2xl' : 'min-h-[54px] text-xl'
  const selectedList = [...selectedSet].sort(compareOptionLabels)

  return (
    <div className="space-y-3.5">
      {mode === 'multi' && (
        <div className="flex items-center justify-between gap-2 rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] px-4 py-2.5">
          <div className="flex items-center gap-2 min-w-0 flex-wrap">
            <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]">已選</span>
            {selectedList.length > 0 ? (
              <span className="text-base font-extrabold text-[#007AFF] dark:text-[#0A84FF] tracking-wide">
                {selectedList.join(' + ')}
              </span>
            ) : (
              <span className="text-sm text-neutral-400 dark:text-[#8E8E93]">—</span>
            )}
          </div>
          {showClear && selectedList.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(hapticEnabled)
                onChange(null)
              }}
              className="tap-target shrink-0 inline-flex items-center gap-1 rounded-xl bg-white dark:bg-[#3A3A3C] px-3 py-1.5 text-xs font-bold text-neutral-700 dark:text-white"
            >
              <Eraser className="h-3.5 w-3.5 shrink-0" />
              <span>清除</span>
            </button>
          )}
        </div>
      )}

      <div className={`grid ${gridClass}`} role={mode === 'single' ? 'radiogroup' : 'group'}>
        {options.map((letter) => {
          const isSelected = selectedSet.has(letter)
          return (
            <button
              key={letter}
              type="button"
              role={mode === 'single' ? 'radio' : 'checkbox'}
              aria-checked={isSelected}
              aria-label={`選項 ${letter}`}
              onClick={() => handleToggle(letter)}
              className={`tap-target flex items-center justify-center gap-1.5 rounded-2xl font-bold transition-colors border ${buttonHeight} ${
                isSelected
                  ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                  : 'border-black/6 dark:border-white/8 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-black dark:text-white'
              }`}
            >
              <span>{letter}</span>
              {isSelected && <Check className="h-4 w-4 shrink-0 stroke-[3]" />}
            </button>
          )
        })}
      </div>

      {mode === 'single' && showClear && selectedList.length > 0 && (
        <div className="flex justify-end">
          <button
            type="button"
            onClick={() => {
              triggerHaptic(hapticEnabled)
              onChange(null)
            }}
            className="tap-target inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93]"
          >
            <Eraser className="h-3.5 w-3.5 shrink-0" />
            <span>清除</span>
          </button>
        </div>
      )}
    </div>
  )
}
