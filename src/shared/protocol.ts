import type { BoardState, BoardEdit } from '@clanker-canvas/core';

// WebSocket protocol: Client -> Server
export type ClientMessage =
  | BoardEdit
  | { type: 'handoff:submit' }
  | { type: 'ping' };

// WebSocket protocol: Server -> Client
export type ServerMessage =
  | { type: 'board:init'; board: BoardState; agentWaiting: boolean; hasPendingChanges: boolean }
  | { type: 'board:state'; board: BoardState; source: 'human' | 'agent'; changedNoteIds?: string[]; addedNoteIds?: string[]; fitView?: boolean }
  | { type: 'agent:waiting'; waiting: boolean }
  | { type: 'agent:read'; hadChanges: boolean; summary: string }
  | { type: 'handoff:ack'; delivered: boolean; queued: boolean; summary: string; revision: number }
  | { type: 'pong' }
  | { type: 'error'; message: string };
