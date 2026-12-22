import { textDocument, type NoteAnswer, type Phase, type Region } from '@retroquack/shared';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import type { NoteBook, NoteItem } from '../net/NoteBook.ts';
import { es } from './es.ts';
import { NotesLayer } from './NotesLayer.tsx';

// The editor of the dialog is loaded on demand, and the first load transforms the whole text editor. It is loaded here, outside the time limit of any test.
beforeAll(() => import('./RichEditor.tsx'), 60_000);
// The test browser knows no active pointer to capture, so a press on a note that can be moved would raise.
beforeEach(() => vi.spyOn(Element.prototype, 'setPointerCapture').mockImplementation(() => {}));
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

const MINE = 'a1'.repeat(12);
const THEIRS = 'b2'.repeat(12);
const STACKED = 'c3'.repeat(12);
const STACK = 'stack-1';
const accepted: NoteAnswer = { action: 'create', ok: true };
const LONG_TEXT_LENGTH = 50;

const note = (id: string, text: string, overrides: Partial<NoteItem> = {}): NoteItem => ({
  id,
  region: 'well',
  x: 10,
  y: 10,
  stackId: null,
  hidden: false,
  text,
  content: textDocument(text),
  mine: false,
  owner: null,
  carried: 0,
  review: null,
  ...overrides,
});

function fakeBook() {
  const book = {
    tidy: vi.fn(),
    move: vi.fn(),
    stack: vi.fn(),
    unstack: vi.fn(),
    spotlight: vi.fn(),
    remove: vi.fn(() => Promise.resolve(accepted)),
    create: vi.fn(() => Promise.resolve(accepted)),
    edit: vi.fn(() => Promise.resolve(accepted)),
    review: vi.fn<NoteBook['review']>(() => Promise.resolve({ action: 'review', ok: false, reason: 'closed' })),
    report: vi.fn(),
    setOwner: vi.fn(() => Promise.resolve(accepted)),
    imageTicket: vi.fn(() => Promise.resolve('t'.repeat(48))),
  };
  return book;
}

interface Options {
  region?: Region;
  phase?: Phase;
  notes?: NoteItem[];
  facilitating?: boolean;
  spotlightId?: string | null;
}

function setup({ region = 'well', phase = 'discussion', notes = [], facilitating = false, spotlightId = null }: Options = {}) {
  const book = fakeBook();
  const onWritten = vi.fn();
  render(<NotesLayer region={region} phase={phase} notes={notes} book={book as unknown as NoteBook} facilitating={facilitating} spotlightId={spotlightId} onWritten={onWritten} />);
  return { book, onWritten };
}

/** Selects a note with a press, the way a person does. */
const select = (id: string) => fireEvent.pointerDown(document.querySelector(`[data-note-id="${id}"]`)!, { button: 0, clientX: 1, clientY: 1 });
const toolbar = () => screen.queryByRole('toolbar', { name: es.notes.selection.label });

describe('the toolbar of a region', () => {
  it('offers to tidy up only to the facilitator, and only when there is more than one note', async () => {
    const two = [note(MINE, 'uno'), note(THEIRS, 'dos')];
    const { book } = setup({ notes: two, facilitating: true });
    await userEvent.setup().click(screen.getByRole('button', { name: es.notes.tidyTo(es.regions.well.title) }));
    expect(book.tidy).toHaveBeenCalledWith('well');
    cleanup();
    setup({ notes: two, facilitating: false });
    expect(screen.queryByRole('button', { name: es.notes.tidyTo(es.regions.well.title) })).toBeNull();
    cleanup();
    setup({ notes: [note(MINE, 'uno')], facilitating: true });
    expect(screen.queryByRole('button', { name: es.notes.tidyTo(es.regions.well.title) })).toBeNull();
  });

  it('counts the actions that the review has not decided about, and says when none is left', () => {
    setup({ region: 'actions', phase: 'closing', notes: [note(MINE, 'a', { region: 'actions' }), note(THEIRS, 'b', { region: 'actions', review: 'keep' })] });
    const pending = screen.getByText(es.notes.action.pending(1));
    expect(pending.dataset.done).toBeUndefined();
    cleanup();
    setup({ region: 'actions', phase: 'closing', notes: [note(THEIRS, 'b', { region: 'actions', review: 'keep' })] });
    expect(screen.getByText(es.notes.action.pending(0)).dataset.done).toBe('true');
  });

  it('offers no new note where the phase does not take them', () => {
    setup({ region: 'well', phase: 'discussion' });
    expect(screen.queryByRole('button', { name: es.notes.addTo(es.regions.well.title) })).toBeNull();
  });
});

