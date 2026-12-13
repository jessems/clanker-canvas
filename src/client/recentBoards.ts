/**
 * Boards this browser has opened, newest first. Stored in localStorage
 * (not a cookie): it never needs to reach the server, and cookies cap at ~4KB.
 */

export interface RecentBoard {
  id: string;
  title: string;
  noteCount: number;
  lastOpened: number; // epoch ms
}

const KEY = 'clanker-canvas:recent-boards';
const MAX = 30;

export function loadRecentBoards(): RecentBoard[] {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw) as unknown;
    if (!Array.isArray(parsed)) return [];
    return parsed
      .filter(
        (b): b is RecentBoard =>
          !!b &&
          typeof b.id === 'string' &&
          typeof b.title === 'string' &&
          typeof b.noteCount === 'number' &&
          typeof b.lastOpened === 'number'
      )
      .sort((a, b) => b.lastOpened - a.lastOpened);
  } catch {
    return [];
  }
}

function save(list: RecentBoard[]): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MAX)));
  } catch {
    // storage unavailable (private mode / quota): recents are best-effort
  }
}

/** Insert or refresh a board, moving it to the top. */
export function rememberBoard(entry: Omit<RecentBoard, 'lastOpened'>, lastOpened = Date.now()): void {
  const rest = loadRecentBoards().filter((b) => b.id !== entry.id);
  save([{ ...entry, lastOpened }, ...rest]);
}

export function forgetBoard(id: string): RecentBoard[] {
  const next = loadRecentBoards().filter((b) => b.id !== id);
  save(next);
  return next;
}

export function formatRelativeTime(ts: number, now = Date.now()): string {
  const s = Math.max(0, Math.round((now - ts) / 1000));
  if (s < 60) return 'just now';
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min ago`;
  const h = Math.round(m / 60);
  if (h < 24) return `${h} h ago`;
  const d = Math.round(h / 24);
  if (d === 1) return 'yesterday';
  if (d < 7) return `${d} days ago`;
  return new Date(ts).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}
