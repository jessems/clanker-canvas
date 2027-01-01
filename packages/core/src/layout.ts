import { withoutLinks } from './links.js';
import {
  clampElementDimensions,
  clampNoteDimensions,
  elementKind,
  isCard,
  ELEMENT_SIZE,
  type ElementKind,
  DEFAULT_NOTE_HEIGHT,
  DEFAULT_NOTE_WIDTH,
  generateNoteId,
  normalizeColor,
  type ConnectorInput,
  type LayoutMode,
  type LayoutNoteInput,
  type NoteColor,
  type StickyNote,
} from './types.js';
import { fitBox, followContents, isBox } from './boxes.js';

const NOTE_GAP = 28;
const CLUSTER_GAP = 180;
const COLUMN_GAP = 140;

const GROUP_PALETTE: NoteColor[] = [
  'yellow',
  'sky',
  'mint',
  'coral',
  'lavender',
  'peach',
  'sand',
];

function estimateHeight(text: string, width: number, explicitHeight?: number): number {
  if (typeof explicitHeight === 'number' && Number.isFinite(explicitHeight)) {
    return clampNoteDimensions(width, explicitHeight).height;
  }
  const charsPerLine = Math.max(16, Math.floor((width - 32) / 8.5));
  const lines = text.split('\n').reduce((sum, line) => {
    return sum + Math.max(1, Math.ceil(line.length / charsPerLine));
  }, 0);
  const needed = 52 + lines * 22;
  return clampNoteDimensions(width, Math.max(DEFAULT_NOTE_HEIGHT, Math.min(340, needed))).height;
}

/** A diamond only has room for text around its middle, so it needs more height than a note. */
export const DECISION_TEXT = { width: 0.62, height: 0.42 } as const;

/** Height for an element of the given kind, estimated from its text unless set explicitly. */
export function estimateElementHeight(
  kind: ElementKind,
  text: string,
  width: number,
  explicitHeight?: number
): number {
  text = withoutLinks(text);
  if (kind === 'note') return estimateHeight(text, width, explicitHeight);
  if (kind === 'decision') {
    if (Number.isFinite(explicitHeight)) return clampElementDimensions(kind, width, explicitHeight).height;
    const perLine = Math.max(8, Math.floor((width * DECISION_TEXT.width) / 8.5));
    const rows = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / perLine)), 0);
    return clampElementDimensions(kind, width, Math.max(DEFAULT_NOTE_HEIGHT, Math.ceil((rows * 22) / DECISION_TEXT.height))).height;
  }
  if (kind === 'line') return ELEMENT_SIZE.line.defaultHeight;
  if (kind === 'box') return clampElementDimensions('box', width, explicitHeight).height;
  if (typeof explicitHeight === 'number' && Number.isFinite(explicitHeight)) {
    return clampElementDimensions('text', width, explicitHeight).height;
  }
  // Text labels render at ~20px with ~28px line height.
  const charsPerLine = Math.max(8, Math.floor((width - 16) / 11));
  const lines = text.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / charsPerLine)), 0);
  return clampElementDimensions('text', width, 16 + lines * 28).height;
}

/** Where a release line goes by default: just below all content, spanning its width. */
export function placeLine(
  existing: StickyNote[],
  width?: number
): { x: number; y: number; width: number } {
  const content = existing.filter((n) => elementKind(n) !== 'line');
  const all = content.length ? content : existing;
  if (all.length === 0) {
    return { x: 80, y: 80, width: clampElementDimensions('line', width).width };
  }
  const minX = Math.min(...all.map((n) => n.x));
  const maxX = Math.max(...all.map((n) => n.x + n.width));
  const maxY = Math.max(...existing.map((n) => n.y + n.height));
  return {
    x: Math.round(minX - 40),
    y: Math.round(maxY + NOTE_GAP),
    width: clampElementDimensions('line', width ?? maxX - minX + 80).width,
  };
}

function measure(input: LayoutNoteInput): { width: number; height: number } {
  const kind = elementKind(input);
  const { width } = clampElementDimensions(kind, input.width, input.height);
  return { width, height: estimateElementHeight(kind, input.text, width, input.height) };
}