describe('the selection', () => {
  it('shows the toolbar of a note once it is selected and takes it away when the empty field is pressed', () => {
    setup({ notes: [note(MINE, 'uno', { mine: true })] });
    expect(toolbar()).toBeNull();
    select(MINE);
    expect(toolbar()).not.toBeNull();
    fireEvent.pointerDown(screen.getByRole('listbox', { name: es.notes.field(es.regions.well.title) }), { button: 0 });
    expect(toolbar()).toBeNull();
  });

  it('marks only the selected note as selected, and renders no listbox for an empty layer', () => {
    setup({ notes: [note(MINE, 'uno', { mine: true }), note(THEIRS, 'dos')] });
    const selectedStates = () => within(screen.getByRole('listbox')).getAllByRole('option').map((option) => option.getAttribute('aria-selected'));
    expect(selectedStates()).toEqual(['false', 'false']);
    select(MINE);
    expect(selectedStates()).toEqual(['true', 'false']);
    expect(within(screen.getByRole('listbox')).getByRole('option', { selected: true }).getAttribute('data-note-id')).toBe(MINE);
    cleanup();
    setup({ notes: [] });
    expect(screen.queryByRole('listbox')).toBeNull();
  });

  it('keeps the selection when a press lands on something inside the field that is not the field', () => {
    setup({ notes: [note(MINE, 'uno', { mine: true })] });
    select(MINE);
    fireEvent.pointerDown(screen.getByRole('option'), { button: 0 });
    expect(toolbar()).not.toBeNull();
  });

  it('lets the author edit and delete their note, and a person who is not its author do neither', async () => {
    setup({ notes: [note(MINE, 'uno', { mine: true }), note(THEIRS, 'dos')] });
    select(MINE);
    const own = within(toolbar()!);
    expect(own.getByRole('button', { name: es.notes.selection.edit })).toBeTruthy();
    expect(own.getByRole('button', { name: es.notes.selection.delete })).toBeTruthy();
    select(THEIRS);
    const foreign = within(toolbar()!);
    expect(foreign.queryByRole('button', { name: es.notes.selection.edit })).toBeNull();
    expect(foreign.queryByRole('button', { name: es.notes.selection.delete })).toBeNull();
  });

  it('removes a note only after the confirmation, and closes the toolbar with it', async () => {
    const { book } = setup({ notes: [note(MINE, 'uno', { mine: true })] });
    const user = userEvent.setup();
    select(MINE);
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.selection.delete }));
    await user.click(await screen.findByRole('button', { name: es.notes.confirmDelete.cancel }));
    expect(book.remove).not.toHaveBeenCalled();
    expect(toolbar()).not.toBeNull();
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.selection.delete }));
    await user.click(await screen.findByRole('button', { name: es.notes.confirmDelete.confirm }));
    expect(book.remove).toHaveBeenCalledWith(MINE);
    await waitFor(() => expect(toolbar()).toBeNull());
  });

  it('deletes the selected note with the keyboard through the same confirmation', async () => {
    setup({ notes: [note(MINE, 'uno', { mine: true })] });
    fireEvent.keyDown(screen.getByRole('option'), { key: 'Delete' });
    expect(await screen.findByText(es.notes.confirmDelete.title)).toBeTruthy();
  });
});

