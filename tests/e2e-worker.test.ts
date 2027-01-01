import { spawn, type ChildProcess } from 'node:child_process';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { StreamableHTTPClientTransport } from '@modelcontextprotocol/sdk/client/streamableHttp.js';
import type { ClientMessage, ServerMessage } from '../src/shared/protocol.js';

const PORT = 18787;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const WS_BASE_URL = `ws://127.0.0.1:${PORT}`;

let wranglerProc: ChildProcess | null = null;

async function waitForHealth(timeoutMs = 25000): Promise<void> {
  const start = Date.now();
  while (Date.now() - start < timeoutMs) {
    try {
      const res = await fetch(`${BASE_URL}/api/health`);
      if (res.ok) return;
    } catch {
      // still booting
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error('Timed out waiting for wrangler dev server to start');
}

function extractJsonFromToolResult(result: unknown): Record<string, unknown> {
  const content = (result as { content?: Array<{ type: string; text?: string }> }).content ?? [];
  const text = content.find((c) => c.type === 'text')?.text ?? '';
  const marker = 'Structured JSON:\n';
  const idx = text.indexOf(marker);
  if (idx >= 0) {
    const body = text.slice(idx + marker.length);
    const end = body.indexOf('\n\nReminder:');
    return JSON.parse(end >= 0 ? body.slice(0, end) : body) as Record<string, unknown>;
  }
  const braceIdx = text.indexOf('{');
  if (braceIdx >= 0) {
    return JSON.parse(text.slice(braceIdx)) as Record<string, unknown>;
  }
  throw new Error(`Could not parse JSON from tool output: ${text}`);
}

class TestBrowserSocket {
  ws: WebSocket;
  private queue: ServerMessage[] = [];
  private waiters: Array<(msg: ServerMessage) => void> = [];

  constructor(boardId: string) {
    this.ws = new WebSocket(`${WS_BASE_URL}/ws/${boardId}`);
    this.ws.addEventListener('message', (event) => {
      const msg = JSON.parse(String(event.data)) as ServerMessage;
      const waiter = this.waiters.shift();
      if (waiter) waiter(msg);
      else this.queue.push(msg);
    });
  }

  async open(): Promise<void> {
    if (this.ws.readyState === WebSocket.OPEN) return;
    await new Promise<void>((resolve, reject) => {
      this.ws.addEventListener('open', () => resolve(), { once: true });
      this.ws.addEventListener('error', (err) => reject(err), { once: true });
    });
  }

  async nextMessage(predicate?: (m: ServerMessage) => boolean, timeoutMs = 5000): Promise<ServerMessage> {
    const deadline = Date.now() + timeoutMs;
    while (Date.now() < deadline) {
      while (this.queue.length > 0) {
        const msg = this.queue.shift()!;
        if (!predicate || predicate(msg)) return msg;
      }
      const remaining = deadline - Date.now();
      if (remaining <= 0) break;
      const msg = await new Promise<ServerMessage>((resolve, reject) => {
        const timer = setTimeout(() => {
          const i = this.waiters.indexOf(onMsg);
          if (i >= 0) this.waiters.splice(i, 1);
          reject(new Error('Timed out waiting for WebSocket message'));
        }, remaining);
        const onMsg = (m: ServerMessage) => {
          clearTimeout(timer);
          resolve(m);
        };
        this.waiters.push(onMsg);
      });
      if (!predicate || predicate(msg)) return msg;
    }
    throw new Error('Timed out waiting for matching WebSocket message');
  }

  send(msg: ClientMessage): void {
    this.ws.send(JSON.stringify(msg));
  }

  close(): void {
    this.ws.close();
  }
}

describe('Clanker Canvas Worker + Durable Object + MCP E2E', () => {
  let mcpClient: Client;
  let transport: StreamableHTTPClientTransport;

  beforeAll(async () => {
    wranglerProc = spawn(
      'npx',
      // Links must point at the local server, not the production domain. (With custom-domain routes
      // configured, wrangler dev rewrites the request host, so the origin can't be derived from it.)
      ['wrangler', 'dev', '--port', String(PORT), '--local', '--inspector-port', '0', '--var', `PUBLIC_URL:${BASE_URL}`, '--var', 'SHOWCASE_BOARD_ID:demoOnly'],
      {
        cwd: process.cwd(),
        stdio: ['ignore', 'pipe', 'pipe'],
        env: { ...process.env, CI: '1' },
        // Own process group, so afterAll can stop npx, wrangler and workerd together.
        detached: true,
      }
    );

    await waitForHealth();

    transport = new StreamableHTTPClientTransport(new URL(`${BASE_URL}/mcp`));
    mcpClient = new Client({ name: 'test-agent', version: '1.0.0' });
    await mcpClient.connect(transport);
  }, 35000);

  afterAll(async () => {
    try {
      await mcpClient?.close();
    } catch {
      // ignore
    }
    if (wranglerProc?.pid) {
      try {
        process.kill(-wranglerProc.pid, 'SIGTERM');
      } catch {
        wranglerProc.kill('SIGTERM');
      }
      wranglerProc = null;
    }
  });

  it('serves SPA assets at root and board slugs, plus REST board creation', async () => {
    const rootRes = await fetch(`${BASE_URL}/`);
    expect(rootRes.status).toBe(200);
    const rootHtml = await rootRes.text();
    expect(rootHtml).toContain('<div id="root"></div>');

    const createRes = await fetch(`${BASE_URL}/api/boards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'REST Created Board' }),
    });
    expect(createRes.status).toBe(201);
    const created = (await createRes.json()) as { id: string; url: string };
    expect(created.id).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(created.url).toBe(`${BASE_URL}/${created.id}`);

    const slugRes = await fetch(`${BASE_URL}/${created.id}`);
    expect(slugRes.status).toBe(200);
    expect(await slugRes.text()).toContain('<div id="root"></div>');
  });

  it('serves crawler-ready homepage and private invitation cards without JavaScript', async () => {
    const { id } = await (await fetch(BASE_URL + '/api/boards', {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ title: 'Confidential project' }),
    })).json() as { id: string };
    await mcpClient.callTool({ name: 'mutate_notes', arguments: {
      boardId: id, add: [{ text: 'Private brainstorm' }],
    } });
    for (const path of ['/', '/' + id]) {
      const board = path !== '/';
      const headers = { 'User-Agent': 'Twitterbot/1.0', Accept: '*/*' };
      const url = BASE_URL + path;
      const res = await fetch(url + (board ? '/' : '') + '?utm_source=example', { headers });
      const html = await res.text();
      expect(res.status).toBe(200);
      expect(html).not.toMatch(/Confidential project|Private brainstorm|utm_source/);
      expect(html).toContain(`<link rel="canonical" href="${url}">`);
      expect(html).toContain(`property="og:url" content="${url}"`);
      expect(html).toContain('name="twitter:card" content="summary_large_image"');
      expect(html).toContain(board ? 'Join a shared whiteboard' : 'Think together with AI');
      expect(res.headers.get('x-robots-tag')).toBe(board ? 'noindex, nofollow' : null);
      const image = BASE_URL + (board ? '/social/invite-v1.png' : '/social/think-v1.png');
      expect(html).toContain(`property="og:image" content="${image}"`);
      expect(html).toContain(`name="twitter:image" content="${image}"`);
      expect(html).toMatch(/property="og:image:alt" content="[^"]+"/);
      expect((await fetch(url, { method: 'HEAD', headers })).status).toBe(200);
      const png = await fetch(image, { headers });
      expect(png.headers.get('content-type')).toContain('image/png');
      const bytes = new DataView(await png.arrayBuffer());
      expect(bytes.getUint32(0)).toEqual(0x89504e47);
      expect([bytes.getUint32(16), bytes.getUint32(20)]).toEqual([1200, 630]);
    }
  });

  it('publishes only the designated board’s current state without the edit link', async () => {
    const read = () => fetch(BASE_URL + '/api/showcase').then(r => r.json());
    const mutate = async (boardId: string, params: object) => {
      const result = await mcpClient.callTool({ name: 'mutate_notes', arguments: { boardId, ...params } });
      expect(result.isError).toBeFalsy();
    };
    await mcpClient.callTool({ name: 'set_board', arguments: { boardId: 'demoOnly', title: 'Cafe',
      notes: [{ id: 'menu', text: 'Coffee' }] } });
    await mutate('demoOnly', { update: [{ id: 'menu', x: 9 }] });
    await mutate('otherBoard', { add: [{ text: 'Hidden note' }] });
    const data = await read();
    expect(data).toMatchObject({ notes: [{ id: 'menu', x: 9 }] });
    expect(data).not.toHaveProperty('frames');
    expect(JSON.stringify(data)).not.toMatch(/demoOnly|Hidden note|baseline|boardId/);
    expect((await fetch(BASE_URL + '/api/showcase', { method: 'POST' })).status).toBe(405);
  });

  it('registers every MCP tool', async () => {
    const { tools } = await mcpClient.listTools();
    const names = tools.map((t) => t.name).sort();
    expect(names).toEqual([
      'arrange_notes',
      'create_board',
      'get_board',
      'mutate_notes',
      'set_board',
      'set_walkthrough',
      'wait_for_user',
    ]);
  });

  it('offers facilitation prompts and layout guidance through the hosted connection', async () => {
    expect(mcpClient.getInstructions()).toContain('Preserve');
    expect(mcpClient.getInstructions()).toContain('wait_for_user');
    const { prompts } = await mcpClient.listPrompts();
    expect(prompts.map(p => p.name).sort()).toEqual(['affinity-mapping', 'card-sorting', 'retrospective', 'story-mapping']);
    const sort = await mcpClient.getPrompt({ name: 'card-sorting' });
    expect(sort.messages[0].content.text).toContain('Avoid suggesting categories');
    const { tools } = await mcpClient.listTools();
    for (const name of ['create_board', 'set_board', 'arrange_notes']) {
      const layout = tools.find(t => t.name === name)?.inputSchema.properties?.layout;
      expect(layout).toMatchObject({ description: expect.stringContaining('neutral sorting') });
      expect(layout).toMatchObject({ description: expect.stringMatching(/horizontally from left to right.*distinct, consistent color/) });
      expect(layout).toMatchObject({ description: expect.stringContaining('Journeys can have different numbers of notes') });
    }
    expect(tools.find(t => t.name === 'set_board')?.description).toContain('Omitted notes disappear');
    const created = extractJsonFromToolResult(await mcpClient.callTool({
      name: 'create_board', arguments: { notes: [{ text: 'Example '.repeat(31) }] },
    }));
    expect(created).toMatchObject({ guidance: [expect.stringContaining('30 words')] });
  });

  it('runs the full live brainstorming loop: create -> WS live updates -> blocking wait_for_user -> diff & clusters -> timeout & durable queue', async () => {
    // 1. Agent creates a board with clustered UX post-its
    const createRes = await mcpClient.callTool({
      name: 'create_board',
      arguments: {
        title: 'Checkout UX',
        layout: 'clusters',
        notes: [
          { text: 'Cart summary', group: 'Cart', color: 'yellow' },
          { text: 'Promo code', group: 'Cart', color: 'yellow' },
          { text: 'Apple Pay', group: 'Payment', color: 'mint' },
          { text: 'Card form', group: 'Payment', color: 'mint' },
        ],
      },
    });
    const created = extractJsonFromToolResult(createRes) as {
      boardId: string;
      url: string;
      notes: Array<{ id: string; text: string; x: number; y: number }>;
      spatial: { clusters: unknown[] };
    };
    expect(created.boardId).toMatch(/^[A-Za-z0-9]{10}$/);
    expect(created.url).toBe(`${BASE_URL}/${created.boardId}`);
    expect(created.notes).toHaveLength(4);
    expect(created.spatial.clusters).toHaveLength(2);

    // 2. Human opens board URL -> WebSocket connects and receives initial notes
    const browser = new TestBrowserSocket(created.boardId);
    await browser.open();
    const initMsg = await browser.nextMessage((m) => m.type === 'board:init');
    expect(initMsg.type).toBe('board:init');
    if (initMsg.type === 'board:init') {
      expect(initMsg.board.notes).toHaveLength(4);
      expect(initMsg.board.title).toBe('Checkout UX');
    }

    // 3. Agent incrementally mutates the board -> browser receives live update without reload
    const firstNoteId = created.notes[0].id;
    await mcpClient.callTool({
      name: 'mutate_notes',
      arguments: {
        boardId: created.url, // verifies full URL parsing too!
        add: [{ text: 'Order confirmation email', color: 'sky' }],
        update: [{ id: firstNoteId, text: 'Sticky cart summary' }],
      },
    });

    const liveAgentUpdate = await browser.nextMessage(
      (m) => m.type === 'board:state' && m.source === 'agent'
    );
    expect(liveAgentUpdate.type).toBe('board:state');
    if (liveAgentUpdate.type === 'board:state') {
      expect(liveAgentUpdate.board.notes).toHaveLength(5);
      expect(liveAgentUpdate.addedNoteIds).toHaveLength(1);
      expect(liveAgentUpdate.changedNoteIds).toContain(firstNoteId);
    }

    // 4. Blocking handoff: Agent calls wait_for_user, human rearranges/edits/adds/deletes & submits
    const waitPromise = mcpClient.callTool({
      name: 'wait_for_user',
      arguments: { boardId: created.boardId, timeoutSeconds: 15 },
    });

    const waitingMsg = await browser.nextMessage(
      (m) => m.type === 'agent:waiting' && m.waiting === true
    );
    expect(waitingMsg.type).toBe('agent:waiting');

    const secondNoteId = created.notes[1].id;
    const thirdNoteId = created.notes[2].id;

    // Human moves Apple Pay, adds a new note, deletes Promo code, then clicks Send to Agent
    browser.send({
      type: 'note:update',
      id: thirdNoteId,
      patch: { x: 1400, y: 120, color: 'coral' },
    });
    browser.send({
      type: 'note:create',
      note: {
        id: 'n_human1',
        text: 'One-click express checkout',
        x: 1410,
        y: 310,
        width: 220,
        height: 160,
        color: 'coral',
        zIndex: 20,
        createdAt: Date.now(),
        updatedAt: Date.now(),
      },
    });
    browser.send({ type: 'note:delete', ids: [secondNoteId] });
    browser.send({ type: 'handoff:submit' });

    const ack = await browser.nextMessage((m) => m.type === 'handoff:ack');
    expect(ack.type).toBe('handoff:ack');
    if (ack.type === 'handoff:ack') {
      expect(ack.delivered).toBe(true);
      expect(ack.queued).toBe(false);
    }

    const waitResult = extractJsonFromToolResult(await waitPromise) as {
      status: string;
      diff: {
        hasChanges: boolean;
        added: Array<{ id: string; text: string }>;
        updated: Array<{ id: string; changes: { moved?: unknown; color?: unknown } }>;
        deleted: Array<{ id: string }>;
      };
      spatial: { clusters: Array<{ noteIds: string[] }> };
    };

    expect(waitResult.status).toBe('submitted');
    expect(waitResult).toMatchObject({ guidance: expect.arrayContaining([expect.stringContaining('Preserve positions')]) });
    expect(waitResult.diff.hasChanges).toBe(true);
    expect(waitResult.diff.added.map((n) => n.id)).toContain('n_human1');
    expect(waitResult.diff.deleted.map((n) => n.id)).toContain(secondNoteId);
    const movedEntry = waitResult.diff.updated.find((u) => u.id === thirdNoteId);
    expect(movedEntry?.changes.moved).toBeTruthy();
    expect(movedEntry?.changes.color).toEqual({ from: 'mint', to: 'coral' });

    // Apple Pay + One-click express checkout should be grouped together in their own cluster!
    const expressCluster = waitResult.spatial.clusters.find((c) =>
      c.noteIds.includes('n_human1')
    );
    expect(expressCluster?.noteIds).toContain(thirdNoteId);

    // 5. Graceful timeout / re-wait flow when user hasn't clicked Send yet
    const timeoutRes = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'wait_for_user',
        arguments: { boardId: created.boardId, timeoutSeconds: 1 },
      })
    );
    expect(timeoutRes.status).toBe('still_editing');

    // 6. Durable queued submission (user clicks Send BEFORE agent calls wait_for_user)
    browser.send({ type: 'board:set_title', title: 'Express Checkout v2' });
    browser.send({ type: 'handoff:submit' });

    const queuedAck = await browser.nextMessage((m) => m.type === 'handoff:ack');
    if (queuedAck.type === 'handoff:ack') {
      expect(queuedAck.delivered).toBe(false);
      expect(queuedAck.queued).toBe(true);
    }

    const immediateRes = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'wait_for_user',
        arguments: { boardId: created.boardId, timeoutSeconds: 10 },
      })
    ) as { status: string; title: string; diff: { titleChanged?: { from: string; to: string } } };

    expect(immediateRes.status).toBe('submitted');
    expect(immediateRes.title).toBe('Express Checkout v2');
    expect(immediateRes.diff.titleChanged).toEqual({
      from: 'Checkout UX',
      to: 'Express Checkout v2',
    });

    // 7. Full constellation replace (set_board) + arrange_notes
    const replaced = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'set_board',
        arguments: {
          boardId: created.boardId,
          layout: 'flow',
          notes: [
            { text: 'Step 1: Cart', color: 'yellow' },
            { text: 'Step 2: Pay', color: 'mint' },
            { text: 'Step 3: Done', color: 'sky' },
          ],
        },
      })
    ) as { applied: { added: unknown[] } };
    expect(replaced.applied.added).toHaveLength(3);

    const arranged = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'arrange_notes',
        arguments: { boardId: created.boardId, layout: 'radial' },
      })
    ) as { applied: { updated: unknown[] } };
    expect(arranged.applied.updated.length).toBeGreaterThan(0);

    browser.close();
  });

  it('pull-per-turn: get_board returns only unread user changes, marks them read, and ignores agent edits', async () => {
    expect(mcpClient.getInstructions()).toMatch(/call `get_board`[\s\S]*START of every new user message/);

    const textOf = (res: unknown) =>
      ((res as { content?: Array<{ type: string; text?: string }> }).content ?? []).find((c) => c.type === 'text')
        ?.text ?? '';

    const created = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'create_board',
        arguments: { title: 'Pull test', notes: [{ text: 'Alpha' }, { text: 'Beta' }] },
      })
    ) as { boardId: string; notes: Array<{ id: string }> };
    const boardId = created.boardId;

    const browser = new TestBrowserSocket(boardId);
    await browser.open();
    await browser.nextMessage((m) => m.type === 'board:init');

    // Nothing changed since create: one-line answer.
    const first = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(first).toMatch(/^No changes on "Pull test"/);
    expect(first.split('\n')).toHaveLength(1);

    // Human edits text and moves a note.
    browser.send({ type: 'note:update', id: created.notes[0].id, patch: { text: 'Alpha **v2**', x: 900, y: 40 } });
    // Edits aren't echoed to the sender; a ping round-trip guarantees the edit was applied.
    browser.send({ type: 'ping' });
    await browser.nextMessage((m) => m.type === 'pong');

    const changed = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(changed).toMatch(/^The user changed the board/);
    const json = JSON.parse(changed.slice(changed.indexOf('Changes JSON:\n') + 'Changes JSON:\n'.length).split('\n')[0]);
    expect(json.updated).toHaveLength(1);
    expect(json.guidance).toEqual([expect.stringContaining('Preserve positions')]);
    expect(json.updated[0].changes.text.to).toBe('Alpha **v2**');
    expect(changed).toContain(`Call get_board with boardId "${boardId}"`);

    // Browser is told the agent read the changes.
    const read = await browser.nextMessage((m) => m.type === 'agent:read');
    expect(read.type === 'agent:read' && read.hadChanges).toBe(true);

    // Marked read: the next pull is empty again.
    const again = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(again).toMatch(/^No changes/);

    // Agent's own edits never count as user changes.
    await mcpClient.callTool({ name: 'mutate_notes', arguments: { boardId, add: [{ text: 'Gamma' }] } });
    const afterAgent = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(afterAgent).toMatch(/^No changes/);

    // Full view still returns every note.
    const full = extractJsonFromToolResult(
      await mcpClient.callTool({ name: 'get_board', arguments: { boardId, view: 'full' } })
    ) as { notes: unknown[] };
    expect(full.notes).toHaveLength(3);

    browser.close();
  });

  it('starts boards from the story map template over REST and MCP', async () => {
    const res = await fetch(`${BASE_URL}/api/boards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'story-map' }),
    });
    expect(res.status).toBe(201);
    const { board } = (await res.json()) as { board: { title: string; notes: Array<{ kind?: string; text: string; x: number; y: number }> } };
    expect(board.title).toBe('User story map');
    expect(board.notes.filter((n) => n.kind === 'line').map((n) => n.text)).toEqual(['Release 1 · MVP', 'Release 2', 'Later']);
    expect(board.notes.find((n) => n.text === 'Search products')).toMatchObject({ x: 240, y: 220 });

    const bad = await fetch(`${BASE_URL}/api/boards`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ template: 'nope' }),
    });
    expect(bad.status).toBe(400);

    const viaMcp = extractJsonFromToolResult(
      await mcpClient.callTool({ name: 'create_board', arguments: { template: 'story-map' } })
    ) as { board?: { notes?: unknown[] }; notes?: unknown[] };
    const notes = viaMcp.board?.notes ?? viaMcp.notes ?? [];
    expect(notes.length).toBe(board.notes.length);
  });

  it('stores text labels and release lines alongside notes, from the agent and the browser', async () => {
    const textOf = (res: unknown) =>
      ((res as { content?: Array<{ type: string; text?: string }> }).content ?? []).find((c) => c.type === 'text')
        ?.text ?? '';
    type Element = { id: string; kind?: string; text: string; y: number; width: number; height: number };

    // Agent sets up a minimal story map: a heading, two stories and a release line.
    const created = extractJsonFromToolResult(
      await mcpClient.callTool({
        name: 'create_board',
        arguments: {
          title: 'Story map',
          layout: 'freeform',
          notes: [
            { kind: 'text', text: 'Checkout', x: 80, y: 20 },
            { text: 'Pay by card', x: 80, y: 100 },
            { text: 'Apple Pay', x: 80, y: 420 },
            { kind: 'line', text: 'Release 1', x: 40, y: 300, width: 900 },
          ],
        },
      })
    ) as { boardId: string; notes: Element[] };
    const boardId = created.boardId;
    expect(created.notes.map((n) => n.kind ?? 'note')).toEqual(['text', 'note', 'note', 'line']);
    expect(created.notes[3]).toMatchObject({ width: 900, height: 36 });

    // Browser adds a label; it persists with its kind and size limits.
    const browser = new TestBrowserSocket(boardId);
    await browser.open();
    const init = await browser.nextMessage((m) => m.type === 'board:init');
    expect(init.type === 'board:init' && init.board.notes.find((n) => n.kind === 'line')?.text).toBe('Release 1');
    browser.send({
      type: 'note:create',
      note: {
        id: 'label1', kind: 'text', text: 'Later', x: 600, y: 20, width: 40, height: 9, color: 'sand',
        zIndex: 10, createdAt: Date.now(), updatedAt: Date.now(),
      },
    });
    browser.send({ type: 'note:update', id: created.notes[3].id, patch: { height: 300, width: 1200 } });
    browser.send({ type: 'ping' });
    await browser.nextMessage((m) => m.type === 'pong');

    const changes = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(changes).toContain('text label "Later"');
    expect(changes).toContain('line "Release 1" (resized to 1200x36)');
    expect(changes).toContain('Labels and lines (top to bottom):');

    const full = extractJsonFromToolResult(
      await mcpClient.callTool({ name: 'get_board', arguments: { boardId, view: 'full' } })
    ) as { notes: Element[]; spatial: { clusters: unknown[] } };
    const label = full.notes.find((n) => n.id === 'label1')!;
    expect(label).toMatchObject({ kind: 'text', width: 80, height: 32 });
    expect(full.notes.find((n) => n.kind === 'line')).toMatchObject({ width: 1200, height: 36 });
    expect(full.notes.filter((n) => !n.kind)).toHaveLength(2);
    // Only the two stories are clustered; the label, heading and line are not.
    expect(full.spatial.clusters.flatMap((c) => (c as { noteIds: string[] }).noteIds)).toHaveLength(2);

    // Agent adds a second release line without coordinates: it goes below everything.
    await mcpClient.callTool({ name: 'mutate_notes', arguments: { boardId, add: [{ kind: 'line', text: 'Release 2' }] } });
    const after = extractJsonFromToolResult(
      await mcpClient.callTool({ name: 'get_board', arguments: { boardId, view: 'full' } })
    ) as { notes: Element[] };
    const r2 = after.notes.find((n) => n.text === 'Release 2')!;
    expect(r2.kind).toBe('line');
    expect(r2.y).toBeGreaterThan(Math.max(...after.notes.filter((n) => n !== r2).map((n) => n.y + n.height)));

    browser.close();
  });

  it('syncs arrows between agents and browsers, and keeps them for older clients', async () => {
    type Arrow = { id: string; from: string; to: string; route: string; label?: string; toSide?: string };
    const textOf = (r: unknown) => (r as { content: Array<{ text?: string }> }).content.map((c) => c.text ?? '').join('\n');
    const mutate = async (args: Record<string, unknown>) => mcpClient.callTool({ name: 'mutate_notes', arguments: { boardId, ...args } });
    const created = extractJsonFromToolResult(await mcpClient.callTool({
      name: 'create_board',
      arguments: {
        title: 'Decision', layout: 'flow',
        notes: [{ id: 'ask', text: 'Plan ready?' }, { id: 'go', text: 'Start' }, { id: 'fix', text: 'Fix it' }],
        connectors: [{ id: 'yes', from: 'ask', to: 'go', label: 'Yes' }],
      },
    })) as { boardId: string; connectors: Arrow[] };
    const boardId = created.boardId;
    expect(created.connectors).toEqual([{ id: 'yes', from: 'ask', to: 'go', route: 'straight', label: 'Yes' }]);

    const bad = await mutate({ addConnectors: [{ from: 'ask', to: 'nowhere' }] }) as { isError?: boolean };
    expect(bad.isError).toBe(true);
    expect(textOf(bad)).toContain('no element with ID "nowhere"');

    const browser = new TestBrowserSocket(boardId);
    const other = new TestBrowserSocket(boardId);
    await Promise.all([browser.open(), other.open()]);
    const init = await browser.nextMessage((m) => m.type === 'board:init');
    expect(init.type === 'board:init' && init.board.connectors).toHaveLength(1);
    const settle = async () => {
      browser.send({ type: 'ping' });
      await browser.nextMessage((m) => m.type === 'pong');
      const snapshot = await (await fetch(`${BASE_URL}/api/boards/${boardId}`)).json() as { board: { connectors?: Arrow[]; notes: never[] } };
      return snapshot.board;
    };

    // A person draws, bends and reattaches an arrow. Another open browser sees it.
    const now = Date.now();
    browser.send({ type: 'connector:create', connector: { id: 'no', from: 'ask', to: 'go', route: 'elbow', createdAt: now, updatedAt: now } });
    const live = await other.nextMessage((m) => m.type === 'board:state' && m.board.connectors?.length === 2);
    expect(live.type).toBe('board:state');
    browser.send({ type: 'connector:update', id: 'no', patch: { to: 'fix', toSide: 'top', label: 'No' } });
    browser.send({ type: 'connector:update', id: 'no', patch: { to: 'gone' } });
    browser.send({ type: 'connector:create', connector: { id: 'bad', from: 'ask', to: 'gone', route: 'elbow', createdAt: now, updatedAt: now } });
    expect((await settle()).connectors).toMatchObject([{ id: 'yes' }, { id: 'no', to: 'fix', toSide: 'top', label: 'No' }]);

    const changes = textOf(await mcpClient.callTool({ name: 'get_board', arguments: { boardId } }));
    expect(changes).toContain('Added arrows: "Plan ready?" → "Fix it" ("No").');

    // A tab from before arrows existed syncs without them: they stay.
    const { notes } = await settle();
    browser.send({ type: 'board:sync_state', title: 'Decision', notes });
    expect((await settle()).connectors).toHaveLength(2);

    // Agent edits, then deleting a note takes its arrow along.
    await mutate({ updateConnectors: [{ id: 'yes', route: 'elbow' }] });
    browser.send({ type: 'note:delete', ids: ['fix'] });
    expect((await settle()).connectors).toMatchObject([{ id: 'yes', route: 'elbow' }]);
    await mutate({ deleteConnectorIds: ['yes'] });
    expect(await settle()).not.toHaveProperty('connectors');
    browser.close();
    other.close();
  });

  it('never hides a person\'s edits from the agent, whichever call comes next', async () => {
    const textOf = (r: unknown) => (r as { content: Array<{ text?: string }> }).content.map((c) => c.text ?? '').join('\n');
    const call = async (name: string, args: Record<string, unknown>) => mcpClient.callTool({ name, arguments: { boardId, ...args } });
    const { boardId } = extractJsonFromToolResult(await mcpClient.callTool({
      name: 'create_board', arguments: { notes: [{ id: 'a', text: 'Alpha' }, { id: 'b', text: 'Beta' }] },
    })) as { boardId: string };
    const browser = new TestBrowserSocket(boardId);
    await browser.open();
    const write = async (text: string) => {
      browser.send({ type: 'note:update', id: 'a', patch: { text } });
      browser.send({ type: 'ping' });
      await browser.nextMessage((m) => m.type === 'pong');
    };

    await write('Written before an agent edit');
    expect(textOf(await call('mutate_notes', { update: [{ id: 'b', color: 'sky' }] }))).toContain('Written before an agent edit');

    await write('Written before a reset');
    const refused = await call('set_board', { notes: [{ text: 'Reset' }] });
    expect(refused.isError).toBe(true);
    expect(textOf(await call('get_board', {}))).toContain('Written before a reset');

    await write('Sent with nobody waiting');
    browser.send({ type: 'handoff:submit' });
    await browser.nextMessage((m) => m.type === 'handoff:ack');
    expect(textOf(await call('get_board', {}))).toContain('Sent with nobody waiting');
    expect(textOf(await call('get_board', {}))).toMatch(/^No changes/);

    const { id } = await (await fetch(`${BASE_URL}/api/boards`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ template: 'story-map' }),
    })).json() as { id: string };
    const replaced = await mcpClient.callTool({ name: 'set_board', arguments: { boardId: id, notes: [{ text: 'Reset' }] } });
    expect(replaced.isError).toBe(true);
    browser.close();
  });
});
