import { describe, expect, it } from 'vitest';
import {
  clampElementDimensions, computeBoardDiff, captureBaseline, createBoard, detectSpatialClusters,
  elementKind, layoutConstellation, LINE_ELEMENT_HEIGHT, mutateBoardNotes,
  type StickyNote,
} from '@clanker-canvas/core';

const note = (id: string, x: number, y: number, text = id): StickyNote => ({
  id, text, x, y, width: 220, height: 160, color: 'yellow', zIndex: 1, createdAt: 0, updatedAt: 0,
});

describe('board element kinds (note, text, line)', () => {
  it('treats elements without a kind as sticky notes', () => {
    expect(elementKind({})).toBe('note');
    expect(elementKind({ kind: 'bogus' })).toBe('note');
    expect(elementKind({ kind: 'line' })).toBe('line');
  });

  it('clamps size per kind: lines have a fixed height and can be very wide', () => {
    expect(clampElementDimensions('line', 5000, 400)).toEqual({ width: 5000, height: LINE_ELEMENT_HEIGHT });
    expect(clampElementDimensions('text', 40, 10)).toEqual({ width: 80, height: 32 });
    expect(clampElementDimensions('note', 40, 10)).toEqual({ width: 150, height: 100 });
  });

  it('places a line without coordinates below the content, spanning it', () => {
    const laid = layoutConstellation([
      { text: 'Search', group: 'Find' },
      { text: 'Filter', group: 'Find' },
      { text: 'Pay', group: 'Buy' },
      { kind: 'line', text: 'Release 1' },
    ], 'columns');
    const line = laid.find((e) => e.kind === 'line')!;
    const notes = laid.filter((e) => !e.kind);
    expect(notes).toHaveLength(3);
    expect(line.y).toBeGreaterThan(Math.max(...notes.map((n) => n.y + n.height)));
    expect(line.x).toBeLessThan(Math.min(...notes.map((n) => n.x)));
    expect(line.x + line.width).toBeGreaterThan(Math.max(...notes.map((n) => n.x + n.width)));
    expect(line.height).toBe(LINE_ELEMENT_HEIGHT);
  });

  it('keeps explicit coordinates for labels and lines in structured layouts', () => {
    const laid = layoutConstellation([
      { text: 'A' },
      { kind: 'text', text: 'Backbone', x: 10, y: 20 },
      { kind: 'line', text: 'MVP', x: 0, y: 600, width: 2000 },
    ], 'grid');
    expect(laid.find((e) => e.kind === 'text')).toMatchObject({ x: 10, y: 20 });
    expect(laid.find((e) => e.kind === 'line')).toMatchObject({ x: 0, y: 600, width: 2000 });
  });

  it('adds labels and lines through mutations, keeping notes free of a kind field', () => {
    const { notes, addedIds } = mutateBoardNotes([note('a', 0, 0)], {
      add: [{ kind: 'line', text: 'Release 2' }, { kind: 'text', text: 'Activities', x: 0, y: -80 }, { text: 'Plain note' }],
    });
    const added = notes.filter((n) => addedIds.includes(n.id));
    expect(added.map((n) => n.kind ?? 'note')).toEqual(['line', 'text', 'note']);
    expect('kind' in added[2]).toBe(false);
    expect(added[0].y).toBeGreaterThan(160);
  });

  it('keeps lines and labels out of clusters but lists them for the agent', () => {
    // Two note groups far apart, bridged by one long line: still two clusters.
    const elements: StickyNote[] = [
      note('a', 0, 0), note('b', 1400, 0),
      { ...note('l', -40, 200, 'Release 1'), kind: 'line', width: 1700, height: LINE_ELEMENT_HEIGHT },
      { ...note('t', 0, -60, 'Backbone'), kind: 'text', width: 260, height: 44 },
    ];
    const spatial = detectSpatialClusters(elements);
    expect(spatial.clusters).toHaveLength(2);
    expect(spatial.summary).toContain('Labels and lines (top to bottom):');
    expect(spatial.summary).toMatch(/Text label "Backbone" at y -60[\s\S]*Line "Release 1" at y 200, x -40–1660/);
  });

  it('names labels and lines by kind in diffs', () => {
    const board = createBoard({ initialNotes: [{ id: 'a', text: 'Note', x: 0, y: 0 }] });
    const base = board.captureBaseline();
    board.mutateNotes({ add: [{ id: 'l1', kind: 'line', text: 'MVP' }, { id: 't1', kind: 'text', text: 'Steps', x: 0, y: -60 }] });
    const added = computeBoardDiff(base, board.getState());
    expect(added.summary).toContain('line "MVP"');
    expect(added.summary).toContain('text label "Steps"');

    const mid = captureBaseline(board.getState());
    board.updateNote('l1', { y: 900, width: 3000, height: 200 });
    board.deleteNotes(['t1']);
    const state = board.getState();
    expect(state.notes.find((n) => n.id === 'l1')).toMatchObject({ width: 3000, height: LINE_ELEMENT_HEIGHT });
    const diff = computeBoardDiff(mid, state);
    expect(diff.updated[0]).toMatchObject({ id: 'l1', kind: 'line' });
    expect(diff.summary).toContain('line "MVP" (moved');
    expect(diff.deleted[0]).toMatchObject({ id: 't1', kind: 'text' });
    expect(diff.summary).toContain('Deleted 1 note: text label "Steps"');
  });
});

describe('story map template', () => {
  it('lays out a backbone, stories and release lines without overlaps', async () => {
    const { findTemplate } = await import('@clanker-canvas/core');
    const t = findTemplate('story-map')!;
    expect(t).toBeDefined();
    const els = layoutConstellation(t.elements, 'freeform');
    const lines = els.filter((e) => elementKind(e) === 'line');
    expect(lines.map((l) => l.text)).toEqual(['Release 1 · MVP', 'Release 2', 'Later']);
    expect(els.filter((e) => e.color === 'coral')).toHaveLength(4);
    expect(els.filter((e) => e.color === 'sky')).toHaveLength(8);
    // Every element keeps its template coordinates, and no two elements overlap.
    els.forEach((e, i) => {
      expect([e.x, e.y]).toEqual([t.elements[i].x, t.elements[i].y]);
      for (const o of els.slice(i + 1)) {
        const overlap = e.x < o.x + o.width && o.x < e.x + e.width && e.y < o.y + o.height && o.y < e.y + e.height;
        expect(overlap, `${e.text} overlaps ${o.text}`).toBe(false);
      }
    });
    // Each story sits below the first line and inside a step's column.
    const stepXs = new Set(els.filter((e) => e.color === 'sky').map((e) => e.x));
    for (const s of els.filter((e) => e.color === 'yellow')) {
      expect(s.y).toBeGreaterThan(lines[0].y);
      expect(stepXs.has(s.x)).toBe(true);
    }
    expect(findTemplate('nope')).toBeUndefined();
  });
});
