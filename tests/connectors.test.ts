import { describe, expect, it } from 'vitest';
import {
  connectorGeometry, connectorPlaces, CONNECTOR_SIDES, createBoard, computeBoardDiff, layoutConstellation,
  mutateBoardNotes, normalizeConnectors, patchConnector, makeConnector, placeOnSide, sideAtPoint,
  type Box, type Connector, type Point, type StickyNote,
} from '@clanker-canvas/core';

const box = (x: number, y: number, width = 220, height = 160): Box => ({ x, y, width, height });
const note = (id: string, x = 0, y = 0): StickyNote => ({
  id, text: id.toUpperCase(), x, y, width: 220, height: 160, color: 'yellow', zIndex: 1, createdAt: 0, updatedAt: 0,
});
const arrow = (from: string, to: string, extra: Partial<Connector> = {}): Connector => ({
  id: `${from}-${to}`, from, to, route: 'straight', createdAt: 0, updatedAt: 0, ...extra,
});
const rightAngled = (points: Point[]) =>
  points.slice(1).every((p, i) => Math.abs(p.x - points[i].x) < 0.01 || Math.abs(p.y - points[i].y) < 0.01);
const enters = (points: Point[], b: Box) => points.slice(1).some((p, i) => {
  const a = points[i];
  return Math.max(a.x, p.x) > b.x + 0.5 && Math.min(a.x, p.x) < b.x + b.width - 0.5
    && Math.max(a.y, p.y) > b.y + 0.5 && Math.min(a.y, p.y) < b.y + b.height - 0.5;
});

