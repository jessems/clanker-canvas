import { DurableObject } from 'cloudflare:workers';
import type { ClientMessage, ServerMessage } from '../shared/protocol.js';
import {
  detectSpatialClusters, captureBaseline, computeBoardDiff, layoutConstellation,
  mutateBoardNotes, arrangeBoardNotes, type NoteMutation,
  createConnectors, normalizeConnectors, patchConnector, resetBends, type Connector, type ConnectorInput,
  clampElementDimensions,
  elementKind,
  type ElementKind,
  isCard,
  type NotePatch,
  generateNoteId,
  normalizeColor,
  type BoardBaseline,
  type BoardDiff,
  type BoardState,
  type HandoffPayload,
  type LayoutMode,
  type LayoutNoteInput,
  type SpatialAnalysis,
  type StickyNote,
  type Walkthrough,
  type WalkthroughInput,
  normalizeWalkthrough,
} from '@clanker-canvas/core';
import type { Env } from './env.js';

interface BoardMetaRow {
  id: string;
  title: string;
  revision: number;
  created_at: number;
  updated_at: number;
  baseline_json: string | null;
  pending_submission_json: string | null;
  walkthrough_json: string | null;
  connectors_json: string | null;
}

interface NoteRow {
  id: string;
  kind: string;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: string;
  z_index: number;
  created_at: number;
  updated_at: number;
}

export interface BoardSnapshotResult {
  board: BoardState;
  diff: BoardDiff;
  spatial: SpatialAnalysis;
  agentWaiting: boolean;
}

export interface WaitForUserResult {
  status: 'submitted' | 'still_editing';
  board: BoardState;
  diff?: BoardDiff;
  spatial: SpatialAnalysis;
  submittedAt?: number;
}

/** Kind field as stored on board elements: omitted for sticky notes, so note payloads are unchanged. */
function withKind(kind: string): { kind?: Exclude<ElementKind, 'note'> } {
  const k = elementKind({ kind });
  return k === 'note' ? {} : { kind: k };
}

export class BoardDO extends DurableObject<Env> {
  private sql: SqlStorage;
  private waiters: Set<(payload: HandoffPayload) => void> = new Set();

  constructor(ctx: DurableObjectState, env: Env) {
    super(ctx, env);
    this.sql = ctx.storage.sql;
    this.ctx.blockConcurrencyWhile(async () => {
      this.ensureSchema();
    });
  }

  private ensureSchema(): void {
    this.sql.exec(`
      CREATE TABLE IF NOT EXISTS board_meta (
        singleton INTEGER PRIMARY KEY CHECK (singleton = 1),
        id TEXT NOT NULL,
        title TEXT NOT NULL,
        revision INTEGER NOT NULL DEFAULT 1,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL,
        baseline_json TEXT,
        pending_submission_json TEXT
      );
      CREATE TABLE IF NOT EXISTS notes (
        id TEXT PRIMARY KEY,
        text TEXT NOT NULL,
        x REAL NOT NULL,
        y REAL NOT NULL,
        width REAL NOT NULL,
        height REAL NOT NULL,
        color TEXT NOT NULL,
        z_index INTEGER NOT NULL,
        created_at INTEGER NOT NULL,
        updated_at INTEGER NOT NULL
      );
    `);
    // Element kinds (note, text, line, box) arrived after the first boards were created.
    const columns = this.sql.exec<{ name: string }>(`PRAGMA table_info(notes)`).toArray();
    if (!columns.some((c) => c.name === 'kind')) {
      this.sql.exec(`ALTER TABLE notes ADD COLUMN kind TEXT NOT NULL DEFAULT 'note'`);
    }
    const metaColumns = this.sql.exec<{ name: string }>(`PRAGMA table_info(board_meta)`).toArray();
    if (!metaColumns.some((c) => c.name === 'walkthrough_json')) {
      this.sql.exec(`ALTER TABLE board_meta ADD COLUMN walkthrough_json TEXT`);
    }
    if (!metaColumns.some((c) => c.name === 'connectors_json')) {
      this.sql.exec(`ALTER TABLE board_meta ADD COLUMN connectors_json TEXT`);
    }
  }

