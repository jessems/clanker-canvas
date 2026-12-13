import { describe, expect, it } from 'vitest';
import { captureBaseline, computeBoardDiff } from '@clanker-canvas/core';
import type { BoardState, StickyNote } from '@clanker-canvas/core';

function makeNote(overrides: Partial<StickyNote> & { id: string }): StickyNote {
  return {
    text: 'Sample note',
    x: 100,
    y: 100,
    width: 220,
    height: 160,
    color: 'yellow',
    zIndex: 1,
    createdAt: 1000,
    updatedAt: 1000,
    ...overrides,
  };
}

function makeBoard(notes: StickyNote[], title = 'UX Brainstorm', revision = 1): BoardState {
  return {
    id: 'testBoard01',
    title,
    notes,
    revision,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('computeBoardDiff', () => {
  it('reports no changes when notes are identical or jittered by 1px', () => {
    const baseBoard = makeBoard([makeNote({ id: 'n1', x: 100, y: 200 })], 'Board A', 1);
    const baseline = captureBaseline(baseBoard);

    const nextBoard = makeBoard([makeNote({ id: 'n1', x: 101, y: 199 })], 'Board A', 2);
    const diff = computeBoardDiff(baseline, nextBoard);

    expect(diff.hasChanges).toBe(false);
    expect(diff.added).toHaveLength(0);
    expect(diff.updated).toHaveLength(0);
    expect(diff.deleted).toHaveLength(0);
    expect(diff.summary).toContain('No changes');
  });

  it('captures additions, deletions, moves, recolors, text edits, resizes, and renames', () => {
    const baseBoard = makeBoard(
      [
        makeNote({ id: 'n1', text: 'Login screen', x: 50, y: 50, color: 'yellow' }),
        makeNote({ id: 'n2', text: 'Legacy settings', x: 300, y: 50, color: 'sand' }),
      ],
      'Initial Flow',
      1
    );
    const baseline = captureBaseline(baseBoard);

    const nextBoard = makeBoard(
      [
        makeNote({
          id: 'n1',
          text: 'Passkey login screen',
          x: 450,
          y: 250,
          width: 280,
          height: 200,
          color: 'sky',
        }),
        makeNote({
          id: 'n3',
          text: 'Onboarding checklist',
          x: 50,
          y: 300,
          color: 'mint',
        }),
      ],
      'Revised Onboarding',
      5
    );

    const diff = computeBoardDiff(baseline, nextBoard);

    expect(diff.hasChanges).toBe(true);
    expect(diff.titleChanged).toEqual({ from: 'Initial Flow', to: 'Revised Onboarding' });
    expect(diff.added).toHaveLength(1);
    expect(diff.added[0].id).toBe('n3');

    expect(diff.deleted).toHaveLength(1);
    expect(diff.deleted[0].id).toBe('n2');

    expect(diff.updated).toHaveLength(1);
    const u = diff.updated[0];
    expect(u.id).toBe('n1');
    expect(u.changes.text).toEqual({ from: 'Login screen', to: 'Passkey login screen' });
    expect(u.changes.color).toEqual({ from: 'yellow', to: 'sky' });
    expect(u.changes.moved).toEqual({
      from: { x: 50, y: 50 },
      to: { x: 450, y: 250 },
      dx: 400,
      dy: 200,
    });
    expect(u.changes.resized).toEqual({
      from: { width: 220, height: 160 },
      to: { width: 280, height: 200 },
    });

    expect(diff.summary).toContain('Renamed board');
    expect(diff.summary).toContain('Added 1 note');
    expect(diff.summary).toContain('Updated 1 note');
    expect(diff.summary).toContain('Deleted 1 note');
  });
});
