/**
 * clankercanvas.com is the canonical home. Pages opened on the old
 * workers.dev URL (or www.) redirect there, carrying this browser's
 * locally-stored state (recent boards, theme, saved views) along in the URL
 * hash, since localStorage is per-domain. Agent endpoints (/mcp, /api, /ws)
 * keep working on the old host; this only affects pages in the browser.
 */

export const CANONICAL_ORIGIN = 'https://clankercanvas.com';
const MIGRATE_PREFIX = '#cc-migrate=';
const RECENTS_KEY = 'clanker-canvas:recent-boards';
const CARRIED_KEYS = (key: string) =>
  key === RECENTS_KEY || key === 'tv:theme' || key.startsWith('think-visually:camera:');

export function isLegacyHost(host: string): boolean {
  return host === 'think-visually.aftermarkets.workers.dev' || host === 'www.clankercanvas.com';
}

const toBase64Url = (s: string) =>
  btoa(String.fromCharCode(...new TextEncoder().encode(s)))
    .replace(/\+/g, '-')
    .replace(/\//g, '_')
    .replace(/=+$/, '');

const fromBase64Url = (s: string) => {
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/'));
  return new TextDecoder().decode(Uint8Array.from(b, (c) => c.charCodeAt(0)));
};

/** Build the canonical URL for the current page, with local state attached. */
export function buildCanonicalUrl(loc: Location, storage: Storage): string {
  const state: Record<string, string> = {};
  try {
    for (let i = 0; i < storage.length; i++) {
      const key = storage.key(i);
      if (key && CARRIED_KEYS(key)) state[key] = storage.getItem(key) ?? '';
    }
  } catch {
    // storage unavailable: redirect without state
  }
  const hash = Object.keys(state).length ? MIGRATE_PREFIX + toBase64Url(JSON.stringify(state)) : '';
  return `${CANONICAL_ORIGIN}${loc.pathname}${loc.search}${hash}`;
}

/** Merge carried state into this domain's storage. Recents are unioned; other keys don't overwrite. */
export function importMigratedState(hash: string, storage: Storage): boolean {
  if (!hash.startsWith(MIGRATE_PREFIX)) return false;
  try {
    const state = JSON.parse(fromBase64Url(hash.slice(MIGRATE_PREFIX.length))) as Record<string, string>;
    for (const [key, value] of Object.entries(state)) {
      if (!CARRIED_KEYS(key) || typeof value !== 'string') continue;
      if (key === RECENTS_KEY) {
        type Entry = { id: string; lastOpened: number };
        const parse = (v: string | null): Entry[] => {
          try {
            const arr = JSON.parse(v ?? '[]');
            return Array.isArray(arr) ? arr : [];
          } catch {
            return [];
          }
        };
        const byId = new Map<string, Entry>();
        for (const e of [...parse(storage.getItem(key)), ...parse(value)]) {
          if (!e || typeof e.id !== 'string') continue;
          const prev = byId.get(e.id);
          if (!prev || e.lastOpened > prev.lastOpened) byId.set(e.id, e);
        }
        const merged = [...byId.values()].sort((a, b) => b.lastOpened - a.lastOpened).slice(0, 30);
        storage.setItem(key, JSON.stringify(merged));
      } else if (storage.getItem(key) === null) {
        storage.setItem(key, value);
      }
    }
  } catch {
    // corrupt payload: ignore
  }
  return true;
}

/** Returns true if the page is navigating away (don't render). */
export function enforceCanonicalHost(): boolean {
  const { location } = window;
  if (isLegacyHost(location.hostname)) {
    location.replace(buildCanonicalUrl(location, window.localStorage));
    return true;
  }
  if (importMigratedState(location.hash, window.localStorage)) {
    window.history.replaceState(null, '', location.pathname + location.search);
  }
  return false;
}