describe('the hint about the keys of each note', () => {
  /** The text of the element that a note names as its description. */
  const hintOf = (id: string) => {
    const describedBy = document.querySelector(`[data-note-id="${id}"]`)!.getAttribute('aria-describedby');
    return describedBy ? document.getElementById(describedBy)?.textContent : describedBy;
  };

  it('tells the author every key, and only the moving ones for a note of somebody else that is on show', () => {
    setup({ notes: [note(MINE, 'uno', { mine: true }), note(THEIRS, 'dos')] });
    expect(hintOf(MINE)).toBe(es.notes.keys.all);
    expect(hintOf(THEIRS)).toBe(es.notes.keys.move);
  });

  it('tells the facilitator only the editing keys for a carried action that cannot be moved yet', () => {
    setup({ region: 'actions', phase: 'writing', facilitating: true, notes: [note(THEIRS, 'viejo', { region: 'actions', carried: 1 })] });
    expect(hintOf(THEIRS)).toBe(es.notes.keys.edit);
  });

  it('gives no hint for a private note of somebody else', () => {
    setup({ phase: 'writing', notes: [note(THEIRS, '', { hidden: true, content: null })] });
    expect(hintOf(THEIRS)).toBeNull();
  });
});

describe('stacking and the spotlight', () => {
  const notes = [note(MINE, 'uno', { mine: true, stackId: STACK }), note(STACKED, 'dos', { stackId: STACK }), note(THEIRS, 'x'.repeat(LONG_TEXT_LENGTH))];

  it('takes a note out of its stack, once the notes are on show', async () => {
    const { book } = setup({ notes });
    select(MINE);
    await userEvent.setup().click(within(toolbar()!).getByRole('button', { name: es.notes.selection.unstack }));
    expect(book.unstack).toHaveBeenCalledWith(MINE);
  });

  it('puts a note onto another one that is not in its stack, naming it by the start of its text', async () => {
    const { book } = setup({ notes });
    select(MINE);
    const chooser = within(toolbar()!).getByRole<HTMLSelectElement>('combobox', { name: es.notes.selection.stackWith });
    const options = within(chooser).getAllByRole('option').map((option) => option.textContent);
    expect(options).toEqual([es.notes.selection.stackNone, es.notes.selection.stackOption(1, 'x'.repeat(30))]);
    await userEvent.setup().selectOptions(chooser, THEIRS);
    expect(book.stack).toHaveBeenCalledWith(MINE, THEIRS);
  });

  it('does not stack when the empty choice is picked', () => {
    const { book } = setup({ notes });
    select(MINE);
    const chooser = within(toolbar()!).getByRole<HTMLSelectElement>('combobox', { name: es.notes.selection.stackWith });
    fireEvent.change(chooser, { target: { value: '' } });
    expect(book.stack).not.toHaveBeenCalled();
  });

  it('offers neither while the notes are still private', () => {
    setup({ phase: 'writing', notes: [note(MINE, 'uno', { mine: true, stackId: STACK }), note(THEIRS, 'dos')] });
    select(MINE);
    expect(within(toolbar()!).queryByRole('combobox')).toBeNull();
    expect(within(toolbar()!).queryByRole('button', { name: es.notes.selection.unstack })).toBeNull();
  });

  it('lets the facilitator put a note in front of everybody and take it away again', async () => {
    const user = userEvent.setup();
    const { book } = setup({ notes, facilitating: true });
    select(THEIRS);
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.selection.spotlight }));
    expect(book.spotlight).toHaveBeenLastCalledWith(THEIRS, false);
    cleanup();
    const again = setup({ notes, facilitating: true, spotlightId: THEIRS });
    select(THEIRS);
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.selection.unspotlight }));
    expect(again.book.spotlight).toHaveBeenLastCalledWith(null, false);
  });

  it('keeps the spotlight for the facilitator', () => {
    setup({ notes, facilitating: false });
    select(THEIRS);
    expect(within(toolbar()!).queryByRole('button', { name: es.notes.selection.spotlight })).toBeNull();
  });

  it('tells the person that a carried action can only be changed by the facilitator', () => {
    setup({ region: 'actions', phase: 'discussion', notes: [note(THEIRS, 'viejo', { region: 'actions', carried: 1 })] });
    select(THEIRS);
    expect(within(toolbar()!).getByText(es.notes.action.carriedHint)).toBeTruthy();
  });
});

