import { textDocument, type NoteView, type NotesUpdate } from '@retroquack/shared';
import { cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { NoteBook } from '../net/NoteBook.ts';
import { clearNoteKeyMemory, recallNoteKeys } from '../net/noteKeys.ts';
import { es } from './es.ts';
import { NotesLayer } from './NotesLayer.tsx';

afterEach(() => {
  cleanup();
  localStorage.clear();
  clearNoteKeyMemory();
  vi.restoreAllMocks();
});

const hiddenNote = (id: string, x = 10, y = 10): NoteView => ({ id, region: 'well', x, y, hidden: true });
const shownNote = (id: string, text: string, x = 10, y = 10): NoteView => ({ id, region: 'well', x, y, hidden: false, stackId: null, content: textDocument(text) });
const update = (notes: NoteView[], replace = true, removed: string[] = []): NotesUpdate => ({ replace, notes, removed });
const ID = 'a'.repeat(24);

function book(retroId = 'retro') {
  const send = vi.fn();
  const notes = new NoteBook(send);
  notes.follow(retroId, 'writing');
  send.mockClear();
  return { notes, send };
}

describe('the notes that a browser holds', () => {
  it('keeps the text of its own note when a move arrives without it, and drops it when the notes are replaced', () => {
    const { notes } = book();
    void notes.create('well', textDocument('mi idea'), { x: 0, y: 0 });
    const [id] = Object.keys(recallNoteKeys('retro'));
    notes.applyNotes(update([shownNote(id!, 'mi idea')]));
    notes.applyNotes(update([hiddenNote(id!, 300, 200)], false));
    expect(notes.getSnapshot().notes[0]).toMatchObject({ text: 'mi idea', hidden: false, x: 300, y: 200, mine: true });
    notes.applyNotes(update([hiddenNote(id!)], true));
    expect(notes.getSnapshot().notes[0]).toMatchObject({ text: '', hidden: true });
  });

  it('sends the key of its own notes and never one for the notes of others', () => {
    const { notes, send } = book();
    void notes.create('well', textDocument('mia'), { x: 0, y: 0 });
    const [mine] = Object.entries(recallNoteKeys('retro'));
    expect(send).toHaveBeenLastCalledWith('createNote', expect.objectContaining({ id: mine![0], key: mine![1], content: textDocument('mia') }));
    notes.applyNotes(update([hiddenNote(ID)]));
    void notes.edit(ID, textDocument('ajena'));
    expect(send).toHaveBeenLastCalledWith('editNote', { id: ID, content: textDocument('ajena') });
    void notes.edit(mine![0], textDocument('mejor'));
    expect(send).toHaveBeenLastCalledWith('editNote', { id: mine![0], content: textDocument('mejor'), key: mine![1] });
    notes.request();
    expect(send).toHaveBeenLastCalledWith('requestNotes', { keys: [mine![1]] });
  });

  it('keeps its keys for the visit when the browser refuses to store them, and finds them after a reload when it does not', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('blocked');
    });
    const blocked = book('blocked');
    void blocked.notes.create('well', textDocument('uno'), { x: 0, y: 0 });
    expect(Object.keys(recallNoteKeys('blocked'))).toHaveLength(1);
    vi.restoreAllMocks();
    const stored = book('stored');
    void stored.notes.create('well', textDocument('dos'), { x: 0, y: 0 });
    expect(JSON.parse(localStorage.getItem('retroquack.noteKeys')!).stored).toBeDefined();
    const reloaded = new NoteBook(vi.fn());
    reloaded.follow('stored', 'writing');
    expect(Object.keys(recallNoteKeys('stored'))).toHaveLength(1);
  });

  it('drops the key of a note that the server refused, keeps it when the server said nothing, and reconciles on the next full list', async () => {
    vi.useFakeTimers();
    try {
      const { notes } = book();
      const refused = notes.create('well', textDocument('uno'), { x: 0, y: 0 });
      const [first] = Object.keys(recallNoteKeys('retro'));
      notes.applyAnswer({ action: 'create', id: first!, ok: false, reason: 'limitRegion' });
      expect((await refused).ok).toBe(false);
      expect(Object.keys(recallNoteKeys('retro'))).toHaveLength(0);

      const silent = notes.create('well', textDocument('dos'), { x: 0, y: 0 });
      const [second] = Object.keys(recallNoteKeys('retro'));
      await vi.advanceTimersByTimeAsync(10_001);
      expect(await silent).toMatchObject({ ok: false, reason: 'unavailable' });
      expect(Object.keys(recallNoteKeys('retro'))).toEqual([second]);

      // The server has the note, so the key stays.
      notes.applyNotes(update([shownNote(second!, 'dos')]));
      expect(Object.keys(recallNoteKeys('retro'))).toEqual([second]);
      // The server has no such note, so the key goes.
      notes.applyNotes(update([]));
      expect(Object.keys(recallNoteKeys('retro'))).toHaveLength(0);
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the key of a note that is still being made when a full list arrives without it', () => {
    const { notes } = book();
    void notes.create('well', textDocument('tres'), { x: 0, y: 0 });
    notes.applyNotes(update([]));
    expect(Object.keys(recallNoteKeys('retro'))).toHaveLength(1);
  });

  it('asks again for the notes when the phase changes, with the keys that it holds', () => {
    const { notes, send } = book();
    notes.follow('retro', 'reveal');
    expect(send).toHaveBeenCalledWith('requestNotes', { keys: [] });
    send.mockClear();
    notes.follow('retro', 'reveal');
    expect(send).not.toHaveBeenCalled();
  });
});

