import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, describe, expect, it } from 'vitest';
import { dataDir, databasePath } from './dataDir.ts';
import { currentVersion, migrate } from './migrate.ts';
import { MIGRATIONS, type Migration } from './migrations.ts';
import { configure, openStorage } from './Storage.ts';

const folders: string[] = [];
const tempFolder = () => {
  const folder = mkdtempSync(join(tmpdir(), 'retroquack-test-'));
  folders.push(folder);
  return folder;
};
afterEach(() => {
  for (const folder of folders.splice(0)) {rmSync(folder, { recursive: true, force: true });}
});

const step = (version: number, sql = `CREATE TABLE t${version} (id INTEGER)`): Migration => ({ version, name: `step ${version}`, sql });
const recorded = (db: DatabaseSync) => (db.prepare('SELECT version FROM schema_version ORDER BY version').all() as { version: number }[]).map(({ version }) => version);

describe('migrate', () => {
  it('brings a fresh database to the last version, in order', () => {
    const db = new DatabaseSync(':memory:');
    expect(currentVersion(db)).toBe(0);
    expect(migrate(db, [step(1), step(2), step(3)])).toEqual([1, 2, 3]);
    expect(recorded(db)).toEqual([1, 2, 3]);
    expect(currentVersion(db)).toBe(3);
  });

  it('runs each step once, and only the new ones on a database that already has some', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, [step(1), step(2)]);
    expect(migrate(db, [step(1), step(2)])).toEqual([]);
    expect(migrate(db, [step(1), step(2), step(3)])).toEqual([3]);
    expect(recorded(db)).toEqual([1, 2, 3]);
  });

  it('undoes a step that fails, and keeps the ones before it', () => {
    const db = new DatabaseSync(':memory:');
    const broken = step(2, 'CREATE TABLE half (id INTEGER); THIS IS NOT SQL');
    expect(() => migrate(db, [step(1), broken])).toThrow(/Migration 2/);
    expect(currentVersion(db)).toBe(1);
    expect(db.prepare("SELECT name FROM sqlite_master WHERE name = 'half'").get()).toBeUndefined();
    expect(migrate(db, [step(1), step(2)])).toEqual([2]);
  });

  it('refuses steps with gaps or out of order', () => {
    const db = new DatabaseSync(':memory:');
    expect(() => migrate(db, [step(1), step(3)])).toThrow(/without gaps/);
    expect(() => migrate(db, [step(2), step(1)])).toThrow(/without gaps/);
  });

  it('refuses a database that is newer than the server', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db, [step(1), step(2)]);
    expect(() => migrate(db, [step(1)])).toThrow(/newer/);
  });

  it('has real migrations numbered from 1, which build the retro table', () => {
    const db = new DatabaseSync(':memory:');
    expect(migrate(db)).toEqual(MIGRATIONS.map(({ version }) => version));
    const columns = (db.prepare('PRAGMA table_info(retro)').all() as { name: string }[]).map(({ name }) => name);
    expect(columns).toEqual(['id', 'title', 'subtitle', 'phase', 'closed_at', 'created_at', 'sprint', 'timer_ends_at']);
  });
});

