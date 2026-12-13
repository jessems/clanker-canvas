// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { forgetBoard, formatRelativeTime, loadRecentBoards, rememberBoard } from '../src/client/recentBoards.js';

describe('recent boards', () => {
  beforeEach(() => window.localStorage.clear());

  it('keeps newest first and de-duplicates by id', () => {
    rememberBoard({ id: 'aaaa1', title: 'A', noteCount: 1 }, 1000);
    rememberBoard({ id: 'bbbb2', title: 'B', noteCount: 2 }, 2000);
    rememberBoard({ id: 'aaaa1', title: 'A renamed', noteCount: 3 }, 3000);
    const list = loadRecentBoards();
    expect(list.map((b) => b.id)).toEqual(['aaaa1', 'bbbb2']);
    expect(list[0]).toMatchObject({ title: 'A renamed', noteCount: 3 });
  });

  it('caps the list and forgets boards', () => {
    for (let i = 0; i < 40; i++) rememberBoard({ id: `board${i}`, title: `${i}`, noteCount: 0 }, i);
    expect(loadRecentBoards()).toHaveLength(30);
    expect(forgetBoard('board39').map((b) => b.id)).not.toContain('board39');
  });

  it('survives corrupt storage', () => {
    window.localStorage.setItem('clanker-canvas:recent-boards', '{nope');
    expect(loadRecentBoards()).toEqual([]);
  });

  it('formats relative times', () => {
    const now = 10_000_000_000;
    expect(formatRelativeTime(now - 5_000, now)).toBe('just now');
    expect(formatRelativeTime(now - 5 * 60_000, now)).toBe('5 min ago');
    expect(formatRelativeTime(now - 3 * 3_600_000, now)).toBe('3 h ago');
    expect(formatRelativeTime(now - 26 * 3_600_000, now)).toBe('yesterday');
  });
});
