// @vitest-environment happy-dom
import { act, createElement as h, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoard } from '@clanker-canvas/core';
import { Whiteboard, useBoardState, useWhiteboard } from '@clanker-canvas/react';
import { Showcase } from '../src/client/components/Showcase.js';
import { WhiteboardView } from '../src/client/components/WhiteboardView.js';

let root: Root;
let host: HTMLElement;

beforeEach(() => {
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);
  host = document.createElement('main');
  document.body.appendChild(host);
  root = createRoot(host);
});
afterEach(() => {
  act(() => root.unmount());
  host.remove();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('React embed', () => {
  it('edits locally with no network, shared app controls or storage', () => {
    const network = vi.fn();
    vi.stubGlobal('WebSocket', network);
    vi.stubGlobal('fetch', network);
    const write = vi.spyOn(Storage.prototype, 'setItem');
    const onChange = vi.fn();
    act(() => root.render(h(StrictMode, null, h(Whiteboard, {
      initialNotes: [{ text: 'Imported' }], onChange,
    }))));
    expect(host.textContent).toContain('Imported');
    expect(host.textContent).not.toContain('Agent');
    expect(host.querySelector('header')).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
    act(() => host.querySelector<HTMLButtonElement>('button[title^="Add sticky"]')!.click());
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange.mock.calls[0][0].notes).toHaveLength(2);
    const input = host.querySelector('[contenteditable]')!;
    act(() => {
      input.textContent = 'My local note';
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });
    expect(onChange.mock.lastCall![0].notes[1].text).toBe('My local note');
    expect(network).not.toHaveBeenCalled();
    expect(write).not.toHaveBeenCalled();
  });

  it('draws arrows by clicking two notes, then changes, reverses and deletes them', () => {
    const board = createBoard({ initialNotes: [{ id: 'a', text: 'A', x: 0, y: 0 }, { id: 'b', text: 'B', x: 400, y: 300 }] });
    act(() => root.render(h(Whiteboard, { board })));
    const toolbar = host.querySelectorAll('footer')[1];
    const button = (label: string) => toolbar.querySelector<HTMLButtonElement>(`button[aria-label="${label}"]`)!;
    const pointer = (type: string, target: EventTarget) => target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: 5, clientY: 5,
    }));
    const click = (id: string) => act(() => {
      pointer('pointerdown', host.querySelector(`[data-note-id="${id}"]`)!);
      pointer('pointerup', window);
    });
    act(() => button('Draw an arrow').click());
    expect(host.querySelector('[role="status"]')!.textContent).toContain('starts');
    click('a');
    expect(host.querySelector('[role="status"]')!.textContent).toContain('points to');
    click('b');
    expect(host.querySelector('[role="status"]')).toBeNull();
    const arrow = () => board.getState().connectors![0];
    expect(arrow()).toMatchObject({ from: 'a', to: 'b', route: 'straight' });
    const path = () => host.querySelector('[data-connector-id] .connector-line')!.getAttribute('d')!;
    const straight = path();
    act(() => button('Arrow with right-angled turns').click());
    expect(arrow().route).toBe('elbow');
    expect(path()).toContain('Q');
    expect(path()).not.toBe(straight);

    // The arrow follows a moved note without being edited itself.
    const saved = arrow();
    const before = path();
    act(() => board.updateNote('b', { x: 700 }));
    expect(path()).not.toBe(before);
    expect(arrow()).toEqual(saved);

    act(() => button('Reverse arrow').click());
    expect(arrow()).toMatchObject({ from: 'b', to: 'a' });
    act(() => button('Label arrow').click());
    const input = host.querySelector<HTMLInputElement>('input[aria-label="Arrow label"]')!;
    act(() => {
      Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')!.set!.call(input, 'Yes');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });
    act(() => { input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true })); });
    expect(arrow().label).toBe('Yes');
    expect(host.querySelector('[data-connector-label]')!.textContent).toBe('Yes');
    act(() => button('Delete arrow').click());
    expect(board.getState().connectors).toBeUndefined();
    act(() => board.undo());
    expect(arrow().label).toBe('Yes');
  });

  it('copies and pastes elements with their arrows, and leaves text fields alone', () => {
    const board = createBoard({
      initialNotes: [
        { id: 'a', text: '**Pay** by card & more', x: 0, y: 0 },
        { id: 'b', kind: 'text', text: 'See [docs](https://example.com)', x: 0, y: 300 },
      ],
      initialConnectors: [{ from: 'a', to: 'b', label: 'then' }],
    });
    act(() => root.render(h(Whiteboard, { board })));
    const region = host.querySelector<HTMLElement>('[role="region"]')!;
    const clipboard = new Map<string, string>();
    const clipboardData = {
      setData: (type: string, value: string) => { clipboard.set(type, value); },
      getData: (type: string) => clipboard.get(type) ?? '',
    };
    const fire = (type: 'copy' | 'cut' | 'paste', target: EventTarget = document.body) => {
      const event = Object.assign(new Event(type, { bubbles: true, cancelable: true }), { clipboardData });
      act(() => { target.dispatchEvent(event); });
      return event.defaultPrevented;
    };

    // Nothing selected, nothing copied.
    act(() => region.focus());
    expect(fire('copy')).toBe(false);
    expect(fire('paste')).toBe(false);

    act(() => { region.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true })); });
    expect(fire('copy')).toBe(true);
    expect(clipboard.get('text/plain')).toBe('Pay by card & more\n\nSee [docs](https://example.com)');
    expect(clipboard.get('text/html')).toContain('<strong>Pay</strong> by card &amp; more');

    expect(fire('paste')).toBe(true);
    expect(fire('paste')).toBe(true);
    const { notes, connectors } = board.getState();
    expect(notes.map((n) => [n.kind, n.x, n.y])).toEqual([
      [undefined, 0, 0], ['text', 0, 300],
      [undefined, 28, 28], ['text', 28, 328],
      [undefined, 56, 56], ['text', 56, 356],
    ]);
    expect(new Set(notes.map((n) => n.id)).size).toBe(6);
    expect(connectors).toHaveLength(3);
    expect(connectors![2]).toMatchObject({ from: notes[4].id, to: notes[5].id, label: 'then' });
    // Each paste is one undo step.
    act(() => board.undo());
    expect(board.getState().notes).toHaveLength(4);

    // With the mouse over the canvas, the copies are centred on it. Off the canvas, they aren't.
    const canvas = host.querySelector('[data-note-id="a"]')!.parentElement!;
    const mouse = (type: string, x = 0, y = 0) => canvas.dispatchEvent(
      new PointerEvent(type, { bubbles: true, pointerType: 'mouse', clientX: x, clientY: y }));
    const centre = () => {
      const pasted = board.getState().notes.slice(-2);
      const mid = (from: number[], to: number[]) => (Math.min(...from) + Math.max(...to)) / 2;
      const world = canvas.closest<HTMLElement>('[style*="scale("]')!.style.transform;
      const [x, y, zoom] = world.match(/translate3d\((.+)px, (.+)px, 0\) scale\((.+)\)/)!.slice(1).map(Number);
      return [
        mid(pasted.map((n) => n.x), pasted.map((n) => n.x + n.width)) * zoom + x,
        mid(pasted.map((n) => n.y), pasted.map((n) => n.y + n.height)) * zoom + y,
      ];
    };
    mouse('pointermove', 640, 410);
    fire('paste');
    expect(Math.abs(centre()[0] - 640)).toBeLessThan(2);
    expect(Math.abs(centre()[1] - 410)).toBeLessThan(2);
    act(() => board.undo());

    // Cut takes the elements and their arrow off the board, as one undo step. Pasting brings them back.
    mouse('pointerleave');
    act(() => { region.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true })); });
    const uncut = board.getState();
    expect(fire('cut')).toBe(true);
    expect(board.getState().notes).toHaveLength(0);
    expect(board.getState().connectors).toBeUndefined();
    expect(fire('cut')).toBe(false);
    fire('paste');
    expect(board.getState().notes.map((n) => [n.text, n.x, n.y])).toEqual(uncut.notes.map((n) => [n.text, n.x, n.y]));
    expect(board.getState().connectors).toHaveLength(uncut.connectors!.length);
    act(() => board.undo());
    act(() => board.undo());
    expect(board.getState().notes).toEqual(uncut.notes);

    const field = document.createElement('input');
    host.appendChild(field);
    field.focus();
    expect(fire('cut', field)).toBe(false);
    expect(fire('paste', field)).toBe(false);
    field.remove();

    act(() => region.focus());
    clipboard.set('application/x-clanker-canvas', '{"notes":[{"id":"x","text":5}]}');
    expect(fire('paste')).toBe(false);
    expect(board.getState().notes).toHaveLength(4);
  });

  it('drags a copy with Option/Alt held, leaving the original in place', () => {
    const board = createBoard({
      initialNotes: [{ id: 'a', text: 'A', x: 0, y: 0 }, { id: 'b', text: 'B', x: 0, y: 300 }],
      initialConnectors: [{ from: 'a', to: 'b' }],
    });
    act(() => root.render(h(Whiteboard, { board })));
    const pointer = (type: string, target: EventTarget, x: number, y: number, altKey = true) => act(() => {
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerId: 1, pointerType: 'mouse', button: 0, clientX: x, clientY: y, altKey, ctrlKey: type !== 'pointerdown',
      }));
    });
    const card = () => host.querySelector('[data-note-id="a"]')!;
    const at = () => board.getState().notes.map((n) => [n.text, n.x, n.y]);
    const before = at();

    // A click alone copies nothing.
    pointer('pointerdown', card(), 5, 5);
    pointer('pointerup', window, 5, 5);
    expect(at()).toEqual(before);

    act(() => { host.querySelector('[role="region"]')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'a', metaKey: true, bubbles: true })); });
    pointer('pointerdown', card(), 5, 5);
    pointer('pointermove', window, 205, 5);
    pointer('pointermove', window, 405, 5);
    pointer('pointerup', window, 405, 5);
    const after = at();
    expect(after.slice(0, 2)).toEqual(before);
    expect(after).toHaveLength(4);
    expect(after[2][1]).toBeGreaterThan(300);
    expect(after[3]).toEqual(['B', after[2][1], 300]);
    const { notes, connectors } = board.getState();
    expect(connectors).toHaveLength(2);
    expect(connectors![1]).toMatchObject({ from: notes[2].id, to: notes[3].id });
    act(() => board.undo());
    expect(at()).toEqual(before);

    // Dropped back where it started: no hidden copy.
    pointer('pointerdown', card(), 5, 5);
    pointer('pointermove', window, 105, 5);
    pointer('pointermove', window, 5, 5);
    pointer('pointerup', window, 5, 5);
    expect(at()).toEqual(before);

    // Without the key it still moves.
    pointer('pointerdown', card(), 5, 5, false);
    pointer('pointermove', window, 105, 5, false);
    pointer('pointerup', window, 105, 5, false);
    expect(at()).toHaveLength(2);
    expect(at()[0][1]).toBeGreaterThan(0);
  });

  it('keeps Undo available while editing and with a selection on mobile', () => {
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
    const board = createBoard();
    act(() => root.render(h(Whiteboard, { board })));
    const dock = host.querySelector('footer')!;
    const dialog = () => host.querySelector('[role="dialog"]');
    const button = (label: string) => {
      const controls = dialog() ?? dock;
      return Array.from(controls.querySelectorAll('button')).find(btn =>
        (btn.getAttribute('aria-label') ?? btn.textContent?.trim()) === label
      )!;
    };
    const tap = (label: string) => act(() => button(label).click());
    const type = (text: string) => act(() => {
      const input = dialog()!.querySelector('[contenteditable]')!;
      input.textContent = text;
      input.dispatchEvent(new InputEvent('input', { bubbles: true }));
    });

    expect(button('Undo').textContent).toBe('Undo');
    expect(button('Undo').disabled).toBe(true);
    tap('Note');
    expect(dialog()).toBeTruthy();
    type('First draft');
    tap('Undo');
    expect(board.getState().notes[0].text).toBe('');
    tap('Redo');
    expect(board.getState().notes[0].text).toBe('First draft');
    type('Revised');
    tap('Undo');
    expect(board.getState().notes[0].text).toBe('First draft');
    type('Second draft');
    expect(button('Redo').disabled).toBe(true);
    tap('Done');
    expect(dialog()).toBeNull();
    expect(button('Edit note')).toBeTruthy();
    tap('Undo');
    expect(board.getState().notes[0].text).toBe('First draft');
    tap('Duplicate selected');
    expect(board.getState().notes).toHaveLength(2);
    tap('Undo');
    expect(board.getState().notes).toHaveLength(1);
    expect(button('Note')).toBeTruthy();
    tap('Note');
    tap('Undo');
    expect(dialog()).toBeNull();
    expect(button('Note')).toBeTruthy();
    tap('Redo');
    expect(board.getState().notes).toHaveLength(2);
  });

  it('shares the controller with its host and confines shortcuts to one board', () => {
    const second = createBoard({ initialNotes: [{ id: 'b', text: 'Second' }] });
    function App() {
      const first = useWhiteboard({ initialNotes: [{ id: 'a', text: 'First' }] });
      const state = useBoardState(first);
      return h('section', {}, h('output', {}, String(state.notes.length)),
        h(Whiteboard, { board: first }), h(Whiteboard, { board: second }));
    }
    act(() => root.render(h(App)));
    const [a, b] = host.querySelectorAll('.clanker-canvas-root');
    const key = (el: Element, key: string) => act(() => {
      el.dispatchEvent(new KeyboardEvent('keydown', { key, ctrlKey: true, bubbles: true }));
    });
    key(a, 'a');
    key(host, 'Delete');
    expect(host.querySelector('output')!.textContent).toBe('1');
    key(a, 'Delete');
    expect(host.querySelector('output')!.textContent).toBe('0');
    key(a, 'z');
    expect(a.textContent).toContain('First');
    act(() => second.updateNote('b', { text: 'Externally changed' }));
    expect(b.textContent).toContain('Externally changed');
    expect(a.textContent).not.toContain('Externally changed');
  });
});

