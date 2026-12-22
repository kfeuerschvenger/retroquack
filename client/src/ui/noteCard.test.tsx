import { NOTE_SIZE, NUDGE, NUDGE_FAR, textDocument } from '@retroquack/shared';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteItem } from '../net/NoteBook.ts';
import { es } from './es.ts';
import { NoteCard } from './NoteCard.tsx';

const NOTE_ID = 'ab'.repeat(12);
const OTHER_ID = 'cd'.repeat(12);
const START = { x: 100, y: 80 };
const SCALE = 1;
const PRIMARY_BUTTON = 0;
const SECONDARY_BUTTON = 2;
const NUDGE_SETTLE_MS = 160;
const DRAG_DX = 30;
const DRAG_DY = 20;
const SMALL_PULL = 2;
const OTHER_BOX = { left: 300, top: 300, width: 160, height: 110 };

const item = (overrides: Partial<NoteItem> = {}): NoteItem => ({
  id: NOTE_ID,
  region: 'well',
  x: START.x,
  y: START.y,
  stackId: null,
  hidden: false,
  text: 'una idea',
  content: textDocument('una idea'),
  mine: true,
  owner: null,
  carried: 0,
  review: null,
  ...overrides,
});

function setup(note: NoteItem = item(), props: Partial<Parameters<typeof NoteCard>[0]> = {}) {
  const handlers = { onSelect: vi.fn(), onMove: vi.fn(), onStack: vi.fn(), onEdit: vi.fn(), onDelete: vi.fn(), onEscape: vi.fn() };
  render(<NoteCard keysId="note-keys" note={note} region={note.region} scale={SCALE} stackSize={1} selected={false} movable editable spotlit={false} {...handlers} {...props} />);
  return { card: screen.getByRole('option'), ...handlers };
}

const press = (card: HTMLElement, x: number, y: number, button = PRIMARY_BUTTON) => fireEvent.pointerDown(card, { clientX: x, clientY: y, button, pointerId: 1 });
const pull = (card: HTMLElement, x: number, y: number) => fireEvent.pointerMove(card, { clientX: x, clientY: y, pointerId: 1 });
const letGo = (card: HTMLElement, x: number, y: number) => fireEvent.pointerUp(card, { clientX: x, clientY: y, pointerId: 1 });

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  Reflect.deleteProperty(document, 'elementsFromPoint');
});

describe('the semantics of a note', () => {
  it('says whether it is selected, and lists the keys that it handles', () => {
    const { card } = setup();
    expect(card.getAttribute('aria-selected')).toBe('false');
    expect(card.getAttribute('aria-describedby')).toBe('note-keys-all');
    expect(card.getAttribute('aria-keyshortcuts')).toContain('ArrowLeft');
    cleanup();
    expect(setup(item(), { selected: true }).card.getAttribute('aria-selected')).toBe('true');
  });
});

