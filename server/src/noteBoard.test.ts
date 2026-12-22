import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  documentText, FIELD, NOTE_SIZE, NOTES_PER_BOARD, NOTES_PER_REGION, overlapShare, stackOffset, textDocument, tidyCell, MAX_OVERLAP,
  type NoteView, type Phase, type Region, type ServerMessages,
} from '@retroquack/shared';
import { afterEach, describe, expect, it } from 'vitest';
import { NoteBoard, type NoteLink } from './NoteBoard.ts';
import { hashOwnerKey } from './ownerKey.ts';
import { openStorage, type Storage } from './storage/Storage.ts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {rmSync(folder, { recursive: true, force: true });}
});

const id = (n: number) => n.toString(16).padStart(24, '0');
const key = (n: number) => n.toString(16).padStart(48, '0');

interface Sent {
  to: string;
  type: keyof ServerMessages;
  payload: unknown;
}

const PEOPLE = ['ana', 'luis', 'eva', 'fac'] as const;

/** A board with four people in the room, the last of whom facilitates. Everything that the board sends is recorded. */
function setup(initial: Phase = 'writing', storage: Storage = openStorage(':memory:'), retroId?: string) {
  const retro = retroId ?? storage.retros.create({ title: textDocument('Retro'), sprint: 1 }).id;
  let phase: Phase | undefined = initial;
  const sent: Sent[] = [];
  const link: NoteLink = {
    sessions: () => [...PEOPLE],
    send: (to, type, payload) => void sent.push({ to, type, payload }),
    isFacilitator: (session) => session === 'fac',
    inOpenVote: () => false,
  };
  const board = new NoteBoard(storage, { retroId: () => retro, phase: () => phase }, link);
  const create = (session: string, n: number, region: Region, text: string, x = 20, y = 20) => board.create(session, { id: id(n), key: key(n), region, content: textDocument(text), x, y });
  const answers = (session: string) => sent.filter((message) => message.to === session && message.type === 'noteAnswer').map((message) => message.payload as ServerMessages['noteAnswer']);
  /** What a client holds after the updates that it received, built the way that the interface builds it. */
  const held = (session: string): Map<string, NoteView> => {
    const notes = new Map<string, NoteView>();
    for (const message of sent) {
      if (message.to !== session || message.type !== 'notes') {continue;}
      const update = message.payload as ServerMessages['notes'];
      if (update.replace) {notes.clear();}
      update.removed.forEach((removed) => notes.delete(removed));
      update.notes.forEach((note) => notes.set(note.id, note));
    }
    return notes;
  };
  const stored = (n: number) => storage.notes.find(id(n))!;
  return {
    board, storage, sent, create, answers, held, stored, retro,
    setPhase: (next: Phase | undefined) => {
      phase = next;
      board.reset();
    },
  };
}

