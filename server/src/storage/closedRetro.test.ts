import { DatabaseSync } from 'node:sqlite';
import { OfficeRoomState, REFUSAL, RetroState, textDocument } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { RetroDirector } from '../RetroDirector.ts';
import { migrate } from './migrate.ts';
import { openStorage } from './Storage.ts';

const id = (n: number) => n.toString(16).padStart(24, '0');
const content = JSON.stringify(textDocument('texto'));

/** A database with one closed retro that holds a note and a vote, and one open retro. */
function database() {
  const db = new DatabaseSync(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db);
  db.exec("INSERT INTO retro (id, title, phase, closed_at) VALUES ('closed', '{}', 'closing', '2026-12-01T00:00:00.000Z')");
  db.exec("INSERT INTO retro (id, title, phase) VALUES ('open', '{}', 'waiting')");
  db.prepare("INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y) VALUES (?, 'open', 'actions', ?, 'h', 0, 0)").run(id(1), content);
  db.prepare("INSERT INTO vote (id, retro_id, question, mode, options, note_ids, answered, eligible, created_at) VALUES ('v1', 'open', 'q', 'zones', '[]', '[]', 0, 0, 'now')").run();
  return db;
}

describe('a closed retro in the database itself', () => {
  it('refuses to gain, change or lose a note or a vote, whatever writes to it', () => {
    const db = database();
    // The retro closes with what it holds, as the room closes it.
    db.prepare("INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y) VALUES (?, 'open', 'well', ?, 'h', 0, 0)").run(id(2), content);
    db.exec("UPDATE retro SET closed_at = '2026-12-03T00:00:00.000Z' WHERE id = 'open'");
    expect(() => db.prepare("INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y) VALUES (?, 'open', 'well', ?, 'h', 0, 0)").run(id(3), content)).toThrow(/closed/);
    expect(() => db.prepare('UPDATE note SET x = 5 WHERE id = ?').run(id(2))).toThrow(/closed/);
    expect(() => db.prepare("UPDATE note SET review_status = 'keep' WHERE id = ?").run(id(1))).toThrow(/closed/);
    expect(() => db.prepare('DELETE FROM note WHERE id = ?').run(id(2))).toThrow(/closed/);
    expect(() => db.prepare("UPDATE note SET retro_id = 'closed' WHERE id = ?").run(id(1))).toThrow(/closed/);
    expect(() => db.prepare("INSERT INTO vote (id, retro_id, question, mode, options, note_ids, answered, eligible, created_at) VALUES ('v2', 'open', 'q', 'zones', '[]', '[]', 0, 0, 'now')").run()).toThrow(/closed/);
    expect(() => db.exec("UPDATE vote SET question = 'otra' WHERE id = 'v1'")).toThrow(/closed/);
    expect(() => db.exec("DELETE FROM vote WHERE id = 'v1'")).toThrow(/closed/);
    expect((db.prepare('SELECT COUNT(*) AS total FROM note').get() as { total: number }).total).toBe(2);
  });

  it('checks the review and the carried count of an open retro, which a column cannot be changed to check', () => {
    const db = database();
    const insert = db.prepare("INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y, review_status, times_carried) VALUES (?, 'open', 'actions', ?, 'h', 0, 0, ?, ?)");
    expect(() => insert.run(id(5), content, 'maybe', 0)).toThrow(/invalid/);
    expect(() => insert.run(id(6), content, 'keep', -1)).toThrow(/invalid/);
    expect(() => insert.run(id(7), content, 'drop', 2)).not.toThrow();
    expect(() => db.prepare("UPDATE note SET review_status = 'later' WHERE id = ?").run(id(7))).toThrow(/invalid/);
    expect(() => db.prepare('UPDATE note SET times_carried = -3 WHERE id = ?').run(id(7))).toThrow(/invalid/);
  });

  it('still lets an open retro be discarded with its carried actions, and receive a copy of the last closed retro', () => {
    const storage = openStorage(':memory:');
    const first = storage.retros.create({ title: textDocument('Uno') });
    storage.notes.create({ id: id(1), retroId: first.id, region: 'actions', content: textDocument('Alertas'), ownerKeyHash: 'h', x: 0, y: 0 });
    storage.notes.setReview(id(1), 'keep');
    storage.retros.close(first.id);
    const second = storage.retros.create({ title: textDocument('Dos') });
    expect(storage.notes.carryActions(second.id)).toBe(1);
    storage.retros.discard(second.id);
    const third = storage.retros.create({ title: textDocument('Tres') });
    expect(storage.notes.carryActions(third.id)).toBe(1);
    expect(storage.notes.list(third.id)).toHaveLength(1);
    expect(storage.notes.list(first.id)).toHaveLength(1);
  });

  it('refuses a vote for a retro that is closed, through the store as well', () => {
    const storage = openStorage(':memory:');
    const retro = storage.retros.create({ title: textDocument('Uno') });
    const vote = { id: 'v', retroId: retro.id, question: 'q', mode: 'zones' as const, options: ['a', 'b'], noteIds: [], totals: [0, 0], answered: 0, eligible: 1, createdAt: 'now' };
    expect(storage.votes.save(vote).id).toBe('v');
    storage.retros.close(retro.id);
    expect(() => storage.votes.save({ ...vote, id: 'w' })).toThrow();
    expect(storage.votes.list(retro.id)).toHaveLength(1);
  });
});

describe('opening a retro with its actions as one step', () => {
  function director() {
    const storage = openStorage(':memory:');
    const state = new OfficeRoomState();
    state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
    const retros = new RetroDirector(state, storage);
    retros.load();
    return { storage, state, retros };
  }

  it('keeps no retro when the actions cannot be copied, and opens one when they can', () => {
    const { storage, state, retros } = director();
    const copy = storage.notes.carryActions.bind(storage.notes);
    storage.notes.carryActions = () => {
      throw new Error('disk full');
    };
    expect(retros.create()).toBe(REFUSAL.unavailable);
    expect(storage.retros.open()).toBeUndefined();
    expect(storage.retros.list()).toHaveLength(0);
    expect(state.retro.id).toBe('');
    storage.notes.carryActions = copy;
    expect(retros.create()).toBeUndefined();
    expect(storage.retros.list()).toHaveLength(1);
  });

  it('copies the actions into a waiting retro that a crash left without them, once', () => {
    const { storage, retros } = director();
    expect(retros.create()).toBeUndefined();
    const first = storage.retros.open()!;
    storage.notes.create({ id: id(1), retroId: first.id, region: 'actions', content: textDocument('Alertas'), ownerKeyHash: 'h', x: 0, y: 0 });
    storage.notes.setReview(id(1), 'keep');
    // The retro closes and the next one opens without its copy, as a crash between the two steps once could leave it.
    storage.retros.close(first.id);
    const second = storage.retros.create({ title: textDocument('Dos') });
    expect(storage.notes.list(second.id)).toHaveLength(0);
    const { state, retros: restarted } = (() => {
      const state = new OfficeRoomState();
      state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
      return { state, retros: new RetroDirector(state, storage) };
    })();
    restarted.load();
    restarted.load();
    expect(state.retro.id).toBe(second.id);
    expect(storage.notes.list(second.id)).toHaveLength(1);
  });
});
