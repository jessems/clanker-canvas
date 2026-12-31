import { clampElementDimensions, elementKind, type StickyNote } from './types.js';

type Area = { x: number; y: number; width: number; height: number };

/** Room between a box's edge and what it is fitted around. The title sits in the extra room on top. */
export const BOX_PADDING = 28;
export const BOX_TITLE_ROOM = 52;

export const isBox = (element: { kind?: string | null }): boolean => elementKind(element) === 'box';

/** Whether `inner` lies completely within `outer`. */
export function isInside(inner: Area, outer: Area): boolean {
  return inner.x >= outer.x && inner.y >= outer.y
    && inner.x + inner.width <= outer.x + outer.width
    && inner.y + inner.height <= outer.y + outer.height;
}

/** Elements completely inside any of these boxes, leaving out `ids` themselves. */
export function boxContents(elements: readonly StickyNote[], ids: ReadonlySet<string>): StickyNote[] {
  const boxes = elements.filter((e) => ids.has(e.id) && isBox(e));
  return boxes.length
    ? elements.filter((e) => !ids.has(e.id) && boxes.some((box) => isInside(e, box)))
    : [];
}

/** Whether one of the two is a box around the other. */
export function isNested(a: StickyNote, b: StickyNote): boolean {
  return (isBox(a) && isInside(b, a)) || (isBox(b) && isInside(a, b));
}

/** The rectangle of a box drawn around these elements. */
export function fitBox(elements: readonly Area[]): Area {
  const x = Math.min(...elements.map((e) => e.x)) - BOX_PADDING;
  const y = Math.min(...elements.map((e) => e.y)) - BOX_TITLE_ROOM;
  const right = Math.max(...elements.map((e) => e.x + e.width)) + BOX_PADDING;
  const bottom = Math.max(...elements.map((e) => e.y + e.height)) + BOX_PADDING;
  return { x, y, ...clampElementDimensions('box', right - x, bottom - y) };
}

/** Boxes largest first, so a box inside another one is drawn over it. */
export function boxesBackToFront(elements: readonly StickyNote[]): StickyNote[] {
  return elements.filter(isBox).sort((a, b) => b.width * b.height - a.width * a.height);
}

/**
 * Keep a new box around the elements meant to be in it when those were taller than the
 * agent expected, or moved down to stop overlapping.
 */
export function followContents(box: StickyNote, before: readonly StickyNote[], after: readonly StickyNote[]): StickyNote {
  const settled = new Map(after.map((e) => [e.id, e]));
  const members = before.flatMap((e) => {
    const cx = e.x + e.width / 2;
    const cy = e.y + e.height / 2;
    const inside = e.width <= box.width && cx >= box.x && cx <= box.x + box.width && cy >= box.y && cy <= box.y + box.height;
    const now = settled.get(e.id);
    return inside && now ? [{ was: e, now }] : [];
  });
  if (!members.length) return box;
  const y = box.y + Math.min(...members.map((m) => m.now.y - m.was.y));
  const spare = box.y + box.height - Math.max(...members.map((m) => m.was.y + m.was.height));
  const bottom = Math.max(...members.map((m) => m.now.y + m.now.height)) + (spare >= 0 ? spare : BOX_PADDING);
  return { ...box, y, height: clampElementDimensions('box', box.width, Math.max(box.height, bottom - y)).height };
}