  private getMetaRow(): BoardMetaRow | null {
    const rows = this.sql
      .exec<Record<string, SqlStorageValue>>(
        `SELECT id, title, revision, created_at, updated_at, baseline_json, pending_submission_json, walkthrough_json, connectors_json FROM board_meta WHERE singleton = 1`
      )
      .toArray();
    if (rows.length === 0) return null;
    const row = rows[0];
    return {
      id: String(row.id),
      title: String(row.title),
      revision: Number(row.revision),
      created_at: Number(row.created_at),
      updated_at: Number(row.updated_at),
      baseline_json: row.baseline_json == null ? null : String(row.baseline_json),
      pending_submission_json:
        row.pending_submission_json == null ? null : String(row.pending_submission_json),
      walkthrough_json: row.walkthrough_json == null ? null : String(row.walkthrough_json),
      connectors_json: row.connectors_json == null ? null : String(row.connectors_json),
    };
  }

  private ensureBoard(boardId: string, defaultTitle = 'Untitled Brainstorm'): BoardMetaRow {
    const existing = this.getMetaRow();
    if (existing) return existing;

    const now = Date.now();
    const initialBoard: BoardState = {
      id: boardId,
      title: defaultTitle,
      notes: [],
      revision: 1,
      createdAt: now,
      updatedAt: now,
    };
    const baseline = captureBaseline(initialBoard);

    this.sql.exec(
      `INSERT INTO board_meta (singleton, id, title, revision, created_at, updated_at, baseline_json, pending_submission_json)
       VALUES (1, ?, ?, 1, ?, ?, ?, NULL)`,
      boardId,
      defaultTitle,
      now,
      now,
      JSON.stringify(baseline)
    );

    return this.getMetaRow()!;
  }

  private readNotes(): StickyNote[] {
    const rows = this.sql
      .exec<Record<string, SqlStorageValue>>(
        `SELECT id, kind, text, x, y, width, height, color, z_index, created_at, updated_at FROM notes ORDER BY z_index ASC, created_at ASC`
      )
      .toArray();

    return rows.map((r) => ({
      id: String(r.id),
      ...withKind(String(r.kind)),
      text: String(r.text),
      x: Number(r.x),
      y: Number(r.y),
      width: Number(r.width),
      height: Number(r.height),
      color: normalizeColor(String(r.color)),
      zIndex: Number(r.z_index),
      createdAt: Number(r.created_at),
      updatedAt: Number(r.updated_at),
    }));
  }

  private readBoardState(boardId: string): { board: BoardState; meta: BoardMetaRow } {
    const meta = this.ensureBoard(boardId);
    const notes = this.readNotes();
    return {
      meta,
      board: {
        id: meta.id,
        title: meta.title,
        notes,
        revision: meta.revision,
        createdAt: meta.created_at,
        updatedAt: meta.updated_at,
        ...this.connectorField(meta, notes),
        ...this.parseWalkthrough(meta),
      },
    };
  }

  /** Stored connectors whose elements still exist. The field is absent when there are none. */
  private connectorField(meta: BoardMetaRow, notes: StickyNote[]): { connectors?: Connector[] } {
    if (!meta.connectors_json) return {};
    try {
      const connectors = normalizeConnectors(JSON.parse(meta.connectors_json) as ConnectorInput[], notes);
      return connectors.length ? { connectors } : {};
    } catch {
      return {};
    }
  }

  private saveConnectors(connectors: readonly ConnectorInput[], notes = this.readNotes()): void {
    const valid = normalizeConnectors(connectors, notes);
    this.sql.exec(
      `UPDATE board_meta SET connectors_json = ? WHERE singleton = 1`,
      valid.length ? JSON.stringify(valid) : null
    );
  }

  private parseWalkthrough(meta: BoardMetaRow): { walkthrough?: Walkthrough } {
    if (!meta.walkthrough_json) return {};
    try {
      return { walkthrough: JSON.parse(meta.walkthrough_json) as Walkthrough };
    } catch {
      return {};
    }
  }

  private getBaseline(meta: BoardMetaRow, fallbackBoard: BoardState): BoardBaseline {
    if (meta.baseline_json) {
      try {
        return JSON.parse(meta.baseline_json) as BoardBaseline;
      } catch {
        // fall through to capture current baseline
      }
    }
    return captureBaseline(fallbackBoard);
  }

  private saveBaseline(board: BoardState): void {
    const baseline = captureBaseline(board);
    this.sql.exec(
      `UPDATE board_meta SET baseline_json = ? WHERE singleton = 1`,
      JSON.stringify(baseline)
    );
  }