function makeNote(
  input: LayoutNoteInput,
  x: number,
  y: number,
  zIndex: number,
  now: number,
  fallbackColor: NoteColor = 'yellow'
): StickyNote {
  const kind = elementKind(input);
  const { width } = clampElementDimensions(kind, input.width, input.height);
  const height = estimateElementHeight(kind, input.text, width, input.height);
  return {
    id: input.id?.trim() || generateNoteId(),
    ...(kind === 'note' ? {} : { kind }),
    text: input.text,
    x: Math.round(x),
    y: Math.round(y),
    width,
    height,
    color: input.color ? normalizeColor(input.color) : fallbackColor,
    zIndex,
    createdAt: now,
    updatedAt: now,
  };
}

function boxesOverlap(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number },
  padding = 24
): boolean {
  return !(
    a.x + a.width + padding <= b.x ||
    b.x + b.width + padding <= a.x ||
    a.y + a.height + padding <= b.y ||
    b.y + b.height + padding <= a.y
  );
}

const SETTLE_GAP = 16;

function intersects(
  a: { x: number; y: number; width: number; height: number },
  b: { x: number; y: number; width: number; height: number }
): boolean {
  return a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
}

/** Pairs of elements that overlap, so text on one hides part of the other. Boxes sit behind everything. */
export function overlappingPairs(all: readonly StickyNote[]): Array<[StickyNote, StickyNote]> {
  const elements = all.filter((e) => !isBox(e));
  return elements.flatMap((a, i) =>
    elements.slice(i + 1).filter((b) => intersects(a, b)).map((b): [StickyNote, StickyNote] => [a, b]));
}

/**
 * Moves the `movable` elements down, never sideways, until none overlaps another element.
 *
 * Agents place elements by coordinates without seeing rendered sizes (a note is at
 * least 160 px tall unless they set a height), so a stack of notes, or a release line
 * under a row of notes, can land on the notes above it. Elements that share a y form a
 * row and move together, and each move carries over to the rows below, so columns, rows,
 * spacing and the order of story map slices stay intact. Other elements stay put.
 * Boxes are meant to have elements on top of them, so they neither move nor get in the way.
 */
export function settleOverlaps(elements: StickyNote[], movable: ReadonlySet<string>): StickyNote[] {
  const placed = elements.filter((e) => !movable.has(e.id) && !isBox(e));
  const rows = new Map<number, StickyNote[]>();
  for (const e of elements) {
    if (movable.has(e.id) && !isBox(e)) rows.set(e.y, [...(rows.get(e.y) ?? []), e]);
  }
  const settled = new Map<string, StickyNote>();
  let offset = 0;
  for (const y of [...rows.keys()].sort((a, b) => a - b)) {
    const row = rows.get(y)!.map((e) => ({ ...e, y: e.y + offset }));
    let shift = 0;
    for (let moved = true; moved; ) {
      moved = false;
      for (const e of row) {
        for (const other of placed) {
          if (intersects({ ...e, y: e.y + shift }, other)) {
            shift = other.y + other.height + SETTLE_GAP - e.y;
            moved = true;
          }
        }
      }
    }
    for (const e of row) {
      e.y += shift;
      placed.push(e);
      settled.set(e.id, e);
    }
    offset += shift;
  }
  return elements.map((e) => settled.get(e.id) ?? e);
}

/**
 * Finds a clean non-overlapping coordinate near an anchor point (or board bounds).
 */
export function findOpenPosition(
  existing: StickyNote[],
  width = DEFAULT_NOTE_WIDTH,
  height = DEFAULT_NOTE_HEIGHT,
  anchor?: { x: number; y: number }
): { x: number; y: number } {
  const startX = anchor ? Math.round(anchor.x) : 80;
  const startY = anchor ? Math.round(anchor.y) : 80;

  if (existing.length === 0) {
    return { x: startX, y: startY };
  }

  // If no explicit anchor, place cleanly to the right or below existing constellation
  let baseX = startX;
  let baseY = startY;
  if (!anchor) {
    let minX = Infinity;
    let minY = Infinity;
    let maxX = -Infinity;
    for (const n of existing) {
      minX = Math.min(minX, n.x);
      minY = Math.min(minY, n.y);
      maxX = Math.max(maxX, n.x + n.width);
    }
    baseX = Math.round(maxX + NOTE_GAP);
    baseY = Math.round(minY);
    if (baseX - minX > 1400) {
      baseX = Math.round(minX);
      const maxY = Math.max(...existing.map((n) => n.y + n.height));
      baseY = Math.round(maxY + NOTE_GAP);
    }
  }

  const stepX = width + NOTE_GAP;
  const stepY = height + NOTE_GAP;

  for (let ring = 0; ring <= 12; ring++) {
    for (let dy = 0; dy <= ring; dy++) {
      for (let dx = 0; dx <= ring; dx++) {
        if (dx !== ring && dy !== ring) continue;
        const candidates = [
          { x: baseX + dx * stepX, y: baseY + dy * stepY },
          ...(dx > 0 ? [{ x: baseX - dx * stepX, y: baseY + dy * stepY }] : []),
          ...(dy > 0 ? [{ x: baseX + dx * stepX, y: baseY - dy * stepY }] : []),
        ];
        for (const c of candidates) {
          const box = { x: c.x, y: c.y, width, height };
          if (!existing.some((n) => boxesOverlap(box, n))) {
            return c;
          }
        }
      }
    }
  }

  const maxY = Math.max(...existing.map((n) => n.y + n.height));
  return { x: baseX, y: Math.round(maxY + NOTE_GAP) };
}

