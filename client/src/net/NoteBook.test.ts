import type { NoteView, RichDocument } from '@retroquack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { NoteBook } from './NoteBook.ts';
import { clearNoteKeyMemory } from './noteKeys.ts';
import { ANSWER_TIMEOUT_MS } from './request.ts';

const HASH = 'cd'.repeat(32);
const NOTE = 'b'.repeat(24);
const OTHER = 'c'.repeat(24);
const TICKET = 'ticket-value';

const doc = (...content: unknown[]) => ({ type: 'doc', content }) as RichDocument;
const image = (attrs: Record<string, unknown>) => ({ type: 'image', attrs });
const shown = (id: string, content: RichDocument): NoteView => ({ id, region: 'well', x: 1, y: 2, hidden: false, stackId: null, content, owner: null, carried: 0, review: null });

function book() {
  const send = vi.fn();
  const notes = new NoteBook(send);
  notes.follow('retro', 'writing');
  send.mockClear();
  return { notes, send };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  clearNoteKeyMemory();
});

describe('what a note says in words', () => {
  it('reads a note that is only an image by its description', () => {
    const { notes } = book();
    notes.applyNotes({ replace: true, removed: [], notes: [shown(NOTE, doc(image({ hash: HASH, alt: 'Un patito' })))] });
    expect(notes.getSnapshot().notes[0]?.text).toBe('Un patito');
  });

  it('reads an image without a description as just an image', () => {
    const { notes } = book();
    notes.applyNotes({ replace: true, removed: [], notes: [shown(NOTE, doc(image({ hash: HASH }))), shown(OTHER, doc(image({ hash: HASH, alt: '' })))] });
    expect(notes.getSnapshot().notes.map((note) => note.text)).toEqual(['Imagen', 'Imagen']);
  });

  it('has no words for a note without text or image', () => {
    const { notes } = book();
    notes.applyNotes({ replace: true, removed: [], notes: [shown(NOTE, doc({ type: 'paragraph' }))] });
    expect(notes.getSnapshot().notes[0]?.text).toBe('');
  });
});

describe('the ticket for images', () => {
  it('asks the server once, hands the same ticket to every caller and keeps it', async () => {
    const { notes, send } = book();
    const first = notes.imageTicket();
    const second = notes.imageTicket();
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith('requestImageTicket', {});
    notes.applyTicket(TICKET);
    await expect(first).resolves.toBe(TICKET);
    await expect(second).resolves.toBe(TICKET);
    await expect(notes.imageTicket()).resolves.toBe(TICKET);
    expect(send).toHaveBeenCalledTimes(1);
  });

  it('fails when the server stays silent, and asks again the next time', async () => {
    const { notes, send } = book();
    const silent = notes.imageTicket();
    const failed = expect(silent).rejects.toThrow('The server did not send a ticket');
    await vi.advanceTimersByTimeAsync(ANSWER_TIMEOUT_MS + 1);
    await failed;
    const retry = notes.imageTicket();
    expect(send).toHaveBeenCalledTimes(2);
    notes.applyTicket(TICKET);
    await expect(retry).resolves.toBe(TICKET);
  });

  it('accepts a ticket that nobody asked for', async () => {
    const { notes, send } = book();
    notes.applyTicket(TICKET);
    await expect(notes.imageTicket()).resolves.toBe(TICKET);
    expect(send).not.toHaveBeenCalled();
  });
});

describe('refusals nobody was waiting for', () => {
  it('shows each one as a new problem until it is dismissed', () => {
    const { notes } = book();
    const listener = vi.fn();
    notes.subscribe(listener);
    notes.applyAnswer({ action: 'move', id: NOTE, ok: false, reason: 'throttled' });
    expect(notes.getSnapshot().problem).toEqual({ action: 'move', reason: 'throttled', count: 1 });
    notes.applyAnswer({ action: 'move', id: NOTE, ok: false, reason: 'throttled' });
    expect(notes.getSnapshot().problem?.count).toBe(2);
    notes.dismissProblem();
    expect(notes.getSnapshot().problem).toBeNull();
    expect(listener).toHaveBeenCalledTimes(3);
  });

  it('says nothing about an answer that is a success', () => {
    const { notes } = book();
    notes.applyAnswer({ action: 'move', id: NOTE, ok: true });
    expect(notes.getSnapshot().problem).toBeNull();
  });
});

describe('what the notes send', () => {
  it('stacks a note onto another one, keeping the proof of its author', () => {
    const { notes, send } = book();
    void notes.create('well', doc({ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }), { x: 0, y: 0 });
    const created = send.mock.calls[0]?.[1] as { id: string; key: string };
    send.mockClear();
    notes.stack(created.id, OTHER);
    expect(send).toHaveBeenCalledWith('moveNote', { id: created.id, x: 0, y: 0, onto: OTHER, key: created.key });
    notes.stack(OTHER, NOTE);
    expect(send).toHaveBeenLastCalledWith('moveNote', { id: OTHER, x: 0, y: 0, onto: NOTE });
  });

  it('forwards unstacking, tidying and the spotlight to the room', () => {
    const { notes, send } = book();
    notes.unstack(NOTE);
    expect(send).toHaveBeenLastCalledWith('unstackNote', { id: NOTE });
    notes.tidy('well');
    expect(send).toHaveBeenLastCalledWith('tidyRegion', { region: 'well' });
    notes.spotlight(NOTE, true);
    expect(send).toHaveBeenLastCalledWith('spotlightNote', { id: NOTE, ask: true });
    notes.spotlight(null, false);
    expect(send).toHaveBeenLastCalledWith('spotlightNote', { id: null, ask: false });
  });

  it('forgets the key of a note once the server confirms that it was deleted, and not when it refuses', async () => {
    const { notes, send } = book();
    void notes.create('well', doc({ type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }), { x: 0, y: 0 });
    const created = send.mock.calls[0]?.[1] as { id: string; key: string };
    notes.applyAnswer({ action: 'create', id: created.id, ok: true });

    const refused = notes.remove(created.id);
    notes.applyAnswer({ action: 'delete', id: created.id, ok: false, reason: 'closed' });
    expect(await refused).toMatchObject({ ok: false });
    notes.request();
    expect(send).toHaveBeenLastCalledWith('requestNotes', { keys: [created.key] });

    const removed = notes.remove(created.id);
    notes.applyAnswer({ action: 'delete', id: created.id, ok: true });
    expect(await removed).toMatchObject({ ok: true });
    notes.request();
    expect(send).toHaveBeenLastCalledWith('requestNotes', { keys: [] });
  });
});
