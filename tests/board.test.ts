import { describe, expect, it, vi } from 'vitest';
import { createBoard } from '@clanker-canvas/core';

const seed = [{ id: 'a', text: 'First', x: 12, y: 20 }];

describe('local canvas', () => {
  it('round-trips a snapshot without reflow and keeps independent read baselines', () => {
    const board = createBoard({ initialNotes: seed });
    const before = board.captureBaseline();
    board.updateNote('a', { text: 'Edited', color: 'mint' });
    const afterText = board.captureBaseline();
    board.updateNote('a', { x: 360 });
    const context = board.getAgentContext(before);
    expect(context.diff.updated[0].changes).toMatchObject({
      text: { from: 'First', to: 'Edited' }, moved: { dx: 348 },
    });
    expect(context.spatial.clusters[0].noteIds).toEqual(['a']);
    expect(context.summary).toContain('Edited');
    expect(board.getAgentContext(afterText).diff.updated[0].changes.text).toBeUndefined();
    expect(board.getAgentContext().diff).toEqual(context.diff);
    const initialState = JSON.parse(JSON.stringify(context.board));
    const restored = createBoard({ initialState });
    expect(restored.getState()).toEqual(board.getState());
    expect(restored.getAgentContext().diff.hasChanges).toBe(false);
    restored.deleteNotes(['a']);
    expect(restored.getAgentContext().diff.deleted[0].text).toBe('Edited');
    expect(board.getState().notes).toHaveLength(1);
  });

  it('groups previews into one undo step and only commits once', () => {
    const board = createBoard({ initialNotes: seed });
    const commit = vi.fn();
    const stop = board.onCommit(commit);
    const initial = board.getState();
    board.pushHistory();
    for (const x of [100, 120]) {
      board.updateNote('a', { x }, { recordHistory: false, persist: false });
    }
    expect(commit).not.toHaveBeenCalled();
    board.updateNote('a', { x: 120 }, { recordHistory: false });
    expect(commit).toHaveBeenCalledTimes(1);
    expect(board.getState().revision).toBe(initial.revision + 1);
    board.undo();
    expect(board.getState().notes).toEqual(initial.notes);
    expect(board.canUndo).toBe(false);
    board.redo();
    expect(board.getState().notes[0].x).toBe(120);
    board.undo();
    board.setTitle('Fresh branch');
    expect(board.canRedo).toBe(false);
    stop();
    board.setTitle('New title');
    expect(commit).toHaveBeenCalledTimes(5);
  });

  it('rejects duplicate IDs atomically and never echoes remote state', () => {
    const board = createBoard({ initialNotes: seed });
    const commit = vi.fn();
    const listener = vi.fn();
    board.onCommit(commit);
    board.subscribe(listener);
    expect(() => board.mutateNotes({ add: seed })).toThrow(/duplicate/i);
    expect(() => board.replaceBoard({ notes: [...seed, ...seed] })).toThrow(/duplicate/i);
    expect(board.canUndo).toBe(false);
    board.receive({ ...board.getState(), title: 'Remote' });
    expect(listener).toHaveBeenCalledTimes(1);
    expect(commit).not.toHaveBeenCalled();
    expect(board.getState().title).toBe('Remote');
  });
});
