import { pageStyles } from './styles.js';

const STILL = '*, *::before, *::after { animation: none !important; transition: none !important; }';

interface DrawOptions {
  width: number;
  height: number;
  scale: number;
  background: string;
  /** Extra rules, applied after the page's own. */
  css?: string;
  /** Lay the markup out as if `width` × `height` were the browser window, so media queries and `vh` match. */
  asWindow?: boolean;
}

/** Draws detached markup into a canvas with the page's styles. Images in it must be data URLs. */
export async function drawMarkup(markup: HTMLElement, { width, height, scale, background, css = '', asWindow = false }: DrawOptions): Promise<HTMLCanvasElement> {
  const pixels = { width: Math.round(width * scale), height: Math.round(height * scale) };
  const style = document.createElement('style');
  style.textContent = await pageStyles() + STILL + css;
  const size = asWindow ? { width, height } : pixels;
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${size.width}" height="${size.height}" viewBox="0 0 ${width} ${height}">`
    + `<foreignObject width="${width}" height="${height}">`
    + new XMLSerializer().serializeToString(style) + new XMLSerializer().serializeToString(markup)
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
  return canvas;
}

export function canvasBlob(canvas: HTMLCanvasElement, type: string, quality?: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new Error('This board is too large to export.'))), type, quality);
  });
}

/** Safari keeps a canvas in memory until it is emptied, and soon refuses new ones. */
export function releaseCanvas(canvas: HTMLCanvasElement) {
  Object.assign(canvas, { width: 0, height: 0 });
}
