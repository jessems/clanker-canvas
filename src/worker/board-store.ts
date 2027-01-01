import {
  captureBaseline, clampElementDimensions, elementKind, generateNoteId, isCard, normalizeColor, normalizeConnectors,
  unreadBaseline,
  type BoardBaseline, type BoardContents, type BoardState, type Connector, type ConnectorInput, type ElementKind,
  type HandoffPayload, type NotePatch, type StickyNote, type Walkthrough,
} from '@clanker-canvas/core';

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

/** Kind field as stored on board elements: omitted for sticky notes, so note payloads are unchanged. */
function withKind(kind: string): { kind?: Exclude<ElementKind, 'note'> } {
  const k = elementKind({ kind });
  return k === 'note' ? {} : { kind: k };
}

/** A note as a browser sent it, brought within the limits boards are stored with. */
export function normalizeNote(n: StickyNote, index = 0): StickyNote {
  const now = Date.now();
  const kind = elementKind(n);
  return {
    id: n.id || generateNoteId(),
    ...withKind(kind),
    text: n.text ?? '',
    x: Math.round(n.x),
    y: Math.round(n.y),
    ...clampElementDimensions(kind, n.width, n.height),
    color: normalizeColor(n.color),
    zIndex: Math.round(n.zIndex || index + 1),
    createdAt: n.createdAt || now,
    updatedAt: now,
  };
}

/** One board in SQLite. Every statement lives here, so callers only ever read or save whole facts about a board. */
export class BoardStore {
  constructor(private sql: SqlStorage) {
    this.ensureSchema();
  }

  exists(): boolean {
    return this.getMetaRow() !== null;
  }

  read(boardId: string): BoardState {
    const meta = this.ensureBoard(boardId);
    const notes = this.readNotes();
    return {
      id: meta.id,
      title: meta.title,
      notes,
      revision: meta.revision,
      createdAt: meta.created_at,
      updatedAt: meta.updated_at,
      ...this.connectorField(meta, notes),
      ...this.parseWalkthrough(meta),
    };
  }

  create(boardId: string, title: string): void {
    this.ensureBoard(boardId, title);
  }

  save({ title, notes, connectors }: Omit<BoardContents, 'connectors'> & { connectors?: readonly ConnectorInput[] }): void {
    this.sql.exec(`DELETE FROM notes`);
    for (const note of notes) this.writeNote(note);
    if (connectors) this.saveConnectors(connectors, notes);
    this.touch(title);
  }

  saveNote(note: StickyNote): void {
    this.writeNote(normalizeNote(note));
    this.touch();
  }

  patchNotes(updates: ReadonlyArray<{ id: string; patch: NotePatch }>): void {
    const now = Date.now();
    for (const { id, patch } of updates) this.applyNotePatch(id, patch, now);
    this.touch();
  }

  deleteNotes(ids: readonly string[]): void {
    const connectors = this.connectorField(this.getMetaRow()!, this.readNotes()).connectors ?? [];
    for (const id of ids) this.sql.exec(`DELETE FROM notes WHERE id = ?`, id);
    this.saveConnectors(connectors);
    this.touch();
  }

  setConnectors(connectors: readonly ConnectorInput[]): void {
    this.saveConnectors(connectors);
    this.touch();
  }

  setTitle(title: string): void {
    this.touch(title);
  }

  setWalkthrough(walkthrough: Walkthrough | null): void {
    this.sql.exec(`UPDATE board_meta SET walkthrough_json = ? WHERE singleton = 1`, walkthrough && JSON.stringify(walkthrough));
    this.touch();
  }

  /** The board as the agent last saw it. */
  lastRead(board: BoardState): BoardBaseline {
    const json = this.ensureBoard(board.id).baseline_json;
    try {
      return json ? JSON.parse(json) as BoardBaseline : unreadBaseline(board);
    } catch {
      return unreadBaseline(board);
    }
  }

  /** Call only when this version of the board, or every change up to it, is on its way to the agent. */
  markRead(board: BoardState): void {
    this.sql.exec(
      `UPDATE board_meta SET baseline_json = ?, pending_submission_json = NULL WHERE singleton = 1`,
      JSON.stringify(captureBaseline(board))
    );
  }

  /** Keep what the user sent until an agent asks for it. */
  queueHandoff(payload: HandoffPayload): void {
    this.sql.exec(`UPDATE board_meta SET pending_submission_json = ? WHERE singleton = 1`, JSON.stringify(payload));
  }

  queuedHandoff(boardId: string): HandoffPayload | null {
    const json = this.ensureBoard(boardId).pending_submission_json;
    try {
      return json ? JSON.parse(json) as HandoffPayload : null;
    } catch {
      return null;
    }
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

  private writeNote(n: StickyNote): void {
    this.sql.exec(
      `INSERT OR REPLACE INTO notes (id, kind, text, x, y, width, height, color, z_index, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      n.id, elementKind(n), n.text, n.x, n.y, n.width, n.height, n.color, n.zIndex, n.createdAt, n.updatedAt
    );
  }

  private touch(title?: string): void {
    this.sql.exec(
      `UPDATE board_meta SET title = COALESCE(?, title), revision = revision + 1, updated_at = ? WHERE singleton = 1`,
      title ?? null,
      Date.now()
    );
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
}