describe('the notes of a region', () => {
  const setup = (notes: ReturnType<typeof book>['notes'], props: Partial<React.ComponentProps<typeof NotesLayer>> = {}) =>
    render(<NotesLayer region="well" phase="writing" notes={notes.getSnapshot().notes} book={notes} facilitating={false} spotlightId={null} onWritten={() => {}} {...props} />);

  it('shows the incognito duck instead of the text of a note that is not for this person, with a label that names no author', () => {
    const { notes } = book();
    notes.applyNotes(update([hiddenNote(ID)]));
    const { container } = setup(notes);
    const card = screen.getByRole('group', { name: es.notes.hidden(es.regions.well.title) });
    expect(card.querySelector('img.incognito')).not.toBeNull();
    expect(card.textContent).toBe('');
    expect(container.textContent).not.toMatch(/autor|escribi/i);
  });

  it('shows the text of a note once it is revealed', () => {
    const { notes } = book();
    notes.applyNotes(update([shownNote(ID, 'deployar los viernes')]));
    setup(notes, { phase: 'reveal' });
    expect(screen.getByRole('group', { name: es.notes.shown('deployar los viernes', 1) })).toBeTruthy();
  });

  it('offers to add a note only where the region is open, and to tidy only to the facilitator', () => {
    const { notes } = book();
    notes.applyNotes(update([shownNote(ID, 'uno'), shownNote('b'.repeat(24), 'dos', 300, 300)]));
    setup(notes, { phase: 'reveal' });
    expect(screen.queryByRole('button', { name: es.notes.addTo(es.regions.well.title) })).toBeNull();
    expect(screen.queryByRole('button', { name: es.notes.tidyTo(es.regions.well.title) })).toBeNull();
    cleanup();
    setup(notes, { phase: 'writing', facilitating: true });
    expect(screen.getByRole('button', { name: es.notes.addTo(es.regions.well.title) })).toBeTruthy();
    expect(screen.getByRole('button', { name: es.notes.tidyTo(es.regions.well.title) })).toBeTruthy();
  });

  it('moves a note of its own with the arrow keys, and sends one move once the keys stop', async () => {
    const { notes, send } = book();
    void notes.create('well', textDocument('mia'), { x: 100, y: 100 });
    const [id] = Object.keys(recallNoteKeys('retro'));
    notes.applyNotes(update([shownNote(id!, 'mia', 100, 100)]));
    setup(notes);
    const user = userEvent.setup();
    send.mockClear();
    screen.getByRole('group', { name: es.notes.shown('mia', 1) }).focus();
    await user.keyboard('{ArrowRight}{ArrowRight}{ArrowDown}');
    await waitFor(() => expect(send).toHaveBeenCalledTimes(1));
    expect(send).toHaveBeenCalledWith('moveNote', { id, x: 132, y: 116, key: recallNoteKeys('retro')[id!] });
  });

  it('does not let the keys move the note of somebody else during private writing', async () => {
    const { notes, send } = book();
    notes.applyNotes(update([hiddenNote(ID, 100, 100)]));
    setup(notes);
    send.mockClear();
    screen.getByRole('group', { name: es.notes.hidden(es.regions.well.title) }).focus();
    await userEvent.setup().keyboard('{ArrowRight}');
    await new Promise((resolve) => setTimeout(resolve, 250));
    expect(send).not.toHaveBeenCalled();
  });

  it('asks before deleting a note', async () => {
    const { notes, send } = book();
    void notes.create('well', textDocument('mia'), { x: 100, y: 100 });
    const [id] = Object.keys(recallNoteKeys('retro'));
    notes.applyNotes(update([shownNote(id!, 'mia', 100, 100)]));
    setup(notes);
    const user = userEvent.setup();
    send.mockClear();
    screen.getByRole('group', { name: es.notes.shown('mia', 1) }).focus();
    await user.keyboard('{Delete}');
    expect(send).not.toHaveBeenCalled();
    await user.click(await screen.findByRole('button', { name: es.notes.confirmDelete.confirm }));
    expect(send).toHaveBeenCalledWith('deleteNote', { id, key: recallNoteKeys('retro')[id!] });
  });
});
