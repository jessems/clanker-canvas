import { findOpenPosition, layoutConstellation } from './layout.js';
import {
  clampNoteDimensions, generateNoteId, normalizeColor,
  type StickyNote, type LayoutMode, type LayoutNoteInput,
} from './types.js';

export type NotePatch = Partial<Pick<StickyNote, 'text' | 'x' | 'y' | 'width' | 'height' | 'color' | 'zIndex'>>;

export interface NoteMutation {
  title?: string;
  add?: Array<Omit<LayoutNoteInput, 'group'> & { nearNoteId?: string }>;
  update?: Array<{ id: string } & Omit<NotePatch, 'zIndex'>>;
  deleteIds?: string[];
}

export interface Arrangement {
  layout: LayoutMode;
  groups?: Record<string, string[]>;
}

export function mutateBoardNotes(notes: StickyNote[], params: NoteMutation) {
  const notesMap = new Map<string, StickyNote>(notes.map((n) => [n.id, { ...n }]));
  let maxZ = notes.reduce((m, n) => Math.max(m, n.zIndex), 0);
  const now = Date.now();

  const deletedIds: string[] = [];
  if (params.deleteIds?.length) {
    for (const id of params.deleteIds) {
      if (notesMap.delete(id)) {
        deletedIds.push(id);
      }
    }
  }

  const updatedIds: string[] = [];
  if (params.update?.length) {
    for (const upd of params.update) {
      const existing = notesMap.get(upd.id);
      if (!existing) continue;
      const dims = clampNoteDimensions(
        upd.width ?? existing.width,
        upd.height ?? existing.height
      );
      notesMap.set(upd.id, {
        ...existing,
        text: typeof upd.text === 'string' ? upd.text : existing.text,
        color: upd.color ? normalizeColor(upd.color) : existing.color,
        x: typeof upd.x === 'number' && Number.isFinite(upd.x) ? Math.round(upd.x) : existing.x,
        y: typeof upd.y === 'number' && Number.isFinite(upd.y) ? Math.round(upd.y) : existing.y,
        width: dims.width,
        height: dims.height,
        updatedAt: now,
      });
      updatedIds.push(upd.id);
    }
  }

  const addedIds: string[] = [];
  if (params.add?.length) {
    for (const item of params.add) {
      const currentList = Array.from(notesMap.values());
      const dims = clampNoteDimensions(item.width, item.height);
      let x: number;
      let y: number;

      if (
        typeof item.x === 'number' &&
        Number.isFinite(item.x) &&
        typeof item.y === 'number' &&
        Number.isFinite(item.y)
      ) {
        x = Math.round(item.x);
        y = Math.round(item.y);
      } else {
        const anchorNote = item.nearNoteId ? notesMap.get(item.nearNoteId) : undefined;
        const anchor = anchorNote
          ? { x: anchorNote.x + anchorNote.width + 28, y: anchorNote.y }
          : undefined;
        const pos = findOpenPosition(currentList, dims.width, dims.height, anchor);
        x = pos.x;
        y = pos.y;
      }

      const id = item.id?.trim() || generateNoteId();
      const note: StickyNote = {
        id,
        text: item.text,
        x,
        y,
        width: dims.width,
        height: dims.height,
        color: normalizeColor(item.color),
        zIndex: ++maxZ,
        createdAt: now,
        updatedAt: now,
      };
      if (notesMap.has(id)) throw new Error(`Duplicate note ID: ${id}`);
      notesMap.set(id, note);
      addedIds.push(id);
    }
  }

  const nextNotes = Array.from(notesMap.values()).sort((a, b) => a.zIndex - b.zIndex);
  return { notes: nextNotes, addedIds, updatedIds, deletedIds };
}

export function arrangeBoardNotes(notes: StickyNote[], params: Arrangement): StickyNote[] {
  const groupByNoteId = new Map<string, string>();
  if (params.groups) {
    for (const [groupName, ids] of Object.entries(params.groups)) {
      for (const id of ids) {
        groupByNoteId.set(id, groupName);
      }
    }
  }

  const inputs: LayoutNoteInput[] = notes.map((n) => ({
    id: n.id,
    text: n.text,
    color: n.color,
    width: n.width,
    height: n.height,
    x: n.x,
    y: n.y,
    group: groupByNoteId.get(n.id),
  }));

  const laidOut = layoutConstellation(inputs, params.layout);
  const prevCreated = new Map(notes.map((n) => [n.id, n.createdAt]));
  const merged = laidOut.map((n) => ({
    ...n,
    createdAt: prevCreated.get(n.id) ?? n.createdAt,
  }));
  return merged;
}
