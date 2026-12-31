import {
  CONNECTOR_ROUTES, CONNECTOR_SIDES, elementKind, generateRandomId,
  type Connector, type ConnectorInput, type ConnectorPatch, type ConnectorRoute, type ConnectorSide, type StickyNote,
} from './types.js';

export const CONNECTOR_LIMITS = { count: 400, label: 200, bend: 8000 } as const;

export interface Point { x: number; y: number }
/** An element's rectangle. Its kind matters because arrows meet a diamond at its points. */
export interface Box { x: number; y: number; width: number; height: number; kind?: string }

export interface ConnectorGeometry {
  /** Corners from the start to the arrowhead. Two points for a straight arrow. */
  points: Point[];
  /** Where the label is centred. */
  label: Point;
  /** The segment people can drag to move an elbow's turn, with the axis it moves along. */
  bend?: { a: Point; b: Point; axis: 'x' | 'y' };
}

// ---- Data ----

export function generateConnectorId(): string {
  return `c_${generateRandomId(7)}`;
}

const isSide = (v: unknown): v is ConnectorSide => (CONNECTOR_SIDES as readonly unknown[]).includes(v);
const isRoute = (v: unknown): v is ConnectorRoute => (CONNECTOR_ROUTES as readonly unknown[]).includes(v);

/** A valid connector from input or untrusted data. Fields left at their default are omitted. */
export function makeConnector(input: ConnectorInput, now = Date.now()): Connector {
  const label = typeof input.label === 'string' ? input.label.trim().slice(0, CONNECTOR_LIMITS.label) : '';
  const bend = typeof input.bend === 'number' && Number.isFinite(input.bend)
    ? Math.round(Math.min(CONNECTOR_LIMITS.bend, Math.max(-CONNECTOR_LIMITS.bend, input.bend)))
    : 0;
  const place = (v: unknown) => Math.round(Math.min(1, Math.max(0, v as number)) * 1000) / 1000;
  return {
    id: (typeof input.id === 'string' && input.id.trim().slice(0, 64)) || generateConnectorId(),
    from: String(input.from),
    to: String(input.to),
    route: isRoute(input.route) ? input.route : 'straight',
    ...(isSide(input.fromSide) ? { fromSide: input.fromSide } : {}),
    ...(isSide(input.toSide) ? { toSide: input.toSide } : {}),
    ...(isSide(input.fromSide) && Number.isFinite(input.fromAt) ? { fromAt: place(input.fromAt) } : {}),
    ...(isSide(input.toSide) && Number.isFinite(input.toAt) ? { toAt: place(input.toAt) } : {}),
    ...(label ? { label } : {}),
    ...(bend ? { bend } : {}),
    createdAt: input.createdAt ?? now,
    updatedAt: input.updatedAt ?? now,
  };
}

/**
 * Apply a patch. `auto` (or null) clears a side. A turn that was dragged into place only
 * makes sense for the path it was dragged on, so rerouting or reattaching resets it.
 */
export function patchConnector(connector: Connector, patch: ConnectorPatch, now = Date.now()): Connector {
  const side = (next: ConnectorPatch['fromSide'], current?: ConnectorSide) =>
    next === undefined ? current : isSide(next) ? next : undefined;
  const next = {
    ...connector,
    from: patch.from ?? connector.from,
    to: patch.to ?? connector.to,
    route: patch.route ?? connector.route,
    fromSide: side(patch.fromSide, connector.fromSide),
    toSide: side(patch.toSide, connector.toSide),
    label: patch.label ?? connector.label,
  };
  // A place along a side goes with that side of that element.
  const at = (end: 'from' | 'to') => {
    const value = patch[`${end}At`];
    if (value !== undefined) return value ?? undefined;
    return next[end] === connector[end] && next[`${end}Side`] === connector[`${end}Side`] ? connector[`${end}At`] : undefined;
  };
  const rerouted = (['from', 'to', 'route', 'fromSide', 'toSide'] as const).some((k) => next[k] !== connector[k]);
  return makeConnector({ ...next, fromAt: at('from'), toAt: at('to'), bend: patch.bend ?? (rerouted ? 0 : connector.bend), updatedAt: now }, now);
}

