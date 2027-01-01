const dataUrls = new Map<string, Promise<string>>();

function dataUrl(url: string): Promise<string> {
  let pending = dataUrls.get(url);
  if (!pending) {
    pending = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`Could not load ${url}`);
      const blob = await response.blob();
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as string);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(blob);
      });
    });
    pending.catch(() => dataUrls.delete(url));
    dataUrls.set(url, pending);
  }
  return pending;
}

// Style sheets write U+0000-00FF where browsers report U+0-FF.
const unicodeRange = (range: string) => (range || 'U+0-10FFFF').replace(/\s/g, '').toUpperCase().replace(/\b0+(?=[0-9A-F])/g, '');

export const fontKey = (family: string, style: string, weight: string, range: string) =>
  [family.replace(/["']/g, ''), style || 'normal', weight || '400', unicodeRange(range)].join('|');

function descriptor(block: string, name: string): string {
  return new RegExp(`${name}\\s*:\\s*([^;}]+)`, 'i').exec(block)?.[1].trim() ?? '';
}

/** The fonts the page is using right now, with their files inlined. An image can't load anything itself. */
async function inlineFonts(css: string, base: string): Promise<string> {
  const inUse = new Set([...document.fonts].filter((f) => f.status === 'loaded')
    .map((f) => fontKey(f.family, f.style, f.weight, f.unicodeRange)));
  const blocks = (css.match(/@font-face\s*{[^}]*}/gi) ?? []).filter((block) => inUse.has(fontKey(
    descriptor(block, 'font-family'), descriptor(block, 'font-style'), descriptor(block, 'font-weight'), descriptor(block, 'unicode-range'))));
  const inlined = await Promise.all(blocks.map(async (block) => {
    const url = /url\(["']?([^"')]+)["']?\)/.exec(block)?.[1];
    if (!url) return '';
    const data = url.startsWith('data:') ? url : await dataUrl(new URL(url, base).href).catch(() => '');
    return data && block.replace(url, data);
  }));
  return inlined.join('\n');
}

function withImports(sheet: CSSStyleSheet): CSSStyleSheet[] {
  try {
    const imported = [...sheet.cssRules].flatMap((r) => (r instanceof CSSImportRule && r.styleSheet ? withImports(r.styleSheet) : []));
    return [...imported, sheet];
  } catch {
    return [sheet];
  }
}

/** Everything that styles the page, as text that works inside a standalone image. */
export async function pageStyles(): Promise<string> {
  const sheets = await Promise.all([...document.styleSheets].flatMap(withImports).map(async (sheet) => {
    const base = sheet.href ?? document.baseURI;
    try {
      const rules = [...sheet.cssRules];
      const fonts = await inlineFonts(rules.filter((r) => r instanceof CSSFontFaceRule).map((r) => r.cssText).join('\n'), base);
      return fonts + '\n' + rules.filter((r) => !(r instanceof CSSFontFaceRule || r instanceof CSSImportRule)).map((r) => r.cssText).join('\n');
    } catch {
      // Sheets from other origins, such as hosted fonts, can be fetched but not read.
      const css = sheet.href ? await fetch(sheet.href).then((r) => (r.ok ? r.text() : ''), () => '') : '';
      return inlineFonts(css, base);
    }
  }));
  return sheets.join('\n');
}