it('bridges hosted edits once and applies agent updates without echoing them', () => {
  let socket: TestSocket;
  class TestSocket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    send = vi.fn();
    close = vi.fn();
    constructor() { super(); socket = this; }
  }
  vi.stubGlobal('WebSocket', TestSocket);
  const board = createBoard({ id: 'testboard', initialNotes: [{ id: 'one', text: 'Initial' }] });
  act(() => root.render(h(WhiteboardView, {
    boardId: 'testboard', darkMode: false, onGoHome: vi.fn(), onToggleDarkMode: vi.fn(),
  })));
  const deliver = (message: object) => act(() => {
    socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  });
  deliver({ type: 'board:init', board: board.getState(), agentWaiting: false, hasPendingChanges: false });
  expect(host.textContent).toContain('Initial');
  expect(socket!.send).not.toHaveBeenCalled();
  act(() => host.querySelector<HTMLButtonElement>('button[title^="Add sticky"]')!.click());
  expect(socket!.send).toHaveBeenCalledTimes(1);
  expect(JSON.parse(socket!.send.mock.calls[0][0]).type).toBe('note:create');
  board.updateNote('one', { text: 'From agent' });
  deliver({ type: 'board:state', source: 'agent', board: board.getState(), fitView: true });
  expect(host.textContent).toContain('From agent');
  expect(socket!.send).toHaveBeenCalledTimes(1);
});