/** Turns people dragged into place no longer fit once a layout has moved everything. */
export function resetBends(connectors: readonly Connector[] | undefined): Connector[] {
  return (connectors ?? []).map(({ bend: _bend, ...rest }) => rest);
}

/** Keep valid connectors whose two ends are different, existing elements. */
export function normalizeConnectors(
  connectors: readonly ConnectorInput[] | undefined,
  notes: readonly Pick<StickyNote, 'id'>[]
): Connector[] {
  if (!Array.isArray(connectors) || !connectors.length) return [];
  const known = new Set(notes.map((n) => n.id));
  const seen = new Set<string>();
  const out: Connector[] = [];
  for (const input of connectors) {
    if (out.length >= CONNECTOR_LIMITS.count) break;
    if (!input || input.from === input.to || !known.has(input.from) || !known.has(input.to)) continue;
    const connector = makeConnector(input);
    if (seen.has(connector.id)) continue;
    seen.add(connector.id);
    out.push(connector);
  }
  return out;
}

/** Throws with a message an agent can act on when a connector can't be drawn. */
export function assertConnectable(input: Pick<ConnectorInput, 'from' | 'to'>, notes: readonly Pick<StickyNote, 'id'>[]): void {
  for (const id of [input.from, input.to]) {
    if (!notes.some((n) => n.id === id)) throw new Error(`Cannot connect "${input.from}" to "${input.to}": no element with ID "${id}".`);
  }
  if (input.from === input.to) throw new Error(`Cannot connect "${input.from}" to itself.`);
}

/** Connectors for a new set of notes. Rejects unknown IDs rather than dropping arrows silently. */
export function createConnectors(inputs: readonly ConnectorInput[] | undefined, notes: readonly Pick<StickyNote, 'id'>[]): Connector[] {
  const out: Connector[] = [];
  for (const input of inputs ?? []) {
    assertConnectable(input, notes);
    const connector = makeConnector(input);
    if (out.some((c) => c.id === connector.id)) throw new Error(`Duplicate connector ID: ${connector.id}`);
    out.push(connector);
  }
  if (out.length > CONNECTOR_LIMITS.count) throw new Error(`A board can have at most ${CONNECTOR_LIMITS.count} connectors.`);
  return out;
}

// ---- Geometry ----

/** Clear space between an arrow's ends and the elements it connects. */
const START_GAP = 3;
const END_GAP = 5;
/** How far an elbow leaves an element before it may turn. */
const STUB = 24;
/** Facing sides this close to level are joined by one straight run, not a tiny step. */
const ALIGN = 32;
const LANE = 20;
/** Space between arrows sharing a side, and between the places where they turn. */
const SPREAD = 28;
const TURN_STEP = 16;
/** Arrows stay this far from the ends of a side. */
const CORNER = 14;

const VECTOR: Record<ConnectorSide, Point> = {
  top: { x: 0, y: -1 }, right: { x: 1, y: 0 }, bottom: { x: 0, y: 1 }, left: { x: -1, y: 0 },
};
const OPPOSITE: Record<ConnectorSide, ConnectorSide> = { top: 'bottom', bottom: 'top', left: 'right', right: 'left' };

const horizontal = (side: ConnectorSide) => side === 'left' || side === 'right';
const move = (p: Point, side: ConnectorSide, by: number): Point => ({
  x: p.x + VECTOR[side].x * by, y: p.y + VECTOR[side].y * by,
});
const center = (b: Box): Point => ({ x: b.x + b.width / 2, y: b.y + b.height / 2 });
const clamp = (v: number, lo: number, hi: number) => (lo > hi ? (lo + hi) / 2 : Math.min(hi, Math.max(lo, v)));

export function sideAnchor(box: Box, side: ConnectorSide): Point {
  const c = center(box);
  return {
    x: side === 'left' ? box.x : side === 'right' ? box.x + box.width : c.x,
    y: side === 'top' ? box.y : side === 'bottom' ? box.y + box.height : c.y,
  };
}

