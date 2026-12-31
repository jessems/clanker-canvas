import {
  clampElementDimensions, CONNECTOR_ROUTES, ELEMENT_KINDS, elementKind, NOTE_COLORS,
  type Connector, type StickyNote,
} from '@clanker-canvas/core';
import { textToHtml } from './noteText.js';

/** Board elements on the clipboard. Other apps read the text and HTML next to it. */
export const CLIPBOARD_TYPE = 'application/x-clanker-canvas';

export interface CopiedElements {
  /** Board they were copied from. */
  boardId: string;
  notes: StickyNote[];
  /** Arrows between the copied elements. */
  connectors: Connector[];
}

/** Note text without formatting marks. Links stay as [label](url), so the address isn't lost. */
export function plainText(text: string): string {
  return textToHtml(text)
    .replace(/<\/p><p>/g, '\n\n')
    .replace(/<br>/g, '\n')
    .replace(/<[^>]*>/g, '')
    .replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&amp;/g, '&')
    .trimEnd();
}

export function writeElements(data: DataTransfer, copied: CopiedElements): void {
  // Top to bottom, then left to right.
  const texts = [...copied.notes].sort((a, b) => a.y - b.y || a.x - b.x).map((n) => n.text).filter((t) => t.trim());
  data.setData(CLIPBOARD_TYPE, JSON.stringify(copied));
  data.setData('text/plain', texts.map(plainText).join('\n\n'));
  data.setData('text/html', texts.map((t) => textToHtml(t, true)).join(''));
}

/** Copied elements, or null when the clipboard holds something else. Any page can write to it, so check everything. */
export function readElements(data: DataTransfer): CopiedElements | null {
  let raw: Partial<CopiedElements> | null;
  try {
    raw = JSON.parse(data.getData(CLIPBOARD_TYPE));
  } catch {
    return null;
  }
  if (!raw || !Array.isArray(raw.notes)) return null;
  const notes = raw.notes.filter((n) =>
    n && typeof n.id === 'string' && typeof n.text === 'string'
    && [n.x, n.y, n.width, n.height].every(Number.isFinite)
    && NOTE_COLORS.includes(n.color) && ELEMENT_KINDS.includes(elementKind(n))
  ).map(({ id, kind, text, x, y, width, height, color }): StickyNote => ({
    id, ...(kind && kind !== 'note' ? { kind } : {}), text, x, y, color,
    ...clampElementDimensions(elementKind({ kind }), width, height),
    zIndex: 0, createdAt: 0, updatedAt: 0,
  }));
  if (!notes.length) return null;
  const connectors = (Array.isArray(raw.connectors) ? raw.connectors : []).filter((c) =>
    c && typeof c.from === 'string' && typeof c.to === 'string' && c.from !== c.to && CONNECTOR_ROUTES.includes(c.route)
    && (c.label === undefined || typeof c.label === 'string'));
  return { boardId: String(raw.boardId ?? ''), notes, connectors };
}
