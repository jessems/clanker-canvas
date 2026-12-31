// @vitest-environment happy-dom
import { describe, expect, it } from 'vitest';
import { estimateElementHeight, withoutLinks } from '../packages/core/src/index.js';
import { htmlToText, lineToHtml, textToHtml } from '../packages/react/src/noteText.js';

const roundTrip = (text: string) => {
  const el = document.createElement('div');
  el.innerHTML = textToHtml(text);
  return htmlToText(el);
};

const fromHtml = (html: string) => {
  const el = document.createElement('div');
  el.innerHTML = html;
  return htmlToText(el);
};

describe('note text <-> editor HTML', () => {
  it('round-trips paragraphs, soft breaks, empty lines and escaping', () => {
    for (const t of [
      '',
      'one',
      'one\n\ntwo',
      'a\nb\n\nc',
      'a\n\n\n\nb',
      'trailing\n',
      'para\n\n',
      '<b>&amp;</b>',
      '**bold** and *italic*',
      '***both***',
      '**a***b*',
      '*a***b**',
      '**a *b* c**',
      'a**b**c',
      '2 \\* 3 \\* 4',
      '**x\\***',
    ]) {
      expect(roundTrip(t)).toBe(t);
    }
  });

  it('reads browser-produced markup', () => {
    expect(fromHtml('<p>one</p><p>two<br>three</p>')).toBe('one\n\ntwo\nthree');
    expect(fromHtml('hello<div>world</div>')).toBe('hello\n\nworld');
    expect(fromHtml('<p><br></p>')).toBe('');
    expect(fromHtml('<p>a</p><p><br></p><p>b</p>')).toBe('a\n\n\n\nb');
    expect(fromHtml('<p>x&nbsp;y</p>')).toBe('x y');
  });

  it('serializes only bold and italic', () => {
    expect(fromHtml('<p><b>bold </b>plain <i>it</i></p>')).toBe('**bold** plain *it*');
    expect(fromHtml('<p><strong>a<em>b</em></strong></p>')).toBe('**a*b***');
    expect(fromHtml('<p><u>under</u> <span style="font-weight:700">w</span></p>')).toBe('under **w**');
    expect(fromHtml('<p><b>a<span style="font-weight: normal">b</span></b></p>')).toBe('**a**b');
    expect(fromHtml('<p>2 * 3</p>')).toBe('2 \\* 3');
  });

  it('renders emphasis and leaves stray asterisks literal', () => {
    expect(lineToHtml('**b** *i*')).toBe('<strong>b</strong> <em>i</em>');
    expect(lineToHtml('***x***')).toBe('<em><strong>x</strong></em>');
    expect(lineToHtml('2 * 3 * 4')).toBe('2 * 3 * 4');
    expect(lineToHtml('**unclosed')).toBe('**unclosed');
    expect(lineToHtml('<script>')).toBe('&lt;script&gt;');
    expect(lineToHtml('**a *b* c**')).toBe('<strong>a <em>b</em> c</strong>');
  });

  it('shows web links and leaves their source alone in the editor', () => {
    const link = '[Big *Dream*](https://example.com/?a=1&step=dream)';
    expect(lineToHtml(link, true)).toBe(
      '<a class="note-link" href="https://example.com/?a=1&amp;step=dream" title="https://example.com/?a=1&amp;step=dream" target="_blank" rel="noopener noreferrer" draggable="false">Big <em>Dream</em></a>'
    );
    expect(lineToHtml(`**${link}** next`, true)).toMatch(/^<strong><a .*<\/a><\/strong> next$/);
    expect(lineToHtml(link)).not.toContain('<a');
    expect(roundTrip(link)).toBe(link);
    for (const text of ['[x](javascript:alert(1))', '[x](data:text/html,hi)', '[x](/path)', '[x](https://a.b/"onclick="y)', '[ ] todo (https://a.b)']) {
      expect(lineToHtml(text, true)).not.toContain('<a');
    }
  });

  it('sizes and describes notes by the label, not the address', () => {
    const text = `[Day 85?](https://example.com/${'x'.repeat(300)})`;
    expect(withoutLinks(text)).toBe('Day 85?');
    expect(estimateElementHeight('note', text, 200)).toBe(estimateElementHeight('note', 'Day 85?', 200));
  });
});