/** The side of `from` that looks at `to`: where the open space between them is widest. */
function facingSide(from: Box, to: Box): ConnectorSide {
  const gaps: Array<[ConnectorSide, number]> = [
    ['right', to.x - (from.x + from.width)],
    ['left', from.x - (to.x + to.width)],
    ['bottom', to.y - (from.y + from.height)],
    ['top', from.y - (to.y + to.height)],
  ];
  return gaps.reduce((best, gap) => (gap[1] > best[1] ? gap : best))[0];
}

const isDecision = (box: Box) => elementKind(box) === 'decision';

/** A side's extent, along the axis it runs on. */
const span = (box: Box, side: ConnectorSide): [number, number] =>
  (horizontal(side) ? [box.y, box.y + box.height] : [box.x, box.x + box.width]);
const middle = (box: Box, side: ConnectorSide) => (span(box, side)[0] + span(box, side)[1]) / 2;
/** Keep a place on a side clear of the corners. */
const onSide = (box: Box, side: ConnectorSide, at: number) => {
  const [lo, hi] = span(box, side);
  return clamp(at, lo + CORNER, hi - CORNER);
};

/** The point on a side at coordinate `at`. On a diamond, that is on its slanted edge. */
function pointOn(box: Box, side: ConnectorSide, at = middle(box, side)): Point {
  const p = sideAnchor(box, side);
  const [lo, hi] = span(box, side);
  const along = horizontal(side) ? { x: p.x, y: at } : { x: at, y: p.y };
  if (!isDecision(box)) return along;
  const inset = (Math.abs(at - (lo + hi) / 2) / ((hi - lo) / 2)) * ((horizontal(side) ? box.width : box.height) / 2);
  return move(along, OPPOSITE[side], inset);
}

function dropRepeats(points: Point[]): Point[] {
  const out: Point[] = [];
  for (const p of points) {
    const last = out[out.length - 1];
    if (last && Math.abs(last.x - p.x) < 0.01 && Math.abs(last.y - p.y) < 0.01) continue;
    const prev = out[out.length - 2];
    const straightOn = prev && last
      && ((Math.abs(prev.x - last.x) < 0.01 && Math.abs(last.x - p.x) < 0.01)
        || (Math.abs(prev.y - last.y) < 0.01 && Math.abs(last.y - p.y) < 0.01));
    if (straightOn) out[out.length - 1] = p;
    else out.push(p);
  }
  return out;
}

function crosses(a: Point, b: Point, box: Box): boolean {
  return Math.max(a.x, b.x) > box.x && Math.min(a.x, b.x) < box.x + box.width
    && Math.max(a.y, b.y) > box.y && Math.min(a.y, b.y) < box.y + box.height;
}

const unique = (values: number[]) => [...new Set(values)].sort((a, b) => a - b);
const TURN_COST = 60;
const SIDES = CONNECTOR_SIDES;

/** Shortest right-angled path with few turns that goes around both elements. */
function routeAround(
  start: Point, startSide: ConnectorSide, end: Point, endSide: ConnectorSide, boxes: Box[], margin: number
): Point[] | null {
  const blocked = boxes.map((b) => ({
    x: b.x - margin, y: b.y - margin, width: b.width + 2 * margin, height: b.height + 2 * margin,
  }));
  const [a, b] = boxes;
  const xs = unique([start.x, end.x, ...boxes.flatMap((r) => [r.x - STUB, r.x + r.width + STUB]),
    (a.x + a.width + b.x) / 2, (b.x + b.width + a.x) / 2]);
  const ys = unique([start.y, end.y, ...boxes.flatMap((r) => [r.y - STUB, r.y + r.height + STUB]),
    (a.y + a.height + b.y) / 2, (b.y + b.height + a.y) / 2]);
  const key = (i: number, j: number, d: number) => (i * ys.length + j) * 4 + d;
  const cost = new Map<number, number>();
  const previous = new Map<number, number>();
  const done = new Set<number>();
  const first = key(xs.indexOf(start.x), ys.indexOf(start.y), SIDES.indexOf(startSide));
  const goal = { i: xs.indexOf(end.x), j: ys.indexOf(end.y), d: SIDES.indexOf(OPPOSITE[endSide]) };
  cost.set(first, 0);
  for (;;) {
    let current = -1;
    let best = Infinity;
    for (const [k, c] of cost) if (!done.has(k) && c < best) { best = c; current = k; }
    if (current < 0) return null;
    done.add(current);
    const d = current % 4;
    const cell = (current - d) / 4;
    const j = cell % ys.length;
    const i = (cell - j) / ys.length;
    if (i === goal.i && j === goal.j && d === goal.d) {
      const path: Point[] = [];
      for (let k: number | undefined = current; k !== undefined; k = previous.get(k)) {
        const at = (k - (k % 4)) / 4;
        path.unshift({ x: xs[(at - (at % ys.length)) / ys.length], y: ys[at % ys.length] });
      }
      return path;
    }
    const relax = (next: number, c: number) => {
      if (!done.has(next) && c < (cost.get(next) ?? Infinity)) {
        cost.set(next, c);
        previous.set(next, current);
      }
    };
    for (let turn = 0; turn < 4; turn++) {
      // Turning back on itself would hide part of the arrow.
      if (turn !== d && SIDES[turn] !== OPPOSITE[SIDES[d]]) relax(key(i, j, turn), best + TURN_COST);
    }
    const v = VECTOR[SIDES[d]];
    const ni = i + v.x;
    const nj = j + v.y;
    if (ni < 0 || nj < 0 || ni >= xs.length || nj >= ys.length) continue;
    const p = { x: xs[i], y: ys[j] };
    const q = { x: xs[ni], y: ys[nj] };
    if (blocked.some((box) => crosses(p, q, box))) continue;
    relax(key(ni, nj, d), best + Math.abs(p.x - q.x) + Math.abs(p.y - q.y));
  }
}