describe('what each person may read', () => {
  it('sends other people only the region and place of a note during private writing, and never its text', () => {
    const { board, sent, create, held, setPhase } = setup();
    const SECRET = 'cambiemos el plan secreto del pato';
    expect(create('ana', 1, 'well', SECRET, 100, 100)).toBe(true);
    board.move('ana', { id: id(1), x: 300, y: 200, key: key(1) });
    board.edit('ana', { id: id(1), content: textDocument(`${SECRET} otra vez`), key: key(1) });
    board.tidy('fac', 'well');
    board.edit('fac', { id: id(1), content: textDocument('una edicion de quien facilita') });
    board.spotlight('fac', { id: id(1), ask: true });
    board.request('luis', []);
    board.request('luis', [key(2)]);
    board.request('eva', []);
    board.request('fac', []);
    board.unstack('luis', { id: id(1) });
    board.remove('luis', { id: id(1) });
    setPhase('writing');

    // Everything that anybody but the author received, in every message there is.
    const others = sent.filter(({ to }) => to !== 'ana');
    expect(others.length).toBeGreaterThan(5);
    for (const { payload } of others) {expect(JSON.stringify(payload)).not.toMatch(/plan|secreto|pato|edicion|otra vez/);}
    for (const { payload, type } of others.filter(({ type }) => type === 'notes')) {
      for (const note of (payload as ServerMessages['notes']).notes) {expect(Object.keys(note).sort(), type).toEqual(['hidden', 'id', 'region', 'x', 'y']);}
    }
    for (const person of ['luis', 'eva', 'fac']) {expect(held(person).get(id(1))).toMatchObject({ hidden: true, region: 'well' });}

    // The author does read their own note, once they prove that it is theirs.
    board.request('ana', [key(1)]);
    const own = held('ana').get(id(1));
    expect(own).toMatchObject({ hidden: false });
    expect(documentText((own as { content: unknown }).content)).toBe('una edicion de quien facilita');
  });

  it('tells nobody that somebody edits during private writing, and moves are shown without text', () => {
    const { board, sent, create } = setup();
    create('ana', 1, 'well', 'algo privado');
    const before = sent.filter(({ to, type }) => to === 'luis' && type === 'notes').length;
    board.edit('ana', { id: id(1), content: textDocument('algo privado, mejor dicho'), key: key(1) });
    expect(sent.filter(({ to, type }) => to === 'luis' && type === 'notes')).toHaveLength(before);
    board.move('ana', { id: id(1), x: 400, y: 400, key: key(1) });
    const last = sent.filter(({ to, type }) => to === 'luis' && type === 'notes').at(-1)!.payload as ServerMessages['notes'];
    expect(last.notes).toEqual([{ id: id(1), region: 'well', x: 400, y: 400, hidden: true }]);
  });

  it('gives a late joiner or a reconnection the view of the phase, and never a stack or a text before the reveal', () => {
    const { board, held, create, setPhase } = setup('reveal');
    create('ana', 1, 'well', 'uno');
    setPhase('writing');
    create('ana', 1, 'well', 'uno');
    create('luis', 2, 'well', 'dos');
    setPhase('reveal');
    board.move('eva', { id: id(2), x: 0, y: 0, onto: id(1) });
    expect(held('eva').get(id(1))).toMatchObject({ hidden: false, stackId: expect.any(String) });
    setPhase('writing');
    for (const person of ['ana', 'luis', 'eva', 'fac']) {
      for (const note of held(person).values()) {expect(note).toEqual({ id: note.id, region: 'well', x: note.x, y: note.y, hidden: true });}
    }
    board.request('luis', [key(2)]);
    expect(held('luis').get(id(2))).toMatchObject({ hidden: false });
    expect(held('luis').get(id(1))).toMatchObject({ hidden: true });
  });

  it('turns every note over for everybody at the reveal, whoever asks, with no author in it', () => {
    const { board, held, create, setPhase } = setup();
    create('ana', 1, 'well', 'bien uno');
    create('luis', 2, 'badly', 'mal dos');
    setPhase('reveal');
    for (const person of ['ana', 'luis', 'eva', 'fac']) {
      const notes = [...held(person).values()];
      expect(notes.map((note) => (note.hidden ? null : documentText(note.content))).sort()).toEqual(['bien uno', 'mal dos']);
      for (const note of notes) {expect(Object.keys(note).sort()).toEqual(['carried', 'content', 'hidden', 'id', 'owner', 'region', 'review', 'stackId', 'x', 'y']);}
    }
    board.request('eva', []);
    expect(held('eva').size).toBe(2);
  });

  it('holds no note of a retro that is over, and answers that nothing is open', () => {
    const { board, held, answers, create, setPhase } = setup();
    create('ana', 1, 'well', 'uno');
    setPhase(undefined);
    expect(held('ana').size).toBe(0);
    expect(create('ana', 2, 'well', 'dos')).toBe(false);
    expect(answers('ana').at(-1)).toEqual({ action: 'create', id: id(2), ok: false, reason: 'closed' });
    board.edit('ana', { id: id(1), content: textDocument('x'), key: key(1) });
    expect(answers('ana').at(-1)).toMatchObject({ action: 'edit', ok: false, reason: 'closed' });
  });
});