function groupNotes(inputs: LayoutNoteInput[]): Array<{ key: string; items: LayoutNoteInput[]; defaultColor: NoteColor }> {
  const map = new Map<string, LayoutNoteInput[]>();
  const hasExplicitGroup = inputs.some((i) => Boolean(i.group?.trim()));

  for (const item of inputs) {
    const key = hasExplicitGroup
      ? (item.group?.trim() || 'General')
      : (item.color || 'yellow');
    const list = map.get(key);
    if (list) list.push(item);
    else map.set(key, [item]);
  }

  return Array.from(map.entries()).map(([key, items], idx) => ({
    key,
    items,
    defaultColor: GROUP_PALETTE[idx % GROUP_PALETTE.length],
  }));
}

/** Room between steps of a flow: enough for the arrows and labels that join them. */
function flowGap(connectors: readonly ConnectorInput[]): number {
  if (!connectors.length) return NOTE_GAP + 16;
  return connectors.some((c) => c.label?.trim()) ? 108 : 72;
}

/** Where a new box goes: around the elements it names, at its coordinates, or in free space. */
export function placeBox(input: LayoutNoteInput, elements: StickyNote[], anchor?: { x: number; y: number }): StickyNote {
  const named = [...new Set(input.around)].map((id) => {
    const element = elements.find((e) => e.id === id);
    if (!element) throw new Error(`Cannot draw box "${input.text}" around "${id}": no element with that ID.`);
    return element;
  });
  const now = Date.now();
  const make = (at: { x: number; y: number; width?: number; height?: number }) =>
    makeNote({ ...input, width: at.width ?? input.width, height: at.height ?? input.height }, at.x, at.y, 1, now, 'sand');
  if (named.length) return make(fitBox(named));
  if (Number.isFinite(input.x) && Number.isFinite(input.y)) return make({ x: input.x!, y: input.y! });
  const { width, height } = clampElementDimensions('box', input.width, input.height);
  return make(findOpenPosition(elements, width, height, anchor));
}

/**
 * Generates non-overlapping coordinates for any constellation layout mode. Boxes go in last,
 * behind the other elements.
 */
export function layoutConstellation(
  inputs: LayoutNoteInput[],
  mode: LayoutMode = 'clusters',
  origin = { x: 80, y: 80 },
  connectors: readonly ConnectorInput[] = []
): StickyNote[] {
  if (!inputs.some(isBox)) return layoutElements(inputs, mode, origin, connectors);
  const named = inputs.map((input) => ({ ...input, id: input.id?.trim() || generateNoteId() }));
  const elements = layoutElements(named.filter((i) => !isBox(i)), mode, origin, connectors);
  const asked = new Map(named.map((i) => [i.id, i]));
  const before = elements.map((e) => {
    const { x, y } = asked.get(e.id)!;
    return Number.isFinite(x) && Number.isFinite(y) ? { ...e, x: x!, y: y! } : e;
  });
  const placed = [...elements];
  for (const input of named.filter(isBox)) {
    const box = placeBox(input, placed, origin);
    const fits = mode === 'freeform' && !input.around?.length;
    placed.push({ ...(fits ? followContents(box, before, elements) : box), zIndex: placed.length + 1 });
  }
  return placed;
}

