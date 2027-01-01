// Record the homepage's feature clips from the real app, with real MCP calls. Needs ffmpeg, Chromium and playwright-core:
//   npm install --no-save playwright-core && npm run preview
//   CHROMIUM=/usr/bin/chromium node scripts/feature-clips.mjs [clip ...]
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium } from 'playwright-core';

const APP = process.env.APP_URL ?? 'http://127.0.0.1:8787';
const OUT = new URL('../src/client/features/', import.meta.url).pathname;
const SIZE = { width: 960, height: 600 };
const FPS = 15;
const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

let requests = 0;
async function tool(name, args) {
  const response = await fetch(`${APP}/mcp`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', accept: 'application/json, text/event-stream' },
    body: JSON.stringify({ jsonrpc: '2.0', id: ++requests, method: 'tools/call', params: { name, arguments: args } }),
  });
  const body = await response.text();
  const { result } = JSON.parse(body.startsWith('{') ? body : body.split('\n').find((l) => l.startsWith('data:')).slice(5));
  if (!result || result.isError) throw new Error(`${name}: ${body}`);
  return result.content[0].text;
}

const card = (id, text, x, y, color = 'yellow', more = {}) => ({ id, text, x, y, width: 150, height: 90, color, ...more });
const label = (id, text, x, y) => ({ id, kind: 'text', text, x, y, width: 200, height: 40 });

const CLIPS = {
  async diagram({ open, say, edit, still }) {
    await open({ title: 'Checkout', notes: [label('title', 'Checkout', 0, 0)] });
    await say('You', 'Map our checkout, including guests');
    await sleep(1300);
    await edit({ add: [card('cart', '**Cart**\n\nReview items', 0, 110)] });
    await sleep(550);
    await edit({
      add: [{ id: 'signed', kind: 'decision', text: 'Signed in?', x: 225, y: 85, width: 190, height: 140, color: 'sky' }],
      addConnectors: [{ from: 'cart', to: 'signed' }],
    });
    await sleep(550);
    await edit({
      add: [card('pay', '**Pay**\n\nCard or wallet', 530, 110, 'mint')],
      addConnectors: [{ from: 'signed', to: 'pay', label: 'Yes' }],
    });
    await sleep(550);
    await edit({
      add: [card('guest', '**Guest**\n\nJust an email', 245, 262, 'peach')],
      addConnectors: [
        { from: 'signed', to: 'guest', label: 'No', route: 'elbow' },
        { from: 'guest', to: 'pay', route: 'elbow', fromSide: 'right', toSide: 'bottom' },
      ],
    });
    await sleep(700);
    await say('Agent', 'Here it is. Drag anything that looks wrong.');
    await sleep(900);
    await still();
    await sleep(1900);
  },

  async notices({ open, say, edit, drag, still, board }) {
    await open({
      title: 'Roadmap',
      notes: [
        label('now', 'Now', 60, 0), label('later', 'Later', 430, 0),
        card('wallets', 'Apple Pay and Google Pay', 60, 60), card('gifts', 'Gift cards', 60, 170),
        card('points', 'Loyalty points', 430, 60, 'sky'),
      ],
    });
    await sleep(500);
    await drag('gifts', 430, 170);
    await sleep(600);
    await say('You', 'What do you think?');
    await sleep(1100);
    const seen = await tool('get_board', { boardId: board() });
    if (!seen.includes('"Gift cards"')) throw new Error('The agent did not hear about the move.');
    await say('Agent', 'You moved gift cards to Later. That leaves room for one-tap reorder.');
    await sleep(1100);
    await edit({ add: [card('reorder', 'One-tap reorder', 60, 170, 'mint')] });
    await sleep(900);
    await still();
    await sleep(2200);
  },

  async undo({ open, say, edit, press, still }) {
    await open({
      title: 'Launch ideas',
      notes: [
        card('a', 'Launch on a Tuesday', 0, 30), card('b', 'Invite 50 beta users', 185, 30, 'sky'),
        card('c', 'Record a demo', 370, 30, 'mint'), card('d', 'Ask for quotes', 555, 30, 'coral'),
        card('e', 'Write the FAQ', 0, 170, 'mint'), card('f', 'Thank the testers', 185, 170, 'peach'),
        card('g', 'Plan a live Q&A', 370, 170, 'sky'), card('h', 'Update the docs', 555, 170),
      ],
    });
    await sleep(300);
    await say('You', 'Tidy this up');
    await sleep(1100);
    await edit({
      deleteIds: ['b', 'd', 'f', 'g'],
      update: [{ id: 'a', x: 90 }, { id: 'c', x: 275, color: 'yellow' }, { id: 'e', x: 460, y: 30, color: 'yellow' }, { id: 'h', x: 275, y: 170 }],
    });
    await say('Agent', 'Done. I removed the four weakest ideas.');
    await sleep(2300);
    await press('Control+z', '⌘ Z');
    await sleep(900);
    await still();
    await sleep(2000);
  },

  async themes({ open, say, edit, still }) {
    const note = (id, text, x, y) => card(id, text, x, y, 'yellow', { height: 96 });
    await open({
      title: 'Customer interviews',
      notes: [
        note('a', 'Takes ages to load', 10, 20), note('b', 'Total price is a surprise', 200, 50), note('c', 'Where is my order?', 395, 15),
        note('d', 'Shipping cost shows up late', 560, 90), note('e', 'No delivery updates', 60, 145), note('f', 'Photos load slowly', 255, 175),
        note('g', 'Coupon field is confusing', 415, 150), note('h', 'Freezes on my phone', 572, 215), note('i', 'Courier never called', 90, 262),
      ],
    });
    await sleep(700);
    await say('You', 'Group these by theme');
    await sleep(1200);
    const columns = [['Speed', 'coral', ['a', 'f', 'h']], ['Price', 'mint', ['b', 'd', 'g']], ['Delivery', 'sky', ['c', 'e', 'i']]];
    await edit({
      update: columns.flatMap(([, color, ids], col) => ids.map((id, row) => ({ id, color, x: 40 + col * 240, y: 50 + row * 106 }))),
    });
    await sleep(700);
    await edit({ add: columns.map(([name], col) => label(`h${col}`, name, 40 + col * 240, 0)) });
    await sleep(500);
    await say('Agent', 'Three themes. Move anything I misread.');
    await sleep(900);
    await still();
    await sleep(2200);
  },

  async walkthrough({ open, still, page }) {
    const step = (n) => page.waitForFunction((n) => document.body.innerText.includes(`${n} / 2`), n, { timeout: 15000 });
    await open({
      title: 'Why we changed checkout',
      notes: [
        label('p', 'The problem', 0, 0), card('p1', '4 in 10 people leave at sign-up', 0, 50, 'coral'), card('p2', 'Most of them are on a phone', 170, 50, 'coral'),
        label('f', 'The fix', 520, 0), card('f1', 'Pay with just an email', 520, 50, 'mint'), card('f2', 'Offer an account later', 690, 50, 'mint'),
      ],
      prepare: (id) => tool('set_walkthrough', {
        boardId: id, title: 'Why we changed checkout',
        steps: [
          { text: 'Four in ten people left at sign-up.', focus: ['p', 'p1', 'p2'] },
          { text: 'So now they pay first.', focus: ['f', 'f1', 'f2'] },
        ],
      }),
      async ready() {
        await page.evaluate(() => {
          document.body.classList.add('touring');
          [...document.querySelectorAll('header button')].find((b) => b.title.startsWith('Play the walkthrough')).click();
        });
        await sleep(1100);
      },
    });
    await step(1);
    await sleep(2600);
    await still();
    await step(2);
    await sleep(3000);
  },
};

