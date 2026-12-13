import { describe, expect, it } from 'vitest';
import { detectSpatialClusters } from '@clanker-canvas/core';
import type { StickyNote } from '@clanker-canvas/core';

function note(id: string, text: string, x: number, y: number): StickyNote {
  return {
    id,
    text,
    x,
    y,
    width: 220,
    height: 160,
    color: 'yellow',
    zIndex: 1,
    createdAt: 1000,
    updatedAt: 1000,
  };
}

describe('detectSpatialClusters', () => {
  it('handles empty boards cleanly', () => {
    const res = detectSpatialClusters([]);
    expect(res.clusters).toEqual([]);
    expect(res.summary).toContain('0 notes');
  });

  it('groups nearby notes into distinct spatial clusters and classifies regions', () => {
    const notes: StickyNote[] = [
      // Top-left cluster (2 notes 30px apart)
      note('a1', 'Sign up', 0, 0),
      note('a2', 'Verify email', 250, 10),
      // Bottom-right cluster (2 notes 20px apart, far away)
      note('b1', 'Billing', 1200, 900),
      note('b2', 'Invoices', 1210, 1080),
      // Top-right solo note
      note('c1', 'Dark mode', 1250, 20),
    ];

    const res = detectSpatialClusters(notes);

    expect(res.clusters).toHaveLength(3);
    const regions = res.clusters.map((c) => c.region);
    expect(regions).toContain('top-left');
    expect(regions).toContain('top-right');
    expect(regions).toContain('bottom-right');

    const topLeft = res.clusters.find((c) => c.region === 'top-left')!;
    expect(topLeft.noteIds).toEqual(['a1', 'a2']);
    expect(topLeft.size).toBe(2);

    const solo = res.clusters.find((c) => c.region === 'top-right')!;
    expect(solo.label).toContain('Solo note');
    expect(solo.noteIds).toEqual(['c1']);

    expect(res.summary).toContain('Detected 3 spatial groups across 5 notes');
  });
});