function layoutElements(
  inputs: LayoutNoteInput[],
  mode: LayoutMode,
  origin: { x: number; y: number },
  connectors: readonly ConnectorInput[]
): StickyNote[] {
  if (inputs.length === 0) return [];
  const now = Date.now();

  if (mode === 'freeform') {
    const placed: StickyNote[] = [];
    inputs.forEach((input, idx) => {
      const kind = elementKind(input);
      const { width } = clampElementDimensions(kind, input.width, input.height);
      const height = estimateElementHeight(kind, input.text, width, input.height);
      const hasCoords = typeof input.x === 'number' && typeof input.y === 'number';
      if (kind === 'line' && !hasCoords) {
        const line = placeLine(placed, input.width);
        placed.push(makeNote({ ...input, width: line.width }, line.x, input.y ?? line.y, idx + 1, now));
        return;
      }
      const pos = hasCoords
        ? { x: input.x!, y: input.y! }
        : findOpenPosition(placed, width, height, { x: origin.x, y: origin.y });
      placed.push(makeNote(input, pos.x, pos.y, idx + 1, now));
    });
    return settleOverlaps(placed, new Set(placed.map((e) => e.id)));
  }

  // Structured layouts arrange sticky notes only. Labels and lines keep explicit
  // coordinates, or are placed after the notes (lines below them, spanning their width).
  const others = inputs.filter((i) => !isCard(i));
  if (others.length > 0) {
    const notes = layoutNotes(inputs.filter(isCard), mode, origin, now, flowGap(connectors));
    const placed = [...notes];
    for (const input of others) {
      const kind = elementKind(input);
      const { width } = clampElementDimensions(kind, input.width, input.height);
      const height = estimateElementHeight(kind, input.text, width, input.height);
      const hasCoords = typeof input.x === 'number' && typeof input.y === 'number';
      if (kind === 'line' && !hasCoords) {
        const line = placeLine(placed, input.width);
        placed.push(makeNote({ ...input, width: line.width }, line.x, input.y ?? line.y, placed.length + 1, now));
      } else {
        const pos = hasCoords ? { x: input.x!, y: input.y! } : findOpenPosition(placed, width, height, origin);
        placed.push(makeNote(input, pos.x, pos.y, placed.length + 1, now));
      }
    }
    return settleOverlaps(placed, new Set(placed.slice(notes.length).map((e) => e.id)));
  }
  return layoutNotes(inputs, mode, origin, now, flowGap(connectors));
}

