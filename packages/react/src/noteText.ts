/**
 * Note text format (plain text, Markdown-flavoured):
 *  - paragraphs are separated by a blank line ("\n\n")
 *  - a single "\n" is a soft line break inside a paragraph
 *  - **bold** and *italic* are the only inline styles; a literal asterisk is "\*"
 *  - [label](https://…) is a link. Notes show it as one; the editor shows the source.
 * Emphasis is resolved per line.
 */
import { linkAt } from '@clanker-canvas/core';

export function splitParagraphs(text: string): string[][] {
  return text.split('\n\n').map((p) => p.split('\n'));
}

const escapeHtml = (s: string) =>
  s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

// ---------------------------------------------------------------------------
// Parsing: one line of Markdown-ish text -> HTML with <strong>/<em>
// ---------------------------------------------------------------------------

interface DelimRun {
  kind: 'delim';
  count: number; // remaining unmatched asterisks
  canOpen: boolean;
  canClose: boolean;
  origCount: number;
  opens: string[]; // tags emitted after leftover asterisks
  closes: string[]; // tags emitted before leftover asterisks
}
type Token = { kind: 'text'; value: string } | { kind: 'html'; value: string } | DelimRun;

const isSpace = (c: string | undefined) => c === undefined || /\s/.test(c);

export function lineToHtml(line: string, links = false): string {
  const tokens: Token[] = [];
  let buf = '';
  const pushText = () => {
    if (buf) tokens.push({ kind: 'text', value: buf });
    buf = '';
  };

  for (let i = 0; i < line.length; ) {
    const c = line[i];
    if (c === '\\' && line[i + 1] === '*') {
      buf += '*';
      i += 2;
      continue;
    }
    const link = links && c === '[' ? linkAt(line, i) : null;
    if (link) {
      pushText();
      // The label can hold emphasis. It has no brackets, so it can't hold another link.
      const href = link.url.replace(/&/g, '&amp;');
      tokens.push({
        kind: 'html',
        value: `<a class="note-link" href="${href}" title="${href}" target="_blank" rel="noopener noreferrer" draggable="false">${lineToHtml(link.label)}</a>`,
      });
      i += link.source.length;
      continue;
    }
    if (c === '*') {
      let j = i;
      while (line[j] === '*') j++;
      pushText();
      const count = j - i;
      tokens.push({
        kind: 'delim',
        count,
        origCount: count,
        canOpen: !isSpace(line[j]),
        canClose: !isSpace(line[i - 1]),
        opens: [],
        closes: [],
      });
      i = j;
      continue;
    }
    buf += c;
    i++;
  }
  pushText();

  // Simplified CommonMark emphasis matching (incl. the "rule of 3").
  const openers: DelimRun[] = [];
  for (const tok of tokens) {
    if (tok.kind !== 'delim') continue;
    if (tok.canClose) {
      let k = openers.length - 1;
      while (tok.count > 0 && k >= 0) {
        const op = openers[k];
        const bothFlank = (op.canOpen && op.canClose) || (tok.canOpen && tok.canClose);
        const ruleOf3Blocks =
          bothFlank &&
          (op.origCount + tok.origCount) % 3 === 0 &&
          !(op.origCount % 3 === 0 && tok.origCount % 3 === 0);
        if (op.count === 0 || ruleOf3Blocks) {
          k--;
          continue;
        }
        const use = op.count >= 2 && tok.count >= 2 ? 2 : 1;
        const tag = use === 2 ? 'strong' : 'em';
        op.count -= use;
        tok.count -= use;
        op.opens.unshift(`<${tag}>`);
        tok.closes.push(`</${tag}>`);
        // Openers between this one and the closer can no longer match.
        openers.length = op.count > 0 ? k + 1 : k;
        k = openers.length - 1;
      }
    }
    if (tok.count > 0 && tok.canOpen) openers.push(tok);
  }

  return tokens
    .map((t) =>
      t.kind === 'text'
        ? escapeHtml(t.value)
        : t.kind === 'html'
        ? t.value
        : t.closes.join('') + '*'.repeat(t.count) + t.opens.join('')
    )
    .join('');
}

/** Build editor/view HTML: one <p> per paragraph, <br> for soft breaks. */
export function textToHtml(text: string, links = false): string {
  if (!text) return '';
  return splitParagraphs(text)
    .map((lines) => {
      const inner = lines.map((line) => lineToHtml(line, links)).join('<br>');
      // An empty or break-terminated paragraph needs a phantom <br> to keep its height.
      const needsPhantom = inner === '' || inner.endsWith('<br>');
      return `<p>${inner}${needsPhantom ? '<br>' : ''}</p>`;
    })
    .join('');
}