describe('dragging a note', () => {
  it('selects on a press and moves to where the drag ended, in units of the field', () => {
    const { card, onSelect, onMove } = setup();
    press(card, 10, 10);
    expect(onSelect).toHaveBeenCalledWith(NOTE_ID);
    pull(card, 10 + DRAG_DX, 10 + DRAG_DY);
    expect(card.dataset.dragging).toBe('true');
    expect(card.style.left).toBe(`${START.x + DRAG_DX}px`);
    expect(card.style.top).toBe(`${START.y + DRAG_DY}px`);
    letGo(card, 10 + DRAG_DX, 10 + DRAG_DY);
    expect(onMove).toHaveBeenCalledWith(NOTE_ID, START.x + DRAG_DX, START.y + DRAG_DY);
    expect(card.dataset.dragging).toBeUndefined();
  });

  it('treats a press that barely moves as a click and sends no move', () => {
    const { card, onSelect, onMove } = setup();
    press(card, 10, 10);
    pull(card, 10 + SMALL_PULL, 10);
    letGo(card, 10 + SMALL_PULL, 10);
    expect(onSelect).toHaveBeenCalledOnce();
    expect(onMove).not.toHaveBeenCalled();
    expect(card.dataset.dragging).toBeUndefined();
  });

  it('ignores a press of another button, and selects without dragging a note that cannot be moved', () => {
    const first = setup(item(), {});
    press(first.card, 10, 10, SECONDARY_BUTTON);
    expect(first.onSelect).not.toHaveBeenCalled();
    cleanup();
    const fixed = setup(item(), { movable: false });
    press(fixed.card, 10, 10);
    pull(fixed.card, 10 + DRAG_DX, 10);
    letGo(fixed.card, 10 + DRAG_DX, 10);
    expect(fixed.onSelect).toHaveBeenCalledWith(NOTE_ID);
    expect(fixed.onMove).not.toHaveBeenCalled();
  });

  it('ignores a move or a release that has no press before it', () => {
    const { card, onMove, onStack } = setup();
    pull(card, 50, 50);
    letGo(card, 50, 50);
    expect(onMove).not.toHaveBeenCalled();
    expect(onStack).not.toHaveBeenCalled();
  });

  it('stacks onto the note that it is dropped on the middle of, and moves when the drop is near its edge or on nothing', () => {
    const other = document.createElement('div');
    other.dataset.noteId = OTHER_ID;
    other.getBoundingClientRect = () => ({ ...OTHER_BOX, right: OTHER_BOX.left + OTHER_BOX.width, bottom: OTHER_BOX.top + OTHER_BOX.height, x: OTHER_BOX.left, y: OTHER_BOX.top, toJSON: () => ({}) });
    const underneath: Element[] = [];
    document.elementsFromPoint = () => underneath;
    const { card, onMove, onStack } = setup();
    const middle = { x: OTHER_BOX.left + OTHER_BOX.width / 2, y: OTHER_BOX.top + OTHER_BOX.height / 2 };

    underneath.push(card, other);
    press(card, 10, 10);
    pull(card, middle.x, middle.y);
    letGo(card, middle.x, middle.y);
    expect(onStack).toHaveBeenCalledWith(NOTE_ID, OTHER_ID);
    expect(onMove).not.toHaveBeenCalled();

    press(card, 10, 10);
    pull(card, OTHER_BOX.left + 1, OTHER_BOX.top + 1);
    letGo(card, OTHER_BOX.left + 1, OTHER_BOX.top + 1);
    expect(onStack).toHaveBeenCalledOnce();
    expect(onMove).toHaveBeenCalledOnce();

    underneath.length = 0;
    press(card, 10, 10);
    pull(card, middle.x, middle.y);
    letGo(card, middle.x, middle.y);
    expect(onMove).toHaveBeenCalledTimes(2);
  });
});

describe('the keyboard of a note', () => {
  it('nudges with the arrows, one step each and a longer one with shift, and sends one move once the keys stop', () => {
    const { card, onMove } = setup();
    fireEvent.keyDown(card, { key: 'ArrowRight' });
    fireEvent.keyDown(card, { key: 'ArrowDown', shiftKey: true });
    expect(card.style.left).toBe(`${START.x + NUDGE}px`);
    expect(card.style.top).toBe(`${START.y + NUDGE_FAR}px`);
    act(() => vi.advanceTimersByTime(NUDGE_SETTLE_MS - 1));
    expect(onMove).not.toHaveBeenCalled();
    fireEvent.keyDown(card, { key: 'ArrowLeft' });
    fireEvent.keyDown(card, { key: 'ArrowUp' });
    act(() => vi.advanceTimersByTime(NUDGE_SETTLE_MS));
    expect(onMove).toHaveBeenCalledOnce();
    expect(onMove).toHaveBeenCalledWith(NOTE_ID, START.x, START.y + NUDGE_FAR - NUDGE);
  });

  it('does not move a note that cannot be moved, and still keeps the arrow from scrolling the page', () => {
    const { card, onMove } = setup(item(), { movable: false });
    const notCancelled = fireEvent.keyDown(card, { key: 'ArrowRight' });
    act(() => vi.advanceTimersByTime(NUDGE_SETTLE_MS));
    expect(notCancelled).toBe(false);
    expect(onMove).not.toHaveBeenCalled();
  });

  it('edits with Enter and deletes with Delete or Backspace, only when it is editable', () => {
    const { card, onEdit, onDelete } = setup();
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: 'Delete' });
    fireEvent.keyDown(card, { key: 'Backspace' });
    expect(onEdit).toHaveBeenCalledOnce();
    expect(onEdit).toHaveBeenCalledWith(NOTE_ID);
    expect(onDelete).toHaveBeenCalledTimes(2);
    fireEvent.keyDown(card, { key: 'x' });
    expect(onEdit).toHaveBeenCalledOnce();
  });

  it('lets go with Escape even when the note is read only, and leaves the other keys alone', () => {
    const { card, onEdit, onDelete, onEscape } = setup(item(), { editable: false, movable: false });
    fireEvent.keyDown(card, { key: 'Enter' });
    fireEvent.keyDown(card, { key: 'Delete' });
    fireEvent.keyDown(card, { key: 'Escape' });
    expect(onEdit).not.toHaveBeenCalled();
    expect(onDelete).not.toHaveBeenCalled();
    expect(onEscape).toHaveBeenCalledOnce();
  });

  it('ignores keys that come from inside the note', () => {
    const { card, onEscape } = setup();
    const inner = card.firstElementChild as HTMLElement;
    fireEvent.keyDown(inner, { key: 'Escape' });
    expect(onEscape).not.toHaveBeenCalled();
  });

  it('selects the note when it receives the focus', () => {
    const { card, onSelect } = setup();
    fireEvent.focus(card);
    expect(onSelect).toHaveBeenCalledWith(NOTE_ID);
  });
});

