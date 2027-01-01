import { connectorGeometry, connectorPlaces, type Point } from './connectors.js';
import { isBox } from './boxes.js';
import { DECISION_TEXT, overlappingPairs } from './layout.js';
import { withoutLinks } from './links.js';
import { elementKind, type BoardState, type ElementKind, type StickyNote } from './types.js';

export type LayoutIssue =
  | { type: 'overlap'; ids: string[] }
  | { type: 'cut_off_text'; id: string; neededHeight: number }
  | { type: 'arrow_crosses'; connectorId: string; id: string };

interface TextMetrics { charWidth: number; lineHeight: number; paragraphGap: number; padX: number; padY: number }

const TEXT_METRICS: Record<ElementKind, TextMetrics | null> = {
  note: { charWidth: 7.6, lineHeight: 21.75, paragraphGap: 5, padX: 30, padY: 42 },
  decision: { charWidth: 7.6, lineHeight: 20, paragraphGap: 5, padX: 0, padY: 0 },
  text: { charWidth: 10.5, lineHeight: 28, paragraphGap: 7, padX: 12, padY: 4 },
  line: null,
  box: null,
};

function wrappedLines(paragraph: string, perLine: number): number {
  let lines = 0;
  for (const row of paragraph.split('\n')) {
    let used = 0;
    lines++;
    for (const word of row.split(/\s+/)) {
      const needed = used ? used + 1 + word.length : word.length;
      if (needed <= perLine) {
        used = needed;
        continue;
      }
      if (used) lines++;
      lines += Math.ceil(word.length / perLine) - 1;
      used = word.length % perLine || perLine;
    }
  }
  return lines;
}

function neededHeight(element: StickyNote): number {
  const kind = elementKind(element);
  const metrics = TEXT_METRICS[kind];
  const text = withoutLinks(element.text).replace(/(\*+)(?=\S)|(?<=\S)(\*+)/g, '').trim();
  if (!metrics || !text) return 0;
  const share = kind === 'decision' ? DECISION_TEXT : { width: 1, height: 1 };
  const perLine = Math.max(1, Math.floor((element.width * share.width - metrics.padX) / metrics.charWidth));
  const paragraphs = text.split(/\n{2,}/);
  const lines = paragraphs.reduce((sum, p) => sum + wrappedLines(p, perLine), 0);
  const height = lines * metrics.lineHeight + (paragraphs.length - 1) * metrics.paragraphGap;
  return Math.ceil(height / share.height + metrics.padY);
}

function segmentEnters(a: Point, b: Point, box: StickyNote): boolean {
  const inset = elementKind(box) === 'decision' ? { x: box.width / 4, y: box.height / 4 } : { x: 4, y: 4 };
  let enter = 0;
  let leave = 1;
  for (const axis of ['x', 'y'] as const) {
    const lo = box[axis] + inset[axis];
    const hi = box[axis] + (axis === 'x' ? box.width : box.height) - inset[axis];
    const delta = b[axis] - a[axis];
    if (Math.abs(delta) < 1e-6) {
      if (a[axis] <= lo || a[axis] >= hi) return false;
      continue;
    }
    const [t1, t2] = [(lo - a[axis]) / delta, (hi - a[axis]) / delta].sort((p, q) => p - q);
    enter = Math.max(enter, t1);
    leave = Math.min(leave, t2);
  }
  return enter < leave;
}

function arrowCrossings({ notes, connectors = [] }: Pick<BoardState, 'notes' | 'connectors'>): LayoutIssue[] {
  const byId = new Map(notes.map((n) => [n.id, n]));
  const places = connectorPlaces(notes, connectors);
  const obstacles = notes.filter((n) => !isBox(n) && elementKind(n) !== 'line');
  return connectors.flatMap((c) => {
    const [from, to] = [byId.get(c.from), byId.get(c.to)];
    if (!from || !to) return [];
    const { points } = connectorGeometry(from, to, c, places.get(c.id));
    return obstacles
      .filter((n) => n !== from && n !== to && points.some((p, i) => i > 0 && segmentEnters(points[i - 1], p, n)))
      .map((n): LayoutIssue => ({ type: 'arrow_crosses', connectorId: c.id, id: n.id }));
  });
}

/** Problems an agent can't see from coordinates. Text heights are estimates, so only clear overflow counts. */
export function findLayoutIssues(board: Pick<BoardState, 'notes' | 'connectors'>): LayoutIssue[] {
  const overlaps = overlappingPairs(board.notes).map(([a, b]): LayoutIssue => ({ type: 'overlap', ids: [a.id, b.id] }));
  const cutOff = board.notes.flatMap((n): LayoutIssue[] => {
    const needed = neededHeight(n);
    return needed - n.height > 11 ? [{ type: 'cut_off_text', id: n.id, neededHeight: needed }] : [];
  });
  return [...overlaps, ...cutOff, ...arrowCrossings(board)];
}

export function issueElementIds(issue: LayoutIssue): string[] {
  switch (issue.type) {
    case 'overlap': return issue.ids;
    case 'cut_off_text': return [issue.id];
    case 'arrow_crosses': return [issue.connectorId, issue.id];
  }
}