describe('the storage', () => {
  it('keeps a retro with its title, subtitle and defaults', () => {
    const storage = openStorage(':memory:');
    const retro = storage.retros.create({ title: { type: 'doc', text: 'Sprint 42' }, subtitle: 'El estanque' });
    expect(retro).toMatchObject({ title: { type: 'doc', text: 'Sprint 42' }, subtitle: 'El estanque', phase: 'waiting', closedAt: null });
    expect(retro.createdAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(storage.retros.find(retro.id)).toEqual(retro);
    expect(storage.retros.find('missing')).toBeUndefined();
    storage.retros.close(retro.id);
    expect(storage.retros.create({ title: 'Sprint 43' }).subtitle).toBeNull();
    expect(storage.retros.list().map(({ title }) => title)).toEqual(['Sprint 43', { type: 'doc', text: 'Sprint 42' }]);
    storage.close();
  });

  it('keeps what it wrote after the file is closed and opened again, and migrates only once', () => {
    const path = databasePath(join(tempFolder(), 'nested', 'data'));
    const first = openStorage(path);
    const { id } = first.retros.create({ title: 'Sprint 42' });
    first.close();

    const second = openStorage(path);
    expect(second.retros.find(id)).toMatchObject({ id, title: 'Sprint 42' });
    second.close();

    const db = new DatabaseSync(path);
    expect(recorded(db)).toEqual(MIGRATIONS.map(({ version }) => version));
    db.close();
  });

  it('upgrades a database that an older server left at an earlier version', () => {
    const path = join(tempFolder(), 'old.db');
    const old = new DatabaseSync(path);
    migrate(old, MIGRATIONS.slice(0, 1));
    old.prepare("INSERT INTO retro (id, title) VALUES ('kept', '\"Sprint 1\"')").run();
    old.close();
    const storage = openStorage(path);
    expect(storage.retros.find('kept')?.title).toBe('Sprint 1');
    storage.close();
  });

  it('moves the retros that were in preparation or arrival to waiting, and leaves every other phase and its history alone', () => {
    const path = join(tempFolder(), 'phases.db');
    const old = new DatabaseSync(path);
    migrate(old, MIGRATIONS.slice(0, 3));
    const insert = old.prepare("INSERT INTO retro (id, title, phase, closed_at, created_at) VALUES (?, '\"Sprint\"', ?, ?, ?)");
    insert.run('closed-preparation', 'preparation', '2026-01-02T00:00:00.000Z', '2026-01-01T00:00:00.000Z');
    insert.run('closed-writing', 'writing', '2026-01-03T00:00:00.000Z', '2026-01-02T00:00:00.000Z');
    insert.run('closed-closing', 'closing', '2026-01-04T00:00:00.000Z', '2026-01-03T00:00:00.000Z');
    insert.run('open-arrival', 'arrival', null, '2026-01-05T00:00:00.000Z');
    old.close();
    const storage = openStorage(path);
    expect(storage.retros.list().map(({ id, phase }) => [id, phase])).toEqual([
      ['open-arrival', 'waiting'],
      ['closed-closing', 'closing'],
      ['closed-writing', 'writing'],
      ['closed-preparation', 'waiting'],
    ]);
    expect(storage.retros.open()?.id).toBe('open-arrival');
    storage.close();
  });

  it('moves an open retro that was in preparation to waiting', () => {
    const path = join(tempFolder(), 'preparation.db');
    const old = new DatabaseSync(path);
    migrate(old, MIGRATIONS.slice(0, 3));
    old.prepare("INSERT INTO retro (id, title, phase) VALUES ('open', '\"Sprint\"', 'preparation')").run();
    old.close();
    const storage = openStorage(path);
    expect(storage.retros.open()).toMatchObject({ id: 'open', phase: 'waiting' });
    storage.close();
  });

  it('adds the vote table to a database from before voting, keeps its retros and notes, and stores counts only', () => {
    const path = join(tempFolder(), 'before-votes.db');
    const old = new DatabaseSync(path);
    migrate(old, MIGRATIONS.slice(0, 4));
    old.prepare("INSERT INTO retro (id, title, phase, sprint) VALUES ('kept', '\"Sprint 7\"', 'reveal', 7)").run();
    old.close();

    const storage = openStorage(path);
    expect(storage.retros.open()).toMatchObject({ id: 'kept', phase: 'reveal', sprint: 7 });
    expect(storage.votes.list('kept')).toEqual([]);
    const saved = storage.votes.save({ id: 'v1', retroId: 'kept', question: '¿Seguimos?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [], totals: [5, 2], answered: 7, eligible: 9, createdAt: '2026-12-20T10:00:00.000Z' });
    expect(saved).toMatchObject({ id: 'v1', mode: 'anonymous', options: ['Sí', 'No'], totals: [5, 2], answered: 7, eligible: 9, createdAt: '2026-12-20T10:00:00.000Z' });
    expect(saved.endedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    // An anonymous vote that too few people answered keeps how many did and no split.
    const hidden = storage.votes.save({ id: 'v2', retroId: 'kept', question: '¿Y ahora?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [], totals: null, answered: 2, eligible: 9, createdAt: '2026-12-20T10:01:00.000Z' });
    expect(hidden).toMatchObject({ totals: null, answered: 2 });
    storage.close();

    const db = new DatabaseSync(path);
    expect(recorded(db)).toEqual(MIGRATIONS.map(({ version }) => version));
    const columns = (db.prepare('PRAGMA table_info(vote)').all() as { name: string }[]).map(({ name }) => name);
    expect(columns).toEqual(['id', 'retro_id', 'question', 'mode', 'options', 'note_ids', 'totals', 'answered', 'eligible', 'created_at', 'ended_at']);
    db.close();
  });

  it('refuses a vote at the database itself when its mode is unknown, its retro is missing or its totals are not JSON', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('PRAGMA foreign_keys = ON');
    migrate(db);
    db.prepare("INSERT INTO retro (id, title) VALUES ('r', '\"a\"')").run();
    const insert = (retro: string, mode: string, totals: string) =>
      db.prepare("INSERT INTO vote (id, retro_id, question, mode, options, note_ids, totals, answered, eligible, created_at) VALUES (hex(randomblob(4)), ?, 'q', ?, '[]', '[]', ?, 0, 0, 'now')").run(retro, mode, totals);
    expect(() => insert('r', 'zones', '[1,2]')).not.toThrow();
    expect(() => insert('r', 'public', '[1,2]')).toThrow();
    expect(() => insert('missing', 'zones', '[1,2]')).toThrow();
    expect(() => insert('r', 'zones', 'nope')).toThrow();
  });

  it('discards a waiting retro that holds a question asked earlier, and keeps the votes of a closed one', () => {
    const { retros, votes } = openStorage(':memory:');
    const first = retros.create({ title: 'a' });
    votes.save({ id: 'v1', retroId: first.id, question: 'q', mode: 'zones', options: ['Sí', 'No'], noteIds: [], totals: [1, 0], answered: 1, eligible: 1, createdAt: '2026-12-20T10:00:00.000Z' });
    retros.discard(first.id);
    expect(votes.list(first.id)).toEqual([]);
    const second = retros.create({ title: 'b' });
    votes.save({ id: 'v2', retroId: second.id, question: 'q', mode: 'zones', options: ['Sí', 'No'], noteIds: [], totals: [1, 0], answered: 1, eligible: 1, createdAt: '2026-12-20T10:00:00.000Z' });
    retros.close(second.id);
    expect(() => retros.discard(second.id)).toThrow(/closed/);
    expect(votes.list(second.id).map(({ id }) => id)).toEqual(['v2']);
  });

  it('refuses a title that is not JSON at the database itself', () => {
    const db = new DatabaseSync(':memory:');
    migrate(db);
    expect(() => db.prepare("INSERT INTO retro (id, title) VALUES ('x', 'not json')").run()).toThrow();
  });
});

describe('the lifecycle of a retro in the storage', () => {
  it('suggests the sprint after the most recent retro that has one', () => {
    const { retros } = openStorage(':memory:');
    expect(retros.nextSprint()).toBe(1);
    retros.close(retros.create({ title: 'a', sprint: 41 }).id);
    expect(retros.nextSprint()).toBe(42);
    retros.close(retros.create({ title: 'b' }).id);
    expect(retros.nextSprint()).toBe(42);
    retros.close(retros.create({ title: 'c', sprint: 7 }).id);
    expect(retros.nextSprint()).toBe(8);
  });

  it('allows one open retro only, and finds it', () => {
    const { retros } = openStorage(':memory:');
    expect(retros.open()).toBeUndefined();
    const first = retros.create({ title: 'a' });
    expect(retros.open()?.id).toBe(first.id);
    expect(() => retros.create({ title: 'b' })).toThrow();
    retros.close(first.id);
    expect(retros.open()).toBeUndefined();
    expect(retros.create({ title: 'b' }).id).not.toBe(first.id);
  });

  it('moves the phase, which clears the timer, and sets the timer', () => {
    const { retros } = openStorage(':memory:');
    const { id } = retros.create({ title: 'a' });
    retros.setPhase(id, 'writing');
    retros.setTimer(id, 1_700_000_000_000);
    expect(retros.find(id)).toMatchObject({ phase: 'writing', timerEndsAt: 1_700_000_000_000 });
    retros.setPhase(id, 'reveal');
    expect(retros.find(id)).toMatchObject({ phase: 'reveal', timerEndsAt: null });
  });

  it('is read-only once it is closed', () => {
    const { retros } = openStorage(':memory:');
    const { id } = retros.create({ title: 'a' });
    retros.setPhase(id, 'closing');
    const closed = retros.close(id);
    expect(closed.closedAt).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(() => retros.setPhase(id, 'waiting')).toThrow(/closed/);
    expect(() => retros.update(id, { title: 'b' })).toThrow(/closed/);
    expect(() => retros.discard(id)).toThrow(/closed/);
    expect(retros.find(id)).toBeDefined();
    expect(() => retros.setTimer(id, 1)).toThrow(/closed/);
    expect(() => retros.close(id)).toThrow(/closed/);
    expect(retros.find(id)).toMatchObject({ phase: 'closing', closedAt: closed.closedAt });
  });
});

describe('the connection', () => {
  const pragma = (db: DatabaseSync, name: string) => Object.values(db.prepare(`PRAGMA ${name}`).get() as Record<string, unknown>)[0];

  it('uses the write-ahead log and syncs it when it is checkpointed, on a file', () => {
    const db = new DatabaseSync(join(tempFolder(), 'test.db'));
    configure(db, true);
    expect(pragma(db, 'journal_mode')).toBe('wal');
    // 1 is NORMAL, and 2 is FULL.
    expect(pragma(db, 'synchronous')).toBe(1);
    expect(pragma(db, 'foreign_keys')).toBe(1);
    db.close();
  });

  it('answers the hot reads of a retro from an index', () => {
    const db = new DatabaseSync(':memory:');
    configure(db, false);
    migrate(db);
    const plan = (sql: string) => (db.prepare(`EXPLAIN QUERY PLAN ${sql}`).all() as { detail: string }[]).map(({ detail }) => detail).join(' | ');
    expect(plan('SELECT * FROM note WHERE retro_id = ? ORDER BY created_at, rowid')).toMatch(/USING INDEX note_by_retro/);
    expect(plan('SELECT COUNT(*) FROM note WHERE retro_id = ? AND region = ?')).toMatch(/USING (COVERING )?INDEX note_by_retro/);
    expect(plan('SELECT * FROM vote WHERE retro_id = ? ORDER BY ended_at, rowid')).toMatch(/USING INDEX vote_by_retro/);
    expect(plan('SELECT * FROM note WHERE id = ?')).toMatch(/PRIMARY KEY|autoindex/);
    expect(plan('SELECT * FROM retro WHERE closed_at IS NULL')).toMatch(/INDEX one_open_retro/);
    db.close();
  });
});

describe('the data folder', () => {
  it('is DATA_DIR when it is set, and the data folder of the repository when it is not', () => {
    expect(dataDir({ DATA_DIR: '/srv/quack' })).toMatch(/quack$/);
    expect(dataDir({ DATA_DIR: '  ' }).replaceAll('\\', '/')).toMatch(/\/data$/);
    expect(dataDir({}).replaceAll('\\', '/')).toMatch(/retroquack\/data$/);
    expect(databasePath('/srv/quack').replaceAll('\\', '/')).toBe('/srv/quack/retroquack.db');
  });
});
