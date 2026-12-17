import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import {
  createBoard, narrationTimeline, normalizeWalkthrough, stepFocus, walkthroughDuration,
} from '@clanker-canvas/core';
import { createBoardTools } from '@clanker-canvas/mcp';

const board = () => createBoard({ initialNotes: [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }] });

describe('walkthrough data', () => {
  it('drops unknown element IDs with a warning and keeps step IDs unique', () => {
    const { walkthrough, warnings } = normalizeWalkthrough({
      title: '  Tour ', steps: [
        { id: 'x', text: ' Look here. ', focus: ['a', 'gone', 'a'] },
        { id: 'x', text: 'And here.' },
      ],
    }, board().getState().notes, 5);
    expect(walkthrough).toEqual({
      title: 'Tour', intro: '', updatedAt: 5, steps: [
        { id: 'x', text: 'Look here.', focus: ['a'] },
        { id: 'x-2', text: 'And here.', focus: [] },
      ],
    });
    expect(warnings).toEqual(['Step 1: unknown element ID gone dropped.']);
  });

  it('rejects walkthroughs without steps or narration', () => {
    const notes = board().getState().notes;
    expect(() => normalizeWalkthrough({ steps: [] }, notes)).toThrow('at least one step');
    expect(() => normalizeWalkthrough({ steps: [{ text: '  ' }] }, notes)).toThrow('Step 1 has no narration');
  });

  it('frames the focus, or the whole board when none of it is left', () => {
    const notes = board().getState().notes;
    expect(stepFocus(['b'], notes).map((n) => n.id)).toEqual(['b']);
    expect(stepFocus(['gone'], notes).map((n) => n.id)).toEqual(['a', 'b']);
  });

  it('times words at a reading pace, pausing after punctuation and splitting sentences', () => {
    const { words, duration } = narrationTimeline('One two, three. Four!');
    expect(words.map((w) => w.word)).toEqual(['One', 'two,', 'three.', 'Four!']);
    expect(words.map((w) => w.sentence)).toEqual([0, 0, 0, 1]);
    const gaps = words.slice(1).map((w, i) => w.at - words[i].at);
    expect(gaps[1]).toBeGreaterThan(gaps[0] * 0.9); // comma pause offsets the shorter word
    expect(gaps[2]).toBeGreaterThan(gaps[0] + 300); // full stop
    expect(duration).toBeGreaterThan(words[3].at + 1000);
    expect(walkthroughDuration({ title: '', intro: 'Hi.', updatedAt: 0, steps: [{ id: 's', text: 'Go.', focus: [] }] }))
      .toBeGreaterThan(2000);
  });

  it('lives on the board outside undo history and survives edits to notes', () => {
    const b = board();
    const edits: string[] = [];
    b.onCommit((edit) => edits.push(edit.type));
    const { warnings } = b.setWalkthrough({ steps: [{ text: 'Start with Alpha.', focus: ['a'] }] });
    expect(warnings).toEqual([]);
    expect(edits).toEqual(['board:set_walkthrough']);
    expect(b.canUndo).toBe(false);
    b.updateNote('b', { text: 'Beta 2' });
    b.undo();
    expect(b.getState().walkthrough?.steps[0].focus).toEqual(['a']);
    b.setWalkthrough(null);
    expect('walkthrough' in b.getState()).toBe(false);
  });
});

describe('set_walkthrough (local MCP)', () => {
  it('saves, reports dropped IDs, shows the walkthrough in get_board and removes it', async () => {
    const b = board();
    const server = createBoardTools(b);
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    const client = new Client({ name: 'walkthrough-test', version: '0.0.0' });
    await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);
    const call = async (name: string, args: Record<string, unknown> = {}) => {
      const result = await client.callTool({ name, arguments: args });
      return { error: result.isError, text: (result.content as Array<{ text: string }>)[0].text };
    };

    const saved = await call('set_walkthrough', {
      title: 'Tour', intro: 'A quick look.',
      steps: [{ text: 'Alpha first.', focus: ['a'] }, { text: 'Then Beta.', focus: ['b', 'nope'] }],
    });
    expect(saved.text).toContain('Saved a 2-step walkthrough.');
    expect(saved.text).toContain('Step 2: unknown element ID nope dropped.');
    expect(b.getState().walkthrough?.title).toBe('Tour');
    expect((await call('get_board', { view: 'full' })).text).toContain('"walkthrough"');

    expect((await call('set_walkthrough', {})).error).toBe(true);
    expect((await call('set_walkthrough', { remove: true })).text).toContain('Removed');
    expect(b.getState().walkthrough).toBeUndefined();
  });
});
