import { boardGuidance } from './guidance.js';
import { detectSpatialClusters } from './clusters.js';
import { applyAgentEdit, type AgentEdit, type AgentEditOutcome } from './agentEdits.js';
import { carryOver, type HistoryEntry } from './history.js';
import { captureBaseline, computeBoardDiff, describeConnections } from './diff.js';
import { layoutConstellation } from './layout.js';
import { assertConnectable, createConnectors, makeConnector, normalizeConnectors, patchConnector, resetBends } from './connectors.js';
import { normalizeWalkthrough, type WalkthroughInput } from './walkthrough.js';
import {
  arrangeBoardNotes, mutateBoardNotes, type Arrangement, type NoteMutation, type NotePatch,
} from './mutations.js';
import {
  clampElementDimensions, elementKind, generateBoardSlug, withCardKind, type BoardBaseline, type BoardState,
  type Connector, type ConnectorInput, type ConnectorPatch, type LayoutMode, type LayoutNoteInput, type StickyNote, type Walkthrough,
} from './types.js';

export interface BoardOptions {
  id?: string;
  title?: string;
  initialNotes?: LayoutNoteInput[];
  /** Arrows between initial notes, by note ID. */
  initialConnectors?: ConnectorInput[];
  layout?: LayoutMode;
  /** Restore an exact saved snapshot, including positions, IDs and revision. */
  initialState?: BoardState;
}

type Update = { id: string; patch: NotePatch };
export type BoardEdit =
  | { type: 'note:create'; note: StickyNote }
  | { type: 'note:update'; id: string; patch: NotePatch }
  | { type: 'note:batch_update'; updates: Update[] }
  | { type: 'note:delete'; ids: string[] }
  | { type: 'board:set_title'; title: string }
  | { type: 'connector:create'; connector: Connector }
  | { type: 'connector:update'; id: string; patch: ConnectorPatch }
  | { type: 'connector:delete'; ids: string[] }
  /** Connectors are left as they are when absent (clients from before they existed). */
  | { type: 'board:sync_state'; title: string; notes: StickyNote[]; connectors?: Connector[] }
  /** Walkthroughs are authored by agents (set_walkthrough); browsers only play them. */
  | { type: 'board:set_walkthrough'; walkthrough: Walkthrough | null };

type EditOptions = { recordHistory?: boolean; persist?: boolean };
type Contents = HistoryEntry;
type Listener = (state: BoardState) => void;
type CommitListener = (edit: BoardEdit, state: BoardState) => void;

function snapshot(state: BoardState): BoardState {
  const notes = state.notes.map(n => Object.isFrozen(n) ? n : Object.freeze({ ...n }));
  if (new Set(notes.map(n => n.id)).size !== notes.length) throw new Error('Duplicate note ID');
  Object.freeze(notes);
  // Connectors never outlive the elements they join.
  const { connectors: previous, ...rest } = state;
  const connectors = normalizeConnectors(previous, notes);
  return Object.freeze({ ...rest, notes, ...(connectors.length ? { connectors } : {}) });
}

export function getAgentContext(board: BoardState, baseline: BoardBaseline) {
  const diff = computeBoardDiff(baseline, board);
  const spatial = detectSpatialClusters(board.notes);
  const guidance = boardGuidance(board, spatial, diff);
  return { board, diff, spatial, guidance, summary: [diff.summary, spatial.summary, describeConnections(board)].filter(Boolean).join('\n') };
}

export type CanvasBoard = ReturnType<typeof createBoard>;