function elbowPath(from: Box, to: Box, place: Place): Point[] {
  const { fromSide, toSide } = place;
  const p = pointOn(from, fromSide, place.from);
  const q = pointOn(to, toSide, place.to);
  const h = horizontal(fromSide);
  const facing = toSide === OPPOSITE[fromSide];
  const v = VECTOR[fromSide];
  const gap = facing ? (q.x - p.x) * v.x + (q.y - p.y) * v.y : 0;
  const start = move(p, fromSide, START_GAP);
  const end = move(q, toSide, END_GAP);
  if (facing && gap > START_GAP + END_GAP) {
    // Arrows sharing a side turn one after the other, in the order that keeps them from crossing.
    const across = Math.sign(h ? q.y - p.y : q.x - p.x);
    const step = Math.min(TURN_STEP, Math.max(0, gap - 2 * STUB) / Math.max(1, place.sharing ?? 1));
    const mid = (h ? (p.x + q.x) / 2 : (p.y + q.y) / 2) - (h ? v.x : v.y) * across * (place.rank ?? 0) * step;
    return dropRepeats([start, h ? { x: mid, y: start.y } : { x: start.x, y: mid },
      h ? { x: mid, y: end.y } : { x: end.x, y: mid }, end]);
  }
  const clear = (box: Box, side: ConnectorSide, at: Point) => {
    const edge = sideAnchor(box, side);
    return move(horizontal(side) ? { x: edge.x, y: at.y } : { x: at.x, y: edge.y }, side, STUB);
  };
  const s = clear(from, fromSide, p);
  const e = clear(to, toSide, q);
  for (const margin of [12, 0]) {
    const path = routeAround(s, fromSide, e, toSide, [from, to], margin);
    if (path) return dropRepeats([start, ...path, end]);
  }
  // Overlapping elements leave no clear way around.
  return dropRepeats([start, s, h ? { x: s.x, y: e.y } : { x: e.x, y: s.y }, e, end]);
}

function pathCost(points: Point[]): number {
  let length = 0;
  for (let i = 1; i < points.length; i++) length += Math.abs(points[i].x - points[i - 1].x) + Math.abs(points[i].y - points[i - 1].y);
  return length + points.length * TURN_COST;
}

/** Which sides an elbow uses, choosing the ones that aren't fixed. */
function elbowSides(from: Box, to: Box, c: Pick<Connector, 'fromSide' | 'toSide'>): { fromSide: ConnectorSide; toSide: ConnectorSide } {
  if (c.fromSide && c.toSide) return { fromSide: c.fromSide, toSide: c.toSide };
  if (!c.fromSide && !c.toSide) {
    const side = facingSide(from, to);
    return { fromSide: side, toSide: OPPOSITE[side] };
  }
  // One side is fixed: take the simplest route to any side of the other element.
  return SIDES.map((side) => ({ fromSide: c.fromSide ?? side, toSide: c.toSide ?? side }))
    .map((sides) => ({ sides, cost: pathCost(elbowPath(from, to, level(from, to, wanted(from, to, sides, {})))) }))
    .reduce((best, option) => (option.cost < best.cost ? option : best)).sides;
}