describe('board gestures', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.spyOn(HTMLElement.prototype, 'clientWidth', 'get').mockReturnValue(375);
  });
  afterEach(() => vi.useRealTimers());

  function setup() {
    const board = createBoard({ initialNotes: [{ id: 'one', text: 'First' }] });
    const onChange = vi.fn();
    act(() => root.render(h(Whiteboard, { board, onChange })));
    const card = host.querySelector('[data-note-id="one"]')!;
    const note = card.querySelector('.note-text')!;
    const corner = card.querySelector('[title*="resize"]')!;
    const canvas = host.querySelector('.whiteboard-viewport')!.firstElementChild!;
    const camera = () => (canvas.firstElementChild as HTMLElement).style.transform;
    const selected = () => host.querySelector('[aria-label="Edit note"]') !== null;
    return { board, note, corner, canvas, camera, selected, onChange };
  }

  function pointer(target: EventTarget, type: string, x = 20, id = 1, pointerType = 'touch') {
    act(() => {
      target.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType, pointerId: id, button: 0, clientX: x, clientY: 45,
      }));
    });
  }

  function hold() {
    act(() => { vi.advanceTimersByTime(400); });
  }

  it('pans from the note body, folded corner and background without editing the board', () => {
    const { board, note, corner, canvas, camera, selected, onChange } = setup();
    const before = board.getState();
    for (const target of [note, corner, canvas]) {
      const start = camera();
      pointer(target, 'pointerdown');
      pointer(window, 'pointermove', 60);
      hold(); // A pause mid-pan must not turn the gesture into a drag.
      pointer(window, 'pointermove', 90);
      pointer(window, 'pointerup', 90);
      expect(camera()).not.toBe(start);
      expect(selected()).toBe(false);
    }
    expect(board.getState()).toBe(before);
    expect(board.canUndo).toBe(false);
    expect(onChange).not.toHaveBeenCalled();
  });

  it('preserves selection when panning over a selected note and still allows a tap to edit', () => {
    const { note, camera, selected, onChange } = setup();
    pointer(note, 'pointerdown');
    expect(selected()).toBe(false);
    pointer(window, 'pointerup');
    expect(selected()).toBe(true);
    const start = camera();
    pointer(note, 'pointerdown');
    pointer(window, 'pointermove', 80);
    pointer(window, 'pointerup', 80);
    expect(camera()).not.toBe(start);
    expect(selected()).toBe(true);
    expect(host.querySelector('[role="dialog"]')).toBeNull();
    pointer(note, 'pointerdown');
    pointer(window, 'pointerup');
    expect(host.querySelector('[role="dialog"]')).toBeTruthy();
    expect(onChange).not.toHaveBeenCalled();
  });

  it('moves and resizes after a hold, with one undo step per gesture', () => {
    const { board, note, corner, camera, onChange } = setup();
    const start = camera();
    const original = board.getState().notes[0];
    for (const target of [note, corner]) {
      pointer(target, 'pointerdown');
      hold();
      pointer(window, 'pointermove', 50);
      pointer(window, 'pointermove', 65);
      pointer(window, 'pointerup', 65);
    }
    expect(camera()).toBe(start);
    expect(onChange).toHaveBeenCalledTimes(2);
    expect(board.getState().notes[0].width).toBeGreaterThan(original.width);
    act(() => board.undo());
    expect(board.getState().notes[0].width).toBe(original.width);
    expect(board.getState().notes[0].x).toBeGreaterThan(original.x);
    act(() => board.undo());
    expect(board.getState().notes[0]).toEqual(original);
  });

  it('cancels a pending hold on pointer cancellation or a second finger', () => {
    const { board, note, camera, selected } = setup();
    pointer(note, 'pointerdown');
    pointer(window, 'pointercancel');
    hold();
    expect(selected()).toBe(false);
    const start = camera();
    pointer(note, 'pointerdown');
    pointer(note, 'pointerdown', 120, 2);
    hold();
    pointer(window, 'pointermove', 170, 2);
    pointer(window, 'pointerup', 170, 2);
    pointer(window, 'pointerup');
    expect(camera()).not.toBe(start);
    expect(selected()).toBe(false);
    expect(board.canUndo).toBe(false);
  });

  it.each(['mouse', 'pen'])('keeps direct %s dragging', pointerType => {
    const { board, note, camera } = setup();
    const start = camera();
    const before = board.getState().notes[0].x;
    pointer(note, 'pointerdown', 20, 1, pointerType);
    pointer(window, 'pointermove', 80, 1, pointerType);
    pointer(window, 'pointerup', 80, 1, pointerType);
    expect(camera()).toBe(start);
    expect(board.getState().notes[0].x).toBeGreaterThan(before);
  });
});

