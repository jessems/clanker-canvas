import { DurableObject } from 'cloudflare:workers';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';
import {
  applyAgentEdit, computeBoardDiff, createConnectors, detectSpatialClusters, layoutConstellation, normalizeWalkthrough,
  patchConnector,
  type AgentEdit, type BoardDiff, type BoardEdit, type BoardReplacement, type BoardState, type HandoffPayload,
  type SpatialAnalysis, type WalkthroughInput,
} from '@clanker-canvas/core';
import type { BoardBackend, BoardReading, EditResult, WaitResult, WalkthroughResult } from '@clanker-canvas/mcp';
import { BoardStore, normalizeNote } from './board-store.js';
import type { Env } from './env.js';

const MAX_TITLE = 120;
const WAIT_MS = { min: 1000, max: 55000, default: 45000 };

export interface BoardSnapshot {
  board: BoardState;
  diff: BoardDiff;
  spatial: SpatialAnalysis;
  agentWaiting: boolean;
}

/** One live board: agents call its methods through MCP, browsers edit it over WebSockets. */
export class BoardDO extends DurableObject<Env> implements BoardBackend {
  private store: BoardStore;
  private waiters: Set<(payload: HandoffPayload) => void> = new Set();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.store = new BoardStore(ctx.storage.sql);
  }

  // ---- Called by agents through MCP, and by the REST API ----

  async initializeBoard(
    { boardId, createdBy, title: requestedTitle, notes: inputs, connectors, layout }:
    { boardId: string; createdBy: 'agent' | 'person' } & Partial<BoardReplacement>
  ): Promise<{ board: BoardState }> {
    const title = requestedTitle?.trim() || 'Untitled Brainstorm';
    const notes = inputs?.length ? layoutConstellation(inputs, layout ?? 'clusters', undefined, connectors) : [];
    this.store.create(boardId, title);
    this.store.save({ title, notes, connectors: createConnectors(connectors, notes) });
    const board = this.store.read(boardId);
    if (createdBy === 'agent') this.store.markRead(board);
    this.broadcast({ type: 'board:state', board, source: createdBy === 'agent' ? 'agent' : 'human', addedNoteIds: notes.map((n) => n.id), fitView: true });
    return { board };
  }

  /** Look without marking anything as read. */
  async getSnapshot(boardId: string): Promise<BoardSnapshot> {
    return { ...this.unread(boardId), agentWaiting: this.waiters.size > 0 };
  }

  async readBoard({ boardId }: { boardId: string }): Promise<BoardReading> {
    const reading = this.unread(boardId);
    this.store.markRead(reading.board);
    this.announceRead(reading.diff);
    return reading;
  }

  async editBoard({ boardId, edit }: { boardId: string; edit: AgentEdit }): Promise<EditResult> {
    const before = this.store.read(boardId);
    const outcome = applyAgentEdit(before, this.store.lastRead(before), edit);
    if (outcome.status === 'refused') return outcome;

    const { contents, report } = outcome;
    const { hasChanges } = report.applied;
    if (hasChanges) this.store.save(contents);
    const board = this.store.read(boardId);
    this.store.markRead(board);
    if (report.missed.hasChanges) this.announceRead(report.missed);
    if (!hasChanges) return { status: 'applied', board, report };
    this.broadcast({
      type: 'board:state',
      board,
      source: 'agent',
      addedNoteIds: report.applied.added.map((n) => n.id),
      changedNoteIds: report.applied.updated.map((n) => n.id),
      fitView: before.notes.length === 0 && board.notes.length > 0,
    });
    return { status: 'applied', board, report };
  }

  async setWalkthrough({ boardId, walkthrough: input }: { boardId: string; walkthrough: WalkthroughInput | null }): Promise<WalkthroughResult> {
    const { walkthrough, warnings } = input
      ? normalizeWalkthrough(input, this.store.read(boardId).notes)
      : { walkthrough: null, warnings: [] };
    this.store.setWalkthrough(walkthrough);
    const board = this.store.read(boardId);
    this.broadcast({ type: 'board:state', board, source: 'agent' });
    return { board, warnings };
  }

  async submitHandoff(boardId: string): Promise<{ delivered: boolean; queued: boolean; payload: HandoffPayload }> {
    const payload: HandoffPayload = { submittedAt: Date.now(), ...this.unread(boardId) };
    if (this.waiters.size === 0) {
      this.store.queueHandoff(payload);
      return { delivered: false, queued: true, payload };
    }
    this.store.markRead(payload.board);
    const waiting = [...this.waiters];
    this.waiters.clear();
    for (const resolve of waiting) resolve(payload);
    this.broadcast({ type: 'agent:waiting', waiting: false });
    return { delivered: true, queued: false, payload };
  }

  async waitForUser({ boardId, timeoutMs }: { boardId: string; timeoutMs?: number }): Promise<WaitResult> {
    const queued = this.store.queuedHandoff(boardId);
    if (queued) {
      this.store.markRead(queued.board);
      return { status: 'submitted', ...queued };
    }

    return new Promise<WaitResult>((resolve) => {
      const onSubmit = (payload: HandoffPayload) => {
        clearTimeout(timer);
        resolve({ status: 'submitted', ...payload });
      };
      const timer = setTimeout(() => {
        this.waiters.delete(onSubmit);
        if (this.waiters.size === 0) this.broadcast({ type: 'agent:waiting', waiting: false });
        resolve({ status: 'still_editing', board: this.store.read(boardId) });
      }, Math.max(WAIT_MS.min, Math.min(WAIT_MS.max, timeoutMs ?? WAIT_MS.default)));

      this.waiters.add(onSubmit);
      this.broadcast({ type: 'agent:waiting', waiting: true });
    });
  }

  // Public projection only. Never expose the edit capability, handoffs or agent cursor.
  async showcase() {
    const id = this.env.SHOWCASE_BOARD_ID;
    if (!id || !this.store.exists()) return null;
    const { id: storedId, title, revision, updatedAt, notes, connectors } = this.store.read(id);
    return storedId === id ? { title, revision, updatedAt, notes, ...(connectors ? { connectors } : {}) } : null;
  }

  private unread(boardId: string): BoardReading {
    const board = this.store.read(boardId);
    return { board, diff: computeBoardDiff(this.store.lastRead(board), board), spatial: detectSpatialClusters(board.notes) };
  }

  private announceRead(diff: BoardDiff): void {
    this.broadcast({ type: 'agent:read', hadChanges: diff.hasChanges, summary: diff.summary });
  }

  private broadcast(message: ServerMessage, exclude?: WebSocket): void {
    const encoded = JSON.stringify(message);
    for (const ws of this.ctx.getWebSockets()) {
      if (exclude && ws === exclude) continue;
      try {
        ws.send(encoded);
      } catch {
        // Ignore broken sockets; hibernation runtime cleans them up
      }
    }
  }

  // ---- Browsers ----

  async fetch(request: Request): Promise<Response> {
    const boardId = new URL(request.url).searchParams.get('boardId') || 'default';
    if (request.headers.get('Upgrade')?.toLowerCase() !== 'websocket') return new Response('BoardDO ready', { status: 200 });

    const [client, server] = Object.values(new WebSocketPair());
    this.ctx.acceptWebSocket(server, [boardId]);
    const { board, diff } = this.unread(boardId);
    this.send(server, { type: 'board:init', board, agentWaiting: this.waiters.size > 0, hasPendingChanges: diff.hasChanges });
    return new Response(null, { status: 101, webSocket: client });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const boardId = this.ctx.getTags(ws)[0] || 'default';
    let parsed: ClientMessage;
    try {
      parsed = JSON.parse(typeof message === 'string' ? message : new TextDecoder().decode(message)) as ClientMessage;
    } catch {
      this.send(ws, { type: 'error', message: 'Invalid JSON message' });
      return;
    }

    if (parsed.type === 'ping') {
      this.send(ws, { type: 'pong' });
      return;
    }
    if (parsed.type === 'handoff:submit') {
      const { delivered, queued, payload } = await this.submitHandoff(boardId);
      this.send(ws, { type: 'handoff:ack', delivered, queued, summary: payload.diff.summary, revision: payload.board.revision });
      return;
    }

    if (!this.applyPersonEdit(boardId, parsed)) return;
    this.broadcast({ type: 'board:state', board: this.store.read(boardId), source: 'human' }, ws);
  }

  private applyPersonEdit(boardId: string, edit: BoardEdit): boolean {
    const { notes, connectors = [] } = this.store.read(boardId);
    switch (edit.type) {
      case 'note:create':
        this.store.saveNote(edit.note);
        return true;
      case 'note:update':
        this.store.patchNotes([edit]);
        return true;
      case 'note:batch_update':
        this.store.patchNotes(edit.updates);
        return true;
      case 'note:delete':
        this.store.deleteNotes(edit.ids);
        return true;
      case 'connector:create':
        this.store.setConnectors([...connectors.filter((c) => c.id !== edit.connector.id), { ...edit.connector, updatedAt: Date.now() }]);
        return true;
      case 'connector:update': {
        // Someone else may have deleted the element this arrow was just attached to.
        const known = (end?: string) => end === undefined || notes.some((n) => n.id === end);
        const valid = known(edit.patch.from) && known(edit.patch.to);
        this.store.setConnectors(connectors.map((c) => (valid && c.id === edit.id ? patchConnector(c, edit.patch) : c)));
        return true;
      }
      case 'connector:delete':
        this.store.setConnectors(connectors.filter((c) => !edit.ids.includes(c.id)));
        return true;
      case 'board:set_title':
        this.store.setTitle(edit.title.slice(0, MAX_TITLE));
        return true;
      case 'board:sync_state':
        this.store.save({
          title: edit.title.slice(0, MAX_TITLE),
          notes: edit.notes.map(normalizeNote),
          connectors: edit.connectors,
        });
        return true;
      case 'board:set_walkthrough':
        // Browsers play walkthroughs; agents author them through set_walkthrough.
        return false;
      default:
        edit satisfies never;
        return false;
    }
  }

  private send(ws: WebSocket, message: ServerMessage): void {
    ws.send(JSON.stringify(message));
  }

  async webSocketClose(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }

  async webSocketError(ws: WebSocket): Promise<void> {
    try {
      ws.close();
    } catch {
      // ignore
    }
  }
}