function elbowGeometry(from: Box, to: Box, c: Pick<Connector, 'bend'>, place: Place) {
  let points = elbowPath(from, to, place);
  const last = points.length - 2;
  if (last < 2) return { points };
  // The middle inner segment is the turn people can move.
  const k = clamp(Math.floor(last / 2), 1, last - 1);
  const axis: 'x' | 'y' = Math.abs(points[k].x - points[k + 1].x) < 0.01 ? 'x' : 'y';
  if (c.bend) {
    // Keep the first and last stretch pointing the right way, with room for the arrowhead.
    let lo = -Infinity;
    let hi = Infinity;
    const at = points[k][axis];
    const limit = (fixed: number, room: number) => {
      if (at >= fixed) lo = Math.max(lo, fixed + room);
      else hi = Math.min(hi, fixed - room);
    };
    if (k === 1) limit(points[0][axis], Math.min(12, Math.abs(at - points[0][axis])));
    if (k + 1 === last) limit(points[last + 1][axis], Math.min(18, Math.abs(at - points[last + 1][axis])));
    const moved = clamp(at + c.bend, lo, hi);
    points = points.map((p, i) => (i === k || i === k + 1 ? { ...p, [axis]: moved } : p));
  }
  return { points, bend: { a: points[k], b: points[k + 1], axis } };
}

/** Where a line from `c` towards `towards` leaves the box. */
function boxExit(box: Box, c: Point, towards: Point): Point {
  const dx = towards.x - c.x;
  const dy = towards.y - c.y;
  const tx = dx > 0 ? (box.x + box.width - c.x) / dx : dx < 0 ? (box.x - c.x) / dx : Infinity;
  const ty = dy > 0 ? (box.y + box.height - c.y) / dy : dy < 0 ? (box.y - c.y) / dy : Infinity;
  let t = Math.min(tx, ty);
  if (!Number.isFinite(t)) return c;
  if (isDecision(box)) {
    const m = center(box);
    const outside = (at: number) => Math.abs(c.x + dx * at - m.x) / (box.width / 2) + Math.abs(c.y + dy * at - m.y) / (box.height / 2) > 1;
    let inside = 0;
    for (let i = 0; i < 24; i++) {
      const half = (inside + t) / 2;
      if (outside(half)) t = half;
      else inside = half;
    }
  }
  return { x: c.x + dx * t, y: c.y + dy * t };
}

function straightPath(from: Box, to: Box, c: Partial<Place>, lane: number): Point[] {
  let p = c.fromSide ? pointOn(from, c.fromSide, c.from) : center(from);
  let q = c.toSide ? pointOn(to, c.toSide, c.to) : center(to);
  const length = Math.hypot(q.x - p.x, q.y - p.y) || 1;
  if (lane) {
    const off = { x: (-(q.y - p.y) / length) * lane, y: ((q.x - p.x) / length) * lane };
    if (!c.fromSide) p = { x: p.x + off.x, y: p.y + off.y };
    if (!c.toSide) q = { x: q.x + off.x, y: q.y + off.y };
  }
  const a = c.fromSide ? p : boxExit(from, p, q);
  const b = c.toSide ? q : boxExit(to, q, p);
  const run = Math.hypot(b.x - a.x, b.y - a.y);
  if (run <= START_GAP + END_GAP + 1) return [a, b];
  const u = { x: (b.x - a.x) / run, y: (b.y - a.y) / run };
  return [
    { x: a.x + u.x * START_GAP, y: a.y + u.y * START_GAP },
    { x: b.x - u.x * END_GAP, y: b.y - u.y * END_GAP },
  ];
}

/**
 * The path of a connector between two boxes. Pure, so it is recomputed whenever either moves.
 * Pass its place from `connectorPlaces` to keep it apart from the other arrows on the board.
 */
