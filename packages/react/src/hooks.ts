import { useState, useSyncExternalStore } from 'react';
import { createBoard, type BoardOptions, type CanvasBoard } from '@clanker-canvas/core';

/** Options seed the editor once. The returned controller is stable across renders. */
export function useWhiteboard(options?: BoardOptions): CanvasBoard {
  const [board] = useState(() => createBoard(options));
  return board;
}

export function useBoardState(board: CanvasBoard) {
  return useSyncExternalStore(board.subscribe, board.getState, board.getState);
}
