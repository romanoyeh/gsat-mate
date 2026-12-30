import { Flag, LayoutGrid, SquareCheckBig } from 'lucide-react'
import type { ReviewSheetTileItem, ReviewSheetTileState } from '../utils/gradingEngine'

interface ReviewViewModeToggleProps {
  mode: 'list' | 'sheet'
  onChange: (mode: 'list' | 'sheet') => void
  listLabel?: string
  sheetLabel?: string
  idPrefix?: string
}

export function ReviewViewModeToggle({
  mode,
  onChange,
  listLabel = 'List',
  sheetLabel = 'Sheet',
  idPrefix = 'review-mode',
}: ReviewViewModeToggleProps) {
  return (
    <div className="grid grid-cols-2 rounded-xl bg-[#16161A] p-1 w-[204px] shrink-0">
      <button
        type="button"
        id={`${idPrefix}-list-btn`}
        aria-pressed={mode === 'list'}
        onClick={() => onChange('list')}
        className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
          mode === 'list'
            ? 'bg-[#F4F4F6] text-[#09090B] shadow-2xs'
            : 'text-[#8E9297] hover:text-[#F4F4F6]'
        }`}
      >
        <SquareCheckBig className="h-3.5 w-3.5 shrink-0" />
        <span>{listLabel}</span>
      </button>
      <button
        type="button"
        id={`${idPrefix}-sheet-btn`}
        aria-pressed={mode === 'sheet'}
        onClick={() => onChange('sheet')}
        className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
          mode === 'sheet'
            ? 'bg-[#F4F4F6] text-[#09090B] shadow-2xs'
            : 'text-[#8E9297] hover:text-[#F4F4F6]'
        }`}
      >
        <LayoutGrid className="h-3.5 w-3.5 shrink-0" />
        <span>{sheetLabel}</span>
      </button>
    </div>
  )
}

interface ReviewAnswerSheetLegendProps {
  variant: 'exam_result' | 'wrong_book'
  hasNeedsManual?: boolean
  hasFullExamContext?: boolean
}

export function ReviewAnswerSheetLegend({
  variant,
  hasNeedsManual = false,
  hasFullExamContext = false,
}: ReviewAnswerSheetLegendProps) {
  return (
    <div className="rounded-xl bg-[#131316] px-3.5 py-2 flex items-center gap-x-3.5 gap-y-1 flex-wrap text-[11px] font-semibold text-[#A1A1AA]">
      {variant === 'exam_result' ? (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#34C77B] inline-block" />
            Correct
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#EA4335] inline-block" />
            Wrong
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5B82E] inline-block" />
            Partial/Blank
          </span>
          {hasNeedsManual && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#3B96F3] inline-block" />
              Review
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Flag className="h-3 w-3 shrink-0 fill-[#FBBF24] text-[#FBBF24]" />
            Flag
          </span>
        </>
      ) : (
        <>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#EA4335] inline-block" />
            Active
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#F5B82E] inline-block" />
            Blank/Partial
          </span>
          <span className="inline-flex items-center gap-1.5">
            <span className="h-2 w-2 shrink-0 rounded-full bg-[#34C77B] inline-block" />
            Fixed
          </span>
          {hasFullExamContext && (
            <span className="inline-flex items-center gap-1.5">
              <span className="h-2 w-2 shrink-0 rounded-full bg-[#3F3F46] inline-block" />
              Was Correct
            </span>
          )}
          <span className="inline-flex items-center gap-1">
            <Flag className="h-3 w-3 shrink-0 fill-[#FBBF24] text-[#FBBF24]" />
            Flag
          </span>
        </>
      )}
    </div>
  )
}

const TILE_STATE_CLASSES: Record<ReviewSheetTileState, string> = {
  correct: 'bg-[#171B19] text-[#E4E4E7]',
  originally_ok: 'bg-[#151518] text-[#A1A1AA]',
  corrected: 'bg-[#34C77B]/[0.16] text-[#4ADE80]',
  wrong: 'bg-[#EA4335] text-white',
  partial: 'bg-[#F5B82E]/[0.18] text-[#FDE68A]',
  unanswered: 'bg-[#F5B82E]/[0.14] text-[#FDE68A]',
  needs_manual: 'bg-[#3B96F3]/[0.18] text-[#93C5FD]',
  excluded: 'bg-[#101013] text-[#63636B]',
}

interface ReviewAnswerSheetProps {
  tiles: ReviewSheetTileItem[]
  activeTileId?: string | null
  onSelectTile: (tileId: string) => void
  ariaLabel?: string
}

export function ReviewAnswerSheet({
  tiles,
  activeTileId,
  onSelectTile,
  ariaLabel = 'Review answer sheet',
}: ReviewAnswerSheetProps) {
  return (
    <div className="grid grid-cols-5 gap-2" role="grid" aria-label={ariaLabel}>
      {tiles.map((tile) => {
        const isActive = activeTileId === tile.id
        const isSolidWrong = tile.state === 'wrong'
        const subLabelClass =
          tile.state === 'correct' || tile.state === 'corrected'
            ? 'text-[#4ADE80]'
            : tile.state === 'originally_ok'
              ? 'text-[#34C77B]/75'
              : tile.state === 'wrong'
                ? 'text-white/95'
                : tile.state === 'partial' || tile.state === 'unanswered'
                  ? 'text-[#FBBF24]'
                  : tile.state === 'needs_manual'
                    ? 'text-[#60A5FA]'
                    : 'text-[#63636B]'

        return (
          <button
            key={tile.id}
            type="button"
            aria-label={tile.ariaLabel}
            aria-pressed={isActive}
            onClick={() => onSelectTile(tile.id)}
            className={`tap-target flex flex-col items-center justify-center gap-0.5 rounded-2xl border-0 px-1 py-2 transition-all min-w-0 ${
              TILE_STATE_CLASSES[tile.state]
            } ${tile.dimmed ? 'opacity-25' : ''} ${
              isActive ? 'ring-2 ring-white ring-offset-2 ring-offset-black' : ''
            }`}
          >
            <span className="inline-flex max-w-full items-center justify-center gap-0.5 leading-tight">
              <span className="text-sm font-extrabold tabular-nums truncate">
                {tile.number}
              </span>
              {tile.isMulti && (
                <span
                  className={`shrink-0 rounded px-1 text-[9px] font-extrabold leading-tight ${
                    isSolidWrong ? 'bg-white/22 text-white' : 'bg-white/[0.10] text-[#E4E4E7]'
                  }`}
                >
                  M
                </span>
              )}
              {tile.flagged && (
                <Flag
                  className={`h-3 w-3 shrink-0 ${
                    isSolidWrong
                      ? 'fill-[#FDE047] text-[#FDE047]'
                      : 'fill-[#FBBF24] text-[#FBBF24]'
                  }`}
                />
              )}
            </span>
            <span
              className={`max-w-full truncate px-0.5 text-[11px] font-bold leading-tight tabular-nums ${subLabelClass}`}
            >
              {tile.subLabel}
            </span>
          </button>
        )
      })}
    </div>
  )
}
