/**
 * Alignment snapping for sticky notes (Figma-style smart guides).
 * Edges and centres of the moving rect snap to edges and centres of other
 * notes within a threshold; guide lines show every alignment that holds.
 */

export interface Rect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface Guide {
  axis: 'x' | 'y'; // 'x' = vertical line at x = pos; 'y' = horizontal line at y = pos
  pos: number;
  start: number; // extent along the other axis
  end: number;
  points: number[]; // positions along the other axis to mark (aligned edges/centres)
}

/** A measured gap that matches another gap (equal-spacing cue). */
export interface SpacingGuide {
  axis: 'x' | 'y'; // 'x' = horizontal gap between from..to along x
  from: number;
  to: number;
  at: number; // position on the cross axis where the segment is drawn
}

export interface SnapResult {
  dx: number;
  dy: number;
  guides: Guide[];
  spacing: SpacingGuide[];
}

const xLines = (r: Rect) => [r.x, r.x + r.width / 2, r.x + r.width];
const yLines = (r: Rect) => [r.y, r.y + r.height / 2, r.y + r.height];

/** Smallest correction (within threshold) that aligns any of `mine` to any of `theirs`. */
function bestOffset(mine: number[], theirs: number[], threshold: number): number | null {
  let best: number | null = null;
  for (const m of mine) {
    for (const t of theirs) {
      const d = t - m;
      if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) best = d;
    }
  }
  return best;
}

const EPS = 0.5;

/** Guides for every exact alignment between `moving` and `others` on the given lines. */
export function buildGuides(
  moving: Rect,
  others: Rect[],
  which: { x: ('start' | 'center' | 'end')[]; y: ('start' | 'center' | 'end')[] } = {
    x: ['start', 'center', 'end'],
    y: ['start', 'center', 'end'],
  }
): Guide[] {
  const idx = { start: 0, center: 1, end: 2 } as const;
  const guides: Guide[] = [];

  const collect = (axis: 'x' | 'y') => {
    const lines = axis === 'x' ? xLines : yLines;
    const mine = which[axis].map((k) => lines(moving)[idx[k]]);
    const crossStart = (r: Rect) => (axis === 'x' ? r.y : r.x);
    const crossEnd = (r: Rect) => (axis === 'x' ? r.y + r.height : r.x + r.width);
    const crossMid = (r: Rect) => (crossStart(r) + crossEnd(r)) / 2;

    for (const pos of new Set(mine)) {
      const matched = others.filter((o) => lines(o).some((l) => Math.abs(l - pos) < EPS));
      if (!matched.length) continue;
      const all = [moving, ...matched];
      guides.push({
        axis,
        pos,
        start: Math.min(...all.map(crossStart)),
        end: Math.max(...all.map(crossEnd)),
        points: all.flatMap((r) => {
          const ls = lines(r);
          // Mark where the line touches each rect: corners for edges, midpoints for centres.
          return Math.abs(ls[1] - pos) < EPS ? [crossMid(r)] : [crossStart(r), crossEnd(r)];
        }),
      });
    }
  };

  collect('x');
  collect('y');
  return guides;
}

// ---------------------------------------------------------------------------
// Equal spacing
// ---------------------------------------------------------------------------

interface AxisView {
  start: (r: Rect) => number;
  end: (r: Rect) => number;
  cStart: (r: Rect) => number;
  cEnd: (r: Rect) => number;
}

const AXES: Record<'x' | 'y', AxisView> = {
  x: { start: (r) => r.x, end: (r) => r.x + r.width, cStart: (r) => r.y, cEnd: (r) => r.y + r.height },
  y: { start: (r) => r.y, end: (r) => r.y + r.height, cStart: (r) => r.x, cEnd: (r) => r.x + r.width },
};

/** Do two rects share a row (axis x) / column (axis y)? */
const crossOverlap = (a: Rect, b: Rect, v: AxisView) =>
  Math.min(v.cEnd(a), v.cEnd(b)) - Math.max(v.cStart(a), v.cStart(b)) > 0;

/** Nearest neighbours of `r` on each side along the axis, within its row/column. */
function neighbours(r: Rect, others: Rect[], v: AxisView) {
  const mid = (v.start(r) + v.end(r)) / 2;
  let before: Rect | undefined;
  let after: Rect | undefined;
  for (const o of others) {
    if (!crossOverlap(o, r, v)) continue;
    if (v.end(o) <= mid && (!before || v.end(o) > v.end(before))) before = o;
    if (v.start(o) >= mid && (!after || v.start(o) < v.start(after))) after = o;
  }
  return { before, after };
}

