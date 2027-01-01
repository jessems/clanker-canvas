import { describe, expect, it } from 'vitest';
import { applyAgentEdit, createBoard, findLayoutIssues, unreadBaseline, type AgentEdit } from '@clanker-canvas/core';

const at = (id: string, x: number, y: number, text = id) => ({ id, text, x, y });
const board = (...notes: ReturnType<typeof at>[]) => createBoard({ initialNotes: notes });
const apply = (b: ReturnType<typeof createBoard>, edit: AgentEdit) => {
  const outcome = b.applyAgentEdit(edit, b.captureBaseline());
  if (outcome.status !== 'applied') throw new Error('refused');
  return outcome.report;
};

describe('agent edits', () => {
  it('says which parts of an edit did nothing', () => {
    const b = board(at('a', 0, 0), at('b', 400, 0));
    expect(apply(b, {
      type: 'mutate', deleteIds: ['x1'], update: [{ id: 'x2', text: '' }], add: [{ id: 'c', text: 'C', nearNoteId: 'x3' }],
      updateConnectors: [{ id: 'x4', label: '' }], deleteConnectorIds: ['x5'],
    }).problems.map(({ action, id }) => [action, id])).toEqual([
      ['delete', 'x1'], ['update', 'x2'], ['add', 'c'], ['deleteConnector', 'x5'], ['updateConnector', 'x4'],
    ]);
    expect(apply(b, { type: 'arrange', layout: 'grid', groups: { one: ['a', 'x6'] } }).problems).toMatchObject([{ action: 'arrange', id: 'x6' }]);
  });

  it('does not complain about an arrow deleted together with its note', () => {
    const b = board(at('a', 0, 0), at('b', 400, 0));
    b.createConnector({ id: 'ab', from: 'a', to: 'b' });
    expect(apply(b, { type: 'mutate', deleteIds: ['a'], deleteConnectorIds: ['ab'] }).problems).toEqual([]);
  });

  it('refuses to replace notes the agent has not seen, but fills an empty board', () => {
    const replace: AgentEdit = { type: 'replace', notes: [{ text: 'New' }] };
    const full = board(at('a', 0, 0)).getState();
    expect(applyAgentEdit(full, unreadBaseline(full), replace).status).toBe('refused');
    const empty = createBoard();
    const unread = empty.captureBaseline();
    empty.setTitle('Renamed');
    expect(applyAgentEdit(empty.getState(), unread, replace).status).toBe('applied');
  });

  it('names layout issues, only for elements the edit touched', () => {
    const b = board(at('a', 0, 0), at('b', 50, 50), at('c', 1000, 0), at('d', 1300, 0), at('e', 1600, 0));
    b.updateNote('b', { x: 50, y: 50 });
    const { issues } = apply(b, {
      type: 'mutate', update: [{ id: 'c', text: 'many words '.repeat(60) }], addConnectors: [{ id: 'ce', from: 'c', to: 'e' }],
    });
    expect(issues).toEqual([
      { type: 'cut_off_text', id: 'c', neededHeight: expect.any(Number) },
      { type: 'arrow_crosses', connectorId: 'ce', id: 'd' },
    ]);
    expect(findLayoutIssues(b.getState())).toContainEqual({ type: 'overlap', ids: ['a', 'b'] });
    b.updateNote('d', { y: 600 });
    expect(findLayoutIssues(b.getState()).filter((i) => i.type === 'arrow_crosses')).toEqual([]);
  });

  it('reports a crossing caused by moving the elements an arrow joins', () => {
    const b = board(at('a', 0, 0), at('b', 1000, 0), at('c', 500, 300));
    b.createConnector({ id: 'ab', from: 'a', to: 'b' });
    expect(apply(b, { type: 'mutate', update: [{ id: 'a', y: 300 }, { id: 'b', y: 300 }] }).issues)
      .toEqual([{ type: 'arrow_crosses', connectorId: 'ab', id: 'c' }]);
  });

  it('says when an element cannot change shape, and finds a neighbour added in the same call', () => {
    const b = createBoard({ initialNotes: [{ id: 't', kind: 'text', text: 'Label', x: 0, y: 0 }] });
    expect(apply(b, { type: 'mutate', update: [{ id: 't', kind: 'decision' }] }).problems).toMatchObject([{ action: 'update', id: 't' }]);
    expect(apply(b, {
      type: 'mutate', add: [{ id: 'box', kind: 'box', text: 'Box', nearNoteId: 'n' }, { id: 'n', text: 'N', x: 500, y: 500 }],
    }).problems).toEqual([]);
  });

  it('leaves the board alone when an edit changes nothing', () => {
    const b = board(at('a', 0, 0));
    const { revision } = b.getState();
    expect(apply(b, { type: 'mutate', deleteIds: ['x'] }).applied.hasChanges).toBe(false);
    expect(b.getState().revision).toBe(revision);
    expect(b.canUndo).toBe(false);
  });

  it("keeps someone else's arrow where they slid it when you undo your own edit", () => {
    const b = board(at('a', 0, 0), at('b', 400, 0));
    b.createConnector({ id: 'ab', from: 'a', to: 'b', fromSide: 'right', fromAt: 0.1 });
    b.updateNote('a', { text: 'Mine' });
    const now = b.getState();
    b.receiveEdit({ ...now, connectors: now.connectors!.map((c) => ({ ...c, fromAt: 0.9 })) }, 'person');
    b.undo();
    expect(b.getState().notes[0].text).toBe('a');
    expect(b.getState().connectors![0].fromAt).toBe(0.9);
  });

  it('finds nothing wrong with its own layouts', () => {
    for (const layout of ['grid', 'flow', 'columns', 'clusters', 'radial'] as const) {
      const b = createBoard({ layout, initialNotes: Array.from({ length: 12 }, (_, i) => ({ text: `A short idea ${i}`, group: `g${i % 3}` })) });
      expect(findLayoutIssues(b.getState()), layout).toEqual([]);
    }
  });
});

