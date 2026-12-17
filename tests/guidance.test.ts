import { describe, expect, it } from 'vitest';
import { createBoard } from '@clanker-canvas/core';

describe('board guidance', () => {
  it('leaves a normal sorting grid and an empty board alone', () => {
    expect(createBoard().getAgentContext().guidance).toEqual([]);
    const board = createBoard({
      layout: 'grid',
      initialNotes: Array.from({ length: 12 }, (_, i) => ({ text: 'Card ' + i })),
    });
    expect(board.getAgentContext().guidance).toEqual([]);
  });

  it('counts long notes without copying their contents into instructions', () => {
    const board = createBoard({ initialNotes: [
      { text: '   example  \n'.repeat(30) },
      { text: '   private  \n'.repeat(31) },
      { text: '\t    ' },
    ] });
    const { guidance } = board.getAgentContext();
    expect(guidance).toEqual([expect.stringContaining('1 note exceeds 30 words')]);
    expect(guidance[0]).not.toContain('private');
  });

  it('reports overlapping elements without moving them', () => {
    const board = createBoard({ initialNotes: [{ id: 'a', text: 'A', x: 0, y: 0 }, { id: 'b', text: 'B', x: 400, y: 0 }] });
    board.updateNote('b', { x: 100, y: 50 });
    const { guidance } = board.getAgentContext();
    expect(guidance).toContainEqual(expect.stringContaining('1 pair of elements overlaps'));
    expect(board.getState().notes.find((n) => n.id === 'b')).toMatchObject({ x: 100, y: 50 });
  });

  it('detects local crowding despite distant outliers and preserves manual positions', () => {
    const board = createBoard({ initialNotes: [
      ...Array.from({ length: 6 }, (_, i) => ({
        id: 'item' + i, text: 'Observation', x: (i % 3) * 224, y: Math.floor(i / 3) * 164,
        width: 220, height: 160,
      })),
      { id: 'outlier', text: 'Other', x: 2000, y: 0 },
    ] });
    expect(board.getAgentContext().guidance).toEqual([expect.stringContaining('tightly packed')]);
    const before = board.captureBaseline();
    board.updateNote('item1', { x: 2100, y: 180 });
    const state = board.getState();
    const { guidance } = board.getAgentContext(before);
    expect(guidance).toEqual([expect.stringContaining('1 note moved. 2 spatial groups')]);
    expect(board.getAgentContext(before).guidance).toEqual(guidance);
    expect(board.getState()).toBe(state);
    expect(board.getAgentContext(board.captureBaseline()).guidance).toEqual([]);
  });
});