export function connectorGeometry(
  from: Box,
  to: Box,
  connector: Shape,
  place: ConnectorPlace = placeAlone(from, to, connector)
): ConnectorGeometry {
  const { points, bend } = connector.route === 'elbow'
    ? elbowGeometry(from, to, connector, place as Place)
    : { points: straightPath(from, to, place, place.lane ?? 0), bend: undefined };
  // Labels sit on the longest stretch, where they cover the least of the arrow.
  let best = 0;
  let label = points[0];
  for (let i = 1; i < points.length; i++) {
    const length = Math.hypot(points[i].x - points[i - 1].x, points[i].y - points[i - 1].y);
    if (length > best + 0.01) {
      best = length;
      label = { x: (points[i].x + points[i - 1].x) / 2, y: (points[i].y + points[i - 1].y) / 2 };
    }
  }
  return { points, label, ...(bend ? { bend } : {}) };
}

/** Sideways offsets that keep several arrows between the same two elements apart. */
function connectorLanes(connectors: readonly Connector[]): Map<string, number> {
  const pairs = new Map<string, Connector[]>();
  for (const c of connectors) {
    const key = [c.from, c.to].sort().join('\n');
    const list = pairs.get(key);
    if (list) list.push(c);
    else pairs.set(key, [c]);
  }
  const lanes = new Map<string, number>();
  for (const list of pairs.values()) {
    if (list.length < 2) continue;
    list.forEach((c, i) => {
      const offset = (i - (list.length - 1) / 2) * LANE;
      // A straight arrow's sideways direction flips with its heading.
      lanes.set(c.id, c.route === 'straight' && c.from > c.to ? -offset : offset);
    });
  }
  return lanes;
}

// ---- Where arrows meet their elements ----

type Shape = Pick<Connector, 'route' | 'fromSide' | 'toSide' | 'fromAt' | 'toAt' | 'bend'>;
type End = 'from' | 'to';

/** Where an arrow meets its two elements, given the other arrows there. */
export interface ConnectorPlace {
  fromSide?: ConnectorSide;
  toSide?: ConnectorSide;
  /** Coordinate along each side: y on the left and right, x on the top and bottom. */
  from?: number;
  to?: number;
  /** Order among the arrows sharing a side, centred on 0, and how many there are. */
  rank?: number;
  sharing?: number;
  /** Sideways offset for a straight arrow that shares both its elements with another. */
  lane?: number;
}
type Place = ConnectorPlace & { fromSide: ConnectorSide; toSide: ConnectorSide };
type Wanted = Place & { from: number; to: number; fixedFrom: boolean; fixedTo: boolean };

/** Where both ends would go if no other arrow were there. */
function wanted(from: Box, to: Box, sides: { fromSide: ConnectorSide; toSide: ConnectorSide }, c: Pick<Connector, 'fromAt' | 'toAt'>): Wanted {
  const { fromSide, toSide } = sides;
  const pinned = (box: Box, side: ConnectorSide, at?: number) => {
    if (at === undefined || isDecision(box)) return undefined;
    const [lo, hi] = span(box, side);
    return onSide(box, side, lo + at * (hi - lo));
  };
  const [pinFrom, pinTo] = [pinned(from, fromSide, c.fromAt), pinned(to, toSide, c.toAt)];
  let a = pinFrom ?? middle(from, fromSide);
  let b = pinTo ?? middle(to, toSide);
  if (toSide === OPPOSITE[fromSide]) {
    // A box is often much wider than what it joins, so arrows meet it straight across.
    const roomy = (box: Box) => elementKind(box) === 'box';
    const [lo, hi] = [Math.max(span(from, fromSide)[0], span(to, toSide)[0]) + CORNER, Math.min(span(from, fromSide)[1], span(to, toSide)[1]) - CORNER];
    if (lo <= hi) {
      if (roomy(from) && roomy(to) && pinFrom === undefined && pinTo === undefined) a = b = (lo + hi) / 2;
      else if (roomy(from) && pinFrom === undefined && b >= lo && b <= hi) a = b;
      else if (roomy(to) && pinTo === undefined && a >= lo && a <= hi) b = a;
    }
  }
  return {
    fromSide, toSide, from: a, to: b,
    fixedFrom: pinFrom !== undefined || isDecision(from), fixedTo: pinTo !== undefined || isDecision(to),
  };
}

