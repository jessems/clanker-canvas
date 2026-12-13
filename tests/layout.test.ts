import { describe, expect, it } from 'vitest';
import { detectSpatialClusters, findOpenPosition, layoutConstellation } from '@clanker-canvas/core';
import type { LayoutMode, LayoutNoteInput, StickyNote } from '@clanker-canvas/core';

function overlaps(a: StickyNote, b: StickyNote): boolean {
  return !(
    a.x + a.width <= b.x ||
    b.x + b.width <= a.x ||
    a.y + a.height <= b.y ||
    b.y + b.height <= a.y
  );
}

describe('layoutConstellation', () => {
  const sampleInputs: LayoutNoteInput[] = [
    { text: 'Hero CTA', group: 'Landing', color: 'yellow' },
    { text: 'Social proof', group: 'Landing', color: 'yellow' },
    { text: 'Pricing table', group: 'Landing', color: 'yellow' },
    { text: 'Magic link login', group: 'Auth', color: 'sky' },
    { text: 'OAuth buttons', group: 'Auth', color: 'sky' },
    { text: 'First board template', group: 'Onboarding', color: 'mint' },
    { text: 'MCP setup snippet', group: 'Onboarding', color: 'mint' },
  ];

  const modes: LayoutMode[] = ['clusters', 'columns', 'grid', 'flow', 'radial', 'freeform'];

  for (const mode of modes) {
    it(`lays out notes without overlap in "${mode}" mode`, () => {
      const notes = layoutConstellation(sampleInputs, mode);
      expect(notes).toHaveLength(sampleInputs.length);

      for (let i = 0; i < notes.length; i++) {
        for (let j = i + 1; j < notes.length; j++) {
          expect(overlaps(notes[i], notes[j])).toBe(false);
        }
      }
    });
  }

  it('keeps unequal journeys in separate left-to-right rows with a distinct color per journey', () => {
    const notes = layoutConstellation([
      { text: 'Enter email', group: 'Guest' },
      { text: 'Sign in', group: 'Member' },
      { text: 'Enter address', group: 'Guest' },
      { text: 'Choose saved address', group: 'Member' },
      { text: 'Confirm address', group: 'Guest' },
    ], 'flow');
    expect(notes.map(n => n.text)).toEqual([
      'Enter email', 'Enter address', 'Confirm address',
      'Sign in', 'Choose saved address',
    ]);
    const [start, middle, finish, otherStart, otherFinish] = notes;
    for (const [first, last] of [[start, middle], [middle, finish], [otherStart, otherFinish]]) {
      expect(last.x).toBeGreaterThan(first.x);
      expect(last.y).toBe(first.y);
      expect(last.color).toBe(first.color);
    }
    expect(otherStart.y).toBeGreaterThan(start.y);
    expect(otherStart.color).not.toBe(start.color);
  });

  it('produces 3 distinct spatial clusters matching groups in "clusters" mode', () => {
    const notes = layoutConstellation(sampleInputs, 'clusters');
    const spatial = detectSpatialClusters(notes);
    expect(spatial.clusters).toHaveLength(3);
  });

  it('finds non-overlapping open positions for incremental notes', () => {
    const existing = layoutConstellation(sampleInputs.slice(0, 4), 'grid');
    const pos = findOpenPosition(existing);
    const candidate: StickyNote = {
      id: 'new_1',
      text: 'New note',
      x: pos.x,
      y: pos.y,
      width: 220,
      height: 160,
      color: 'coral',
      zIndex: 99,
      createdAt: 1,
      updatedAt: 1,
    };
    for (const n of existing) {
      expect(overlaps(candidate, n)).toBe(false);
    }
  });
});
