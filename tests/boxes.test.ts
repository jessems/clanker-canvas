import { describe, expect, it } from 'vitest';
import {
  boardGuidance, computeBoardDiff, createBoard, detectSpatialClusters, isInside, layoutConstellation, mutateBoardNotes,
  type StickyNote,
} from '@clanker-canvas/core';

const el = (id: string, x: number, y: number, extra: Partial<StickyNote> = {}): StickyNote => ({
  id, text: id, x, y, width: 220, height: 160, color: 'yellow', zIndex: 1, createdAt: 0, updatedAt: 0, ...extra,
});
const box = (id: string, x: number, y: number, width: number, height: number) => el(id, x, y, { kind: 'box', width, height });
const find = (notes: StickyNote[], id: string) => notes.find((n) => n.id === id)!;

describe('boxes', () => {
  it('fits around named elements in any layout, and rejects unknown ones', () => {
    const laid = layoutConstellation([
      { id: 'plan', kind: 'box', text: 'Planning', around: ['a', 'b'] },
      { id: 'a', text: 'A', group: 'Planning' }, { id: 'b', text: 'B', group: 'Planning' }, { id: 'c', text: 'C', group: 'Doing' },
    ], 'flow');
    const plan = find(laid, 'plan');
    expect(plan.color).toBe('sand');
    expect(['a', 'b', 'c'].map((id) => isInside(find(laid, id), plan))).toEqual([true, true, false]);
    expect(() => layoutConstellation([{ kind: 'box', text: 'X', around: ['nope'] }], 'flow')).toThrow(/nope/);
  });

  it('never pushes contents out, and grows when contents were moved down or are taller', () => {
    const laid = layoutConstellation([
      { id: 'x', kind: 'box', text: 'X', x: 0, y: 0, width: 300, height: 340 },
      { id: 'a', text: 'A', x: 30, y: 52 }, { id: 'b', text: 'B', x: 30, y: 180 },
    ], 'freeform');
    expect(find(laid, 'a')).toMatchObject({ x: 30, y: 52 });
    expect(find(laid, 'x')).toMatchObject({ x: 0, y: 0, width: 300 });
    expect(isInside(find(laid, 'b'), find(laid, 'x'))).toBe(true);
  });

  it('is not an overlap, and is described with its contents', () => {
    const board = createBoard();
    const before = board.captureBaseline();
    board.mutateNotes({ add: [{ id: 'a', text: 'Idea', x: 100, y: 100 }, { id: 'x', kind: 'box', text: 'Phase 1', around: ['a'] }] });
    const state = board.getState();
    const spatial = detectSpatialClusters(state.notes);
    expect(boardGuidance(state, spatial)).toEqual([]);
    expect(spatial.clusters).toHaveLength(1);
    expect(spatial.summary).toMatch(/Box "Phase 1" at .* containing "Idea"/);
    expect(computeBoardDiff(before, state).summary).toContain('box "Phase 1"');
  });

  it('carries its contents when an agent moves it, but not when it is refitted', () => {
    const notes = [box('x', 0, 0, 600, 400), el('a', 30, 60), el('b', 300, 60), el('out', 500, 60)];
    const moved = mutateBoardNotes(notes, { update: [{ id: 'x', x: 1000 }, { id: 'b', x: 1310 }] }).notes;
    expect(['x', 'a', 'b', 'out'].map((id) => find(moved, id).x)).toEqual([1000, 1030, 1310, 500]);
    const refit = mutateBoardNotes(notes, { update: [{ id: 'x', x: -100, width: 700 }] }).notes;
    expect(find(refit, 'a').x).toBe(30);
    expect(mutateBoardNotes(notes, { deleteIds: ['x'] }).notes).toHaveLength(3);
  });

  it('adds a note inside the box of the note it goes beside', () => {
    const { notes, addedIds } = mutateBoardNotes([box('x', 0, 0, 600, 400), el('a', 30, 60)], { add: [{ text: 'New', nearNoteId: 'a' }] });
    expect(isInside(find(notes, addedIds[0]), find(notes, 'x'))).toBe(true);
  });

  it('keeps contents together when the board is arranged, nested boxes included', () => {
    const board = createBoard({ initialNotes: [
      { id: 'a', text: 'A', x: 0, y: 0 }, { id: 'c', text: 'C', x: 900, y: 0 }, { id: 'b', text: 'B', x: 0, y: 200 },
      { id: 'in', kind: 'box', text: 'In', around: ['a', 'b'] }, { id: 'out', kind: 'box', text: 'Out', around: ['in'] },
    ] });
    for (const layout of ['columns', 'clusters', 'flow'] as const) {
      board.arrangeNotes({ layout });
      const { notes } = board.getState();
      expect(['a', 'b', 'c'].map((id) => isInside(find(notes, id), find(notes, 'in'))), layout).toEqual([true, true, false]);
      expect(isInside(find(notes, 'in'), find(notes, 'out')), layout).toBe(true);
      expect(isInside(find(notes, 'c'), find(notes, 'out')), layout).toBe(false);
    }
  });
});
