import { describe, expect, it } from 'vitest';
import { createBoard } from '@clanker-canvas/core';
import { exportBounds, exportScale } from '../packages/react/src/export/bounds.js';
import { imagePdf } from '../packages/react/src/export/pdf.js';
import { exportFileName } from '../packages/react/src/export/renderBoard.js';
import { fontKey } from '../packages/react/src/export/styles.js';

describe('export', () => {
  it('covers every element and the arrows that go around them', () => {
    const board = createBoard({
      initialNotes: [{ id: 'a', text: 'A', x: 100, y: 100, width: 200, height: 100 }, { id: 'b', text: 'B', x: 600, y: 100, width: 200, height: 100 }],
    });
    expect(exportBounds(board.getState())).toEqual({ x: 52, y: 52, width: 796, height: 196 });
    board.createConnector({ from: 'a', to: 'b', route: 'elbow', fromSide: 'bottom', toSide: 'bottom' });
    expect(exportBounds(board.getState()).height).toBeGreaterThan(196);
  });

  it('is three times as sharp as the screen until the image gets too large', () => {
    expect(exportScale({ width: 800, height: 600 }, 16e6)).toBe(3);
    const scale = exportScale({ width: 8000, height: 6000 }, 16e6);
    expect(8000 * scale * 6000 * scale).toBeCloseTo(16e6, 0);
    expect(exportScale({ width: 40000, height: 100 }, 64e6) * 40000).toBeLessThanOrEqual(16000);
  });

  it('writes a PDF whose cross-reference table points at its objects', async () => {
    const jpeg = new Uint8Array([0xff, 0xd8, 0x80, 0xff, 0xd9]);
    const bytes = new Uint8Array(await imagePdf(jpeg, { width: 300, height: 200 }, { width: 100, height: 200 / 3 }).arrayBuffer());
    const pdf = Buffer.from(bytes).toString('latin1');
    expect(pdf).toContain('/MediaBox [0 0 75.00 50.00]');
    const offsets = [...pdf.matchAll(/^(\d{10}) 00000 n /gm)].map((m) => Number(m[1]));
    expect(offsets).toHaveLength(5);
    offsets.forEach((offset, i) => expect(pdf.slice(offset)).toMatch(new RegExp(`^${i + 1} 0 obj`)));
    expect(pdf.slice(Number(/startxref\n(\d+)/.exec(pdf)![1]))).toMatch(/^xref/);
  });

  it('recognises a font in use however its range is written', () => {
    expect(fontKey("'Nunito'", 'normal', '500', 'U+0000-00FF, U+0131, U+2000-206F'))
      .toBe(fontKey('Nunito', 'normal', '500', 'U+0-FF, U+131, U+2000-206F'));
  });

  it('names files after the board', () => {
    expect(exportFileName('Q1: plan / ideas?', 'pdf')).toBe('Q1 plan ideas.pdf');
    expect(exportFileName('  ', 'png')).toBe('Board.png');
  });
});