function layoutNotes(
  inputs: LayoutNoteInput[],
  mode: LayoutMode,
  origin: { x: number; y: number },
  now: number,
  stepGap: number
): StickyNote[] {
  if (inputs.length === 0) return [];

  if (mode === 'grid') {
    const cols = Math.min(4, Math.max(1, Math.ceil(Math.sqrt(inputs.length))));
    const placed: StickyNote[] = [];
    const colWidths = Array(cols).fill(DEFAULT_NOTE_WIDTH);
    const rowHeights: number[] = [];

    const dims = inputs.map((item) => {
      return measure(item);
    });

    dims.forEach((d, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      colWidths[col] = Math.max(colWidths[col], d.width);
      rowHeights[row] = Math.max(rowHeights[row] ?? 0, d.height);
    });

    inputs.forEach((item, idx) => {
      const col = idx % cols;
      const row = Math.floor(idx / cols);
      let x = origin.x;
      for (let c = 0; c < col; c++) x += colWidths[c] + NOTE_GAP;
      let y = origin.y;
      for (let r = 0; r < row; r++) y += rowHeights[r] + NOTE_GAP;
      placed.push(makeNote(item, x, y, idx + 1, now));
    });
    return placed;
  }

  if (mode === 'columns') {
    const groups = groupNotes(inputs);
    const placed: StickyNote[] = [];
    let cursorX = origin.x;
    let z = 1;

    for (const group of groups) {
      let cursorY = origin.y;
      let maxColWidth = DEFAULT_NOTE_WIDTH;
      for (const item of group.items) {
        const note = makeNote(item, cursorX, cursorY, z++, now, group.defaultColor);
        placed.push(note);
        cursorY += note.height + NOTE_GAP;
        maxColWidth = Math.max(maxColWidth, note.width);
      }
      cursorX += maxColWidth + COLUMN_GAP;
    }
    return placed;
  }

  if (mode === 'flow') {
    const groups = groupNotes(inputs);
    const placed: StickyNote[] = [];
    let cursorY = origin.y;
    let z = 1;

    for (const group of groups) {
      let cursorX = origin.x;
      let maxRowHeight = DEFAULT_NOTE_HEIGHT;
      for (const item of group.items) {
        const note = makeNote(item, cursorX, cursorY, z++, now, group.defaultColor);
        placed.push(note);
        cursorX += note.width + stepGap;
        maxRowHeight = Math.max(maxRowHeight, note.height);
      }
      cursorY += maxRowHeight + CLUSTER_GAP * 0.75;
    }
    return placed;
  }

  if (mode === 'radial') {
    const placed: StickyNote[] = [];
    const centerX = origin.x + 420;
    const centerY = origin.y + 300;
    const first = inputs[0];
    const centerNote = makeNote(
      first,
      centerX - DEFAULT_NOTE_WIDTH / 2,
      centerY - DEFAULT_NOTE_HEIGHT / 2,
      1,
      now,
      'yellow'
    );
    placed.push(centerNote);

    const rest = inputs.slice(1);
    let idx = 0;
    let ring = 1;
    while (idx < rest.length) {
      const capacity = ring === 1 ? Math.min(6, rest.length - idx) : Math.min(ring * 6, rest.length - idx);
      const radiusX = ring * 310;
      const radiusY = ring * 235;
      for (let k = 0; k < capacity; k++) {
        const item = rest[idx++];
        const angle = (2 * Math.PI * k) / capacity - Math.PI / 2;
        const { width, height } = measure(item);
        const x = centerX + Math.cos(angle) * radiusX - width / 2;
        const y = centerY + Math.sin(angle) * radiusY - height / 2;
        placed.push(
          makeNote(item, x, y, placed.length + 1, now, GROUP_PALETTE[(idx) % GROUP_PALETTE.length])
        );
      }
      ring++;
    }
    return placed;
  }

  // Default: 'clusters' — compact tidy sub-grids per group separated generously
  const groups = groupNotes(inputs);
  const clusterCols = Math.min(3, Math.max(1, Math.ceil(Math.sqrt(groups.length))));

  // Measure each cluster first so rows/cols align cleanly without overlap
  const measured = groups.map((group) => {
    const subCols = group.items.length <= 2 ? group.items.length : Math.min(3, Math.ceil(Math.sqrt(group.items.length)));
    const localNotes: StickyNote[] = [];
    const colWidths = Array(subCols).fill(DEFAULT_NOTE_WIDTH);
    const rowHeights: number[] = [];

    const dims = group.items.map((item) => {
      return measure(item);
    });

    dims.forEach((d, i) => {
      const c = i % subCols;
      const r = Math.floor(i / subCols);
      colWidths[c] = Math.max(colWidths[c], d.width);
      rowHeights[r] = Math.max(rowHeights[r] ?? 0, d.height);
    });

    group.items.forEach((item, i) => {
      const c = i % subCols;
      const r = Math.floor(i / subCols);
      let x = 0;
      for (let cc = 0; cc < c; cc++) x += colWidths[cc] + NOTE_GAP;
      let y = 0;
      for (let rr = 0; rr < r; rr++) y += rowHeights[rr] + NOTE_GAP;
      localNotes.push(makeNote(item, x, y, i + 1, now, group.defaultColor));
    });

    const totalW = colWidths.reduce((s, w) => s + w, 0) + NOTE_GAP * Math.max(0, subCols - 1);
    const totalH = rowHeights.reduce((s, h) => s + h, 0) + NOTE_GAP * Math.max(0, rowHeights.length - 1);
    return { localNotes, totalW, totalH };
  });

  const gridColWidths = Array(clusterCols).fill(0);
  const gridRowHeights: number[] = [];
  measured.forEach((m, idx) => {
    const c = idx % clusterCols;
    const r = Math.floor(idx / clusterCols);
    gridColWidths[c] = Math.max(gridColWidths[c], m.totalW);
    gridRowHeights[r] = Math.max(gridRowHeights[r] ?? 0, m.totalH);
  });

  const placed: StickyNote[] = [];
  let z = 1;
  measured.forEach((m, idx) => {
    const c = idx % clusterCols;
    const r = Math.floor(idx / clusterCols);
    let offsetX = origin.x;
    for (let cc = 0; cc < c; cc++) offsetX += gridColWidths[cc] + CLUSTER_GAP;
    let offsetY = origin.y;
    for (let rr = 0; rr < r; rr++) offsetY += gridRowHeights[rr] + CLUSTER_GAP;

    for (const note of m.localNotes) {
      placed.push({
        ...note,
        x: Math.round(note.x + offsetX),
        y: Math.round(note.y + offsetY),
        zIndex: z++,
      });
    }
  });

  return placed;
}