/** Gaps between adjacent notes (same row/column, nothing in between). */
function existingGaps(others: Rect[], v: AxisView): { a: Rect; b: Rect; gap: number }[] {
  const out: { a: Rect; b: Rect; gap: number }[] = [];
  for (const a of others) {
    let best: Rect | undefined;
    for (const b of others) {
      if (b === a || !crossOverlap(a, b, v) || v.start(b) < v.end(a)) continue;
      if (!best || v.start(b) < v.start(best)) best = b;
    }
    if (best) out.push({ a, b: best, gap: v.start(best) - v.end(a) });
  }
  return out;
}

/** Smallest correction (within threshold) that produces an even gap along the axis. */
function bestSpacingOffset(moving: Rect, others: Rect[], axis: 'x' | 'y', threshold: number) {
  const v = AXES[axis];
  const size = v.end(moving) - v.start(moving);
  const { before, after } = neighbours(moving, others, v);
  const targets: number[] = [];
  // Centre between two neighbours.
  if (before && after && v.start(after) - v.end(before) >= size) {
    targets.push((v.end(before) + v.start(after) - size) / 2);
  }
  // Repeat a gap that already exists nearby.
  for (const { gap } of existingGaps(others, v)) {
    if (gap <= 0) continue;
    if (before) targets.push(v.end(before) + gap);
    if (after) targets.push(v.start(after) - gap - size);
  }
  let best: number | null = null;
  for (const t of targets) {
    const d = t - v.start(moving);
    if (Math.abs(d) <= threshold && (best === null || Math.abs(d) < Math.abs(best))) best = d;
  }
  return best;
}

/** Spacing cues for the (already snapped) rect: every gap equal to one of its own gaps. */
export function buildSpacingGuides(moving: Rect, others: Rect[]): SpacingGuide[] {
  const out: SpacingGuide[] = [];
  for (const axis of ['x', 'y'] as const) {
    const v = AXES[axis];
    const { before, after } = neighbours(moving, others, v);
    const segment = (a: Rect, b: Rect): SpacingGuide => ({
      axis,
      from: v.end(a),
      to: v.start(b),
      at: (Math.max(v.cStart(a), v.cStart(b)) + Math.min(v.cEnd(a), v.cEnd(b))) / 2,
    });
    const mine: SpacingGuide[] = [];
    if (before && v.start(moving) - v.end(before) > 0) mine.push(segment(before, moving));
    if (after && v.start(after) - v.end(moving) > 0) mine.push(segment(moving, after));
    if (!mine.length) continue;

    const gapOf = (g: SpacingGuide) => g.to - g.from;
    const theirs = existingGaps(others, v).map(({ a, b }) => segment(a, b));
    for (const m of mine) {
      const matches = [...mine.filter((o) => o !== m), ...theirs].filter(
        (o) => Math.abs(gapOf(o) - gapOf(m)) < EPS
      );
      if (!matches.length) continue;
      for (const g of [m, ...matches]) {
        if (!out.some((o) => o.axis === g.axis && o.from === g.from && o.to === g.to && o.at === g.at)) {
          out.push(g);
        }
      }
    }
  }
  return out;
}

/** Pick the smaller correction; alignment wins ties. */
const pick = (align: number | null, space: number | null) => {
  if (align === null) return space ?? 0;
  if (space === null) return align;
  return Math.abs(space) < Math.abs(align) ? space : align;
};

/** Snap a moved rect. Returns the extra offset to apply and the guides to draw. */
export function snapMove(moving: Rect, others: Rect[], threshold: number): SnapResult {
  const dx = pick(
    bestOffset(xLines(moving), others.flatMap(xLines), threshold),
    bestSpacingOffset(moving, others, 'x', threshold)
  );
  const dy = pick(
    bestOffset(yLines(moving), others.flatMap(yLines), threshold),
    bestSpacingOffset(moving, others, 'y', threshold)
  );
  const snapped = { ...moving, x: moving.x + dx, y: moving.y + dy };
  return {
    dx,
    dy,
    guides: buildGuides(snapped, others),
    spacing: buildSpacingGuides(snapped, others),
  };
}

/** Snap the right/bottom edges of a rect being resized from its bottom-right corner. */
export function snapResize(
  rect: Rect,
  others: Rect[],
  threshold: number
): { dw: number; dh: number; guides: Guide[] } {
  const dw = bestOffset([rect.x + rect.width], others.flatMap(xLines), threshold) ?? 0;
  const dh = bestOffset([rect.y + rect.height], others.flatMap(yLines), threshold) ?? 0;
  const snapped = { ...rect, width: rect.width + dw, height: rect.height + dh };
  return { dw, dh, guides: buildGuides(snapped, others, { x: ['end'], y: ['end'] }) };
}