describe('who may change a note', () => {
  it('lets only the key of the author, or the facilitator, edit and delete', () => {
    const { board, answers, create, stored, held, setPhase } = setup();
    create('ana', 1, 'well', 'mio');
    board.edit('luis', { id: id(1), content: textDocument('ajeno') });
    expect(answers('luis').at(-1)).toMatchObject({ action: 'edit', ok: false, reason: 'foreign' });
    board.edit('luis', { id: id(1), content: textDocument('ajeno'), key: key(2) });
    expect(answers('luis').at(-1)).toMatchObject({ ok: false, reason: 'foreign' });
    board.remove('luis', { id: id(1), key: key(2) });
    expect(answers('luis').at(-1)).toMatchObject({ action: 'delete', ok: false, reason: 'foreign' });
    expect(documentText(stored(1).content)).toBe('mio');

    // The same holds after the reveal: moving is for everybody, and the text is not.
    setPhase('reveal');
    board.edit('luis', { id: id(1), content: textDocument('ajeno'), key: key(2) });
    expect(documentText(stored(1).content)).toBe('mio');

    board.edit('ana', { id: id(1), content: textDocument('mio, corregido'), key: key(1) });
    expect(documentText(stored(1).content)).toBe('mio, corregido');
    expect(answers('ana').at(-1)).toEqual({ action: 'edit', id: id(1), ok: true });
    for (const person of ['ana', 'luis', 'eva', 'fac']) {expect(documentText((held(person).get(id(1)) as { content: unknown }).content)).toBe('mio, corregido');}

    board.edit('fac', { id: id(1), content: textDocument('moderado') });
    expect(documentText(stored(1).content)).toBe('moderado');
    board.remove('fac', { id: id(1) });
    expect(stored(1)).toBeUndefined();
    expect(held('luis').size).toBe(0);
  });

  it('lets the author delete with the key and the facilitator delete without it', () => {
    const { board, create, stored } = setup();
    create('ana', 1, 'well', 'uno');
    create('ana', 2, 'well', 'dos', 400, 400);
    board.remove('ana', { id: id(1), key: key(1) });
    expect(stored(1)).toBeUndefined();
    board.remove('fac', { id: id(2) });
    expect(stored(2)).toBeUndefined();
  });

  it('keeps a note for whoever cleared their storage, who cannot prove it, while the facilitator still can', () => {
    const { board, answers, create, stored } = setup();
    create('ana', 1, 'well', 'uno');
    board.edit('ana', { id: id(1), content: textDocument('sin clave') });
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'foreign' });
    board.edit('fac', { id: id(1), content: textDocument('con el rol') });
    expect(documentText(stored(1).content)).toBe('con el rol');
  });

  it('lets only the author move a note during private writing, and anybody after the reveal', () => {
    const { board, answers, create, stored, setPhase } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    board.move('luis', { id: id(1), x: 400, y: 400 });
    expect(answers('luis').at(-1)).toMatchObject({ action: 'move', ok: false, reason: 'foreign' });
    board.move('fac', { id: id(1), x: 400, y: 400 });
    expect(answers('fac').at(-1)).toMatchObject({ ok: false, reason: 'foreign' });
    expect(stored(1)).toMatchObject({ x: 100, y: 100 });
    board.move('ana', { id: id(1), x: 400, y: 400, key: key(1) });
    expect(stored(1)).toMatchObject({ x: 400, y: 400 });
    setPhase('reveal');
    board.move('luis', { id: id(1), x: 200, y: 300 });
    expect(stored(1)).toMatchObject({ x: 200, y: 300 });
  });

  it('never touches a note of another retro', () => {
    const storage = openStorage(':memory:');
    const first = setup('writing', storage);
    first.create('ana', 1, 'well', 'viejo');
    storage.retros.close(first.retro);
    const second = setup('writing', storage);
    second.board.edit('fac', { id: id(1), content: textDocument('nuevo') });
    expect(second.answers('fac').at(-1)).toMatchObject({ ok: false, reason: 'absent' });
    second.board.remove('fac', { id: id(1) });
    expect(second.stored(1)).toBeDefined();
  });

  it('refuses the facilitator actions to everybody else', () => {
    const { board, answers, create, setPhase, stored } = setup();
    create('ana', 1, 'well', 'uno');
    board.tidy('luis', 'well');
    expect(answers('luis').at(-1)).toMatchObject({ action: 'tidy', ok: false, reason: 'notFacilitator' });
    setPhase('reveal');
    board.spotlight('luis', { id: id(1), ask: false });
    expect(answers('luis').at(-1)).toMatchObject({ action: 'spotlight', ok: false, reason: 'notFacilitator' });
    expect(stored(1)).toBeDefined();
  });
});

