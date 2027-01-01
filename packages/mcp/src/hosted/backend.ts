import { z } from 'zod';
import {
  isValidBoardSlug, type AgentEdit, type BoardReplacement, type BoardState, type WalkthroughInput,
} from '@clanker-canvas/core';
import type { BoardReading, BoardSession, EditResult, WalkthroughResult } from '../tool.js';

type Target = { boardId: string };

export type WaitResult =
  | (BoardReading & { status: 'submitted'; submittedAt: number })
  | { status: 'still_editing'; board: BoardState };

/** What a host provides for each stored board. The host owns routing, storage, waiting and what the agent last read. */
export interface BoardBackend {
  /** A board made by a person starts out unread, so the agent hears about its contents. */
  initializeBoard(params: Target & Partial<BoardReplacement> & { createdBy: 'agent' | 'person' }): Promise<{ board: BoardState }>;
  readBoard(params: Target): Promise<BoardReading>;
  editBoard(params: Target & { edit: AgentEdit }): Promise<EditResult>;
  setWalkthrough(params: Target & { walkthrough: WalkthroughInput | null }): Promise<WalkthroughResult>;
  waitForUser(params: Target & { timeoutMs: number }): Promise<WaitResult>;
}

export interface BoardHost {
  backend(boardId: string): BoardBackend;
  session(boardId: string): BoardSession;
}

export function createHost(backend: (id: string) => BoardBackend, url: (id: string) => string): BoardHost {
  return {
    backend,
    session: (boardId) => ({
      url: url(boardId),
      read: () => backend(boardId).readBoard({ boardId }),
      edit: (edit) => backend(boardId).editBoard({ boardId, edit }),
      setWalkthrough: (walkthrough) => backend(boardId).setWalkthrough({ boardId, walkthrough }),
    }),
  };
}

export const boardIdInput = { boardId: z.string().min(1).describe('Board slug (e.g. dADSgASSAa) or full board URL') };

export function parseBoardId(input: string): string {
  const trimmed = input.trim();
  if (/^https?:\/\//i.test(trimmed)) {
    try {
      const url = new URL(trimmed);
      const seg = url.pathname.replace(/^\/+|\/+$/g, '').split('/')[0] ?? '';
      if (isValidBoardSlug(seg)) return seg;
    } catch {
      // fall through
    }
  }
  const cleaned = trimmed.replace(/^\/+|\/+$/g, '');
  if (!isValidBoardSlug(cleaned)) {
    throw new Error(`Invalid boardId "${input}". Expected a 4-64 character alphanumeric board slug or board URL.`);
  }
  return cleaned;
}