describe('undo on a shared board', () => {
  const remote = (b: ReturnType<typeof createBoard>, by: 'agent' | 'person', edit: (other: ReturnType<typeof createBoard>) => void) => {
    const other = createBoard({ initialState: b.getState() });
    edit(other);
    b.receiveEdit(other.getState(), by);
  };
  const text = (b: ReturnType<typeof createBoard>, id: string) => b.getState().notes.find((n) => n.id === id)?.text;

  it('undoes an agent edit first, then your own', () => {
    const b = board(at('a', 0, 0), at('b', 400, 0));
    b.updateNote('a', { text: 'Mine' });
    remote(b, 'agent', (o) => o.replaceBoard({ notes: [{ id: 'z', text: 'Agent' }] }));
    expect(b.getState().notes.map((n) => n.id)).toEqual(['z']);
    b.undo();
    expect([text(b, 'a'), text(b, 'b')]).toEqual(['Mine', 'b']);
    b.undo();
    expect(text(b, 'a')).toBe('a');
    b.redo();
    b.redo();
    expect(b.getState().notes.map((n) => n.id)).toEqual(['z']);
  });

  it('leaves other people\'s work alone when you undo and redo yours', () => {
    const b = board(at('a', 0, 0), at('b', 400, 0), at('c', 800, 0));
    b.updateNote('a', { text: 'Mine', x: 10.4 });
    remote(b, 'person', (o) => {
      o.updateNote('b', { text: 'Theirs' });
      o.updateNote('a', { x: 10 });
      o.createNote({ ...o.getState().notes[0], id: 'new', text: 'Theirs too' });
      o.deleteNotes(['c']);
      o.setTitle('Their title');
    });
    b.undo();
    expect(b.getState()).toMatchObject({ title: 'Their title' });
    expect(b.getState().notes.map((n) => [n.id, n.text, n.x])).toEqual([['a', 'a', 0], ['b', 'Theirs', 400], ['new', 'Theirs too', 10]]);
    b.redo();
    expect([text(b, 'a'), text(b, 'b'), text(b, 'c')]).toEqual(['Mine', 'Theirs', undefined]);
  });

  it('adds no undo step when an agent changes nothing on the board', () => {
    const b = board(at('a', 0, 0));
    remote(b, 'agent', () => {});
    expect(b.canUndo).toBe(false);
  });
});