  private replaceAllNotesInDb(notes: StickyNote[]): void {
    this.sql.exec(`DELETE FROM notes`);
    for (const n of notes) {
      this.sql.exec(
        `INSERT INTO notes (id, kind, text, x, y, width, height, color, z_index, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        n.id,
        elementKind(n),
        n.text,
        n.x,
        n.y,
        n.width,
        n.height,
        n.color,
        n.zIndex,
        n.createdAt,
        n.updatedAt
      );
    }
  }

  private bumpMeta(title?: string): { revision: number; updatedAt: number } {
    const now = Date.now();
    if (typeof title === 'string') {
      this.sql.exec(
        `UPDATE board_meta SET title = ?, revision = revision + 1, updated_at = ? WHERE singleton = 1`,
        title,
        now
      );
    } else {
      this.sql.exec(
        `UPDATE board_meta SET revision = revision + 1, updated_at = ? WHERE singleton = 1`,
        now
      );
    }
    const meta = this.getMetaRow()!;
    return { revision: meta.revision, updatedAt: meta.updated_at };
  }

  // Public projection only. Never expose the edit capability, handoffs or agent cursor.
  async showcase() {
    const meta = this.getMetaRow();
    if (!meta || meta.id !== this.env.SHOWCASE_BOARD_ID) return null;
    const notes = this.readNotes();
    return { title: meta.title, revision: meta.revision, updatedAt: meta.updated_at, notes, ...this.connectorField(meta, notes) };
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

  // ---- RPC methods called from Worker / MCP ----

  async initializeBoard(params: {
    boardId: string;
    title?: string;
    notes?: LayoutNoteInput[];
    connectors?: ConnectorInput[];
    layout?: LayoutMode;
  }): Promise<{ board: BoardState; spatial: SpatialAnalysis }> {
    const title = params.title?.trim() || 'Untitled Brainstorm';

    const laidOut =
      params.notes && params.notes.length > 0
        ? layoutConstellation(params.notes, params.layout ?? 'clusters', undefined, params.connectors)
        : [];
    const connectors = createConnectors(params.connectors, laidOut);

    this.ensureBoard(params.boardId, title);
    this.replaceAllNotesInDb(laidOut);
    this.saveConnectors(connectors, laidOut);
    this.bumpMeta(title);

    const { board } = this.readBoardState(params.boardId);
    this.saveBaseline(board);
    this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);

    this.broadcast({
      type: 'board:state',
      board,
      source: 'agent',
      addedNoteIds: board.notes.map((n) => n.id),
      changedNoteIds: [],
      fitView: true,
    });

    return {
      board,
      spatial: detectSpatialClusters(board.notes),
    };
  }

  async getSnapshot(params: {
    boardId: string;
    markRead?: boolean;
  }): Promise<BoardSnapshotResult> {
    const { board, meta } = this.readBoardState(params.boardId);
    const baseline = this.getBaseline(meta, board);
    const diff = computeBoardDiff(baseline, board);
    const spatial = detectSpatialClusters(board.notes);

    if (params.markRead) {
      this.saveBaseline(board);
      // The agent has now seen everything; a queued "Send to Agent" would be stale.
      this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);
      this.broadcast({ type: 'agent:read', hadChanges: diff.hasChanges, summary: diff.summary });
    }

    return {
      board,
      diff,
      spatial,
      agentWaiting: this.waiters.size > 0,
    };
  }

  async replaceBoard(params: {
    boardId: string;
    title?: string;
    notes: LayoutNoteInput[];
    connectors?: ConnectorInput[];
    layout?: LayoutMode;
  }): Promise<{ board: BoardState; spatial: SpatialAnalysis }> {
    const { board: prevBoard } = this.readBoardState(params.boardId);
    const wasEmpty = prevBoard.notes.length === 0;
    const prevIds = new Set(prevBoard.notes.map((n) => n.id));

    const laidOut = layoutConstellation(params.notes, params.layout ?? 'clusters', undefined, params.connectors);
    const connectors = createConnectors(params.connectors, laidOut);
    this.replaceAllNotesInDb(laidOut);
    this.saveConnectors(connectors, laidOut);
    this.bumpMeta(params.title?.trim() || prevBoard.title);

    const { board } = this.readBoardState(params.boardId);
    this.saveBaseline(board);
    this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);

    const addedNoteIds = board.notes.filter((n) => !prevIds.has(n.id)).map((n) => n.id);
    const changedNoteIds = board.notes.filter((n) => prevIds.has(n.id)).map((n) => n.id);

    this.broadcast({
      type: 'board:state',
      board,
      source: 'agent',
      addedNoteIds,
      changedNoteIds,
      fitView: wasEmpty,
    });

    return {
      board,
      spatial: detectSpatialClusters(board.notes),
    };
  }

  async mutateNotes(params: NoteMutation & { boardId: string }): Promise<{
    board: BoardState;
    addedIds: string[];
    updatedIds: string[];
    deletedIds: string[];
    spatial: SpatialAnalysis;
  }> {
    const { board: prevBoard } = this.readBoardState(params.boardId);
    const wasEmpty = prevBoard.notes.length === 0;
    const { notes: nextNotes, connectors, addedIds, updatedIds, deletedIds } =
      mutateBoardNotes(prevBoard.notes, params, prevBoard.connectors);
    this.replaceAllNotesInDb(nextNotes);
    this.saveConnectors(connectors, nextNotes);
    this.bumpMeta(params.title?.trim());

    const { board } = this.readBoardState(params.boardId);
    this.saveBaseline(board);
    this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);

    this.broadcast({
      type: 'board:state',
      board,
      source: 'agent',
      addedNoteIds: addedIds,
      changedNoteIds: updatedIds,
      fitView: wasEmpty && addedIds.length > 0,
    });

    return {
      board,
      addedIds,
      updatedIds,
      deletedIds,
      spatial: detectSpatialClusters(board.notes),
    };
  }

  async arrangeNotes(params: {
    boardId: string;
    layout: LayoutMode;
    groups?: Record<string, string[]>;
  }): Promise<{ board: BoardState; spatial: SpatialAnalysis }> {
    const { board: prevBoard } = this.readBoardState(params.boardId);
    if (prevBoard.notes.length === 0) {
      return { board: prevBoard, spatial: detectSpatialClusters([]) };
    }

    const merged = arrangeBoardNotes(prevBoard.notes, params, prevBoard.connectors);
    this.replaceAllNotesInDb(merged);
    this.saveConnectors(resetBends(prevBoard.connectors), merged);
    this.bumpMeta();

    const { board } = this.readBoardState(params.boardId);
    this.saveBaseline(board);

    this.broadcast({
      type: 'board:state',
      board,
      source: 'agent',
      addedNoteIds: [],
      changedNoteIds: board.notes.map((n) => n.id),
      fitView: false,
    });

    return {
      board,
      spatial: detectSpatialClusters(board.notes),
    };
  }

  /** Replace or remove the board's walkthrough. Notes and the agent's read cursor are untouched. */
  async setWalkthrough(params: { boardId: string; walkthrough: WalkthroughInput | null }): Promise<{
    board: BoardState;
    spatial: SpatialAnalysis;
    warnings: string[];
  }> {
    const { board: prev } = this.readBoardState(params.boardId);
    const result = params.walkthrough
      ? normalizeWalkthrough(params.walkthrough, prev.notes)
      : { walkthrough: null, warnings: [] };
    this.sql.exec(
      `UPDATE board_meta SET walkthrough_json = ? WHERE singleton = 1`,
      result.walkthrough ? JSON.stringify(result.walkthrough) : null
    );
    this.bumpMeta();
    const { board } = this.readBoardState(params.boardId);
    this.broadcast({ type: 'board:state', board, source: 'agent' });
    return { board, spatial: detectSpatialClusters(board.notes), warnings: result.warnings };
  }

  async submitHandoff(boardId: string): Promise<{
    delivered: boolean;
    queued: boolean;
    payload: HandoffPayload;
  }> {
    const { board, meta } = this.readBoardState(boardId);
    const baseline = this.getBaseline(meta, board);
    const diff = computeBoardDiff(baseline, board);
    const spatial = detectSpatialClusters(board.notes);

    const payload: HandoffPayload = {
      submittedAt: Date.now(),
      board,
      diff,
      spatial,
    };

    // Advance baseline so next turn's diff measures changes from this submission
    this.saveBaseline(board);

    if (this.waiters.size > 0) {
      const activeWaiters = Array.from(this.waiters);
      this.waiters.clear();
      this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);
      for (const resolve of activeWaiters) {
        resolve(payload);
      }
      this.broadcast({ type: 'agent:waiting', waiting: false });
      return { delivered: true, queued: false, payload };
    }

    // No agent is currently blocked in wait_for_user — durably queue the submission
    // so the next wait_for_user call receives it immediately without losing the click!
    this.sql.exec(
      `UPDATE board_meta SET pending_submission_json = ? WHERE singleton = 1`,
      JSON.stringify(payload)
    );
    return { delivered: false, queued: true, payload };
  }

  async waitForUser(params: {
    boardId: string;
    timeoutMs?: number;
  }): Promise<WaitForUserResult> {
    const { board, meta } = this.readBoardState(params.boardId);

    // Check if the user already clicked "Send to Agent" while between re-wait calls
    if (meta.pending_submission_json) {
      try {
        const queued = JSON.parse(meta.pending_submission_json) as HandoffPayload;
        this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);
        return {
          status: 'submitted',
          board: queued.board,
          diff: queued.diff,
          spatial: queued.spatial,
          submittedAt: queued.submittedAt,
        };
      } catch {
        this.sql.exec(`UPDATE board_meta SET pending_submission_json = NULL WHERE singleton = 1`);
      }
    }

    const timeoutMs = Math.max(1000, Math.min(55000, params.timeoutMs ?? 45000));

    return new Promise<WaitForUserResult>((resolve) => {
      let settled = false;

      const onSubmit = (payload: HandoffPayload) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        this.waiters.delete(onSubmit);
        resolve({
          status: 'submitted',
          board: payload.board,
          diff: payload.diff,
          spatial: payload.spatial,
          submittedAt: payload.submittedAt,
        });
      };

      const timer = setTimeout(() => {
        if (settled) return;
        settled = true;
        this.waiters.delete(onSubmit);
        if (this.waiters.size === 0) {
          this.broadcast({ type: 'agent:waiting', waiting: false });
        }
        const latest = this.readBoardState(params.boardId).board;
        resolve({
          status: 'still_editing',
          board: latest,
          spatial: detectSpatialClusters(latest.notes),
        });
      }, timeoutMs);

      this.waiters.add(onSubmit);
      this.broadcast({ type: 'agent:waiting', waiting: true });
    });
  }

  // ---- WebSocket HTTP upgrade & Hibernation handlers ----

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url);
    const boardId = url.searchParams.get('boardId') || 'default';

    if (request.headers.get('Upgrade')?.toLowerCase() === 'websocket') {
      const pair = new WebSocketPair();
      const [client, server] = Object.values(pair);

      this.ctx.acceptWebSocket(server, [boardId]);

      const { board, meta } = this.readBoardState(boardId);
      const baseline = this.getBaseline(meta, board);
      const diff = computeBoardDiff(baseline, board);

      const initMsg: ServerMessage = {
        type: 'board:init',
        board,
        agentWaiting: this.waiters.size > 0,
        hasPendingChanges: diff.hasChanges,
      };
      server.send(JSON.stringify(initMsg));

      return new Response(null, { status: 101, webSocket: client });
    }

    return new Response('BoardDO ready', { status: 200 });
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    const tags = this.ctx.getTags(ws);
    const boardId = tags[0] || 'default';

    let parsed: ClientMessage;
    try {
      const text = typeof message === 'string' ? message : new TextDecoder().decode(message);
      parsed = JSON.parse(text) as ClientMessage;
    } catch {
      ws.send(JSON.stringify({ type: 'error', message: 'Invalid JSON message' } satisfies ServerMessage));
      return;
    }

    if (parsed.type === 'ping') {
      ws.send(JSON.stringify({ type: 'pong' } satisfies ServerMessage));
      return;
    }

    this.ensureBoard(boardId);
    const now = Date.now();

    switch (parsed.type) {
      case 'note:create': {
        const n = parsed.note;
        const kind = elementKind(n);
        const dims = clampElementDimensions(kind, n.width, n.height);
        this.sql.exec(
          `INSERT OR REPLACE INTO notes (id, kind, text, x, y, width, height, color, z_index, created_at, updated_at)
           VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          n.id || generateNoteId(),
          kind,
          n.text ?? '',
          Math.round(n.x),
          Math.round(n.y),
          dims.width,
          dims.height,
          normalizeColor(n.color),
          Math.round(n.zIndex || 1),
          n.createdAt || now,
          now
        );
        this.bumpMeta();
        break;
      }

      case 'note:update': {
        this.applyNotePatch(parsed.id, parsed.patch, now);
        this.bumpMeta();
        break;
      }

      case 'note:batch_update': {
        for (const item of parsed.updates) {
          this.applyNotePatch(item.id, item.patch, now);
        }
        this.bumpMeta();
        break;
      }

      case 'note:delete': {
        for (const id of parsed.ids) {
          this.sql.exec(`DELETE FROM notes WHERE id = ?`, id);
        }
        // Drop their arrows too, so an ID that comes back doesn't bring old ones along.
        this.saveConnectors(this.readBoardState(boardId).board.connectors ?? []);
        this.bumpMeta();
        break;
      }

      case 'connector:create': {
        const { board: prev } = this.readBoardState(boardId);
        const others = (prev.connectors ?? []).filter((c) => c.id !== parsed.connector.id);
        this.saveConnectors([...others, { ...parsed.connector, updatedAt: now }], prev.notes);
        this.bumpMeta();
        break;
      }

      case 'connector:update': {
        const { board: prev } = this.readBoardState(boardId);
        const { id, patch } = parsed;
        const known = (end?: string) => end === undefined || prev.notes.some((n) => n.id === end);
        // Someone else may have deleted the element this arrow was just attached to.
        if (known(patch.from) && known(patch.to)) {
          this.saveConnectors((prev.connectors ?? []).map((c) => (c.id === id ? patchConnector(c, patch, now) : c)), prev.notes);
        }
        this.bumpMeta();
        break;
      }

      case 'connector:delete': {
        const { board: prev } = this.readBoardState(boardId);
        this.saveConnectors((prev.connectors ?? []).filter((c) => !parsed.ids.includes(c.id)), prev.notes);
        this.bumpMeta();
        break;
      }

      case 'board:set_title': {
        this.bumpMeta(parsed.title.slice(0, 120));
        break;
      }

      case 'board:sync_state': {
        const sanitized: StickyNote[] = parsed.notes.map((n, idx) => {
          const kind = elementKind(n);
          const dims = clampElementDimensions(kind, n.width, n.height);
          return {
            id: n.id || generateNoteId(),
            ...withKind(kind),
            text: n.text ?? '',
            x: Math.round(n.x),
            y: Math.round(n.y),
            width: dims.width,
            height: dims.height,
            color: normalizeColor(n.color),
            zIndex: n.zIndex || idx + 1,
            createdAt: n.createdAt || now,
            updatedAt: now,
          };
        });
        this.replaceAllNotesInDb(sanitized);
        if (parsed.connectors) this.saveConnectors(parsed.connectors, sanitized);
        this.bumpMeta(parsed.title.slice(0, 120));
        break;
      }

      case 'board:set_walkthrough':
        // Browsers play walkthroughs; agents author them through set_walkthrough.
        return;

      case 'handoff:submit': {
        const res = await this.submitHandoff(boardId);
        const ack: ServerMessage = {
          type: 'handoff:ack',
          delivered: res.delivered,
          queued: res.queued,
          summary: res.payload.diff.summary,
          revision: res.payload.board.revision,
        };
        ws.send(JSON.stringify(ack));
        return;
      }
    }

