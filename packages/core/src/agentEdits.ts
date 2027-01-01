import { createConnectors, resetBends } from './connectors.js';
import { captureBaseline, computeBoardDiff } from './diff.js';
import { layoutConstellation } from './layout.js';
import { findLayoutIssues, issueElementIds, type LayoutIssue } from './layoutIssues.js';
import { arrangeBoardNotes, mutateBoardNotes, type Arrangement, type EditProblem, type NoteMutation } from './mutations.js';
import type {
  BoardBaseline, BoardDiff, BoardState, Connector, ConnectorInput, LayoutMode, LayoutNoteInput, StickyNote,
} from './types.js';

export interface BoardReplacement {
  title?: string;
  notes: LayoutNoteInput[];
  connectors?: ConnectorInput[];
  layout?: LayoutMode;
}

export type AgentEdit =
  | ({ type: 'replace' } & BoardReplacement)
  | ({ type: 'mutate' } & NoteMutation)
  | ({ type: 'arrange' } & Arrangement);

export interface BoardContents {
  title: string;
  notes: StickyNote[];
  connectors: Connector[];
}

export interface AgentEditReport {
  /** What people changed since the agent last read the board. */
  missed: BoardDiff;
  /** What this edit changed. */
  applied: BoardDiff;
  /** Parts of the edit that had no effect, or not the one asked for. */
  problems: EditProblem[];
  /** Layout issues involving elements this edit touched. */
  issues: LayoutIssue[];
}

export type AgentEditOutcome =
  | { status: 'refused' }
  | { status: 'applied'; contents: BoardContents; report: AgentEditReport };

type Change = { contents: BoardContents; problems: EditProblem[] };

const changes: { [T in AgentEdit['type']]: (board: BoardState, edit: Extract<AgentEdit, { type: T }>) => Change } = {
  replace(board, edit) {
    const notes = layoutConstellation(edit.notes, edit.layout, undefined, edit.connectors);
    return {
      contents: { title: edit.title?.trim() || board.title, notes, connectors: createConnectors(edit.connectors, notes) },
      problems: [],
    };
  },
  mutate(board, edit) {
    const { notes, connectors, problems } = mutateBoardNotes(board.notes, edit, board.connectors);
    return { contents: { title: edit.title?.trim() || board.title, notes, connectors }, problems };
  },
  arrange(board, edit) {
    const known = new Set(board.notes.map((n) => n.id));
    const unknown = Object.values(edit.groups ?? {}).flat().filter((id) => !known.has(id));
    return {
      contents: {
        title: board.title,
        notes: board.notes.length ? arrangeBoardNotes(board.notes, edit, board.connectors) : [],
        connectors: resetBends(board.connectors),
      },
      problems: unknown.map((id) => ({ action: 'arrange', id, reason: 'No element has this ID.' })),
    };
  },
};

function change<T extends AgentEdit['type']>(board: BoardState, edit: Extract<AgentEdit, { type: T }>): Change {
  return (changes[edit.type as T] as (board: BoardState, edit: Extract<AgentEdit, { type: T }>) => Change)(board, edit);
}

/** The baseline of an agent that has never read this board: everything on it is news. */
export function unreadBaseline(board: BoardState): BoardBaseline {
  return { title: board.title, notes: [], revision: 0, capturedAt: 0 };
}

/** The only way an agent changes a board. Hosts save `contents` and pass the report on. */
export function applyAgentEdit(board: BoardState, lastRead: BoardBaseline, edit: AgentEdit): AgentEditOutcome {
  const missed = computeBoardDiff(lastRead, board);
  if (edit.type === 'replace' && board.notes.length && missed.hasChanges) return { status: 'refused' };

  const { contents, problems } = change(board, edit);
  const applied = computeBoardDiff(captureBaseline(board), { ...board, ...contents });
  const { added = [], updated = [] } = applied.connectors ?? {};
  const touched = new Set([...applied.added, ...applied.updated, ...added, ...updated].map((e) => e.id));
  // An arrow follows the elements it joins, so moving one of those moves the arrow too.
  for (const c of contents.connectors) if (touched.has(c.from) || touched.has(c.to)) touched.add(c.id);
  const issues = findLayoutIssues(contents).filter((issue) => issueElementIds(issue).some((id) => touched.has(id)));
  return { status: 'applied', contents, report: { missed, applied, problems, issues } };
}
