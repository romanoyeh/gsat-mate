import { Check, Eraser } from 'lucide-react'
import { getOptionLabels } from '../data/subjects'
import type { AnswerValue } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'

interface AnswerChoicePadProps {
  mode: 'single' | 'multi'
  optionCount: number
  value: AnswerValue | null
  onChange: (next: AnswerValue | null) => void
  hapticEnabled?: boolean
  accentColor?: string
  showClear?: boolean
}

export function AnswerChoicePad({
  mode,
  optionCount,
  value,
  onChange,
  hapticEnabled = true,
  showClear = true,
}: AnswerChoicePadProps) {
  const options = getOptionLabels(optionCount)
  const selectedSet = new Set<string>(
    mode === 'single'
      ? value?.kind === 'single' && value.choice
        ? [value.choice]
        : []
      : value?.kind === 'multi'
        ? value.choices
        : [],
  )

  const handleToggle = (letter: string) => {
    triggerHaptic(hapticEnabled)
    if (mode === 'single') {
      if (selectedSet.has(letter)) {
        onChange(null)
      } else {
        onChange({ kind: 'single', choice: letter })
      }
      return
    }

    const next = new Set(selectedSet)
    if (next.has(letter)) {
      next.delete(letter)
    } else {
      next.add(letter)
    }
    const sorted = [...next].sort()
    onChange(sorted.length > 0 ? { kind: 'multi', choices: sorted } : null)
  }

  const gridClass =
    optionCount <= 4
      ? 'grid-cols-2 gap-3'
      : optionCount <= 6
        ? 'grid-cols-2 sm:grid-cols-3 gap-3'
        : 'grid-cols-3 sm:grid-cols-4 gap-2.5'

  const buttonHeight = optionCount <= 6 ? 'min-h-[68px] text-2xl' : 'min-h-[56px] text-xl'
  const selectedList = [...selectedSet].sort()

  return (
    <div className="space-y-3.5">
      {mode === 'multi' && (
        <div className="flex items-center justify-between rounded-2xl bg-neutral-100 dark:bg-[#2C2C2E] px-4 py-3 border border-black/5 dark:border-white/5">
          <div className="flex items-center gap-2.5 flex-wrap">
            <span className="text-xs font-semibold uppercase tracking-wide text-neutral-500 dark:text-[#8E8E93]">
              已選組合
            </span>
            {selectedList.length > 0 ? (
              <span className="text-lg font-extrabold text-[#007AFF] dark:text-[#0A84FF] tracking-wide">
                {selectedList.join(' + ')}
              </span>
            ) : (
              <span className="text-sm text-neutral-400 dark:text-[#8E8E93]">
                尚未選擇（可多選）
              </span>
            )}
          </div>
          {showClear && selectedList.length > 0 && (
            <button
              type="button"
              onClick={() => {
                triggerHaptic(hapticEnabled)
                onChange(null)
              }}
              className="tap-target inline-flex items-center gap-1.5 rounded-xl bg-white dark:bg-[#3A3A3C] px-3 py-2 text-xs font-bold text-neutral-700 dark:text-white shadow-xs border border-black/5 dark:border-white/10"
            >
              <Eraser className="h-3.5 w-3.5" />
              清除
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
              className={`tap-target relative flex items-center justify-center gap-2 rounded-[20px] font-bold transition-all border ${buttonHeight} ${
                isSelected
                  ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white shadow-md shadow-[#0A84FF]/25'
                  : 'border-black/8 dark:border-white/10 bg-[#F2F2F7] dark:bg-[#2C2C2E] text-black dark:text-white hover:bg-neutral-200/80 dark:hover:bg-[#3A3A3C]'
              }`}
            >
              <span>{letter}</span>
              {isSelected && (
                <span className="inline-flex h-6 w-6 items-center justify-center rounded-full bg-white/22">
                  <Check className="h-4 w-4 stroke-[3]" />
                </span>
              )}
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
            className="tap-target inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] hover:bg-neutral-100 dark:hover:bg-[#2C2C2E]"
          >
            <Eraser className="h-3.5 w-3.5" />
            清除本題答案
          </button>
        </div>
      )}
    </div>
  )
}