const STAGE_CSS = `
  body > * { cursor: none !important; }
  body:not(.touring) .studio-panel { visibility: hidden !important; }
  #chat { position: fixed; z-index: 99999; left: 50%; bottom: 26px; translate: -50% 0; display: flex; gap: 12px; align-items: center;
    max-width: 860px; padding: 13px 22px 13px 14px; border-radius: 18px; background: #1f1d1a; color: #faf8f4; white-space: nowrap;
    font: 600 21px/1.3 Inter, sans-serif; box-shadow: 0 12px 30px -8px #0006; animation: chat 200ms ease-out; }
  #chat b { padding: 4px 11px; border-radius: 9px; font-size: 16px; color: #1f1d1a; background: #ffd83d; }
  #chat.agent { background: #6542d5; } #chat.agent b { background: #fff; color: #6542d5; }
  #key { position: fixed; z-index: 99999; left: 50%; top: 50%; translate: -50% -50%; padding: 18px 30px; border-radius: 18px;
    background: #fffdf9; color: #1f1d1a; border: 1px solid #1f1d1a33; border-bottom-width: 7px; font: 700 44px Inter, sans-serif;
    box-shadow: 0 18px 50px -10px #0006; animation: chat 160ms ease-out; }
  #pointer { position: fixed; z-index: 99999; left: 0; top: 0; width: 34px; height: 34px; pointer-events: none; }
  @keyframes chat { from { opacity: 0; scale: .94; } }
`;

