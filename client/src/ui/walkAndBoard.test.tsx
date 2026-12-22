import { textDocument, type NoteView, type VoteView } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import { Profiler } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge, type ScreenRect } from '../bridge/officeBridge.ts';
import { NoteBook } from '../net/NoteBook.ts';
import { clearNoteKeyMemory } from '../net/noteKeys.ts';
import { es } from './es.ts';
import { NotesLayer } from './NotesLayer.tsx';
import { ObjectLabel } from './ObjectLabel.tsx';
import { ZoneLabels } from './ZoneLabels.tsx';

const drawn = vi.hoisted(() => ({ texts: [] as string[] }));
vi.mock('./RichText.tsx', () => ({
  RichText: ({ document }: { document: { content: { content?: { text?: string }[] }[] } }) => {
    const text = document.content[0]?.content?.[0]?.text ?? '';
    drawn.texts.push(text);
    return <p>{text}</p>;
  },
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearNoteKeyMemory();
  drawn.texts.length = 0;
});

const rect = (x: number, y = 100): ScreenRect => ({ x, y, width: 80, height: 60 });
const shown = (id: string, text: string, x = 10): NoteView => ({ id, region: 'well', x, y: 10, hidden: false, stackId: null, content: textDocument(text), owner: null, carried: 0, review: null });

describe('the bridge', () => {
  it('tells the layout listeners about every move, and the others only when an object or a zone appears or goes', () => {
    const bridge = new OfficeBridge();
    const state = vi.fn();
    const layout = vi.fn();
    bridge.subscribe(state);
    bridge.subscribeLayout(layout);
    bridge.update({ objects: { board: rect(10) }, zones: [rect(0)] });
    expect([state.mock.calls.length, layout.mock.calls.length]).toEqual([1, 1]);
    bridge.update({ objects: { board: rect(11) }, zones: [rect(1)] });
    bridge.update({ objects: { board: rect(12) }, zones: [rect(2)] });
    expect([state.mock.calls.length, layout.mock.calls.length]).toEqual([1, 3]);
    bridge.update({ objects: { board: rect(12) }, zones: [rect(2)] });
    expect(layout.mock.calls).toHaveLength(3);
    bridge.update({ highlight: { id: 'board', by: 'key' } });
    expect([state.mock.calls.length, layout.mock.calls.length]).toEqual([2, 3]);
    bridge.update({ zones: [] });
    expect(state.mock.calls).toHaveLength(3);
  });
});

describe('the label of an object', () => {
  it('follows the object without rendering, and keeps its button, its name and its focus', () => {
    const bridge = new OfficeBridge();
    bridge.update({ objects: { board: rect(300) }, highlight: { id: 'board', by: 'key' } });
    const renders = vi.fn();
    render(
      <Profiler id="label" onRender={renders}>
        <ObjectLabel bridge={bridge} id="board" />
      </Profiler>,
    );
    const button = screen.getByRole('button', { name: new RegExp(es.objects.board.name) });
    const first = renders.mock.calls.length;
    expect(button.style.transform).toBe('translate(340px, 76px)');
    for (let step = 1; step <= 30; step += 1) {act(() => bridge.update({ objects: { board: rect(300 + step * 2) } }));}
    expect(renders.mock.calls).toHaveLength(first);
    expect(button.style.transform).toBe('translate(400px, 76px)');
    expect(screen.getByRole('button', { name: new RegExp(es.objects.board.name) })).toBe(button);
  });

  it('is put in place when it is focused while it is hidden, and shows when the object is near', () => {
    const bridge = new OfficeBridge();
    bridge.update({ objects: { board: rect(300) } });
    render(<ObjectLabel bridge={bridge} id="board" />);
    const button = screen.getByRole('button');
    expect(button.className).toContain('opacity-0');
    act(() => bridge.update({ objects: { board: rect(500) } }));
    expect(button.style.transform).toBe('translate(340px, 76px)');
    const focused = vi.fn();
    bridge.on('focusObject', focused);
    act(() => button.focus());
    expect(button.style.transform).toBe('translate(540px, 76px)');
    expect(focused).toHaveBeenCalledWith('board');
    act(() => bridge.update({ highlight: { id: 'board', by: 'pointer' } }));
    expect(button.className).toContain('opacity-100');
    expect(button.textContent).toContain(es.objects.pointer);
  });

  it('is not in the page until the object exists', () => {
    const bridge = new OfficeBridge();
    render(<ObjectLabel bridge={bridge} id="board" />);
    expect(screen.queryByRole('button')).toBeNull();
    act(() => bridge.update({ objects: { board: rect(300) } }));
    expect(screen.getByRole('button')).toBeTruthy();
  });
});

describe('the labels of the zones', () => {
  const vote: VoteView = {
    id: 'v1',
    question: 'Donde?',
    mode: 'zones',
    options: ['A', 'B'],
    status: 'open',
    noteIds: [],
    totals: null,
    answered: 0,
    eligible: 2,
    createdAt: 0,
  } as unknown as VoteView;

  it('move with the camera without rendering again', () => {
    const bridge = new OfficeBridge();
    bridge.update({ zones: [rect(0), rect(100)] });
    const renders = vi.fn();
    const { container } = render(
      <Profiler id="zones" onRender={renders}>
        <ZoneLabels bridge={bridge} vote={vote} standing={{ mine: 0, counts: [1, 0] }} />
      </Profiler>,
    );
    const first = renders.mock.calls.length;
    const labels = container.querySelectorAll<HTMLElement>('.zone-label');
    expect(labels).toHaveLength(2);
    expect(labels[1].style.transform).toBe('translate(100px, 100px)');
    act(() => bridge.update({ zones: [rect(-5), rect(95)] }));
    expect(renders.mock.calls).toHaveLength(first);
    expect(labels[1].style.transform).toBe('translate(95px, 100px)');
    expect(labels[1].style.width).toBe('80px');
    expect(labels[0].dataset.here).toBe('true');
  });
});

describe('the board', () => {
  it('keeps the object of a note that did not change, and the last one that it was made from', () => {
    const book = new NoteBook(vi.fn());
    book.follow('retro', 'reveal');
    book.applyNotes({ replace: true, notes: [shown('a'.repeat(24), 'uno'), shown('b'.repeat(24), 'dos')], removed: [] });
    const before = book.getSnapshot().notes;
    book.applyNotes({ replace: false, notes: [shown('b'.repeat(24), 'dos cambiado')], removed: [] });
    const after = book.getSnapshot().notes;
    expect(after[0]).toBe(before[0]);
    expect(after[1]).not.toBe(before[1]);
    expect(after[1].text).toBe('dos cambiado');
  });

  it('draws again only the note that changed', () => {
    const book = new NoteBook(vi.fn());
    book.follow('retro', 'reveal');
    const ids = ['a', 'b', 'c'].map((letter) => letter.repeat(24));
    book.applyNotes({ replace: true, notes: ids.map((id, index) => shown(id, `nota ${index}`)), removed: [] });
    const layer = () => <NotesLayer region="well" phase="reveal" notes={book.getSnapshot().notes} book={book} facilitating={false} spotlightId={null} onWritten={() => {}} />;
    const { rerender } = render(layer());
    expect(drawn.texts.sort()).toEqual(['nota 0', 'nota 1', 'nota 2']);
    drawn.texts.length = 0;
    book.applyNotes({ replace: false, notes: [shown(ids[1], 'nota 1 editada')], removed: [] });
    rerender(layer());
    expect(drawn.texts).toEqual(['nota 1 editada']);
    drawn.texts.length = 0;
    rerender(layer());
    expect(drawn.texts).toEqual([]);
  });
});