/** Join facing sides that are nearly level by one straight run, not a tiny step. */
function level(from: Box, to: Box, w: Wanted, crowdedFrom = false, crowdedTo = false): Wanted {
  const apart = Math.abs(w.from - w.to);
  if (w.toSide !== OPPOSITE[w.fromSide] || apart < 0.01 || (w.fixedFrom && w.fixedTo)) return w;
  const reach = (crowded: boolean) => (crowded ? SPREAD / 2 : ALIGN);
  const lo = Math.max(span(from, w.fromSide)[0], span(to, w.toSide)[0]);
  const hi = Math.min(span(from, w.fromSide)[1], span(to, w.toSide)[1]);
  if (lo > hi) return w;
  // An end that is fixed, or has neighbours, stays. The other one comes to it.
  const target = w.fixedFrom || (crowdedFrom && !crowdedTo && !w.fixedTo) ? w.from
    : w.fixedTo || (crowdedTo && !crowdedFrom) ? w.to
      : (w.from + w.to) / 2;
  const moving = target === w.from ? crowdedTo : target === w.to ? crowdedFrom : crowdedFrom || crowdedTo;
  if (apart > reach(moving)) return w;
  const at = clamp(target, lo, hi);
  if ((w.fixedFrom && at !== w.from) || (w.fixedTo && at !== w.to)) return w;
  return { ...w, from: at, to: at };
}

function placeAlone(from: Box, to: Box, c: Shape): ConnectorPlace {
  if (c.route === 'elbow') return level(from, to, wanted(from, to, elbowSides(from, to, c), c));
  return straightPlace(from, to, c);
}

function straightPlace(from: Box, to: Box, c: Shape): ConnectorPlace {
  // Only the sides that were picked: otherwise a straight arrow points at the other element.
  const w = wanted(from, to, { fromSide: c.fromSide ?? 'right', toSide: c.toSide ?? 'left' }, c);
  return {
    ...(c.fromSide ? { fromSide: c.fromSide, from: w.from } : {}),
    ...(c.toSide ? { toSide: c.toSide, to: w.to } : {}),
  };
}

/** Nearest places to the wanted ones that keep their order, are `step` apart and fit between lo and hi. */
function spaceOut(places: number[], step: number, lo: number, hi: number): number[] {
  const pools: Array<{ sum: number; count: number }> = [];
  places.forEach((at, i) => {
    pools.push({ sum: at - i * step, count: 1 });
    while (pools.length > 1) {
      const [a, b] = pools.slice(-2);
      if (a.sum / a.count <= b.sum / b.count) break;
      pools.splice(-2, 2, { sum: a.sum + b.sum, count: a.count + b.count });
    }
  });
  const max = hi - (places.length - 1) * step;
  return pools.flatMap(({ sum, count }) => Array<number>(count).fill(clamp(sum / count, lo, max))).map((at, i) => at + i * step);
}

/** Sides chosen for an elbow with one fixed side take a search, so keep them until something moves. */
const chosenSides = new WeakMap<Connector, { from: Box; to: Box; sides: ReturnType<typeof elbowSides> }>();

/**
 * Where every arrow meets its elements. Arrows on the same side are spaced out in the order
 * of what they lead to, so they neither overlap nor cross right away. An end with `fromAt` or
 * `toAt` stays there. Diamonds are met at their points.
 */
