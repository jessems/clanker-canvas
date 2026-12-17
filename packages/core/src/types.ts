export const NOTE_COLORS = [
  'yellow',
  'coral',
  'sky',
  'mint',
  'peach',
  'lavender',
  'sand',
] as const;

export type NoteColor = (typeof NOTE_COLORS)[number];

export const DEFAULT_NOTE_WIDTH = 220;
export const DEFAULT_NOTE_HEIGHT = 160;
export const MIN_NOTE_WIDTH = 150;
export const MIN_NOTE_HEIGHT = 100;
export const MAX_NOTE_WIDTH = 640;
export const MAX_NOTE_HEIGHT = 640;

/**
 * Board element kinds. Every element shares the note shape (position, size, text, color).
 * - note: a sticky note.
 * - text: a free-standing text label without a card (e.g. a column heading).
 * - line: a horizontal divider with an optional label (e.g. a release line in a story map).
 */
export const ELEMENT_KINDS = ['note', 'text', 'line'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];

/** Height of a line element's box: room for its label above the rule. */
export const LINE_ELEMENT_HEIGHT = 36;

export const ELEMENT_SIZE: Record<ElementKind, {
  minWidth: number; maxWidth: number; minHeight: number; maxHeight: number;
  defaultWidth: number; defaultHeight: number;
}> = {
  note: {
    minWidth: MIN_NOTE_WIDTH, maxWidth: MAX_NOTE_WIDTH, minHeight: MIN_NOTE_HEIGHT, maxHeight: MAX_NOTE_HEIGHT,
    defaultWidth: DEFAULT_NOTE_WIDTH, defaultHeight: DEFAULT_NOTE_HEIGHT,
  },
  text: { minWidth: 80, maxWidth: 1600, minHeight: 32, maxHeight: 480, defaultWidth: 260, defaultHeight: 44 },
  line: {
    minWidth: 120, maxWidth: 8000, minHeight: LINE_ELEMENT_HEIGHT, maxHeight: LINE_ELEMENT_HEIGHT,
    defaultWidth: 1200, defaultHeight: LINE_ELEMENT_HEIGHT,
  },
};

export const LAYOUT_MODES = [
  'clusters',
  'columns',
  'grid',
  'flow',
  'radial',
  'freeform',
] as const;

export type LayoutMode = (typeof LAYOUT_MODES)[number];

export interface StickyNote {
  id: string;
  /** Element kind. Absent means 'note' (boards saved before kinds existed). */
  kind?: ElementKind;
  text: string;
  x: number;
  y: number;
  width: number;
  height: number;
  color: NoteColor;
  zIndex: number;
  createdAt: number;
  updatedAt: number;
}

export interface BoardState {
  id: string;
  title: string;
  notes: StickyNote[];
  revision: number;
  createdAt: number;
  updatedAt: number;
  /** A narrated tour of the board, played at `/<board id>/walkthrough`. */
  walkthrough?: Walkthrough;
}

/** One stop on a walkthrough: the camera frames `focus` and the narration plays. */
export interface WalkthroughStep {
  id: string;
  /** Narration, shown word by word. One to three short sentences. */
  text: string;
  /** Elements to frame and spotlight. Empty frames the whole board. */
  focus: string[];
}

export interface Walkthrough {
  title: string;
  /** Introduction shown before the first step. */
  intro: string;
  steps: WalkthroughStep[];
  updatedAt: number;
}

export interface BoardBaseline {
  title: string;
  notes: StickyNote[];
  revision: number;
  capturedAt: number;
}

export interface NoteChangeDetail {
  text?: { from: string; to: string };
  color?: { from: NoteColor; to: NoteColor };
  moved?: {
    from: { x: number; y: number };
    to: { x: number; y: number };
    dx: number;
    dy: number;
  };
  resized?: {
    from: { width: number; height: number };
    to: { width: number; height: number };
  };
}

