import { boardGuidance } from './guidance.js';
import { detectSpatialClusters } from './clusters.js';
import { captureBaseline, computeBoardDiff } from './diff.js';
import { layoutConstellation } from './layout.js';
import { normalizeWalkthrough, type WalkthroughInput } from './walkthrough.js';
import {
  arrangeBoardNotes, mutateBoardNotes, type Arrangement, type NoteMutation, type NotePatch,
} from './mutations.js';
import {
  clampElementDimensions, elementKind, generateBoardSlug, type BoardBaseline, type BoardState,
  type LayoutMode, type LayoutNoteInput, type StickyNote, type Walkthrough,
} from './types.js';

export interface BoardOptions {
  id?: string;
  title?: string;
  initialNotes?: LayoutNoteInput[];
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
  | { type: 'board:sync_state'; title: string; notes: StickyNote[] }
  /** Walkthroughs are authored by agents (set_walkthrough); browsers only play them. */
  | { type: 'board:set_walkthrough'; walkthrough: Walkthrough | null };

type EditOptions = { recordHistory?: boolean; persist?: boolean };
type Contents = Pick<BoardState, 'title' | 'notes'>;
type Listener = (state: BoardState) => void;
type CommitListener = (edit: BoardEdit, state: BoardState) => void;

function snapshot(state: BoardState): BoardState {
  const notes = state.notes.map(n => Object.isFrozen(n) ? n : Object.freeze({ ...n }));
  if (new Set(notes.map(n => n.id)).size !== notes.length) throw new Error('Duplicate note ID');
  Object.freeze(notes);
  return Object.freeze({ ...state, notes });
}

export function getAgentContext(board: BoardState, baseline: BoardBaseline) {
  const diff = computeBoardDiff(baseline, board);
  const spatial = detectSpatialClusters(board.notes);
  const guidance = boardGuidance(board, spatial, diff);
  return { board, diff, spatial, guidance, summary: [diff.summary, spatial.summary].join('\n') };
}

export type CanvasBoard = ReturnType<typeof createBoard>;

/** One in-memory board. No storage, networking or shared read cursor. */
export function createBoard(options: BoardOptions = {}) {
  const now = Date.now();
  let state = snapshot(options.initialState ?? {
    id: options.id ?? generateBoardSlug(),
    title: options.title ?? 'Untitled Brainstorm',
    notes: layoutConstellation(options.initialNotes ?? [], options.layout ?? 'freeform'),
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

  function change(contents: Contents, edit?: BoardEdit, options: EditOptions = {}) {
    const next = snapshot({
      ...state, title: contents.title, notes: contents.notes,
      revision: state.revision + (options.persist === false ? 0 : 1), updatedAt: Date.now(),
    });
    if (options.recordHistory !== false) pushHistory();
    state = next;
    publish(options.persist === false ? undefined : edit ?? {
      type: 'board:sync_state', title: state.title, notes: state.notes,
    });
  }

  function patchNotes(updates: Update[], edit: BoardEdit, options?: EditOptions) {
    const patches = new Map(updates.map(u => [u.id, u.patch]));
    if (!state.notes.some(n => patches.has(n.id))) return;
    const notes = state.notes.map(n => {
      const patch = patches.get(n.id);
      if (!patch) return n;
      const dims = clampElementDimensions(elementKind(n), patch.width ?? n.width, patch.height ?? n.height);
      return { ...n, ...patch, ...dims, updatedAt: Date.now() };
    });
    change({ title: state.title, notes }, edit, options);
  }

  function restore(from: Contents[], to: Contents[]) {
    const previous = from.pop();
    if (!previous) return;
    to.push(state);
    change(previous, undefined, { recordHistory: false });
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
    /** Apply authoritative remote state without echoing it or undoing over it. */
    receive(next: BoardState) {
      state = snapshot(next);
      initial = captureBaseline(state);
      past.length = future.length = 0;
      publish();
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
    createNote(note: StickyNote) {
      change({ title: state.title, notes: [...state.notes, note] }, { type: 'note:create', note });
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
    mutateNotes(params: NoteMutation) {
      const { notes, ...changes } = mutateBoardNotes(state.notes, params);
      change({ title: params.title?.trim() ?? state.title, notes });
      return changes;
    },
    replaceBoard(params: { title?: string; notes: LayoutNoteInput[]; layout?: LayoutMode }) {
      change({
        title: params.title?.trim() || state.title,
        notes: layoutConstellation(params.notes, params.layout),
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
      change({ title: state.title, notes: arrangeBoardNotes(state.notes, params) });
    },
  };
}
