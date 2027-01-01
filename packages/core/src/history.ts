import type { BoardState, Connector, StickyNote } from './types.js';

export type HistoryEntry = Pick<BoardState, 'title' | 'notes' | 'connectors'>;

const IGNORED = new Set(['createdAt', 'updatedAt']);

const PIXELS = new Set(['x', 'y', 'width', 'height', 'bend']);

/** Hosts store whole pixels, so a smaller difference is rounding and not someone's edit. */
function same(key: string, a: unknown, b: unknown): boolean {
  return a === b || (PIXELS.has(key) && Math.abs(Number(a) - Number(b)) < 1);
}

function carryElements<T extends StickyNote | Connector>(entry: readonly T[], from: readonly T[], to: readonly T[]): T[] {
  const before = new Map(from.map((e) => [e.id, e]));
  const after = new Map(to.map((e) => [e.id, e]));
  const kept = new Set(entry.map((e) => e.id));
  const carried = entry.filter((e) => after.has(e.id) || !before.has(e.id)).map((e) => {
    const [was, now] = [before.get(e.id), after.get(e.id)];
    if (!was || !now || was === now) return e;
    const next: Record<string, unknown> = { ...e };
    for (const key of new Set([...Object.keys(was), ...Object.keys(now)])) {
      const [a, b] = [(was as unknown as Record<string, unknown>)[key], (now as unknown as Record<string, unknown>)[key]];
      if (IGNORED.has(key) || same(key, a, b)) continue;
      if (b === undefined) delete next[key];
      else next[key] = b;
    }
    return next as unknown as T;
  });
  return [...carried, ...to.filter((e) => !before.has(e.id) && !kept.has(e.id))];
}

/** Replays someone else's change on a saved undo step, so undoing your own work leaves theirs in place. */
export function carryOver(entry: HistoryEntry, from: HistoryEntry, to: HistoryEntry): HistoryEntry {
  return {
    title: from.title === to.title ? entry.title : to.title,
    notes: carryElements(entry.notes, from.notes, to.notes),
    connectors: carryElements(entry.connectors ?? [], from.connectors ?? [], to.connectors ?? []),
  };
}
