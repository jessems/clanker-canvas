import { describe, expect, it } from 'vitest';
import { snapMove, snapResize } from '@clanker-canvas/core';

const other = { x: 100, y: 100, width: 200, height: 150 };

describe('alignment snapping', () => {
  it('snaps left edges and shows a vertical guide spanning both notes', () => {
    const r = snapMove({ x: 104, y: 400, width: 200, height: 150 }, [other], 6);
    expect(r.dx).toBe(-4);
    const v = r.guides.filter((g) => g.axis === 'x');
    expect(v.map((g) => g.pos).sort((a, b) => a - b)).toEqual([100, 200, 300]);
    expect(v[0].start).toBe(100);
    expect(v[0].end).toBe(550);
  });

  it('snaps centres and edges to the nearest candidate only within threshold', () => {
    const r = snapMove({ x: 500, y: 120, width: 100, height: 100 }, [other], 6);
    // centre 170 vs other's centre 175 → +5
    expect(r.dy).toBe(5);
    expect(r.dx).toBe(0);
    expect(r.guides.some((g) => g.axis === 'y' && g.pos === 175)).toBe(true);
    expect(r.guides.some((g) => g.axis === 'x')).toBe(false);
  });

  it('does not snap beyond the threshold', () => {
    const r = snapMove({ x: 120, y: 400, width: 50, height: 50 }, [other], 6);
    expect(r).toEqual({ dx: 0, dy: 0, guides: [], spacing: [] });
  });

  it('snaps edge-to-edge (right edge to left edge)', () => {
    const r = snapMove({ x: -97, y: 600, width: 200, height: 50 }, [other], 6);
    expect(r.dx).toBe(-3);
  });

  it('snaps the resized right/bottom edges', () => {
    const r = snapResize({ x: 100, y: 400, width: 197, height: 80 }, [other], 6);
    expect(r.dw).toBe(3);
    expect(r.guides).toHaveLength(1);
    expect(r.guides[0]).toMatchObject({ axis: 'x', pos: 300 });
  });

  it('centres a note between two neighbours in the same row', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const b = { x: 400, y: 0, width: 100, height: 100 };
    // ideal x = 200 (gaps of 100 each); start 4px off
    const r = snapMove({ x: 204, y: 300 - 290, width: 100, height: 100 }, [a, b], 6);
    expect(r.dx).toBe(-4);
    const gaps = r.spacing.filter((g) => g.axis === 'x').map((g) => g.to - g.from);
    expect(gaps).toEqual([100, 100]);
  });

  it('repeats an existing gap from a nearby pair', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const b = { x: 140, y: 0, width: 100, height: 100 }; // gap 40
    // place to the right of b with gap 43 → snap to 40
    const r = snapMove({ x: 283, y: 5, width: 100, height: 100 }, [a, b], 6);
    expect(r.dx).toBe(-3);
    const xs = r.spacing.filter((g) => g.axis === 'x');
    expect(xs).toHaveLength(2);
    expect(xs.every((g) => g.to - g.from === 40)).toBe(true);
  });

  it('works vertically and ignores notes outside the column', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const b = { x: 0, y: 130, width: 100, height: 100 }; // gap 30
    const far = { x: 900, y: 255, width: 100, height: 100 }; // not in column
    const r = snapMove({ x: 0, y: 262, width: 100, height: 100 }, [a, b, far], 6);
    expect(r.dy).toBe(-2);
    expect(r.spacing.filter((g) => g.axis === 'y').every((g) => g.to - g.from === 30)).toBe(true);
  });

  it('shows no spacing cues when gaps differ', () => {
    const a = { x: 0, y: 0, width: 100, height: 100 };
    const r = snapMove({ x: 300, y: 0, width: 100, height: 100 }, [a], 6);
    expect(r.spacing).toEqual([]);
  });
});
