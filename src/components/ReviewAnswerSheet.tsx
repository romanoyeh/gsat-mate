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
  listLabel = '列表',
  sheetLabel = '答案卡',
  idPrefix = 'review-mode',
}: ReviewViewModeToggleProps) {
  return (
    <div className="grid grid-cols-2 rounded-xl bg-[#111111] border border-white/12 p-1 w-[216px] shrink-0">
      <button
        type="button"
        id={`${idPrefix}-list-btn`}
        aria-pressed={mode === 'list'}
        onClick={() => onChange('list')}
        className={`min-h-[40px] flex items-center justify-center gap-1.5 rounded-lg px-2.5 text-xs font-bold transition-colors whitespace-nowrap ${
          mode === 'list'
            ? 'bg-[#F4F4F6] text-black shadow-2xs'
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
            ? 'bg-[#F4F4F6] text-black shadow-2xs'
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
    <div className="card-apple px-3.5 py-2.5 flex items-center justify-between gap-2 text-xs font-bold flex-wrap">
      {variant === 'exam_result' ? (
        <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[#34C77B]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#34C77B] inline-block" />
            正確
          </span>
          <span className="inline-flex items-center gap-1 text-[#EA4335]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#EA4335] inline-block" />
            錯誤
          </span>
          <span className="inline-flex items-center gap-1 text-[#F5B82E]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#F5B82E] inline-block" />
            部分/未答
          </span>
          {hasNeedsManual && (
            <span className="inline-flex items-center gap-1 text-[#9B87FF]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#7B61FF] inline-block" />
              待確認
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[#F5B82E]">
            <Flag className="h-3 w-3 shrink-0 fill-[#F5B82E] text-[#F5B82E]" />
            標記
          </span>
        </div>
      ) : (
        <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap">
          <span className="inline-flex items-center gap-1 text-[#EA4335]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#EA4335] inline-block" />
            待訂正
          </span>
          <span className="inline-flex items-center gap-1 text-[#F5B82E]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#F5B82E] inline-block" />
            未答/部分
          </span>
          <span className="inline-flex items-center gap-1 text-[#34C77B]">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full bg-[#34C77B] inline-block" />
            已訂正
          </span>
          {hasFullExamContext && (
            <span className="inline-flex items-center gap-1 text-[#8E9297]">
              <span className="h-2.5 w-2.5 shrink-0 rounded-full border border-white/25 bg-[#1C1C1E] inline-block" />
              原答對
            </span>
          )}
          <span className="inline-flex items-center gap-1 text-[#F5B82E]">
            <Flag className="h-3 w-3 shrink-0 fill-[#F5B82E] text-[#F5B82E]" />
            標記
          </span>
        </div>
      )}
    </div>
  )
}

const TILE_STATE_CLASSES: Record<ReviewSheetTileState, string> = {
  correct: 'border-transparent bg-[#34C77B] text-black',
  corrected: 'border-transparent bg-[#34C77B] text-black',
  originally_ok: 'border-white/10 bg-[#1C1C1E] text-[#F4F4F6]',
  wrong: 'border-transparent bg-[#EA4335] text-white',
  partial: 'border-transparent bg-[#F5B82E] text-black',
  unanswered: 'border-transparent bg-[#F5B82E] text-black',
  needs_manual: 'border-transparent bg-[#7B61FF] text-white',
  excluded: 'border-white/10 bg-[#141416] text-[#8E9297]',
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
  ariaLabel = '復盤答案卡',
}: ReviewAnswerSheetProps) {
  return (
    <div className="grid grid-cols-5 gap-2" role="grid" aria-label={ariaLabel}>
      {tiles.map((tile) => {
        const isActive = activeTileId === tile.id
        const isDarkInk =
          tile.state === 'correct' ||
          tile.state === 'corrected' ||
          tile.state === 'partial' ||
          tile.state === 'unanswered'
        return (
          <button
            key={tile.id}
            type="button"
            aria-label={tile.ariaLabel}
            aria-pressed={isActive}
            onClick={() => onSelectTile(tile.id)}
            className={`tap-target flex flex-col items-center justify-center gap-0.5 rounded-2xl border px-1 py-2 transition-all min-w-0 ${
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
                    isDarkInk ? 'bg-black/15 text-black' : 'bg-white/20 text-white'
                  }`}
                >
                  多
                </span>
              )}
              {tile.flagged && (
                <Flag
                  className={`h-3 w-3 shrink-0 ${
                    tile.state === 'originally_ok' || tile.state === 'excluded'
                      ? 'fill-[#F5B82E] text-[#F5B82E]'
                      : 'fill-current text-current'
                  }`}
                />
              )}
            </span>
            <span
              className={`max-w-full truncate px-0.5 text-[11px] font-bold leading-tight tabular-nums ${
                tile.state === 'originally_ok'
                  ? 'text-[#34C77B]'
                  : tile.state === 'excluded'
                    ? 'text-[#8E9297]'
                    : isDarkInk
                      ? 'text-black/85'
                      : 'text-white/95'
              }`}
            >
              {tile.subLabel}
            </span>
          </button>
        )
      })}
    </div>
  )
}