// ---------------------------------------------------------------------------
// Serializing: contentEditable DOM -> note text
// ---------------------------------------------------------------------------

const BLOCK_TAGS = new Set(['P', 'DIV', 'LI', 'H1', 'H2', 'H3', 'H4', 'H5', 'H6', 'BLOCKQUOTE', 'PRE']);
const isBlock = (n: Node) =>
  n.nodeType === Node.ELEMENT_NODE && BLOCK_TAGS.has((n as Element).tagName);

interface Seg {
  text: string; // "\n" segments are line breaks
  b: boolean;
  i: boolean;
}

function styleOf(el: Element, b: boolean, i: boolean): { b: boolean; i: boolean } {
  const tag = el.tagName;
  if (tag === 'B' || tag === 'STRONG') b = true;
  if (tag === 'I' || tag === 'EM') i = true;
  const style = (el as HTMLElement).style;
  if (style) {
    const w = style.fontWeight;
    if (w === 'bold' || w === 'bolder' || Number(w) >= 600) b = true;
    else if (w === 'normal' || w === 'lighter' || (w && Number(w) < 600)) b = false;
    if (style.fontStyle === 'italic' || style.fontStyle === 'oblique') i = true;
    else if (style.fontStyle === 'normal') i = false;
  }
  return { b, i };
}

function collectSegments(nodes: Node[]): Seg[] {
  const segs: Seg[] = [];
  const walk = (n: Node, b: boolean, i: boolean) => {
    if (n.nodeType === Node.TEXT_NODE) {
      const t = (n as Text).data.replace(/ /g, ' ').replace(/\n/g, ' ');
      if (t) segs.push({ text: t, b, i });
    } else if (n.nodeType === Node.ELEMENT_NODE) {
      const el = n as Element;
      if (el.tagName === 'BR') {
        segs.push({ text: '\n', b: false, i: false });
        return;
      }
      if (isBlock(el) && segs.length && segs[segs.length - 1].text !== '\n') {
        segs.push({ text: '\n', b: false, i: false });
      }
      const s = styleOf(el, b, i);
      el.childNodes.forEach((c) => walk(c, s.b, s.i));
    }
  };
  nodes.forEach((n) => walk(n, false, false));
  // Drop the trailing phantom <br>.
  if (segs.length && segs[segs.length - 1].text === '\n') segs.pop();
  return segs;
}

/** Emit Markdown for one line of styled segments. */
function segmentsToLine(segs: Seg[]): string {
  let out = '';
  const open: ('b' | 'i')[] = [];
  const marker = (m: 'b' | 'i') => (m === 'b' ? '**' : '*');

  const closeTop = () => {
    const m = open.pop()!;
    // Keep whitespace outside the closing marker.
    const ws = out.match(/\s+$/)?.[0] ?? '';
    out = out.slice(0, out.length - ws.length) + marker(m) + ws;
  };

  for (const seg of segs) {
    const escaped = seg.text.replace(/\*/g, '\\*');
    if (!escaped.trim()) {
      out += escaped;
      continue;
    }
    const want = { b: seg.b, i: seg.i };
    // Close down to the first marker we no longer want.
    const firstBad = open.findIndex((m) => !want[m]);
    if (firstBad !== -1) while (open.length > firstBad) closeTop();
    const lead = escaped.match(/^\s+/)?.[0] ?? '';
    out += lead;
    for (const m of ['b', 'i'] as const) {
      if (want[m] && !open.includes(m)) {
        open.push(m);
        out += marker(m);
      }
    }
    out += escaped.slice(lead.length);
  }
  while (open.length) closeTop();
  return out;
}

function inlineText(nodes: Node[]): string {
  const segs = collectSegments(nodes);
  const lines: Seg[][] = [[]];
  for (const s of segs) {
    if (s.text === '\n') lines.push([]);
    else lines[lines.length - 1].push(s);
  }
  return lines.map(segmentsToLine).join('\n');
}

/** Serialize the contentEditable root back to note text. */
export function htmlToText(root: HTMLElement): string {
  const paragraphs: string[] = [];
  let pending: Node[] = [];
  const flush = () => {
    if (pending.length) paragraphs.push(inlineText(pending));
    pending = [];
  };
  root.childNodes.forEach((n) => {
    if (isBlock(n)) {
      flush();
      paragraphs.push(inlineText(Array.from(n.childNodes)));
    } else {
      pending.push(n);
    }
  });
  flush();
  const text = paragraphs.join('\n\n');
  // A lone empty paragraph means the note is empty.
  return text.trim() === '' ? '' : text;
}
