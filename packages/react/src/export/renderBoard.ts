import type { BoardState } from '@clanker-canvas/core';
import { exportBounds, exportScale } from './bounds.js';
import { imagePdf } from './pdf.js';
import { pageStyles } from './styles.js';

export const EXPORT_FORMATS = ['png', 'pdf'] as const;
export type ExportFormat = (typeof EXPORT_FORMATS)[number];

const MAX_PIXELS = { touch: 16_000_000, mouse: 64_000_000 };
const EXPORT_CSS = `
  *, *::before, *::after { animation: none !important; transition: none !important; }
  [data-editor-only] { visibility: hidden !important; }
`;

export interface ExportSource {
  /** The element that carries the board's theme. */
  root: HTMLElement;
  /** The element that holds the board's elements, in board coordinates. */
  world: HTMLElement;
  /** What to export. Other elements on the board are left out. */
  contents: Pick<BoardState, 'notes' | 'connectors'>;
}

function cloneContents({ world, contents }: ExportSource): HTMLElement {
  const notes = new Set(contents.notes.map((n) => n.id));
  const connectors = new Set(contents.connectors?.map((c) => c.id));
  const clone = world.cloneNode(true) as HTMLElement;
  const keep = (attribute: string, ids: ReadonlySet<string>) => {
    for (const el of clone.querySelectorAll(`[${attribute}]`)) if (!ids.has(el.getAttribute(attribute)!)) el.remove();
  };
  keep('data-note-id', notes);
  keep('data-connector-id', connectors);
  keep('data-connector-label', connectors);
  return clone;
}

/**
 * Draws the board's own elements and styles into a canvas, so new kinds of elements
 * export without extra code. Mark controls that shouldn't show with `data-editor-only`.
 */
async function renderCanvas(source: ExportSource) {
  const bounds = exportBounds(source.contents);
  const { x, y, width, height } = bounds;
  const background = getComputedStyle(source.root).getPropertyValue('--canvas-bg').trim() || '#ffffff';

  const frame = document.createElement('div');
  frame.className = source.root.className;
  frame.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:${background}`;
  const layer = document.createElement('div');
  layer.style.cssText = `position:absolute;top:0;left:0;width:0;height:0;transform:translate(${-x}px,${-y}px)`;
  layer.append(cloneContents(source));
  frame.append(layer);

  const scale = exportScale(bounds, matchMedia('(any-pointer: coarse)').matches ? MAX_PIXELS.touch : MAX_PIXELS.mouse);
  const pixels = { width: Math.round(width * scale), height: Math.round(height * scale) };
  const style = document.createElement('style');
  style.textContent = await pageStyles() + EXPORT_CSS;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${pixels.width}" height="${pixels.height}" viewBox="0 0 ${width} ${height}">`
    + `<foreignObject width="${width}" height="${height}">`
    + new XMLSerializer().serializeToString(style) + new XMLSerializer().serializeToString(frame)
    + '</foreignObject></svg>';

  const image = new Image();
  image.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await image.decode();
  const canvas = document.createElement('canvas');
  Object.assign(canvas, pixels);
  const context = canvas.getContext('2d');
  if (!context) throw new Error('This browser could not draw the board.');
  context.fillStyle = background;
  context.fillRect(0, 0, pixels.width, pixels.height);
  context.drawImage(image, 0, 0, pixels.width, pixels.height);
  return { canvas, bounds };
}

function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This board is too large to export.'))), type, quality);
  });
}

const encoders: Record<ExportFormat, (rendered: Awaited<ReturnType<typeof renderCanvas>>) => Promise<Blob>> = {
  png: ({ canvas }) => canvasBlob(canvas, 'image/png'),
  async pdf({ canvas, bounds }) {
    const jpeg = await canvasBlob(canvas, 'image/jpeg', 0.95);
    return imagePdf(new Uint8Array(await jpeg.arrayBuffer()), canvas, bounds);
  },
};

export async function renderBoard(source: ExportSource, format: ExportFormat): Promise<Blob> {
  const rendered = await renderCanvas(source);
  try {
    return await encoders[format](rendered);
  } finally {
    // Safari keeps a canvas in memory until it is emptied, and soon refuses new ones.
    Object.assign(rendered.canvas, { width: 0, height: 0 });
  }
}

export function exportFileName(title: string, format: ExportFormat): string {
  const name = title.trim().replace(/[\\/:*?"<>|\u0000-\u001f]+/g, ' ').replace(/\s+/g, ' ').slice(0, 80).trim();
  return `${name || 'Board'}.${format}`;
}
