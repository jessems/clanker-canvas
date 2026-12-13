// @vitest-environment happy-dom
import { beforeEach, describe, expect, it } from 'vitest';
import { buildCanonicalUrl, importMigratedState, isLegacyHost } from '../src/client/canonicalHost.js';

describe('canonical host migration', () => {
  beforeEach(() => window.localStorage.clear());

  it('redirects only the original deployment and www', () => {
    expect(isLegacyHost('think-visually.aftermarkets.workers.dev')).toBe(true);
    expect(isLegacyHost('www.clankercanvas.com')).toBe(true);
    expect(isLegacyHost('clankercanvas.com')).toBe(false);
    expect(isLegacyHost('my-board.example.workers.dev')).toBe(false);
    expect(isLegacyHost('localhost')).toBe(false);
  });

  it('carries recents, theme and saved views to the new domain and merges them', () => {
    const old = window.localStorage;
    old.setItem('clanker-canvas:recent-boards', JSON.stringify([
      { id: 'aaaa1', title: 'Old A', noteCount: 1, lastOpened: 100 },
      { id: 'bbbb2', title: 'B', noteCount: 2, lastOpened: 50 },
    ]));
    old.setItem('tv:theme', 'dark');
    old.setItem('think-visually:camera:aaaa1', '{"cx":1,"cy":2,"zoom":2}');
    old.setItem('unrelated', 'x');

    const url = buildCanonicalUrl({ pathname: '/aaaa1', search: '?q=1' } as Location, old);
    expect(url.startsWith('https://clankercanvas.com/aaaa1?q=1#cc-migrate=')).toBe(true);

    // Simulate the new domain already having a newer visit to aaaa1 and a light theme.
    old.clear();
    old.setItem('clanker-canvas:recent-boards', JSON.stringify([
      { id: 'aaaa1', title: 'New A', noteCount: 3, lastOpened: 200 },
    ]));
    old.setItem('tv:theme', 'light');

    expect(importMigratedState(url.slice(url.indexOf('#')), old)).toBe(true);
    const recents = JSON.parse(old.getItem('clanker-canvas:recent-boards')!);
    expect(recents.map((r: { id: string; title: string }) => `${r.id}:${r.title}`)).toEqual(['aaaa1:New A', 'bbbb2:B']);
    expect(old.getItem('tv:theme')).toBe('light'); // existing value not overwritten
    expect(old.getItem('think-visually:camera:aaaa1')).toBe('{"cx":1,"cy":2,"zoom":2}');
    expect(old.getItem('unrelated')).toBeNull();
  });

  it('ignores unrelated or corrupt hashes', () => {
    expect(importMigratedState('#something', window.localStorage)).toBe(false);
    expect(importMigratedState('#cc-migrate=%%%', window.localStorage)).toBe(true);
    expect(window.localStorage.length).toBe(0);
  });
});
