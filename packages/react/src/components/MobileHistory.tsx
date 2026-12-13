import { Redo2, Undo2 } from 'lucide-react';
import type { CanvasBoard } from '@clanker-canvas/core';

type HistoryProps = Pick<CanvasBoard, 'canUndo' | 'canRedo' | 'undo' | 'redo'>;

export function MobileHistory({ canUndo, canRedo, undo, redo }: HistoryProps) {
  return (
    <div className="flex shrink-0 items-center">
      <button
        type="button"
        aria-label="Undo"
        onClick={undo}
        disabled={!canUndo}
        className="flex h-11 items-center justify-center gap-1 rounded-xl px-2 text-[13px] font-semibold active:bg-black/5 disabled:opacity-50 dark:active:bg-white/10"
      >
        <Undo2 className="h-[18px] w-[18px]" />
        Undo
      </button>
      <button
        type="button"
        onClick={redo}
        disabled={!canRedo}
        aria-label="Redo"
        className="flex h-11 w-11 items-center justify-center rounded-xl active:bg-black/5 disabled:opacity-50 dark:active:bg-white/10"
      >
        <Redo2 className="h-[18px] w-[18px]" />
      </button>
    </div>
  );
}
