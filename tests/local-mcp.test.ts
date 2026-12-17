import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { createBoard } from '@clanker-canvas/core';
import { createBoardTools } from '@clanker-canvas/mcp';

async function connect(board = createBoard({ initialNotes: [{ id: 'one', text: 'First' }] })) {
  const server = createBoardTools(board);
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
  const client = new Client({ name: 'local-mcp-test', version: '0.0.0' });
  await Promise.all([server.connect(serverTransport), client.connect(clientTransport)]);

  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const result = await client.callTool({ name, arguments: args });
    expect(result.isError).toBeFalsy();
    return (result.content as Array<{ type: string; text: string }>)[0].text;
  };

  return { board, client, call };
}

describe('local board MCP tools', () => {
  it('exposes only board-scoped tools without boardId', async () => {
    const { client } = await connect();
    const { tools } = await client.listTools();
    expect(client.getInstructions()).toContain('Default to `flow` for user journeys');
    expect(client.getInstructions()).toContain('Give each user goal its own flow');
    expect(client.getInstructions()).toContain('a distinct, consistent color');
    expect(client.getInstructions()).toContain('Journeys can have different numbers of notes');
    expect(tools.map((t) => t.name).sort()).toEqual(['arrange_notes', 'get_board', 'mutate_notes', 'set_board', 'set_walkthrough']);
    for (const tool of tools) {
      expect(Object.keys(tool.inputSchema.properties ?? {})).not.toContain('boardId');
    }
  });

  it('offers workshop guides without touching the board or consuming unread edits', async () => {
    const { board, client, call } = await connect();
    const instructions = client.getInstructions();
    expect(instructions).toContain('3–12 words');
    expect(instructions).not.toMatch(/create_board|boardId|wait_for_user/);
    await call('get_board');
    board.updateNote('one', { text: 'Unsure about billing' });
    const state = board.getState();
    const { prompts } = await client.listPrompts();
    expect(prompts.map(p => p.name).sort()).toEqual(['affinity-mapping', 'card-sorting', 'retrospective', 'story-mapping']);
    for (const { name } of prompts) {
      const prompt = await client.getPrompt({ name, arguments: { topic: 'Signup flow' } });
      const guide = readFileSync(new URL('../skills/clanker-canvas/references/' + name + '.md', import.meta.url), 'utf8').trim();
      expect(prompt.messages[0].content).toMatchObject({ type: 'text', text: expect.stringContaining(guide) });
      expect(prompt.messages[0].content.text).toContain('Signup flow');
    }
    expect(board.getState()).toBe(state);
    expect(await call('get_board')).toContain('Unsure about billing');
  });

  it('advises on incoming moves once, without treating its own edits as requests', async () => {
    const { client, board, call } = await connect();
    await call('get_board');
    board.updateNote('one', { x: 400 });
    const change = await client.callTool({ name: 'get_board', arguments: {} });
    expect(change.structuredContent?.guidance).toEqual([expect.stringContaining('Preserve positions')]);
    expect(await call('get_board')).toBe('No changes since your last read.');
    const write = await client.callTool({
      name: 'mutate_notes', arguments: { update: [{ id: 'one', x: 800, text: 'Long '.repeat(31) }] },
    });
    expect(write.structuredContent?.guidance).toEqual([expect.stringContaining('30 words')]);
    expect(await call('get_board')).toBe('No changes since your last read.');
    expect(await call('get_board', { view: 'full' })).toContain('30 words');
  });

  it('reads seeded notes, picks up human edits once, and does not echo agent mutations', async () => {
    const { board, call } = await connect();

    expect(await call('get_board', { view: 'full' })).toContain('First');
    expect(await call('get_board')).toContain('No changes');

    // Human edit is reported once, then consumed.
    board.updateNote('one', { text: 'Changed' });
    expect(await call('get_board')).toContain('Changed');
    expect(await call('get_board')).toContain('No changes');

    // Agent mutations land on the same board and are not reported back as user changes.
    await call('mutate_notes', {
      add: [{ id: 'two', text: 'Second' }],
      update: [{ id: 'one', color: 'mint' }],
    });
    const state = board.getState();
    expect(state.notes.map((n) => n.id).sort()).toEqual(['one', 'two']);
    expect(state.notes.find((n) => n.id === 'one')?.color).toBe('mint');
    expect(await call('get_board')).toContain('No changes');

    await call('mutate_notes', { deleteIds: ['two'] });
    expect(board.getState().notes.map((n) => n.id)).toEqual(['one']);
    expect(await call('get_board')).toContain('No changes');
  });

  it('keeps independent cursors for agents sharing a board', async () => {
    const first = await connect();
    const second = await connect(first.board);
    expect(await first.call('get_board')).toContain('First');
    expect(await second.call('get_board')).toContain('First');
    first.board.updateNote('one', { text: 'Read this twice' });
    expect(await first.call('get_board')).toContain('Read this twice');
    expect(await first.call('get_board')).toContain('No changes');
    expect(await second.call('get_board')).toContain('Read this twice');
  });

  it('arranges and replaces notes on the shared board', async () => {
    const { board, call } = await connect();
    await call('mutate_notes', {
      add: [
        { id: 'a', text: 'Alpha', x: 0, y: 0 },
        { id: 'b', text: 'Beta', x: 0, y: 0 },
      ],
    });

    await call('arrange_notes', { layout: 'grid' });
    const arranged = board.getState().notes;
    expect(arranged).toHaveLength(3);
    const positions = new Set(arranged.map((n) => `${n.x},${n.y}`));
    expect(positions.size).toBe(3); // no stacked notes after arranging
    expect(await call('get_board')).toContain('No changes');

    await call('set_board', {
      title: 'Replaced',
      layout: 'columns',
      notes: [
        { id: 'x', text: 'Xray', group: 'left' },
        { id: 'y', text: 'Yankee', group: 'right' },
      ],
    });
    const replaced = board.getState();
    expect(replaced.title).toBe('Replaced');
    expect(replaced.notes.map((n) => n.text).sort()).toEqual(['Xray', 'Yankee']);
    expect(await call('get_board')).toContain('No changes');

    const full = await call('get_board', { view: 'full' });
    expect(full).toContain('Xray');
    expect(full).not.toContain('First');
  });
});