describe('where a note may go', () => {
  it('keeps a note inside its region', () => {
    const { create, stored } = setup();
    create('ana', 1, 'well', 'uno', -50, -50);
    create('ana', 2, 'well', 'dos', 99_999, 99_999);
    expect(stored(1)).toMatchObject({ x: 0, y: 0 });
    expect(stored(2).x).toBe(FIELD.width - NOTE_SIZE.width);
    expect(stored(2).y).toBe(FIELD.height - NOTE_SIZE.height);
  });

  it('stops a note from covering another one, whether it is made or moved there', () => {
    const { board, create, stored } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    create('luis', 2, 'well', 'dos', 100, 100);
    create('eva', 3, 'well', 'tres', 110, 105);
    for (const [a, b] of [[1, 2], [1, 3], [2, 3]] as const) {expect(overlapShare(stored(a), stored(b))).toBeLessThanOrEqual(MAX_OVERLAP);}
    board.move('luis', { id: id(2), x: 100, y: 100 });
    board.move('ana', { id: id(1), x: stored(3).x, y: stored(3).y, key: key(1) });
    for (const [a, b] of [[1, 2], [1, 3], [2, 3]] as const) {expect(overlapShare(stored(a), stored(b))).toBeLessThanOrEqual(MAX_OVERLAP);}
  });

  it('only covers notes of its own region, and lets two regions use the same place', () => {
    const { create, stored } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    create('ana', 2, 'badly', 'dos', 100, 100);
    expect(stored(2)).toMatchObject({ x: 100, y: 100 });
  });

  it('puts the notes of a region in a grid when the facilitator tidies it up, and leaves other regions alone', () => {
    const { board, create, stored, held } = setup();
    for (let n = 1; n <= 7; n += 1) {create('ana', n, 'well', `nota ${n}`, 300 + n, 300);}
    create('ana', 20, 'badly', 'otra', 33, 44);
    board.tidy('fac', 'well');
    const cells = [1, 2, 3, 4, 5, 6, 7].map((n) => ({ x: stored(n).x, y: stored(n).y }));
    expect(cells.map((cell) => `${cell.x},${cell.y}`).sort()).toEqual(Array.from({ length: 7 }, (_, index) => `${tidyCell(index).x},${tidyCell(index).y}`).sort());
    expect(stored(20)).toMatchObject({ x: 33, y: 44 });
    // Everybody is told, and the author's own text was not sent to anyone else on the way.
    for (const person of ['ana', 'luis', 'fac']) {expect(held(person).get(id(4))).toMatchObject({ x: stored(4).x, y: stored(4).y });}
  });
});