/** One in-memory board. No storage, networking or shared read cursor. */
export function createBoard(options: BoardOptions = {}) {
  const now = Date.now();
  const initialNotes = options.initialState ? [] : layoutConstellation(
    options.initialNotes ?? [], options.layout ?? 'freeform', undefined, options.initialConnectors);
  let state = snapshot(options.initialState ?? {
    id: options.id ?? generateBoardSlug(),
    title: options.title ?? 'Untitled Brainstorm',
    notes: initialNotes,
    connectors: createConnectors(options.initialConnectors, initialNotes),
    createdAt: now, updatedAt: now, revision: 1,
  });
  let initial = captureBaseline(state);
  const past: Contents[] = [];
  const future: Contents[] = [];
  const listeners = new Set<Listener>();
  const commits = new Set<CommitListener>();

  function pushHistory() {
    past.push(state);
    if (past.length > 60) past.shift();
    future.length = 0;
  }

  function publish(edit?: BoardEdit) {
    const current = state;
    if (edit) for (const listener of commits) listener(edit, current);
    for (const listener of listeners) listener(current);
  }

  /** Connectors stay as they are unless `contents` has them. */
  function change(contents: Contents, edit?: BoardEdit, options: EditOptions = {}) {
    const next = snapshot({
      ...state, title: contents.title, notes: contents.notes,
      connectors: 'connectors' in contents ? contents.connectors : state.connectors,
      revision: state.revision + (options.persist === false ? 0 : 1), updatedAt: Date.now(),
    });
    if (options.recordHistory !== false) pushHistory();
    state = next;
    publish(options.persist === false ? undefined : edit ?? {
      type: 'board:sync_state', title: state.title, notes: state.notes, connectors: state.connectors ?? [],
    });
  }

  function patchNotes(updates: Update[], edit: BoardEdit, options?: EditOptions) {
    const patches = new Map(updates.map(u => [u.id, u.patch]));
    if (!state.notes.some(n => patches.has(n.id))) return;
    const notes = state.notes.map(n => {
      const patch = patches.get(n.id);
      if (!patch) return n;
      const { kind, ...fields } = patch;
      const next = withCardKind(n, kind);
      const dims = clampElementDimensions(elementKind(next), patch.width ?? n.width, patch.height ?? n.height);
      return { ...next, ...fields, ...dims, updatedAt: Date.now() };
    });
    change({ title: state.title, notes }, edit, options);
  }

  function restore(from: Contents[], to: Contents[]) {
    const previous = from.pop();
    if (!previous) return;
    to.push(state);
    const { title, notes, connectors } = previous;
    change({ title, notes, connectors }, undefined, { recordHistory: false });
  }

  return {
    getState: () => state,
    subscribe(listener: Listener) {
      listeners.add(listener);
      return () => { listeners.delete(listener); };
    },
    /** Only committed local edits, excluding gesture previews and incoming sync. */
    onCommit(listener: CommitListener) {
      commits.add(listener);
      return () => { commits.delete(listener); };
    },
    /** Load a board from elsewhere without echoing it. Starts a new undo history. */
    receive(next: BoardState) {
      state = snapshot(next);
      initial = captureBaseline(state);
      past.length = future.length = 0;
      publish();
    },
    /** Take in a live edit someone else made. An agent's edit can be undone here; other people's stay out of reach. */
    receiveEdit(next: BoardState, by: 'agent' | 'person') {
      const previous = state;
      const incoming = snapshot(next);
      if (by === 'person') {
        for (const entries of [past, future]) {
          entries.forEach((entry, i) => { entries[i] = carryOver(entry, previous, incoming); });
        }
      } else if (computeBoardDiff(captureBaseline(previous), incoming).hasChanges) {
        pushHistory();
      }
      state = incoming;
      initial = captureBaseline(state);
      publish();
    },
    /** Apply an agent's edit as one undo step. Nothing changes when it is refused. */
    applyAgentEdit(edit: AgentEdit, lastRead: BoardBaseline): AgentEditOutcome {
      const outcome = applyAgentEdit(state, lastRead, edit);
      if (outcome.status === 'applied' && outcome.report.applied.hasChanges) change(outcome.contents, undefined);
      return outcome;
    },
    getAgentContext: (baseline = initial) => getAgentContext(state, baseline),
    captureBaseline: () => captureBaseline(state),
    get canUndo() { return past.length > 0; },
    get canRedo() { return future.length > 0; },
    pushHistory,
    undo: () => restore(past, future),
    redo: () => restore(future, past),
    setTitle(title: string, options?: EditOptions) {
      change({ title, notes: state.notes }, { type: 'board:set_title', title }, options);
    },
    createNote(note: StickyNote, options?: EditOptions) {
      change({ title: state.title, notes: [...state.notes, note] }, { type: 'note:create', note }, options);
    },
    updateNote(id: string, patch: NotePatch, options?: EditOptions) {
      patchNotes([{ id, patch }], { type: 'note:update', id, patch }, options);
    },
    batchUpdateNotes(updates: Update[], options?: EditOptions) {
      patchNotes(updates, { type: 'note:batch_update', updates }, options);
    },
    deleteNotes(ids: string[]) {
      const deleted = new Set(ids);
      change({ title: state.title, notes: state.notes.filter(n => !deleted.has(n.id)) },
        { type: 'note:delete', ids });
    },
    /** Join two elements with an arrow. */
    createConnector(input: ConnectorInput, options?: EditOptions) {
      assertConnectable(input, state.notes);
      const connector = makeConnector(input);
      change({ title: state.title, notes: state.notes, connectors: [...(state.connectors ?? []), connector] },
        { type: 'connector:create', connector }, options);
      return connector;
    },
    updateConnector(id: string, patch: ConnectorPatch, options?: EditOptions) {
      const current = state.connectors?.find(c => c.id === id);
      if (!current) return;
      const next = patchConnector(current, patch);
      assertConnectable(next, state.notes);
      change({ title: state.title, notes: state.notes, connectors: state.connectors!.map(c => c === current ? next : c) },
        { type: 'connector:update', id, patch }, options);
    },
    deleteConnectors(ids: string[]) {
      if (!state.connectors?.some(c => ids.includes(c.id))) return;
      change({ title: state.title, notes: state.notes, connectors: state.connectors.filter(c => !ids.includes(c.id)) },
        { type: 'connector:delete', ids });
    },
    mutateNotes(params: NoteMutation) {
      const { notes, connectors, problems: _problems, ...changes } = mutateBoardNotes(state.notes, params, state.connectors);
      change({ title: params.title?.trim() ?? state.title, notes, connectors });
      return changes;
    },
    replaceBoard(params: { title?: string; notes: LayoutNoteInput[]; connectors?: ConnectorInput[]; layout?: LayoutMode }) {
      const notes = layoutConstellation(params.notes, params.layout, undefined, params.connectors);
      change({
        title: params.title?.trim() || state.title,
        notes, connectors: createConnectors(params.connectors, notes),
      });
    },
    /** Replace the board's walkthrough, or remove it with null. Not part of undo history. */
    setWalkthrough(input: WalkthroughInput | null) {
      const result = input ? normalizeWalkthrough(input, state.notes) : { walkthrough: null, warnings: [] };
      const { walkthrough: _previous, ...rest } = state;
      state = snapshot({
        ...rest, ...(result.walkthrough ? { walkthrough: result.walkthrough } : {}),
        revision: state.revision + 1, updatedAt: Date.now(),
      });
      publish({ type: 'board:set_walkthrough', walkthrough: result.walkthrough });
      return result;
    },
    arrangeNotes(params: Arrangement) {
      change({
        title: state.title,
        notes: arrangeBoardNotes(state.notes, params, state.connectors),
        connectors: resetBends(state.connectors),
      });
    },
  };
}
