import type {
  BoardBaseline,
  BoardDiff,
  BoardState,
  DeletedNoteEntry,
  NoteChangeDetail,
  NoteDiffEntry,
  StickyNote,
} from './types.js';
import { elementKind } from './types.js';

const MOVE_EPSILON = 2;
const SIZE_EPSILON = 2;

function roundCoord(n: number): number {
  return Math.round(n);
}

/** Optional kind field for diff entries: omitted for sticky notes to keep payloads unchanged. */
function kindField(n: StickyNote): { kind?: 'text' | 'line' } {
  const kind = elementKind(n);
  return kind === 'note' ? {} : { kind };
}

/** How an element is named in summaries: notes by text and color, labels and lines by kind. */
function describe(n: { kind?: string; text: string; color?: string }, maxLen = 48): string {
  const kind = elementKind(n);
  if (kind === 'text') return `text label "${truncate(n.text, maxLen)}"`;
  if (kind === 'line') return `line "${truncate(n.text, maxLen)}"`;
  return n.color ? `"${truncate(n.text, maxLen)}" [${n.color}]` : `"${truncate(n.text, maxLen)}"`;
}

function truncate(text: string, maxLen = 48): string {
  const clean = text.replace(/\s+/g, ' ').trim();
  if (!clean) return '(empty)';
  return clean.length > maxLen ? `${clean.slice(0, maxLen - 1)}…` : clean;
}

export function captureBaseline(board: BoardState): BoardBaseline {
  return {
    title: board.title,
    notes: board.notes.map((n) => ({ ...n })),
    revision: board.revision,
    capturedAt: Date.now(),
  };
}

export function computeBoardDiff(baseline: BoardBaseline, current: BoardState): BoardDiff {
  const baseById = new Map<string, StickyNote>();
  for (const n of baseline.notes) {
    baseById.set(n.id, n);
  }

  const currById = new Map<string, StickyNote>();
  for (const n of current.notes) {
    currById.set(n.id, n);
  }

  const added: StickyNote[] = [];
  const updated: NoteDiffEntry[] = [];
  const deleted: DeletedNoteEntry[] = [];

  for (const note of current.notes) {
    const prev = baseById.get(note.id);
    if (!prev) {
      added.push({ ...note });
      continue;
    }

    const changes: NoteChangeDetail = {};
    let modified = false;

    if (prev.text !== note.text) {
      changes.text = { from: prev.text, to: note.text };
      modified = true;
    }

    if (prev.color !== note.color) {
      changes.color = { from: prev.color, to: note.color };
      modified = true;
    }

    const dx = roundCoord(note.x - prev.x);
    const dy = roundCoord(note.y - prev.y);
    if (Math.abs(dx) >= MOVE_EPSILON || Math.abs(dy) >= MOVE_EPSILON) {
      changes.moved = {
        from: { x: roundCoord(prev.x), y: roundCoord(prev.y) },
        to: { x: roundCoord(note.x), y: roundCoord(note.y) },
        dx,
        dy,
      };
      modified = true;
    }

    const dw = roundCoord(note.width - prev.width);
    const dh = roundCoord(note.height - prev.height);
    if (Math.abs(dw) >= SIZE_EPSILON || Math.abs(dh) >= SIZE_EPSILON) {
      changes.resized = {
        from: { width: roundCoord(prev.width), height: roundCoord(prev.height) },
        to: { width: roundCoord(note.width), height: roundCoord(note.height) },
      };
      modified = true;
    }

    if (modified) {
      updated.push({
        id: note.id,
        ...kindField(note),
        text: note.text,
        color: note.color,
        x: roundCoord(note.x),
        y: roundCoord(note.y),
        changes,
      });
    }
  }

  for (const prev of baseline.notes) {
    if (!currById.has(prev.id)) {
      deleted.push({
        id: prev.id,
        ...kindField(prev),
        text: prev.text,
        color: prev.color,
        x: roundCoord(prev.x),
        y: roundCoord(prev.y),
      });
    }
  }

  const titleChanged =
    baseline.title !== current.title
      ? { from: baseline.title, to: current.title }
      : undefined;

  const hasChanges =
    Boolean(titleChanged) || added.length > 0 || updated.length > 0 || deleted.length > 0;

  const summary = formatDiffSummary({
    titleChanged,
    added,
    updated,
    deleted,
    hasChanges,
  });

  return {
    hasChanges,
    fromRevision: baseline.revision,
    toRevision: current.revision,
    ...(titleChanged ? { titleChanged } : {}),
    added,
    updated,
    deleted,
    summary,
  };
}

function formatDiffSummary(params: {
  titleChanged?: { from: string; to: string };
  added: StickyNote[];
  updated: NoteDiffEntry[];
  deleted: DeletedNoteEntry[];
  hasChanges: boolean;
}): string {
  if (!params.hasChanges) {
    return 'No changes since last sync.';
  }

  const parts: string[] = [];

  if (params.titleChanged) {
    parts.push(`Renamed board from "${params.titleChanged.from}" to "${params.titleChanged.to}".`);
  }

  if (params.added.length > 0) {
    const labels = params.added.map((n) => describe(n)).join(', ');
    parts.push(`Added ${params.added.length} note${params.added.length === 1 ? '' : 's'}: ${labels}.`);
  }

  if (params.updated.length > 0) {
    const details = params.updated.map((entry) => {
      const ops: string[] = [];
      if (entry.changes.text) {
        ops.push(`edited text ("${truncate(entry.changes.text.from, 28)}" -> "${truncate(entry.changes.text.to, 28)}")`);
      }
      if (entry.changes.moved) {
        const { dx, dy } = entry.changes.moved;
        ops.push(`moved (${dx >= 0 ? '+' : ''}${dx}, ${dy >= 0 ? '+' : ''}${dy})`);
      }
      if (entry.changes.color) {
        ops.push(`recolored ${entry.changes.color.from} -> ${entry.changes.color.to}`);
      }
      if (entry.changes.resized) {
        const { to } = entry.changes.resized;
        ops.push(`resized to ${to.width}x${to.height}`);
      }
      return `${describe({ kind: entry.kind, text: entry.text }, 32)} (${ops.join(', ')})`;
    });
    parts.push(`Updated ${params.updated.length} note${params.updated.length === 1 ? '' : 's'}: ${details.join('; ')}.`);
  }

  if (params.deleted.length > 0) {
    const labels = params.deleted.map((n) => describe({ kind: n.kind, text: n.text })).join(', ');
    parts.push(`Deleted ${params.deleted.length} note${params.deleted.length === 1 ? '' : 's'}: ${labels}.`);
  }

  return parts.join(' ');
}