export interface NoteDiffEntry {
  id: string;
  kind?: ElementKind;
  text: string;
  color: NoteColor;
  x: number;
  y: number;
  changes: NoteChangeDetail;
}

export interface DeletedNoteEntry {
  id: string;
  kind?: ElementKind;
  text: string;
  color: NoteColor;
  x: number;
  y: number;
}

export interface BoardDiff {
  hasChanges: boolean;
  fromRevision: number;
  toRevision: number;
  titleChanged?: { from: string; to: string };
  added: StickyNote[];
  updated: NoteDiffEntry[];
  deleted: DeletedNoteEntry[];
  summary: string;
}

export interface ClusterNoteRef {
  id: string;
  text: string;
  color: NoteColor;
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface SpatialCluster {
  id: string;
  label: string;
  region: string;
  size: number;
  bounds: {
    minX: number;
    minY: number;
    maxX: number;
    maxY: number;
    centerX: number;
    centerY: number;
  };
  noteIds: string[];
  notes: ClusterNoteRef[];
}

export interface SpatialAnalysis {
  clusters: SpatialCluster[];
  summary: string;
}

export interface HandoffPayload {
  submittedAt: number;
  board: BoardState;
  diff: BoardDiff;
  spatial: SpatialAnalysis;
}

export interface LayoutNoteInput {
  id?: string;
  kind?: ElementKind;
  text: string;
  color?: NoteColor;
  group?: string;
  x?: number;
  y?: number;
  width?: number;
  height?: number;
}

const BASE62 = '0123456789ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz';

export function generateRandomId(length: number): string {
  const bytes = new Uint8Array(length * 2);
  crypto.getRandomValues(bytes);
  let out = '';
  for (let i = 0; i < bytes.length && out.length < length; i++) {
    // Rejection sampling to avoid modulo bias (62 * 4 = 248)
    if (bytes[i] < 248) {
      out += BASE62[bytes[i] % 62];
    }
  }
  while (out.length < length) {
    out += BASE62[Math.floor(Math.random() * 62)];
  }
  return out;
}

export function generateBoardSlug(): string {
  return generateRandomId(10);
}

export function generateNoteId(): string {
  return `n_${generateRandomId(7)}`;
}

export function isValidBoardSlug(slug: string): boolean {
  return /^[A-Za-z0-9_-]{4,64}$/.test(slug);
}

export function clampNoteDimensions(width?: number, height?: number): { width: number; height: number } {
  const w = typeof width === 'number' && Number.isFinite(width)
    ? Math.round(Math.min(MAX_NOTE_WIDTH, Math.max(MIN_NOTE_WIDTH, width)))
    : DEFAULT_NOTE_WIDTH;
  const h = typeof height === 'number' && Number.isFinite(height)
    ? Math.round(Math.min(MAX_NOTE_HEIGHT, Math.max(MIN_NOTE_HEIGHT, height)))
    : DEFAULT_NOTE_HEIGHT;
  return { width: w, height: h };
}

export function elementKind(element: { kind?: string | null }): ElementKind {
  return element.kind && (ELEMENT_KINDS as readonly string[]).includes(element.kind)
    ? (element.kind as ElementKind)
    : 'note';
}

/** Clamp an element's size to the limits of its kind (lines have a fixed height). */
export function clampElementDimensions(
  kind: ElementKind,
  width?: number,
  height?: number
): { width: number; height: number } {
  const size = ELEMENT_SIZE[kind];
  const w = typeof width === 'number' && Number.isFinite(width)
    ? Math.round(Math.min(size.maxWidth, Math.max(size.minWidth, width)))
    : size.defaultWidth;
  const h = typeof height === 'number' && Number.isFinite(height)
    ? Math.round(Math.min(size.maxHeight, Math.max(size.minHeight, height)))
    : size.defaultHeight;
  return { width: w, height: h };
}

export function normalizeColor(color?: string): NoteColor {
  if (color && (NOTE_COLORS as readonly string[]).includes(color)) {
    return color as NoteColor;
  }
  return 'yellow';
}
