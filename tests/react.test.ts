// @vitest-environment happy-dom
import { act, createElement as h, StrictMode } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { createBoard } from '@clanker-canvas/core';
import { Whiteboard, useBoardState, useWhiteboard } from '@clanker-canvas/react';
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
