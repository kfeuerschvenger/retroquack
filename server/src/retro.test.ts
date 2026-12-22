import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { documentText, OfficeRoomState, PHASES, Person, REFUSAL, RetroState, SPRINT_MAX, textDocument, type Phase, type RichDocument } from '@retroquack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { RetroDirector } from './RetroDirector.ts';
import { openStorage, type Storage } from './storage/Storage.ts';

const folders: string[] = [];
afterEach(() => {
  for (const folder of folders.splice(0)) {rmSync(folder, { recursive: true, force: true });}
});

function office(storage: Storage | undefined, now: () => number = () => 1_000_000) {
  const state = new OfficeRoomState();
  state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
  for (const id of ['ana', 'luis']) {state.people.set(id, new Person({ name: id, look: '', x: 0, y: 0, online: true }));}
  const changes = vi.fn();
  const director = new RetroDirector(state, storage, now, changes);
  director.load();
  return { state, director, changes };
}

/** Walks the open retro to a phase. */
function walkTo(director: RetroDirector, target: Phase): void {
  while (director.phase !== target) {expect(director.move(director.phase!, 'next')).toBeUndefined();}
}

describe('the retro director', () => {
  it('starts without a retro, and suggests the first sprint', () => {
    const { state, director } = office(openStorage(':memory:'));
    expect(director.isOpen).toBe(false);
    expect(state.retro).toMatchObject({ id: '', phase: '', nextSprint: 1 });
  });

  it('opens a retro with nothing but the defaults: waiting, titled "Retro", on the sprint after the last one', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.create()).toBeUndefined();
    expect(state.retro).toMatchObject({ title: 'Retro', subtitle: '', sprint: 1, nextSprint: 2, phase: 'waiting' });
    walkTo(director, 'closing');
    expect(director.close()).toBeUndefined();
    expect(director.create()).toBeUndefined();
    expect(state.retro).toMatchObject({ title: 'Retro', sprint: 2, phase: 'waiting' });
  });

  it('keeps the next sprint inside the limit', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    storage.retros.close(storage.retros.create({ title: 'a', sprint: 999 }).id);
    expect(director.create()).toBeUndefined();
    expect(state.retro.sprint).toBe(999);
  });

  it('edits the words of the retro while it waits, and a subtitle without text is no subtitle', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.edit({ title: textDocument('a'), subtitle: null, sprint: 3 })).toBe(REFUSAL.absent);
    director.create();
    expect(director.edit({ title: textDocument('Retro nueva'), subtitle: textDocument('Patos'), sprint: 8 })).toBeUndefined();
    expect(state.retro).toMatchObject({ title: 'Retro nueva', subtitle: 'Patos', sprint: 8, nextSprint: 9, phase: 'waiting' });
    expect(documentText(storage.retros.open()!.subtitle)).toBe('Patos');
    expect(director.edit({ title: textDocument('Retro nueva'), subtitle: textDocument('  '), sprint: 8 })).toBeUndefined();
    expect(state.retro.subtitleDoc).toBe('');
    expect(storage.retros.open()!.subtitle).toBeNull();
  });

  it('discards a waiting retro without a trace, so the sprint that comes next is the same', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.discard()).toBe(REFUSAL.absent);
    storage.retros.close(storage.retros.create({ title: 'a', sprint: 7 }).id);
    director.load();
    expect(director.create()).toBeUndefined();
    expect(state.retro.sprint).toBe(8);
    expect(director.discard()).toBeUndefined();
    expect(state.retro).toMatchObject({ id: '', phase: '', nextSprint: 8 });
    expect(storage.retros.list()).toHaveLength(1);
    expect(storage.retros.open()).toBeUndefined();
    expect(director.create()).toBeUndefined();
    expect(state.retro.sprint).toBe(8);
  });

  it('refuses to discard a retro that left waiting or holds a note', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    director.create();
    storage.notes.create({ id: 'n1', retroId: state.retro.id, region: 'well', content: textDocument('x'), ownerKeyHash: 'h', x: 0, y: 0 });
    expect(director.discard()).toBe(REFUSAL.conflict);
    expect(storage.retros.open()?.id).toBe(state.retro.id);
    storage.notes.remove('n1');
    director.move('waiting', 'next');
    expect(director.discard()).toBe(REFUSAL.conflict);
    expect(director.isOpen).toBe(true);
  });

  it('refuses to edit once the retro left waiting, and keeps what it had', () => {
    const { state, director } = office(openStorage(':memory:'));
    director.create();
    walkTo(director, 'writing');
    expect(director.edit({ title: textDocument('Otro'), subtitle: null, sprint: 5 })).toBe(REFUSAL.conflict);
    expect(state.retro.title).toBe('Retro');
    director.move('writing', 'back');
    expect(director.edit({ title: textDocument('Otro'), subtitle: null, sprint: 5 })).toBeUndefined();
  });

  it('opens a retro in waiting, with its title and subtitle as plain text and documents in the storage', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.create({ title: textDocument('Retro del estanque'), subtitle: textDocument('Patos al agua'), sprint: 42 })).toBeUndefined();
    expect(state.retro).toMatchObject({ title: 'Retro del estanque', subtitle: 'Patos al agua', sprint: 42, nextSprint: 43, phase: 'waiting', timerEndsAt: 0 });
    const stored = storage.retros.open()!;
    expect(stored.title).toEqual({ type: 'doc', content: [{ type: 'paragraph', content: [{ type: 'text', text: 'Retro del estanque' }] }] });
    expect(documentText(stored.subtitle)).toBe('Patos al agua');
    expect(stored.id).toBe(state.retro.id);
  });

  it('keeps the format of a title and a subtitle through the database, and sends their documents with the plain text', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    const title = {
      type: 'doc',
      content: [
        { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [{ type: 'text', text: 'Retro ', marks: [{ type: 'bold' }] }, { type: 'text', text: 'del estanque', marks: [{ type: 'italic' }] }] },
        { type: 'paragraph', attrs: { textAlign: 'right' }, content: [{ type: 'text', text: 'segunda', marks: [{ type: 'underline' }, { type: 'strike' }] }, { type: 'hardBreak' }, { type: 'text', text: 'linea' }] },
      ],
    } as RichDocument;
    const subtitle = { type: 'doc', content: [{ type: 'heading', attrs: { level: 3 }, content: [{ type: 'text', text: 'Patos al agua' }] }] } as RichDocument;
    expect(director.create({ title, subtitle })).toBeUndefined();
    const stored = storage.retros.open()!;
    expect(stored.title).toEqual(title);
    expect(stored.subtitle).toEqual(subtitle);
    expect(JSON.parse(state.retro.titleDoc)).toEqual(title);
    expect(JSON.parse(state.retro.subtitleDoc)).toEqual(subtitle);
    expect(state.retro.title).toBe('Retro del estanque segunda linea');

    // A restart picks the same documents up again.
    const again = office(storage);
    expect(JSON.parse(again.state.retro.titleDoc)).toEqual(title);
    expect(JSON.parse(again.state.retro.subtitleDoc)).toEqual(subtitle);
  });

  it('suggests the sprint after the last retro when none is given, and keeps no subtitle when it is empty', () => {
    const storage = openStorage(':memory:');
    storage.retros.close(storage.retros.create({ title: 'old', sprint: 41 }).id);
    const { state, director } = office(storage);
    expect(state.retro.nextSprint).toBe(42);
    expect(director.create({ title: textDocument('Nueva'), subtitle: textDocument('') })).toBeUndefined();
    expect(state.retro.sprint).toBe(42);
    expect(state.retro.subtitle).toBe('');
    expect(state.retro.subtitleDoc).toBe('');
    expect(storage.retros.open()?.subtitle).toBeNull();
  });

  it('walks every phase in order and closes at the end', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    director.create({ title: textDocument('Retro') });
    const seen: string[] = [state.retro.phase];
    while (director.phase !== 'closing') {
      expect(director.move(director.phase!, 'next')).toBeUndefined();
      seen.push(state.retro.phase);
      expect(storage.retros.open()?.phase).toBe(state.retro.phase);
    }
    expect(seen).toEqual([...PHASES]);
    expect(director.close()).toBeUndefined();
    expect(director.isOpen).toBe(false);
    expect(storage.retros.open()).toBeUndefined();
    expect(storage.retros.list()[0]?.closedAt).not.toBeNull();
  });

  it('goes back one step at a time, never before the first phase, and never skips ahead', () => {
    const { state, director } = office(openStorage(':memory:'));
    director.create({ title: textDocument('Retro') });
    expect(director.move('waiting', 'back')).toBe(REFUSAL.conflict);
    walkTo(director, 'reveal');
    expect(director.move('reveal', 'back')).toBeUndefined();
    expect(state.retro.phase).toBe('writing');
    expect(director.move('reveal', 'next')).toBe(REFUSAL.conflict);
    expect(state.retro.phase).toBe('writing');
    walkTo(director, 'closing');
    expect(director.move('closing', 'next')).toBe(REFUSAL.conflict);
    expect(director.move('closing', 'back')).toBeUndefined();
    expect(state.retro.phase).toBe('discussion');
  });

  it('allows one open retro, closes only from the last phase, and then allows the next one', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.move('waiting', 'next')).toBe(REFUSAL.absent);
    expect(director.close()).toBe(REFUSAL.absent);
    director.create({ title: textDocument('Uno'), sprint: 5 });
    expect(director.create({ title: textDocument('Dos') })).toBe(REFUSAL.conflict);
    expect(director.close()).toBe(REFUSAL.conflict);
    walkTo(director, 'closing');
    expect(director.close()).toBeUndefined();
    expect(state.retro).toMatchObject({ id: '', phase: '', nextSprint: 6 });
    expect(director.create({ title: textDocument('Dos') })).toBeUndefined();
    expect(state.retro.sprint).toBe(6);
    expect(storage.retros.list().map(({ closedAt }) => closedAt === null)).toEqual([true, false]);
  });

  it('keeps a closed retro read-only', () => {
    const storage = openStorage(':memory:');
    const { director } = office(storage);
    director.create({ title: textDocument('Uno') });
    const { id } = storage.retros.open()!;
    walkTo(director, 'closing');
    director.close();
    expect(() => storage.retros.setPhase(id, 'waiting')).toThrow();
    expect(storage.retros.find(id)?.phase).toBe('closing');
  });

  it('expands a region only while a retro is open, and clears it with a move, a close and a restart', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    expect(director.expand('well')).toBe(REFUSAL.absent);
    director.create({ title: textDocument('Retro') });
    expect(director.expand('ideas')).toBeUndefined();
    expect(state.retro.expanded).toBe('ideas');
    expect(director.expand('ideas')).toBeUndefined();
    expect(director.expand(null)).toBeUndefined();
    expect(state.retro.expanded).toBe('');
    director.expand('badly');
    director.move('waiting', 'next');
    expect(state.retro.expanded).toBe('');
    director.expand('badly');
    expect(office(storage).state.retro.expanded).toBe('');
    director.move('writing', 'back');
    expect(state.retro.expanded).toBe('');
    walkTo(director, 'closing');
    director.expand('actions');
    director.close();
    expect(state.retro.expanded).toBe('');
  });

  it('runs the timer in the writing phase only, and clears it when the phase changes', () => {
    let now = 1_000_000;
    const { state, director } = office(openStorage(':memory:'), () => now);
    director.create({ title: textDocument('Retro') });
    expect(director.startTimer(10)).toBe(REFUSAL.conflict);
    walkTo(director, 'writing');
    expect(director.startTimer(10)).toBeUndefined();
    expect(state.retro.timerEndsAt).toBe(now + 600_000);
    expect(director.addTime(5)).toBeUndefined();
    expect(state.retro.timerEndsAt).toBe(now + 900_000);
    expect(director.stopTimer()).toBeUndefined();
    expect(state.retro.timerEndsAt).toBe(0);
    expect(director.addTime(5)).toBe(REFUSAL.conflict);
    director.startTimer(1);
    director.move('writing', 'next');
    expect(state.retro.timerEndsAt).toBe(0);
    now += 1;
    expect(director.startTimer(5)).toBe(REFUSAL.conflict);
  });

  it('adds time from now once the timer has ended', () => {
    let now = 1_000_000;
    const { state, director } = office(openStorage(':memory:'), () => now);
    director.create({ title: textDocument('Retro') });
    walkTo(director, 'writing');
    director.startTimer(1);
    now += 10 * 60_000;
    expect(director.addTime(2)).toBeUndefined();
    expect(state.retro.timerEndsAt).toBe(now + 120_000);
  });

  it('never blocks anything when the timer ends', () => {
    let now = 1_000_000;
    const { state, director } = office(openStorage(':memory:'), () => now);
    director.create({ title: textDocument('Retro') });
    walkTo(director, 'writing');
    director.startTimer(1);
    now += 60 * 60_000;
    // Time is up, and people can still say what they need, and the facilitator can still move on.
    director.mark('ana', 'more');
    expect(director.markOf('ana')).toBe('more');
    expect(state.retro.moreCount).toBe(1);
    expect(director.move('writing', 'next')).toBeUndefined();
    expect(state.retro.phase).toBe('reveal');
  });

  it('keeps the marks of the people during private writing, and resets them when the phase changes', () => {
    const { state, director, changes } = office(openStorage(':memory:'));
    director.create({ title: textDocument('Retro') });
    director.mark('ana', 'ready');
    expect(director.markOf('ana')).toBeNull();
    walkTo(director, 'writing');
    director.mark('ana', 'ready');
    director.mark('luis', 'more');
    expect([director.markOf('ana'), director.markOf('luis')]).toEqual(['ready', 'more']);
    expect([state.retro.readyCount, state.retro.moreCount]).toEqual([1, 1]);
    expect(director.whoMarked()).toEqual({ ready: ['ana'], more: ['luis'] });
    director.mark('luis', 'none');
    expect(director.markOf('luis')).toBeNull();
    director.mark('nobody', 'ready');
    expect(director.whoMarked()).toEqual({ ready: ['ana'], more: [] });
    changes.mockClear();
    director.move('writing', 'next');
    expect(changes).toHaveBeenCalledOnce();
    expect(director.markOf('ana')).toBeNull();
    expect([state.retro.readyCount, state.retro.moreCount]).toEqual([0, 0]);
    director.move('reveal', 'back');
    expect(director.markOf('ana')).toBeNull();
  });

  it('counts only the marks of people who are online, and forgets those who leave', () => {
    const { state, director } = office(openStorage(':memory:'));
    director.create({ title: textDocument('Retro') });
    walkTo(director, 'writing');
    director.mark('ana', 'ready');
    director.mark('luis', 'ready');
    state.people.get('luis')!.online = false;
    director.recount();
    expect(state.retro.readyCount).toBe(1);
    state.people.get('luis')!.online = true;
    director.recount();
    expect(state.retro.readyCount).toBe(2);
    state.people.delete('luis');
    director.forget('luis');
    expect([state.retro.readyCount, director.whoMarked().ready]).toEqual([1, ['ana']]);
  });

  it('suggests a sprint that never exceeds the maximum', () => {
    const storage = openStorage(':memory:');
    storage.retros.close(storage.retros.create({ title: 'old', sprint: SPRINT_MAX }).id);
    const { state } = office(storage);
    expect(state.retro.nextSprint).toBe(SPRINT_MAX);
  });

  it('answers a conflict, not a failure, when the database already holds an open retro', () => {
    const storage = openStorage(':memory:');
    const first = office(storage);
    const second = office(storage);
    expect(first.director.create({ title: textDocument('Retro') })).toBeUndefined();
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    // The second director never saw the first retro, so only the unique index stops it.
    expect(second.director.isOpen).toBe(false);
    expect(second.director.create({ title: textDocument('Otra') })).toBe(REFUSAL.conflict);
    expect(second.state.retro.id).toBe('');
    expect(error).not.toHaveBeenCalled();
    error.mockRestore();
  });

  it('answers that the storage is not available when there is none', () => {
    const { director } = office(undefined);
    expect(director.create({ title: textDocument('Retro') })).toBe(REFUSAL.unavailable);
    expect(director.move('waiting', 'next')).toBe(REFUSAL.unavailable);
    expect(director.edit({ title: textDocument('Retro'), subtitle: null, sprint: 1 })).toBe(REFUSAL.unavailable);
  });

  it('does not change what people see when the database refuses', () => {
    const storage = openStorage(':memory:');
    const { state, director } = office(storage);
    director.create({ title: textDocument('Retro') });
    const spy = vi.spyOn(storage.retros, 'setPhase').mockImplementation(() => {
      throw new Error('disk');
    });
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(director.move('waiting', 'next')).toBe(REFUSAL.unavailable);
    expect(state.retro.phase).toBe('waiting');
    spy.mockRestore();
    error.mockRestore();
  });

  it('resumes the open retro in its phase, with its timer, after the storage is opened again', () => {
    const folder = mkdtempSync(join(tmpdir(), 'retroquack-test-'));
    folders.push(folder);
    const path = join(folder, 'data.db');
    const first = openStorage(path);
    const before = office(first, () => 5_000_000);
    before.director.create({ title: textDocument('Retro'), subtitle: textDocument('Sub'), sprint: 9 });
    walkTo(before.director, 'writing');
    before.director.startTimer(15);
    before.director.mark('ana', 'ready');
    first.close();

    const second = openStorage(path);
    const after = office(second, () => 5_000_000);
    expect(after.state.retro).toMatchObject({ title: 'Retro', subtitle: 'Sub', sprint: 9, phase: 'writing', timerEndsAt: 5_000_000 + 15 * 60_000 });
    expect(after.state.retro.id).toBe(before.state.retro.id);
    // The marks belong to the connections of the run that ended.
    expect(after.director.markOf('ana')).toBeNull();
    expect(after.director.move('writing', 'next')).toBeUndefined();
    second.close();

    const third = openStorage(path);
    expect(office(third).state.retro.phase).toBe('reveal');
    third.close();
  });

  it('resumes as no retro after the last one was closed', () => {
    const folder = mkdtempSync(join(tmpdir(), 'retroquack-test-'));
    folders.push(folder);
    const path = join(folder, 'data.db');
    const first = openStorage(path);
    const before = office(first);
    before.director.create({ title: textDocument('Retro'), sprint: 3 });
    walkTo(before.director, 'closing');
    before.director.close();
    first.close();
    const second = openStorage(path);
    expect(office(second).state.retro).toMatchObject({ id: '', phase: '', nextSprint: 4 });
    second.close();
  });
});