it('shows only current homepage notes and protects local edits from incoming changes', async () => {
  vi.useFakeTimers();
  try {
    const note = createBoard({ initialNotes: [{ text: 'First', id: 'a' }] }).getState().notes[0];
    let revision = 1;
    const request = vi.fn(async () => ({ ok: true, json: async () => ({
      title: 'Coffee lab', revision, updatedAt: Date.now(),
      notes: [{ ...note, text: 'Idea ' + revision }],
    }) }));
    vi.stubGlobal('fetch', request);
    await act(async () => root.render(h(Showcase, { darkMode: false })));
    expect(host.textContent).toContain('Idea 1');
    expect(host.textContent).not.toMatch(/Replay|Pause/);
    revision++;
    await act(async () => vi.advanceTimersByTimeAsync(15000));
    expect(host.textContent).toContain('Idea 2');
    act(() => host.querySelector<HTMLButtonElement>('button[title^="Add sticky"]')!.click());
    revision++;
    await act(async () => vi.advanceTimersByTimeAsync(18000));
    expect(host.textContent).toContain('Idea 2');
    expect(host.querySelectorAll('[data-note-id]')).toHaveLength(2);
    expect(request).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});

it('keeps the full-screen homepage draggable through the floating heading', async () => {
  const { LandingPage } = await import('../src/client/components/LandingPage.js');
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => null })));
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue(new DOMRect(0, 0, 1200, 800));
  await act(async () => root.render(h(LandingPage, {
    darkMode: false, onToggleDarkMode: vi.fn(), onOpenBoard: vi.fn(),
  })));
  const canvas = host.querySelector('main > .showcase-board')!;
  expect(canvas.classList.contains('idle')).toBe(true);
  expect(canvas.querySelector('h1')?.textContent).toBe('Think together.');
  expect(canvas.querySelector('.whiteboard-viewport')).toBeTruthy();
  const note = host.querySelector<HTMLElement>('[data-note-id="music"]')!;
  const drag = (target: EventTarget, type: string, clientY: number) => act(() => {
    target.dispatchEvent(new PointerEvent(type, {
      bubbles: true, pointerType: 'mouse', pointerId: 1, button: 0, clientX: 600, clientY,
    }));
  });
  drag(note, 'pointerdown', 230);
  expect(canvas.classList.contains('idle')).toBe(false);
  expect(canvas.querySelector('.home-intro')?.hasAttribute('aria-hidden')).toBe(false);
  drag(window, 'pointermove', 55);
  drag(window, 'pointerup', 55);
  expect(note.style.transform).toMatch(/translate3d\([^,]+, -\d+px/);
});