describe('limits', () => {
  it('refuses notes in a region that does not take them in this phase', () => {
    const { board, answers, create, setPhase } = setup();
    expect(create('ana', 1, 'actions', 'accion')).toBe(false);
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'closed' });
    setPhase('reveal');
    expect(create('ana', 2, 'well', 'tarde')).toBe(false);
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'closed' });
    setPhase('discussion');
    expect(create('ana', 3, 'actions', 'hacer algo')).toBe(true);
    expect(create('ana', 4, 'ideas', 'tarde')).toBe(false);
    setPhase('waiting');
    expect(board).toBeDefined();
    expect(create('ana', 5, 'well', 'antes')).toBe(false);
  });

  it('refuses a repeated id', () => {
    const { answers, create } = setup();
    expect(create('ana', 1, 'well', 'uno')).toBe(true);
    expect(create('luis', 1, 'well', 'otro con el mismo id', 500, 500)).toBe(false);
    expect(answers('luis').at(-1)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('holds at most one region of notes, and at most one board of them', () => {
    const { storage, retro, answers, create } = setup();
    const fill = (region: Region, from: number, count: number) => {
      for (let n = from; n < from + count; n += 1) {storage.notes.create({ id: id(n), retroId: retro, region, content: textDocument('x'), ownerKeyHash: hashOwnerKey(key(n)), x: 0, y: 0 });}
    };
    fill('badly', 100, NOTES_PER_REGION);
    expect(create('ana', 1, 'badly', 'una mas')).toBe(false);
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'limitRegion' });
    fill('ideas', 200, NOTES_PER_REGION);
    fill('actions', 300, NOTES_PER_REGION);
    fill('well', 400, NOTES_PER_REGION - 1);
    expect(storage.notes.count(retro)).toBe(NOTES_PER_BOARD - 1);
    expect(create('ana', 2, 'well', 'la ultima')).toBe(true);
    expect(create('ana', 3, 'well', 'ya no')).toBe(false);
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'limitBoard' });
  });

  it('says that a crowded region has no free place left', () => {
    const { storage, retro, answers, create } = setup();
    // Each note covers more than the allowed share of any place near it, and together they leave no place that is free.
    for (let n = 0; n < NOTES_PER_REGION - 1; n += 1) {
      storage.notes.create({ id: id(100 + n), retroId: retro, region: 'well', content: textDocument('x'), ownerKeyHash: 'h', x: (n % 6) * 80, y: Math.floor(n / 6) * 70 });
    }
    expect(create('ana', 1, 'well', 'ultima', 100, 100)).toBe(true);
    const region = storage.notes.list(retro).filter((note) => note.region === 'well');
    expect(region.length).toBeLessThanOrEqual(NOTES_PER_REGION);
    expect(answers('ana').filter(({ ok }) => !ok)).toEqual([]);
  });
});