describe('what a note shows and says', () => {
  it('says only where a hidden note is and shows the duck instead of the text', () => {
    const { card } = setup(item({ hidden: true, text: '', content: null, owner: 'Ana', carried: 2 }), { turning: true, tally: '3 votos' });
    expect(card.getAttribute('aria-label')).toBe(es.notes.hidden(es.regions.well.title));
    expect(card.dataset.hidden).toBe('true');
    expect(card.querySelectorAll('img.incognito')).toHaveLength(1);
    expect(card.querySelector('.note-tally')).toBeNull();
    expect(card.querySelector('.note-facts')).toBeNull();
  });

  it('reads the text, the stack, the tally and the facts of an action, and draws the stack and the facts', () => {
    const { card } = setup(item({ region: 'actions', owner: 'Ana', carried: 2, review: 'keep' }), { stackSize: 3, tally: '3 votos', showReview: true });
    const label = card.getAttribute('aria-label') ?? '';
    expect(label).toContain(es.notes.shown('una idea', 3));
    expect(label).toContain(es.vote.tally.aria('3 votos'));
    expect(label).toContain(es.notes.action.owner('Ana'));
    expect(label).toContain(es.notes.action.carried(2));
    expect(label).toContain(es.notes.action.review.keep);
    expect(card.querySelector('.note-stack')?.textContent).toBe('3');
    expect(card.querySelector('.note-tally')?.textContent).toBe('3 votos');
    expect(card.dataset.review).toBe('keep');
    expect(card.dataset.carried).toBe('true');
    expect(card.querySelectorAll('.note-fact')).toHaveLength(3);
  });

  it('leaves the review out until the review is on show', () => {
    const { card } = setup(item({ review: 'drop' }));
    expect(card.dataset.review).toBeUndefined();
    expect(card.getAttribute('aria-label')).toBe(es.notes.shown('una idea', 1));
  });

  it('shows the duck of the turn over a note that has text, while the notes turn', () => {
    const { card } = setup(item(), { turning: true });
    expect(card.dataset.turning).toBe('true');
    expect(card.querySelector('.note-turn-duck')).not.toBeNull();
  });

  it('draws nothing for a shown note without content, and scales its place and size', () => {
    const { card } = setup(item({ content: null }), { scale: 2 });
    expect(card.querySelector('.note-text')).toBeNull();
    expect(card.style.left).toBe(`${START.x * 2}px`);
    expect(card.style.width).toBe(`${NOTE_SIZE.width * 2}px`);
  });

  it.each([
    { movable: true, editable: true, hint: 'note-keys-all', moves: true, edits: true },
    { movable: true, editable: false, hint: 'note-keys-move', moves: true, edits: false },
    { movable: false, editable: true, hint: 'note-keys-edit', moves: false, edits: true },
  ])('announces only the keys that work when movable is $movable and editable is $editable', ({ movable, editable, hint, moves, edits }) => {
    const { card } = setup(item(), { movable, editable });
    const keys = card.getAttribute('aria-keyshortcuts')!.split(' ');
    expect(card.getAttribute('aria-describedby')).toBe(hint);
    expect(keys.includes('ArrowLeft')).toBe(moves);
    expect(keys.includes('Shift+ArrowLeft')).toBe(moves);
    expect(keys.includes('Enter')).toBe(edits);
    expect(keys.includes('Delete')).toBe(edits);
    expect(keys).toContain('Escape');
  });

  it('points to no instructions of the keyboard when the note can be neither moved nor edited', () => {
    const { card } = setup(item(), { movable: false, editable: false });
    expect(card.getAttribute('aria-describedby')).toBeNull();
    expect(card.getAttribute('aria-keyshortcuts')).toBeNull();
  });
});