it('lets visitors scroll past the homepage canvas', async () => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => null })));
  await act(async () => root.render(h(Showcase, { darkMode: false })));
  const canvas = host.querySelector('.whiteboard-viewport > div')!;
  const wheel = (ctrlKey: boolean) => {
    const event = new WheelEvent('wheel', { bubbles: true, cancelable: true, deltaY: 100 });
    Object.defineProperty(event, 'ctrlKey', { value: ctrlKey });
    act(() => { canvas.dispatchEvent(event); });
    return event;
  };
  expect(wheel(false).defaultPrevented).toBe(false);
  act(() => { canvas.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, pointerType: 'touch', pointerId: 1 })); });
  expect(host.querySelector('.showcase-board.idle')).toBeTruthy();
  expect(wheel(true).defaultPrevented).toBe(true);
  expect(host.querySelector('.showcase-board.idle')).toBeNull();
});

it.each(['canvas', 'note'])('keeps the homepage title when double-clicking a %s', async target => {
  vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => null })));
  await act(async () => root.render(h(Showcase, { darkMode: false })));
  const element = host.querySelector(target === 'note' ? '[data-note-id]' : '.whiteboard-viewport > div')!;
  for (let i = 0; i < 2; i++) {
    for (const type of ['pointerdown', 'pointerup']) {
      act(() => element.dispatchEvent(new PointerEvent(type, {
        bubbles: true, pointerType: 'mouse', pointerId: 1, button: 0, clientX: 320, clientY: 250,
      })));
    }
  }
  act(() => element.dispatchEvent(new MouseEvent('dblclick', { bubbles: true, clientX: 320, clientY: 250 })));
  expect(host.querySelector('[contenteditable]')).toBeTruthy();
  const title = host.querySelector('h1')!;
  expect(title.textContent).toBe('Think together.');
  expect(title.closest('[aria-hidden="true"], [hidden]')).toBeNull();
});

