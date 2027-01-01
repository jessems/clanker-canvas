import { estimateElementHeight, findOpenPosition, layoutConstellation, placeBox, placeLine, settleOverlaps } from './layout.js';
import { boxContents, boxesBackToFront, followContents, isBox, isInside } from './boxes.js';
import { assertConnectable, makeConnector, normalizeConnectors, patchConnector, CONNECTOR_LIMITS } from './connectors.js';
import {
  clampElementDimensions, elementKind, generateNoteId, isCard, normalizeColor, withCardKind,
  type CardKind, type Connector, type ConnectorInput, type ConnectorPatch, type StickyNote, type LayoutMode, type LayoutNoteInput,
} from './types.js';

export type NotePatch = Partial<Pick<StickyNote, 'text' | 'x' | 'y' | 'width' | 'height' | 'color' | 'zIndex'>> & { kind?: CardKind };

export interface NoteMutation {
  title?: string;
  add?: Array<Omit<LayoutNoteInput, 'group'> & { nearNoteId?: string }>;
  update?: Array<{ id: string } & Omit<NotePatch, 'zIndex'>>;
  deleteIds?: string[];
  /** Arrows to add between elements, including ones added in the same call. */
  addConnectors?: ConnectorInput[];
  updateConnectors?: Array<{ id: string } & Omit<ConnectorPatch, 'bend'>>;
  deleteConnectorIds?: string[];
}

export interface EditProblem {
  action: 'add' | 'update' | 'delete' | 'updateConnector' | 'deleteConnector' | 'arrange';
  id: string;
  reason: string;
}

const NO_ELEMENT = 'No element has this ID. It may have been deleted.';
const NO_CONNECTOR = 'No arrow has this ID. It may have been deleted with an element it joined.';

/** Patch that turns a sticky note into the other shape, tall enough for its text. */
export function changeShape(note: StickyNote, kind: CardKind | undefined): NotePatch {
  if (!kind || !isCard(note) || elementKind(note) === kind) return {};
  return { kind, height: Math.max(note.height, estimateElementHeight(kind, note.text, note.width)) };
}

export interface Arrangement {
  layout: LayoutMode;
  groups?: Record<string, string[]>;
}

/** Deleting an element also deletes the arrows attached to it. */
function mutateConnectors(connectors: readonly Connector[], notes: StickyNote[], params: NoteMutation, problems: EditProblem[]): Connector[] {
  const existing = new Set(connectors.map((c) => c.id));
  for (const id of params.deleteConnectorIds ?? []) {
    if (!existing.has(id)) problems.push({ action: 'deleteConnector', id, reason: NO_CONNECTOR });
  }
  const removed = new Set(params.deleteConnectorIds);
  const next = new Map(normalizeConnectors(connectors, notes).filter((c) => !removed.has(c.id)).map((c) => [c.id, c]));
  for (const { id, ...patch } of params.updateConnectors ?? []) {
    const current = next.get(id);
    if (!current) {
      problems.push({ action: 'updateConnector', id, reason: NO_CONNECTOR });
      continue;
    }
    const updated = patchConnector(current, patch);
    assertConnectable(updated, notes);
    next.set(id, updated);
  }
  for (const input of params.addConnectors ?? []) {
    assertConnectable(input, notes);
    const connector = makeConnector(input);
    if (next.has(connector.id)) throw new Error(`Duplicate connector ID: ${connector.id}`);
    next.set(connector.id, connector);
  }
  if (next.size > CONNECTOR_LIMITS.count) throw new Error(`A board can have at most ${CONNECTOR_LIMITS.count} connectors.`);
  return [...next.values()];
}

