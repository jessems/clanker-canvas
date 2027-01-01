import { canvasBlob, drawMarkup, releaseCanvas } from './drawMarkup.js';

/** Pictures outside the window stay empty. Animated ones show their first frame. */
function pictureData(image: HTMLImageElement): string {
  const { width, height, top, bottom } = image.getBoundingClientRect();
  if (!image.complete || !width || !height || bottom < 0 || top > window.innerHeight) return '';
  const canvas = document.createElement('canvas');
  Object.assign(canvas, { width: Math.round(width), height: Math.round(height) });
  try {
    canvas.getContext('2d')?.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas.toDataURL('image/png');
  } catch {
    return '';
  }
}

/** Copies `root` with what people typed and the pictures they see, which cloning alone leaves out. */
function snapshot(root: HTMLElement): HTMLElement {
  const clone = root.cloneNode(true) as HTMLElement;
  const pairs = <T extends HTMLElement>(selector: string) => {
    const copies = clone.querySelectorAll<T>(selector);
    return [...root.querySelectorAll<T>(selector)].map((original, i) => [original, copies[i]] as const);
  };
  for (const [original, copy] of pairs<HTMLInputElement>('input')) copy.setAttribute('value', original.value);
  for (const [original, copy] of pairs<HTMLTextAreaElement>('textarea')) copy.textContent = original.value;
  for (const [original, copy] of pairs<HTMLImageElement>('img')) {
    copy.removeAttribute('srcset');
    copy.src = pictureData(original);
  }
  clone.querySelectorAll('dialog, source, script').forEach((el) => el.remove());
  return clone;
}

/** What the browser window shows right now, as a JPEG. Leaves out open dialogs and needs no permission. */
export async function screenshotPage(root: HTMLElement): Promise<Blob> {
  const { clientWidth: width } = document.documentElement;
  const height = window.innerHeight;
  const { top, left } = root.getBoundingClientRect();
  const background = getComputedStyle(root).backgroundColor;

  const frame = document.createElement('div');
  frame.className = document.documentElement.className;
  frame.style.cssText = `position:relative;overflow:hidden;width:${width}px;height:${height}px;background:${background}`;
  const layer = document.createElement('div');
  layer.style.cssText = `position:absolute;top:${top}px;left:${left}px;width:${root.clientWidth}px;height:${height}px`;
  layer.append(snapshot(root));
  frame.append(layer);

  const canvas = await drawMarkup(frame, { width, height, scale: Math.min(window.devicePixelRatio || 1, 2), background, asWindow: true });
  try {
    return await canvasBlob(canvas, 'image/jpeg', 0.88);
  } finally {
    releaseCanvas(canvas);
  }
}