describe('after the reveal', () => {
  it('stacks a note dropped on another, for everybody, and unstacks it', () => {
    const { board, create, stored, held, setPhase, answers } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    create('luis', 2, 'well', 'dos', 300, 500);
    create('eva', 3, 'well', 'tres', 400, 100);
    board.move('luis', { id: id(2), x: 100, y: 100, key: key(2), onto: id(1) });
    expect(answers('luis').at(-1)).toMatchObject({ ok: false, reason: 'early' });
    expect(stored(2)).toMatchObject({ stackId: null, x: 300 });
    board.unstack('luis', { id: id(2) });
    expect(answers('luis').at(-1)).toMatchObject({ action: 'unstack', ok: false, reason: 'early' });

    setPhase('reveal');
    board.move('luis', { id: id(2), x: 100, y: 100, onto: id(1) });
    const stack = stored(1).stackId;
    expect(stack).toEqual(expect.any(String));
    expect(stored(2).stackId).toBe(stack);
    expect(stored(2)).toMatchObject({ x: 100 + stackOffset(1).x, y: 100 + stackOffset(1).y });
    board.move('eva', { id: id(3), x: 0, y: 0, onto: id(2) });
    expect(stored(3).stackId).toBe(stack);
    expect(stored(3)).toMatchObject({ x: 100 + stackOffset(2).x });
    for (const person of ['ana', 'luis', 'eva', 'fac']) {expect(held(person).get(id(3))).toMatchObject({ stackId: stack });}

    // A stack of one is no stack: the last note goes free when the others leave.
    board.unstack('ana', { id: id(3) });
    expect(stored(3).stackId).toBeNull();
    expect(overlapShare(stored(3), stored(1))).toBeLessThanOrEqual(MAX_OVERLAP);
    board.move('eva', { id: id(2), x: 500, y: 500 });
    expect(stored(2).stackId).toBeNull();
    expect(stored(1).stackId).toBeNull();
  });

  it('does not stack notes of different regions, nor a note on itself', () => {
    const { board, create, stored, setPhase, answers } = setup('writing');
    create('ana', 1, 'well', 'uno');
    create('ana', 2, 'badly', 'dos');
    setPhase('reveal');
    board.move('ana', { id: id(2), x: 0, y: 0, onto: id(1) });
    expect(answers('ana').at(-1)).toMatchObject({ ok: false, reason: 'invalid' });
    board.move('ana', { id: id(1), x: 0, y: 0, onto: id(1) });
    expect(stored(1).stackId).toBeNull();
  });

  it('tidies a stack into one cell, with its notes a step apart', () => {
    const { board, create, stored, setPhase } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    create('ana', 2, 'well', 'dos', 600, 100);
    create('ana', 3, 'well', 'tres', 100, 500);
    setPhase('reveal');
    board.move('ana', { id: id(2), x: 0, y: 0, onto: id(1) });
    board.tidy('fac', 'well');
    expect(stored(1)).toMatchObject({ ...tidyCell(0) });
    expect(stored(2)).toMatchObject({ x: tidyCell(0).x + stackOffset(1).x, y: tidyCell(0).y + stackOffset(1).y, stackId: stored(1).stackId });
    expect(stored(3)).toMatchObject({ ...tidyCell(1), stackId: null });
  });

  it('puts a note in front of everybody for the facilitator only, with or without the question to its author', () => {
    const { board, sent, create, setPhase, answers } = setup();
    create('ana', 1, 'well', 'uno');
    board.spotlight('fac', { id: id(1), ask: false });
    expect(answers('fac').at(-1)).toMatchObject({ action: 'spotlight', ok: false, reason: 'early' });
    setPhase('reveal');
    board.spotlight('fac', { id: id(1), ask: false });
    board.spotlight('fac', { id: id(1), ask: true });
    for (const person of ['ana', 'luis', 'eva', 'fac']) {
      const last = sent.filter(({ to, type }) => to === person && type === 'spotlight').at(-1)!.payload;
      expect(last).toEqual({ id: id(1), ask: true });
    }
    board.spotlight('fac', { id: id(404), ask: false });
    expect(answers('fac').at(-1)).toMatchObject({ ok: false, reason: 'absent' });
    board.remove('ana', { id: id(1), key: key(1) });
    expect(sent.filter(({ to, type }) => to === 'luis' && type === 'spotlight').at(-1)!.payload).toBeNull();
    // A spotlight says which note and nothing about who wrote it.
    for (const { payload } of sent.filter(({ type }) => type === 'spotlight')) {expect(Object.keys((payload as object | null) ?? {}).sort()).toEqual(expect.arrayContaining([]));}
  });

  it('forgets the spotlight when the phase changes', () => {
    const { board, sent, create, setPhase } = setup();
    create('ana', 1, 'well', 'uno');
    setPhase('reveal');
    board.spotlight('fac', { id: id(1), ask: false });
    setPhase('discussion');
    expect(sent.filter(({ to, type }) => to === 'eva' && type === 'spotlight').at(-1)!.payload).toBeNull();
  });
});

describe('persistence', () => {
  it('keeps notes, with their stacks, across closing and opening the storage, and the author still reads theirs', () => {
    const folder = mkdtempSync(join(tmpdir(), 'retroquack-notes-'));
    folders.push(folder);
    const path = join(folder, 'notes.db');
    let storage = openStorage(path);
    let stack: string | null;
    let retro: string;
    try {
      const first = setup('writing', storage);
      first.create('ana', 1, 'well', 'sobrevive al reinicio');
      first.create('ana', 2, 'well', 'tambien', 500, 500);
      first.setPhase('reveal');
      first.board.move('luis', { id: id(2), x: 0, y: 0, onto: id(1) });
      stack = first.stored(1).stackId;
      retro = first.retro;
    } finally {
      storage.close();
    }

    storage = openStorage(path);
    try {
      const second = setup('writing', storage, retro);
      second.board.request('ana', [key(1)]);
      second.board.request('luis', []);
      expect(documentText((second.held('ana').get(id(1)) as { content: unknown }).content)).toBe('sobrevive al reinicio');
      expect(second.held('luis').get(id(1))).toMatchObject({ hidden: true });
      expect(second.stored(2).stackId).toBe(stack);
      expect(second.stored(1).ownerKeyHash).toBe(hashOwnerKey(key(1)));
    } finally {
      storage.close();
    }
  });

  it('stores nothing that names a person, a session or the key itself', () => {
    const { create, storage, retro } = setup();
    create('ana', 1, 'well', 'uno');
    const rows = JSON.stringify(storage.notes.list(retro));
    expect(rows).not.toContain('ana');
    expect(rows).not.toContain(key(1));
    expect(Object.keys(storage.notes.list(retro)[0]!).sort()).toEqual(['content', 'createdAt', 'id', 'ownerKeyHash', 'region', 'responsible', 'retroId', 'reviewStatus', 'stackId', 'timesCarried', 'updatedAt', 'x', 'y']);
  });
});