export function mutateBoardNotes(notes: StickyNote[], params: NoteMutation, connectors: readonly Connector[] = []) {
  const notesMap = new Map<string, StickyNote>(notes.map((n) => [n.id, { ...n }]));
  let maxZ = notes.reduce((m, n) => Math.max(m, n.zIndex), 0);
  const now = Date.now();

  const problems: EditProblem[] = [];
  const deletedIds: string[] = [];
  if (params.deleteIds?.length) {
    for (const id of params.deleteIds) {
      if (notesMap.delete(id)) {
        deletedIds.push(id);
      } else {
        problems.push({ action: 'delete', id, reason: NO_ELEMENT });
      }
    }
  }

  // Moving a box takes its contents along, except what this call places itself. A new size
  // means the box is being refitted, so then its contents stay.
  const original = [...notesMap.values()];
  const placedHere = new Set(params.update?.filter((u) => u.x !== undefined || u.y !== undefined).map((u) => u.id));
  const carried = new Map<string, { dx: number; dy: number }>();
  for (const box of boxesBackToFront(original)) {
    const upd = placedHere.has(box.id) ? params.update!.filter((u) => u.id === box.id).at(-1) : undefined;
    if (!upd || (upd.width ?? box.width) !== box.width || (upd.height ?? box.height) !== box.height) continue;
    const by = { dx: Math.round(upd.x ?? box.x) - box.x, dy: Math.round(upd.y ?? box.y) - box.y };
    for (const e of boxContents(original, new Set([box.id]))) {
      if (!placedHere.has(e.id)) carried.set(e.id, by);
    }
  }
  for (const [id, { dx, dy }] of carried) {
    const e = notesMap.get(id)!;
    notesMap.set(id, { ...e, x: e.x + dx, y: e.y + dy, updatedAt: now });
  }

  const updatedIds: string[] = [];
  if (params.update?.length) {
    for (const upd of params.update) {
      const previous = notesMap.get(upd.id);
      if (!previous) {
        problems.push({ action: 'update', id: upd.id, reason: NO_ELEMENT });
        continue;
      }
      if (upd.kind && !isCard(previous)) {
        problems.push({ action: 'update', id: upd.id, reason: `A ${elementKind(previous)} can't become a ${upd.kind}. Delete it and add a new element.` });
      }
      const existing = { ...previous, ...changeShape(previous, upd.kind) };
      if (elementKind(existing) === 'note') delete existing.kind;
      const dims = clampElementDimensions(
        elementKind(existing),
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
  const newBoxes: Array<{ id: string; item: NonNullable<NoteMutation['add']>[number] }> = [];
  const takeId = (item: NonNullable<NoteMutation['add']>[number]) => {
    const id = item.id?.trim() || generateNoteId();
    if (notesMap.has(id) || newBoxes.some((b) => b.id === id)) throw new Error(`Duplicate note ID: ${id}`);
    addedIds.push(id);
    return id;
  };
  const checkNeighbour = (id: string, nearNoteId?: string) => {
    if (nearNoteId && !notesMap.has(nearNoteId)) {
      problems.push({ action: 'add', id, reason: `Added in open space, because nearNoteId "${nearNoteId}" does not exist.` });
    }
  };
  // A box around the neighbour is no obstacle: the new element can go inside it too.
  const beside = (nearId: string | undefined, elements: StickyNote[]) => {
    const near = nearId ? notesMap.get(nearId) : undefined;
    return near
      ? { anchor: { x: near.x + near.width + 28, y: near.y }, others: elements.filter((e) => e.id === near.id || !isBox(e) || !isInside(near, e)) }
      : { anchor: undefined, others: elements };
  };
  if (params.add?.length) {
    for (const item of params.add) {
      if (isBox(item)) {
        newBoxes.push({ id: takeId(item), item });
        continue;
      }
      const currentList = Array.from(notesMap.values());
      const kind = elementKind(item);
      const clamped = clampElementDimensions(kind, item.width, item.height);
      const dims = kind === 'text'
        ? { width: clamped.width, height: estimateElementHeight(kind, item.text, clamped.width, item.height) }
        : clamped;
      let x: number;
      let y: number;
      const hasCoords =
        typeof item.x === 'number' &&
        Number.isFinite(item.x) &&
        typeof item.y === 'number' &&
        Number.isFinite(item.y);

      if (kind === 'line' && !hasCoords) {
        // A release line without coordinates goes below everything, spanning the board's width.
        const line = placeLine(currentList, item.width);
        x = line.x;
        y = typeof item.y === 'number' && Number.isFinite(item.y) ? Math.round(item.y) : line.y;
        dims.width = line.width;
      } else if (hasCoords) {
        x = Math.round(item.x!);
        y = Math.round(item.y!);
      } else {
        const { anchor, others } = beside(item.nearNoteId, currentList);
        const pos = findOpenPosition(others, dims.width, dims.height, anchor);
        x = pos.x;
        y = pos.y;
      }

      const id = takeId(item);
      checkNeighbour(id, item.nearNoteId);
      const note: StickyNote = {
        id,
        ...(kind === 'note' ? {} : { kind }),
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
      notesMap.set(id, note);
    }
  }

  // New elements never cover existing ones: overlapping additions move down. Updates
  // (including moves people make) keep their positions.
  const before = Array.from(notesMap.values());
  const nextNotes = settleOverlaps(before, new Set(addedIds));
  for (const { id, item } of newBoxes) {
    if (!item.around?.length) checkNeighbour(id, item.nearNoteId);
    const { anchor, others } = item.around?.length ? { anchor: undefined, others: nextNotes } : beside(item.nearNoteId, nextNotes);
    const box = placeBox({ ...item, id }, others, anchor);
    nextNotes.push({ ...(item.around?.length ? box : followContents(box, before, nextNotes)), zIndex: ++maxZ });
  }
  nextNotes.sort((a, b) => a.zIndex - b.zIndex);
  return { notes: nextNotes, connectors: mutateConnectors(connectors, nextNotes, params, problems), addedIds, updatedIds, deletedIds, problems };
}

export function arrangeBoardNotes(
  notes: StickyNote[], params: Arrangement, connectors: readonly Connector[] = []
): StickyNote[] {
  const groupByNoteId = new Map<string, string>();
  if (params.groups) {
    for (const [groupName, ids] of Object.entries(params.groups)) {
      for (const id of ids) {
        groupByNoteId.set(id, groupName);
      }
    }
  }

  // Notes sharing a box stay together, and the box is fitted around them again. Smallest
  // boxes come first, so a box around other boxes is fitted after them.
  const around = new Map<string, string[]>();
  const boxes = notes.filter(isBox).sort((a, b) => a.width * a.height - b.width * b.height);
  if (params.layout !== 'freeform') {
    for (const box of boxes) {
      const contents = boxContents(notes, new Set([box.id])).filter((e) => isCard(e) || isBox(e));
      if (!contents.length) continue;
      around.set(box.id, contents.map((e) => e.id));
      if (params.groups) continue;
      for (const e of contents) if (!isBox(e) && !groupByNoteId.has(e.id)) groupByNoteId.set(e.id, box.id);
    }
  }

  const inputs: LayoutNoteInput[] = [...notes.filter((n) => !isBox(n)), ...boxes].map((n) => ({
    id: n.id,
    kind: elementKind(n),
    text: n.text,
    color: n.color,
    width: n.width,
    height: n.height,
    x: n.x,
    y: n.y,
    group: groupByNoteId.get(n.id),
    ...(around.has(n.id) ? { around: around.get(n.id) } : {}),
  }));

  const laidOut = layoutConstellation(inputs, params.layout, undefined, connectors);
  const prevCreated = new Map(notes.map((n) => [n.id, n.createdAt]));
  const merged = laidOut.map((n) => ({
    ...n,
    createdAt: prevCreated.get(n.id) ?? n.createdAt,
  }));
  return merged;
}