    // Echo synced state to any other open sockets (e.g. if user has another tab)
    const { board } = this.readBoardState(boardId);
    this.broadcast({ type: 'board:state', board, source: 'human' }, ws);
  }

  private applyNotePatch(
    id: string,
    patch: NotePatch,
    now: number
  ): void {
    const rows = this.sql
      .exec<Record<string, SqlStorageValue>>(
        `SELECT id, kind, text, x, y, width, height, color, z_index, created_at, updated_at FROM notes WHERE id = ?`,
        id
      )
      .toArray();
    if (rows.length === 0) return;
    const cur = rows[0];
    const kind = isCard({ kind: String(cur.kind) }) && patch.kind && isCard(patch) ? patch.kind : String(cur.kind);
    const dims = clampElementDimensions(
      elementKind({ kind }),
      typeof patch.width === 'number' ? patch.width : Number(cur.width),
      typeof patch.height === 'number' ? patch.height : Number(cur.height)
    );
    const nextText = typeof patch.text === 'string' ? patch.text : String(cur.text);
    const nextX =
      typeof patch.x === 'number' && Number.isFinite(patch.x)
        ? Math.round(patch.x)
        : Number(cur.x);
    const nextY =
      typeof patch.y === 'number' && Number.isFinite(patch.y)
        ? Math.round(patch.y)
        : Number(cur.y);
    const nextColor = patch.color ? normalizeColor(patch.color) : normalizeColor(String(cur.color));
    const nextZ =
      typeof patch.zIndex === 'number' && Number.isFinite(patch.zIndex)
        ? Math.round(patch.zIndex)
        : Number(cur.z_index);

    this.sql.exec(
      `UPDATE notes SET kind = ?, text = ?, x = ?, y = ?, width = ?, height = ?, color = ?, z_index = ?, updated_at = ? WHERE id = ?`,
      kind,
      nextText,
      nextX,
      nextY,
      dims.width,
      dims.height,
      nextColor,
      nextZ,
      now,
      id
    );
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