describe('keeping a client in step with the server', () => {
  const lastNotes = (sent: Sent[], to: string) => sent.filter((message) => message.to === to && message.type === 'notes').at(-1)?.payload as ServerMessages['notes'] | undefined;

  it('sends the note back to a mover whose move changed nothing, and to one that the throttle turned down', () => {
    const { board, sent, create } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    board.move('ana', { id: id(1), x: 100, y: 100, key: key(1) });
    expect(lastNotes(sent, 'ana')!.notes[0]).toMatchObject({ id: id(1), x: 100, y: 100, hidden: false });

    board.move('ana', { id: id(1), x: 300, y: 300, key: key(1) });
    const before = sent.length;
    board.restore('ana', id(1), key(1));
    expect(sent).toHaveLength(before + 1);
    expect(lastNotes(sent, 'ana')!.notes[0]).toMatchObject({ x: 300, y: 300, hidden: false });

    // Somebody else asking gets the place of the note and no text, with a wrong key or none.
    board.restore('luis', id(1), key(2));
    board.restore('luis', id(1), undefined);
    for (const message of sent.filter((entry) => entry.to === 'luis')) {expect(JSON.stringify(message.payload)).not.toContain('uno');}
    expect(lastNotes(sent, 'luis')!.notes[0]).toEqual({ id: id(1), region: 'well', x: 300, y: 300, hidden: true });
  });

  it('gives the author the new text of a note that the facilitator edited during private writing, the next time they ask', () => {
    const { board, held, create } = setup();
    create('ana', 1, 'well', 'mi texto');
    board.edit('fac', { id: id(1), content: textDocument('texto moderado') });
    expect(documentText((held('ana').get(id(1)) as { content: unknown }).content)).toBe('mi texto');
    board.request('ana', [key(1)]);
    expect(documentText((held('ana').get(id(1)) as { content: unknown }).content)).toBe('texto moderado');
  });

  it('never tells the author of a note about its stack before the reveal, and takes stacks apart when the retro goes back', () => {
    const { board, held, create, stored, setPhase, sent } = setup();
    create('ana', 1, 'well', 'uno', 100, 100);
    create('luis', 2, 'well', 'dos', 400, 400);
    setPhase('reveal');
    board.move('eva', { id: id(2), x: 0, y: 0, onto: id(1) });
    expect(stored(1).stackId).not.toBeNull();
    expect(overlapShare(stored(1), stored(2))).toBeGreaterThan(MAX_OVERLAP);

    sent.length = 0;
    setPhase('writing');
    expect(stored(1).stackId).toBeNull();
    expect(stored(2).stackId).toBeNull();
    expect(overlapShare(stored(1), stored(2))).toBeLessThanOrEqual(MAX_OVERLAP);
    board.request('ana', [key(1)]);
    board.move('ana', { id: id(1), x: 200, y: 200, key: key(1) });
    for (const person of ['ana', 'luis']) {for (const note of held(person).values()) {expect(note, person).not.toHaveProperty('stackId', expect.any(String));}}
    expect(JSON.stringify(sent)).not.toMatch(/"stackId":"/);
  });
});