describe('connector geometry', () => {
  it('runs straight arrows edge to edge and follows a moved element', () => {
    const { points } = connectorGeometry(box(0, 0), box(400, 0), arrow('a', 'b'));
    expect(points).toHaveLength(2);
    expect(points[0]).toMatchObject({ x: 223, y: 80 });
    expect(points[1]).toMatchObject({ x: 395, y: 80 });
    const below = connectorGeometry(box(0, 0), box(0, 400), arrow('a', 'b')).points;
    expect(below[0]).toMatchObject({ x: 110, y: 163 });
    expect(below[1]).toMatchObject({ x: 110, y: 395 });
  });

  it('turns only at right angles, around both elements, for every pair of sides', () => {
    const places = [box(400, 0), box(400, 300), box(0, 400), box(-420, -300), box(260, 40), box(150, 260, 400, 100), box(-60, -400)];
    for (const to of places) {
      for (const fromSide of [undefined, ...CONNECTOR_SIDES]) {
        for (const toSide of [undefined, ...CONNECTOR_SIDES]) {
          const { points } = connectorGeometry(box(0, 0), to, { route: 'elbow', fromSide, toSide });
          const name = `${JSON.stringify(to)} ${fromSide} ${toSide}`;
          expect(rightAngled(points), name).toBe(true);
          expect(enters(points, box(0, 0)), name).toBe(false);
          expect(enters(points, to), name).toBe(false);
          expect(points.length, name).toBeLessThanOrEqual(7);
        }
      }
    }
  });

  it('turns halfway between diagonal elements and stays level between nearly level ones', () => {
    const { points, bend } = connectorGeometry(box(0, 0), box(420, 300), { route: 'elbow' });
    expect(points.map((p) => [p.x, p.y])).toEqual([[223, 80], [320, 80], [320, 380], [415, 380]]);
    expect(bend?.axis).toBe('x');
    expect(connectorGeometry(box(0, 0, 220, 160), box(400, 0, 220, 190), { route: 'elbow' }).points).toHaveLength(2);
  });

  it('moves the turn by the bend, keeping room for the arrowhead', () => {
    const at = (bend: number) => connectorGeometry(box(0, 0), box(420, 300), { route: 'elbow', bend }).points;
    expect(at(40)[1].x).toBe(360);
    expect(at(40)[2].x).toBe(360);
    expect(at(5000)[1].x).toBeLessThan(415);
    expect(at(-5000)[1].x).toBeGreaterThan(223);
    expect(rightAngled(at(5000))).toBe(true);
  });

  it('loops back below a row when both sides are the bottom', () => {
    const { points } = connectorGeometry(box(600, 0), box(0, 0), { route: 'elbow', fromSide: 'bottom', toSide: 'bottom' });
    expect(points).toHaveLength(4);
    expect(points[1].y).toBeGreaterThan(160);
    expect(points[3].y).toBeGreaterThan(160);
  });

  it('keeps arrows between the same two elements apart', () => {
    const pair = [arrow('a', 'b'), arrow('b', 'a')];
    const [a, b] = [note('a'), note('b', 400)];
    for (const route of ['straight', 'elbow'] as const) {
      const both = pair.map((c) => ({ ...c, route }));
      const places = connectorPlaces([a, b], both);
      const there = connectorGeometry(a, b, both[0], places.get('a-b')).points;
      const back = connectorGeometry(b, a, both[1], places.get('b-a')).points;
      expect(Math.abs(there[0].y - back[0].y), route).toBeGreaterThanOrEqual(18);
      expect(there, route).toHaveLength(2);
    }
  });

  const draw = (notes: StickyNote[], arrows: Connector[]) => {
    const places = connectorPlaces(notes, arrows);
    const at = (id: string) => notes.find((n) => n.id === id)!;
    return arrows.map((c) => connectorGeometry(at(c.from), at(c.to), c, places.get(c.id)).points);
  };
  const crossings = (p: Point[], q: Point[]) => p.slice(1).filter((b, i) => q.slice(1).some((d, j) => {
    const [a, c] = [p[i], q[j]];
    const within = (v: number, x: number, y: number) => v >= Math.min(x, y) - 1 && v <= Math.max(x, y) + 1;
    return within(Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)), a.x, b.x) && within(Math.max(Math.min(a.x, b.x), Math.min(c.x, d.x)), c.x, d.x)
      && within(Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)), a.y, b.y) && within(Math.max(Math.min(a.y, b.y), Math.min(c.y, d.y)), c.y, d.y);
  })).length;

  it('spaces out arrows sharing a side, without crossing or overlapping, both ways', () => {
    // Rows of four above and below: everything leaves or reaches the same side of "hub".
    const hub = note('hub', 600, 400);
    for (const y of [0, 800]) {
      const others = [0, 1, 2, 3].map((i) => note(`n${i}`, i * 400, y));
      for (const out of [true, false]) {
        const paths = draw([hub, ...others], others.map((n) => (out ? arrow('hub', n.id, { route: 'elbow' }) : arrow(n.id, 'hub', { route: 'elbow' }))));
        paths.forEach((p, i) => {
          expect(rightAngled(p)).toBe(true);
          paths.slice(i + 1).forEach((q) => expect(crossings(p, q), `${y} ${out} ${i}`).toBe(0));
        });
      }
    }
  });

  it('keeps an end where it was put, and moves the others out of its way', () => {
    const notes = [note('a'), note('b', 400, -300), note('c', 400, 300)];
    const [, pinned] = draw(notes, [arrow('a', 'b', { route: 'elbow' }), arrow('a', 'c', { route: 'elbow', fromSide: 'right', fromAt: 0.5, toSide: 'left' })]);
    const [free] = draw(notes, [arrow('a', 'b', { route: 'elbow' }), arrow('a', 'c', { route: 'elbow', fromSide: 'right', fromAt: 0.5, toSide: 'left' })]);
    expect(pinned[0].y).toBe(80);
    expect(Math.abs(free[0].y - 80)).toBeGreaterThanOrEqual(20);
    const c = makeConnector({ from: 'a', to: 'c', fromSide: 'right', fromAt: 0.25 });
    expect(patchConnector(c, { label: 'x' }).fromAt).toBe(0.25);
    expect(patchConnector(c, { fromSide: 'top' })).not.toHaveProperty('fromAt');
    expect(patchConnector(c, { fromAt: null })).toMatchObject({ fromSide: 'right' });
    expect(makeConnector({ from: 'a', to: 'c', fromAt: 0.25 })).not.toHaveProperty('fromAt');
    expect(placeOnSide(note('a'), 'top', { x: 55, y: 0 })).toBe(0.25);
    expect(placeOnSide(note('a'), 'top', { x: 112, y: 0 })).toBeUndefined();
  });

  it('meets a wide box straight across from the other element', () => {
    const wide: StickyNote = { ...note('box'), kind: 'box', width: 1500, height: 390 };
    const [down, up] = draw([wide, note('x', 1200, 600), note('y', 100, 600)],
      [arrow('box', 'x', { route: 'elbow' }), arrow('y', 'box', { route: 'elbow' })]);
    expect([down, up].map((p) => p.length)).toEqual([2, 2]);
    expect([down[0].x, up[0].x]).toEqual([1310, 210]);
  });

  it('meets a decision at its points, on its outline', () => {
    const d: StickyNote = { ...note('d'), kind: 'decision', width: 240 };
    const notes = [d, note('r', 500, 10), note('b', -100, 500), note('b2', 400, 500)];
    const [right, below, below2] = draw(notes, ['r', 'b', 'b2'].map((id) => arrow('d', id, { route: 'elbow', ...(id === 'r' ? {} : { fromSide: 'bottom' as const }) })));
    expect(right[0]).toMatchObject({ x: 243, y: 80 });
    expect(right).toHaveLength(2);
    expect([below[0], below2[0]]).toEqual([{ x: 120, y: 163 }, { x: 120, y: 163 }]);
    // A straight arrow aimed at the diamond stops at its slanted edge, not at its rectangle.
    const [slanted] = draw(notes, [arrow('d', 'b2')]);
    const off = Math.abs(slanted[0].x - 120) / 120 + Math.abs(slanted[0].y - 80) / 80;
    expect(off).toBeGreaterThan(1);
    expect(off).toBeLessThan(1.1);
  });

  it('survives overlapping elements', () => {
    for (const route of ['straight', 'elbow'] as const) {
      const { points } = connectorGeometry(box(0, 0), box(40, 30), { route });
      expect(points.every((p) => Number.isFinite(p.x) && Number.isFinite(p.y))).toBe(true);
    }
  });

  it('reads the side a point was dropped near, or none in the middle', () => {
    expect(sideAtPoint(box(0, 0), { x: 215, y: 80 })).toBe('right');
    expect(sideAtPoint(box(0, 0), { x: 110, y: 4 })).toBe('top');
    expect(sideAtPoint(box(0, 0), { x: 115, y: 84 })).toBeUndefined();
  });
});