it('swarms in bursts, keeps live notes and yields to visitors without writing to the server', async () => {
  vi.useFakeTimers();
  try {
    const live = createBoard({ title: 'A café for night owls', initialNotes: [
      { id: 'a', text: 'Cold brew', x: 0, y: 0 },
      { id: 'b', text: 'A window seat', x: 280, y: 0 },
      { id: 'c', text: 'A reading lamp', x: 0, y: 220 },
      { id: 'd', text: 'Cookies', x: 280, y: 220 },
    ] }).getState();
    const request = vi.fn(async () => ({ ok: true, json: async () => live }));
    vi.stubGlobal('fetch', request);
    await act(async () => root.render(h(Showcase, { darkMode: false })));
    const cards = () => Array.from(host.querySelectorAll<HTMLElement>('[data-note-id]'));
    const positions = () => cards().map(el => el.style.transform);
    const start = positions();
    await act(async () => vi.advanceTimersByTimeAsync(1950));
    expect(host.querySelectorAll('.demo-cursor')).toHaveLength(8);
    expect(cards()).toHaveLength(8);
    expect(positions()).not.toEqual(start);
    const firstBurst = positions();
    await act(async () => vi.advanceTimersByTimeAsync(3400));
    expect(positions()).not.toEqual(firstBurst);
    expect(host.querySelectorAll('.demo-cursor')).toHaveLength(0);
    expect(host.textContent).toContain('Menu');
    expect(host.textContent).toContain('Space');
    const settled = positions();
    await act(async () => vi.advanceTimersByTimeAsync(1800));
    expect(positions()).toEqual(settled);
    await act(async () => vi.advanceTimersByTimeAsync(30000));
    expect(cards()).toHaveLength(8);
    for (const note of live.notes) {
      expect(host.querySelector('[data-note-id="' + note.id + '"]')?.textContent).toBe(note.text);
    }
    const before = positions();
    act(() => host.querySelector<HTMLButtonElement>('button[title^="Add sticky"]')!.click());
    await act(async () => vi.advanceTimersByTimeAsync(20000));
    expect(positions().slice(0, before.length)).toEqual(before);
    expect(host.querySelector('.demo-cursor')).toBeNull();
    expect(live.notes).toHaveLength(4);
    for (const [url, options] of request.mock.calls) {
      expect(url).toBe('/api/showcase');
      expect(options.method).toBeUndefined();
    }
  } finally { vi.useRealTimers(); }
});

