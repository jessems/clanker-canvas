import { expect, it } from 'vitest';
import { createBoard } from '@clanker-canvas/core';
import { planShowcase, swarm } from '../src/client/showcasePlan.js';

it('settles mixed topics into the same non-overlapping groups after each burst', () => {
  const { notes } = createBoard({ initialNotes: [
    { id: 'club', text: 'Midnight sketch club with cookie breaks' },
    { id: 'food', text: 'Warm cookies' },
    { id: 'music', text: 'Vinyl night' },
  ] }).getState();
  const { jobs } = planShowcase('Night café', notes)!;
  const actions = swarm(jobs, notes);
  let current = notes;
  let previous: number[][] | undefined;
  let pauses = 0;
  for (let i = 0; i < 100; i++) {
    const step = actions.next().value;
    current = step.notes ?? current;
    if (step.pointers.length) continue;
    pauses++;
    expect(step.delay).toBeGreaterThan(4000);
    const x = (id: string) => current.find(n => n.id === id)!.x;
    expect(x('club')).toBeLessThan(x('food'));
    expect(x('music')).toBeLessThan(x('food'));
    const positions = current.map(n => [n.x, n.y]);
    if (previous) expect(positions).toEqual(previous);
    previous = positions;
    for (const [index, a] of current.entries()) {
      for (const b of current.slice(index + 1)) {
        expect(a.x + a.width <= b.x || b.x + b.width <= a.x ||
          a.y + a.height <= b.y || b.y + b.height <= a.y).toBe(true);
      }
    }
  }
  expect(pauses).toBeGreaterThan(2);
});