describe('connectors on a board', () => {
  const start = () => createBoard({
    initialNotes: [{ id: 'a', text: 'A', x: 0, y: 0 }, { id: 'b', text: 'B', x: 400, y: 0 }, { id: 'c', text: 'C', x: 800, y: 0 }],
    initialConnectors: [{ id: 'ab', from: 'a', to: 'b', label: 'Yes' }],
  });

  it('stores what an arrow joins, not where, so moves never touch it', () => {
    const board = start();
    const before = board.getState().connectors;
    board.updateNote('b', { x: 900, y: 500 });
    expect(board.getState().connectors).toEqual(before);
    expect(before![0]).not.toHaveProperty('x');
  });

  it('deletes arrows with their elements and brings both back on undo', () => {
    const board = start();
    board.createConnector({ from: 'b', to: 'c', route: 'elbow' });
    board.deleteNotes(['a']);
    expect(board.getState().connectors!.map((c) => [c.from, c.to])).toEqual([['b', 'c']]);
    board.undo();
    expect(board.getState().connectors).toHaveLength(2);
    board.undo();
    expect(board.getState().connectors).toHaveLength(1);
    board.deleteConnectors(['ab']);
    expect(board.getState()).not.toHaveProperty('connectors');
    board.undo();
    expect(board.getState().connectors![0].label).toBe('Yes');
  });

  it('sends connectors with undo, so other clients drop an undone arrow', () => {
    const board = start();
    const edits: unknown[] = [];
    board.onCommit((edit) => edits.push(edit));
    board.deleteConnectors(['ab']);
    board.undo();
    board.redo();
    expect(edits).toMatchObject([
      { type: 'connector:delete', ids: ['ab'] },
      { type: 'board:sync_state', connectors: [{ id: 'ab' }] },
      { type: 'board:sync_state', connectors: [] },
    ]);
  });

  it('refuses unknown ends and self-loops, and drops invalid stored ones', () => {
    const board = start();
    expect(() => board.createConnector({ from: 'a', to: 'nope' })).toThrow('no element with ID "nope"');
    expect(() => board.createConnector({ from: 'a', to: 'a' })).toThrow('to itself');
    expect(() => createBoard({ initialNotes: [{ text: 'A' }], initialConnectors: [{ from: 'x', to: 'y' }] })).toThrow('no element');
    const notes = [note('a'), note('b')];
    expect(normalizeConnectors([arrow('a', 'b'), arrow('a', 'b'), arrow('a', 'a'), arrow('a', 'gone'), null as never], notes)).toHaveLength(1);
    expect(makeConnector({ from: 'a', to: 'b', route: 'zigzag' as never, fromSide: 'middle' as never, bend: NaN }))
      .toMatchObject({ route: 'straight' });
  });

  it('resets a moved turn when the arrow is rerouted, not when it is relabelled', () => {
    const c = arrow('a', 'b', { route: 'elbow', bend: 60, fromSide: 'right' });
    expect(patchConnector(c, { label: 'No' })).toMatchObject({ bend: 60, label: 'No', fromSide: 'right' });
    expect(patchConnector(c, { fromSide: 'auto' })).not.toHaveProperty('fromSide');
    expect(patchConnector(c, { to: 'c' })).not.toHaveProperty('bend');
    expect(patchConnector({ ...c, label: 'No' }, { label: '' })).not.toHaveProperty('label');
  });

  it('adds, updates and deletes arrows in one agent mutation, including to new notes', () => {
    const res = mutateBoardNotes([note('a'), note('b', 400)], {
      add: [{ id: 'd', text: 'Ship it?' }],
      addConnectors: [{ id: 'bd', from: 'b', to: 'd', route: 'elbow', label: 'Yes' }],
      updateConnectors: [{ id: 'a-b', label: 'then', toSide: 'top' }],
    }, [arrow('a', 'b')]);
    expect(res.connectors).toMatchObject([{ id: 'a-b', label: 'then', toSide: 'top' }, { id: 'bd', route: 'elbow' }]);
    expect(mutateBoardNotes(res.notes, { deleteIds: ['a'], deleteConnectorIds: ['bd'] }, res.connectors).connectors).toEqual([]);
    expect(() => mutateBoardNotes(res.notes, { addConnectors: [{ from: 'a', to: 'zzz' }] })).toThrow('zzz');
  });

  it('describes arrow changes by the text they join', () => {
    const board = start();
    const base = board.captureBaseline();
    board.createConnector({ from: 'b', to: 'c' });
    board.updateConnector('ab', { label: 'No' });
    const diff = computeBoardDiff(base, board.getState());
    expect(diff.hasChanges).toBe(true);
    expect(diff.summary).toBe('Added arrows: "B" → "C". Changed arrows: "A" → "B" ("No") (label).');
    expect(board.getAgentContext(base).summary).toContain('Arrows:\n- "A" → "B" ("No")\n- "B" → "C"');
    const mid = board.captureBaseline();
    board.deleteNotes(['c']);
    expect(computeBoardDiff(mid, board.getState()).summary).toContain('Deleted arrows: "B" → "C".');
    expect(computeBoardDiff(board.captureBaseline(), board.getState()).connectors).toBeUndefined();
  });

  it('keeps arrows through arranging and leaves room for them in a flow', () => {
    const board = start();
    board.updateConnector('ab', { route: 'elbow', bend: 50 });
    board.arrangeNotes({ layout: 'columns' });
    expect(board.getState().connectors).toMatchObject([{ id: 'ab', route: 'elbow', label: 'Yes' }]);
    expect(board.getState().connectors![0]).not.toHaveProperty('bend');
    const steps = [{ id: 'a', text: 'A', group: 'g' }, { id: 'b', text: 'B', group: 'g' }];
    const gap = (label?: string, joined = true) => {
      const [a, b] = layoutConstellation(steps, 'flow', undefined, joined ? [{ from: 'a', to: 'b', label }] : []);
      return b.x - a.x - a.width;
    };
    expect([gap('Yes'), gap(), gap(undefined, false)]).toEqual([108, 72, 44]);
  });
});