it('leaves the live board still when reduced motion is enabled', async () => {
  vi.useFakeTimers();
  try {
    vi.spyOn(window, 'matchMedia').mockReturnValue({
      matches: true, addEventListener: vi.fn(), removeEventListener: vi.fn(),
    } as unknown as MediaQueryList);
    vi.stubGlobal('fetch', vi.fn(async () => ({ ok: true, json: async () => null })));
    await act(async () => root.render(h(Showcase, { darkMode: false })));
    const original = host.textContent;
    await act(async () => vi.advanceTimersByTimeAsync(10000));
    expect(host.textContent).toBe(original);
    expect(host.querySelector('.demo-cursor')).toBeNull();
  } finally { vi.useRealTimers(); }
});

it('plays a walkthrough from its link: intro, spotlighted steps, then back to the board', () => {
  let socket: EventTarget;
  class TestSocket extends EventTarget {
    static OPEN = 1;
    readyState = 1;
    send = vi.fn();
    close = vi.fn();
    constructor() { super(); socket = this; }
  }
  vi.stubGlobal('WebSocket', TestSocket);
  window.history.replaceState({}, '', '/tourboard/walkthrough');
  const board = createBoard({ id: 'tourboard', title: 'Roadmap', initialNotes: [
    { id: 'one', text: 'Discovery', x: 0, y: 0 }, { id: 'two', text: 'Delivery', x: 600, y: 0 },
  ] });
  board.setWalkthrough({ title: 'Roadmap tour', intro: 'Two stops.', steps: [
    { text: 'We start with discovery.', focus: ['one'] }, { text: 'Then we deliver.', focus: ['two'] },
  ] });
  act(() => root.render(h(WhiteboardView, {
    boardId: 'tourboard', startWalkthrough: true, darkMode: false, onGoHome: vi.fn(), onToggleDarkMode: vi.fn(),
  })));
  act(() => {
    socket.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({
      type: 'board:init', board: board.getState(), agentWaiting: false, hasPendingChanges: false,
    }) }));
  });
  const dialog = () => host.querySelector('[role="dialog"]');
  const opacity = (id: string) => (host.querySelector(`[data-note-id="${id}"]`)!.parentElement as HTMLElement).style.opacity;
  expect(dialog()?.textContent).toContain('Roadmap tour');
  expect(dialog()?.textContent).toContain('2 stops');
  expect(host.querySelector('header')!.hidden).toBe(true);
  const undo = () => host.querySelector<HTMLElement>('button[title^="Undo"]')!.closest('footer')!;
  expect(undo().style.display).toBe('none');

  act(() => host.querySelector<HTMLButtonElement>('[role="dialog"] button:not([title])')!.click());
  expect(dialog()?.textContent).toContain('1 / 2');
  expect(dialog()?.textContent).toContain('We start with discovery.');
  expect([opacity('one'), opacity('two')]).toEqual(['1', '0.16']);

  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowRight' })); });
  expect(dialog()?.textContent).toContain('2 / 2');
  expect([opacity('one'), opacity('two')]).toEqual(['0.16', '1']);

  act(() => { window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' })); });
  expect(dialog()).toBeNull();
  expect(window.location.pathname).toBe('/tourboard');
  expect([opacity('one'), opacity('two')]).toEqual(['1', '1']);
  expect(host.querySelector('header')!.hidden).toBe(false);
  expect(undo().style.display).toBe('');
  expect(host.querySelector('button[title^="Play the walkthrough"]')).not.toBeNull();
});