describe('writing and changing notes', () => {
  it('creates a note in the region at a clear spot, and tells that one was written', async () => {
    const user = userEvent.setup();
    const { book, onWritten } = setup({ phase: 'writing' });
    await user.click(screen.getByRole('button', { name: es.notes.addTo(es.regions.well.title) }));
    await user.click(await screen.findByRole('textbox', { name: es.notes.dialog.field }));
    await user.paste('una idea nueva');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(onWritten).toHaveBeenCalledOnce());
    expect(book.create).toHaveBeenCalledWith('well', textDocument('una idea nueva'), expect.objectContaining({ x: expect.any(Number) as unknown, y: expect.any(Number) as unknown }));
  });

  it('does not tell that a note was written when the server refused it', async () => {
    const user = userEvent.setup();
    const { book, onWritten } = setup({ phase: 'writing' });
    book.create.mockResolvedValueOnce({ action: 'create', ok: false, reason: 'limitRegion' } as unknown as NoteAnswer & { ok: true });
    await user.click(screen.getByRole('button', { name: es.notes.addTo(es.regions.well.title) }));
    await user.click(await screen.findByRole('textbox', { name: es.notes.dialog.field }));
    await user.paste('otra');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    expect(await screen.findByText(es.notes.problems.limitRegion)).toBeTruthy();
    expect(onWritten).not.toHaveBeenCalled();
  });

  it('edits a note with its own text as the start, and sends the change to the note that was chosen', async () => {
    const user = userEvent.setup();
    const { book } = setup({ phase: 'writing', notes: [note(MINE, 'primera', { mine: true })] });
    select(MINE);
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.selection.edit }));
    const field = await screen.findByRole('textbox', { name: es.notes.dialog.field });
    expect(field.textContent).toBe('primera');
    await user.click(screen.getByRole('button', { name: es.notes.dialog.save }));
    await waitFor(() => expect(book.edit).toHaveBeenCalledWith(MINE, textDocument('primera')));
    expect(book.create).not.toHaveBeenCalled();
  });

  it('names the owner of an action through its dialog', async () => {
    const user = userEvent.setup();
    const { book } = setup({ region: 'actions', phase: 'discussion', notes: [note(MINE, 'hacer', { region: 'actions', mine: true })] });
    select(MINE);
    await user.click(within(toolbar()!).getByRole('button', { name: es.notes.action.setOwner }));
    const field = await screen.findByRole('textbox');
    await user.type(field, 'Ana');
    await user.keyboard('{Enter}');
    await waitFor(() => expect(book.setOwner).toHaveBeenCalledWith(MINE, 'Ana'));
  });
});

describe('the review of the actions', () => {
  it('lets the facilitator keep or drop an action and reports a refusal that nobody else would show', async () => {
    const { book } = setup({ region: 'actions', phase: 'closing', facilitating: true, notes: [note(THEIRS, 'hacer', { region: 'actions', review: 'keep' })] });
    select(THEIRS);
    const keep = within(toolbar()!).getByRole('button', { name: es.notes.action.keep });
    expect(keep.getAttribute('aria-pressed')).toBe('true');
    await userEvent.setup().click(keep);
    expect(book.review).toHaveBeenCalledWith(THEIRS, null);
    await waitFor(() => expect(book.report).toHaveBeenCalledWith({ action: 'review', ok: false, reason: 'closed' }));
    await userEvent.setup().click(within(toolbar()!).getByRole('button', { name: es.notes.action.drop }));
    expect(book.review).toHaveBeenLastCalledWith(THEIRS, 'drop');
  });
});