async function record(browser, name) {
  const dir = mkdtempSync(join(tmpdir(), 'clip-'));
  const context = await browser.newContext({ viewport: SIZE });
  const page = await context.newPage();
  const cdp = await context.newCDPSession(page);
  const frames = [];
  cdp.on('Page.screencastFrame', ({ data, metadata, sessionId }) => {
    frames.push({ at: metadata.timestamp, file: join(dir, `${String(frames.length).padStart(5, '0')}.png`) });
    writeFileSync(frames.at(-1).file, Buffer.from(data, 'base64'));
    cdp.send('Page.screencastFrameAck', { sessionId }).catch(() => {});
  });

  const camera = { cx: 352, cy: 212, zoom: 1.28 };
  let id;
  const stage = {
    page,
    board: () => id,
    async open({ title, notes, prepare, ready }) {
      id = /\(([\w-]+)\) \|/.exec(await tool('create_board', { title, layout: 'freeform', notes }))[1];
      await prepare?.(id);
      await page.addInitScript(([key, value]) => localStorage.setItem(key, value), [`think-visually:camera:${id}`, JSON.stringify(camera)]);
      await page.goto(`${APP}/${id}`);
      await page.waitForSelector('[data-note-id]');
      await page.addStyleTag({ content: STAGE_CSS });
      await page.evaluate(() => document.fonts.ready);
      await sleep(900);
      await ready?.();
      await cdp.send('Page.startScreencast', { format: 'png', everyNthFrame: 2 });
      await sleep(300);
    },
    edit: (edit) => tool('mutate_notes', { boardId: id, ...edit }),
    say: (who, text) => page.evaluate(([who, text]) => {
      document.querySelector('#chat')?.remove();
      const chat = Object.assign(document.createElement('div'), { id: 'chat', className: who.toLowerCase() });
      chat.append(Object.assign(document.createElement('b'), { textContent: who }), text);
      document.body.append(chat);
    }, [who, text]),
    async press(key, shown) {
      await page.evaluate((shown) => {
        document.querySelector('#chat')?.remove();
        document.body.append(Object.assign(document.createElement('div'), { id: 'key', textContent: shown }));
      }, shown);
      await sleep(550);
      await page.keyboard.press(key);
      await sleep(650);
      await page.evaluate(() => document.querySelector('#key').remove());
    },
    async drag(noteId, x, y) {
      const box = await page.locator(`[data-note-id="${noteId}"]`).boundingBox();
      const from = { x: box.x + box.width / 2, y: box.y + box.height / 2 + 14 };
      const to = { x: from.x + (x - (box.x - SIZE.width / 2) / camera.zoom - camera.cx) * camera.zoom, y: from.y + (y - (box.y - SIZE.height / 2) / camera.zoom - camera.cy) * camera.zoom };
      await page.evaluate(() => {
        const pointer = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
        pointer.id = 'pointer';
        pointer.setAttribute('viewBox', '0 0 24 24');
        pointer.innerHTML = '<path d="M4 3 L20 11 L12.5 13 L9.5 20 Z" fill="#1f1d1a" stroke="#fff" stroke-width="1.6" stroke-linejoin="round"/>';
        document.body.append(pointer);
        addEventListener('pointermove', (e) => { pointer.style.transform = `translate(${e.clientX - 5}px, ${e.clientY - 4}px)`; }, true);
      });
      const glide = async (a, b, steps) => {
        for (let i = 1; i <= steps; i++) {
          const t = i / steps;
          const eased = t * t * (3 - 2 * t);
          await page.mouse.move(a.x + (b.x - a.x) * eased, a.y + (b.y - a.y) * eased);
          await sleep(30);
        }
      };
      await glide({ x: from.x + 190, y: from.y + 110 }, from, 14);
      await page.mouse.down();
      await glide(from, to, 26);
      await page.mouse.up();
      await sleep(200);
      await page.mouse.click(SIZE.width - 20, 300);
      await page.evaluate(() => document.querySelector('#pointer').remove());
    },
    still: async () => {
      await page.screenshot({ path: join(dir, 'still.png') });
      execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-i', join(dir, 'still.png'), '-quality', '85', join(OUT, `${name}.webp`)]);
    },
  };

  await CLIPS[name](stage);
  const end = Date.now() / 1000;
  await cdp.send('Page.stopScreencast');
  await context.close();

  const list = frames.map(({ at, file }, i) => `file '${file}'\nduration ${Math.max(0.001, (frames[i + 1]?.at ?? end) - at).toFixed(3)}`);
  writeFileSync(join(dir, 'list.txt'), `${list.join('\n')}\nfile '${frames.at(-1).file}'\n`);
  const gif = join(OUT, `${name}.gif`);
  execFileSync('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', join(dir, 'list.txt'), '-filter_complex',
    `fps=${FPS},split[a][b];[a]palettegen=max_colors=128:stats_mode=full[p];[b][p]paletteuse=dither=none:diff_mode=rectangle`, '-loop', '0', gif]);
  rmSync(dir, { recursive: true });
  console.log(name, frames.length, 'frames', (end - frames[0].at).toFixed(1), 's');
}

const browser = await chromium.launch({ executablePath: process.env.CHROMIUM, args: ['--no-sandbox'] });
for (const name of process.argv.length > 2 ? process.argv.slice(2) : Object.keys(CLIPS)) await record(browser, name);
await browser.close();
