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
    { id: 'handwritten_skip', label: '手寫', icon: PenLine },
  ]

  const optionChoices = isEnglish
    ? [
        { count: 4, label: 'A–D' },
        { count: 5, label: 'A–E' },
        { count: 6, label: 'A–F' },
        { count: 10, label: 'A–J' },
        { count: 12, label: 'A–L' },
      ]
    : isMath
      ? [
          { count: 4, label: '1–4' },
          { count: 5, label: '1–5' },
          { count: 6, label: '1–6' },
        ]
      : [
          { count: 4, label: 'A–D' },
          { count: 5, label: 'A–E' },
          { count: 6, label: 'A–F' },
        ]

  const showOptionsRow = question.type === 'single' || question.type === 'multi'

  return (
    <div
      className={`rounded-2xl bg-[#F2F2F7] dark:bg-[#2C2C2E] ${
        compact ? 'p-2 space-y-2' : 'p-2.5 space-y-2'
      }`}
      aria-label="題型切換"
    >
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
              className={`tap-target flex items-center justify-center gap-1 rounded-xl px-2 py-2 text-xs sm:text-sm font-bold transition-colors whitespace-nowrap ${
                active
                  ? btn.id === 'multi'
                    ? 'bg-[#007AFF] dark:bg-[#0A84FF] text-white'
                    : btn.id === 'handwritten_skip'
                      ? 'bg-neutral-700 dark:bg-[#636366] text-white'
                      : 'bg-black dark:bg-white text-white dark:text-black'
                  : 'bg-white dark:bg-[#1C1C1E] text-neutral-700 dark:text-neutral-200'
              }`}
            >
              <Icon className="h-3.5 w-3.5 shrink-0" />
              <span>{btn.label}</span>
            </button>
          )
        })}
      </div>

      {showOptionsRow && (
        <div className="flex items-center gap-1.5 flex-wrap">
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
                className={`min-h-[38px] flex-1 min-w-[56px] rounded-xl px-2 py-1.5 text-xs font-bold transition-colors ${
                  active
                    ? 'bg-[#007AFF]/15 dark:bg-[#0A84FF]/28 text-[#007AFF] dark:text-[#64D2FF]'
                    : 'bg-white dark:bg-[#1C1C1E] text-neutral-600 dark:text-neutral-300'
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
