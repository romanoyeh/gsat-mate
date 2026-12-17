import { CheckSquare, CircleDot, Hash, PenLine } from 'lucide-react'
import type { QuestionConfig, QuestionType, SubjectId } from '../types/exam'
import { triggerHaptic } from '../utils/haptics'

interface QuickQuestionConfigBarProps {
  subject: SubjectId
  question: QuestionConfig
  hapticEnabled?: boolean
  compact?: boolean
  onChangeConfig: (
    patch: Partial<Pick<QuestionConfig, 'type' | 'optionCount' | 'points' | 'includeInScore'>>,
  ) => void
}

export function QuickQuestionConfigBar({
  subject,
  question,
  hapticEnabled = true,
  compact = false,
  onChangeConfig,
}: QuickQuestionConfigBarProps) {
  const isMath = subject === 'mathA' || subject === 'mathB'
  const isEnglish = subject === 'english'

  const typeButtons: { id: QuestionType; label: string; icon: typeof CircleDot }[] = [
    { id: 'single', label: '單選', icon: CircleDot },
    { id: 'multi', label: '多選', icon: CheckSquare },
    ...(isMath ? [{ id: 'math_fill' as const, label: '選填', icon: Hash }] : []),
    { id: 'handwritten_skip', label: '紙本手寫', icon: PenLine },
  ]

  const optionChoices = isEnglish
    ? [
        { count: 4, label: 'A–D' },
        { count: 5, label: 'A–E' },
        { count: 6, label: 'A–F' },
        { count: 10, label: 'A–J' },
        { count: 12, label: 'A–L' },
      ]
    : [
        { count: 4, label: 'A–D' },
        { count: 5, label: 'A–E' },
        { count: 6, label: 'A–F' },
      ]

  const showOptionsRow = question.type === 'single' || question.type === 'multi'

  return (
    <div
      className={`rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E]/85 border border-black/5 dark:border-white/8 ${
        compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'
      }`}
      aria-label="本題題型與選項數快速切換"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="text-xs font-semibold text-neutral-500 dark:text-[#AEAEB2]">
          本題題型（可隨時一鍵切換）
        </span>
        {subject === 'science' && (
          <span className="text-[11px] font-bold text-[#248A3D] dark:text-[#30D158]">
            自然單／多選混排
          </span>
        )}
      </div>

      {/* Type Segmented Buttons */}
      <div
        className={`grid gap-1.5 ${
          typeButtons.length === 4 ? 'grid-cols-4' : 'grid-cols-3'
        }`}
      >
        {typeButtons.map((btn) => {
          const Icon = btn.icon
          const active = question.type === btn.id
          return (
            <button
              key={btn.id}
              type="button"
              data-testid={`qtype-${btn.id}`}
              aria-pressed={active}
              onClick={() => {
                triggerHaptic(hapticEnabled)
                onChangeConfig({ type: btn.id })
              }}
              className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold transition-all whitespace-nowrap border ${
                active
                  ? btn.id === 'multi'
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF] dark:bg-[#0A84FF] text-white shadow-xs'
                    : btn.id === 'handwritten_skip'
                      ? 'border-neutral-700 dark:border-[#636366] bg-neutral-700 dark:bg-[#636366] text-white shadow-xs'
                      : 'border-black dark:border-white bg-black dark:bg-white text-white dark:text-black shadow-xs'
                  : 'border-black/6 dark:border-white/8 bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200 hover:bg-neutral-50 dark:hover:bg-[#3A3A3C]'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{btn.label}</span>
            </button>
          )
        })}
      </div>

      {/* Option Count Buttons (A-D / A-E / A-F ...) */}
      {showOptionsRow && (
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-xs font-semibold text-neutral-500 dark:text-[#8E8E93] mr-0.5">
            選項：
          </span>
          {optionChoices.map((opt) => {
            const active = question.optionCount === opt.count
            return (
              <button
                key={opt.count}
                type="button"
                data-testid={`qopt-${opt.count}`}
                aria-pressed={active}
                onClick={() => {
                  triggerHaptic(hapticEnabled)
                  onChangeConfig({ optionCount: opt.count })
                }}
                className={`min-h-[40px] min-w-[54px] rounded-xl px-2.5 py-1.5 text-xs font-bold border transition-colors ${
                  active
                    ? 'border-[#007AFF] dark:border-[#0A84FF] bg-[#007AFF]/12 dark:bg-[#0A84FF]/22 text-[#007AFF] dark:text-[#64D2FF]'
                    : 'border-black/6 dark:border-white/8 bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300'
                }`}
              >
                {opt.label}
              </button>
            )
          })}
        </div>
      )}
    </div>
  )
}