export function connectorPlaces(
  elements: readonly (Box & { id: string })[], connectors: readonly Connector[]
): Map<string, ConnectorPlace> {
  const byId = new Map(elements.map((e) => [e.id, e]));
  const lanes = connectorLanes(connectors);
  const places = new Map<string, ConnectorPlace>();
  const elbows = new Map<string, Wanted>();
  type Entry = { c: Connector; end: End; place: Partial<Wanted>; toward: number };
  const groups = new Map<string, { box: Box; side: ConnectorSide; entries: Entry[] }>();

  for (const c of connectors) {
    const from = byId.get(c.from);
    const to = byId.get(c.to);
    if (!from || !to) continue;
    let place: Partial<Wanted>;
    if (c.route === 'elbow') {
      let chosen = chosenSides.get(c);
      if (chosen?.from !== from || chosen.to !== to) {
        chosen = { from, to, sides: elbowSides(from, to, c) };
        chosenSides.set(c, chosen);
      }
      const w = wanted(from, to, chosen.sides, c);
      elbows.set(c.id, w);
      place = w;
    } else {
      place = { ...straightPlace(from, to, c), fixedFrom: c.fromAt !== undefined, fixedTo: c.toAt !== undefined };
      if (lanes.has(c.id)) place.lane = lanes.get(c.id);
    }
    places.set(c.id, place);
    for (const [end, box, other] of [['from', from, to], ['to', to, from]] as const) {
      const side = place[`${end}Side`];
      if (!side) continue;
      // Arrows meet a diamond at its point, unless two of them join the same two elements.
      const key = `${c[end]}\n${side}${isDecision(box) ? `\n${c[end === 'from' ? 'to' : 'from']}` : ''}`;
      const group = groups.get(key) ?? { box, side, entries: [] };
      group.entries.push({ c, end, place, toward: middle(other, side) });
      groups.set(key, group);
    }
  }

  const crowded = new Set<string>();
  const joined = new Map(connectors.map((c) => [c.id, c]));
  for (const { box, side, entries } of groups.values()) {
    const total = entries.length;
    if (total < 2) continue;
    entries.sort((a, b) => a.toward - b.toward || (a.c.id < b.c.id ? -1 : 1));
    const [lo, hi] = [span(box, side)[0] + CORNER, span(box, side)[1] - CORNER];
    const pinned = (e: Entry) => !isDecision(box) && e.place[e.end === 'from' ? 'fixedFrom' : 'fixedTo'];
    const taken = entries.filter(pinned).map((e) => e.place[e.end]!);
    const free = entries.filter((e) => !pinned(e));
    const step = Math.min(isDecision(box) ? LANE : SPREAD, Math.max(0, hi - lo) / total);
    spaceOut(free.map((e) => e.place[e.end]!), step, lo, hi).forEach((at, i) => {
      // Make way for ends people put in place themselves.
      const clash = taken.find((t) => Math.abs(t - at) < step * 0.75);
      if (clash !== undefined) at = at < clash || clash + step > hi ? clash - step : clash + step;
      free[i].place[free[i].end] = clamp(at, lo, hi);
    });
    entries.sort((a, b) => a.place[a.end]! - b.place[b.end]!);
    entries.forEach(({ c, end, place }, i) => {
      crowded.add(`${c.id}\n${end}`);
      if (total > (place.sharing ?? 1)) {
        place.sharing = total;
        place.rank = i - (total - 1) / 2;
      }
    });
  }
  for (const [id, w] of elbows) {
    const c = joined.get(id)!;
    const { fixedFrom: _f, fixedTo: _t, ...place } = level(byId.get(c.from)!, byId.get(c.to)!, w,
      crowded.has(`${id}\nfrom`), crowded.has(`${id}\nto`));
    places.set(id, place);
  }
  return places;
}

/** How far along a side a point is, or undefined close to the middle, where arrows space themselves out. */
export function placeOnSide(box: Box, side: ConnectorSide, p: Point): number | undefined {
  if (isDecision(box)) return undefined;
  const [lo, hi] = span(box, side);
  const at = horizontal(side) ? p.y : p.x;
  if (Math.abs(at - (lo + hi) / 2) < CORNER / 2) return undefined;
  return Math.min(1, Math.max(0, (at - lo) / (hi - lo)));
}

/** The side a point was dropped near, or undefined in the middle, where the arrow picks its own. */
export function sideAtPoint(box: Box, p: Point): ConnectorSide | undefined {
  const dx = (p.x - (box.x + box.width / 2)) / Math.max(1, box.width / 2);
  const dy = (p.y - (box.y + box.height / 2)) / Math.max(1, box.height / 2);
  if (Math.max(Math.abs(dx), Math.abs(dy)) < 0.65) return undefined;
  if (Math.abs(dx) > Math.abs(dy)) return dx > 0 ? 'right' : 'left';
  return dy > 0 ? 'bottom' : 'top';
}
