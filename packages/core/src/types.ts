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
 * - decision: a sticky note shaped as a diamond, for a question with several ways on. Otherwise a note.
 * - box: a titled rectangle behind other elements. Whatever is inside it moves with it.
 */
export const ELEMENT_KINDS = ['note', 'text', 'line', 'box', 'decision'] as const;
export type ElementKind = (typeof ELEMENT_KINDS)[number];
/** The two shapes a sticky note can have. */
export type CardKind = 'note' | 'decision';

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
  decision: {
    minWidth: MIN_NOTE_WIDTH, maxWidth: MAX_NOTE_WIDTH, minHeight: MIN_NOTE_HEIGHT, maxHeight: MAX_NOTE_HEIGHT,
    defaultWidth: 240, defaultHeight: DEFAULT_NOTE_HEIGHT,
  },
  box: { minWidth: 120, maxWidth: 8000, minHeight: 80, maxHeight: 8000, defaultWidth: 520, defaultHeight: 340 },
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

export const CONNECTOR_ROUTES = ['straight', 'elbow'] as const;
/** straight: one line. elbow: horizontal and vertical stretches with right-angled turns. */
export type ConnectorRoute = (typeof CONNECTOR_ROUTES)[number];

export const CONNECTOR_SIDES = ['top', 'right', 'bottom', 'left'] as const;
export type ConnectorSide = (typeof CONNECTOR_SIDES)[number];

/**
 * An arrow between two elements. It stores which elements it joins, never coordinates, so it
 * follows them when they move or resize, and disappears with either of them.
 */
export interface Connector {
  id: string;
  /** Element the arrow starts at. */
  from: string;
  /** Element the arrow points to. */
  to: string;
  route: ConnectorRoute;
  /** Side the arrow leaves from. Absent: chosen from where the elements are. */
  fromSide?: ConnectorSide;
  /** Side the arrow arrives at. Absent: chosen from where the elements are. */
  toSide?: ConnectorSide;
  /** Where along `fromSide` the arrow leaves, 0 (left or top) to 1. Absent: spaced out automatically. */
  fromAt?: number;
  /** Where along `toSide` the arrow arrives, 0 (left or top) to 1. Absent: spaced out automatically. */
  toAt?: number;
  label?: string;
  /** How far the middle turn of an elbow was moved from its default place, in pixels. */
  bend?: number;
  createdAt: number;
  updatedAt: number;
}

export type ConnectorInput = Pick<Connector, 'from' | 'to'>
  & Partial<Omit<Connector, 'from' | 'to' | 'fromSide' | 'toSide'>>
  & { fromSide?: ConnectorSide | 'auto'; toSide?: ConnectorSide | 'auto' };

/** `auto` clears a side, and null clears a place along it. */
export type ConnectorPatch = Partial<Pick<Connector, 'from' | 'to' | 'route' | 'label' | 'bend'>>
  & { fromSide?: ConnectorSide | 'auto'; toSide?: ConnectorSide | 'auto'; fromAt?: number | null; toAt?: number | null };

export interface BoardState {
  id: string;
  title: string;
  notes: StickyNote[];
  /** Arrows between elements. Absent when there are none. */
  connectors?: Connector[];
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
  connectors?: Connector[];
  revision: number;
  capturedAt: number;
}

export interface NoteChangeDetail {
  kind?: { from: ElementKind; to: ElementKind };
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

/** A connector in a diff, with the text of the elements it joins. */
export interface ConnectorDiffEntry {
  id: string;
  from: string;
  to: string;
  fromText: string;
  toText: string;
  label?: string;
}

export interface UpdatedConnectorEntry extends ConnectorDiffEntry {
  /** Fields that changed, e.g. "label" or "to". */
  changed: string[];
}

export interface BoardDiff {
  hasChanges: boolean;
  fromRevision: number;
  toRevision: number;
  titleChanged?: { from: string; to: string };
  added: StickyNote[];
  updated: NoteDiffEntry[];
  deleted: DeletedNoteEntry[];
  /** Absent when no arrows changed. */
  connectors?: { added: ConnectorDiffEntry[]; updated: UpdatedConnectorEntry[]; deleted: ConnectorDiffEntry[] };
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
  /** Boxes only: IDs of the elements to draw the box around, instead of coordinates. */
  around?: string[];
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

/** Sticky notes of either shape, as opposed to labels, lines and boxes. */
export const isCard = (element: { kind?: string | null }): boolean => ['note', 'decision'].includes(elementKind(element));

/** The element with its kind changed. Only sticky notes can change shape; others stay as they are. */
export function withCardKind(element: StickyNote, kind: ElementKind | undefined): StickyNote {
  if (!kind || !isCard(element) || !isCard({ kind })) return element;
  const { kind: _previous, ...rest } = element;
  return kind === 'note' ? rest : { ...rest, kind };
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
