import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { FeedbackLimiter } from './FeedbackLimiter.ts';
import { formatText, runFeedbackReport } from './feedbackReport.ts';
import { FEEDBACK_ROWS_MAX, readFeedback, SqliteFeedbackStore } from './storage/FeedbackStore.ts';
import { databasePath } from './storage/dataDir.ts';
import { openStorage } from './storage/Storage.ts';

let folder: string;
beforeEach(() => {
  folder = mkdtempSync(join(tmpdir(), 'retroquack-feedback-'));
});
afterEach(() => rmSync(folder, { recursive: true, force: true }));

/** A database in a folder, the way that the server leaves it, with the opinions that the test gives it at the dates that it gives them. */
function seed(opinions: { text: string; name: string | null; version: string; at: string }[]): void {
  const storage = openStorage(databasePath(folder));
  for (const { text, name, version } of opinions) {storage.feedback.add({ text, name, version });}
  storage.close();
  const db = new DatabaseSync(databasePath(folder));
  opinions.forEach(({ at }, index) => db.prepare('UPDATE feedback SET created_at = ? WHERE id = ?').run(at, index + 1));
  db.close();
}

const OPINIONS = [
  { text: 'Muy lindo el pato.', name: 'Ana', version: '0.13.0', at: '2026-12-21T10:30:00.000Z' },
  { text: 'El tablero va lento.\nA veces se traba.', name: null, version: '0.13.0', at: '2026-12-22T08:00:00.000Z' },
  { text: 'Falta un modo oscuro.', name: 'Luis', version: '0.14.0', at: '2027-01-05T16:45:00.000Z' },
];

describe('the feedback store', () => {
  it('keeps the version, the text and the name, and nothing that says who sent it', () => {
    const storage = openStorage(':memory:');
    expect(storage.feedback.add({ text: 'Hola', name: null, version: '0.13.0' })).toMatchObject({ id: 1, text: 'Hola', name: null, version: '0.13.0' });
    storage.close();

    seed([{ text: 'Hola', name: 'Ana', version: '0.13.0', at: '2026-12-21T10:30:00.000Z' }]);
    const db = new DatabaseSync(databasePath(folder), { readOnly: true });
    const columns = (db.prepare('PRAGMA table_info(feedback)').all() as { name: string }[]).map((column) => column.name);
    const [row] = db.prepare('SELECT * FROM feedback').all() as Record<string, unknown>[];
    db.close();
    // The table has room for exactly these facts, so there is nowhere to put a session, an address or a character.
    expect(columns).toEqual(['id', 'version', 'text', 'name', 'created_at']);
    expect(row).toEqual({ id: 1, version: '0.13.0', text: 'Hola', name: 'Ana', created_at: '2026-12-21T10:30:00.000Z' });
  });

  it('refuses an opinion once the table is full, and keeps the ones it has', () => {
    const db = new DatabaseSync(':memory:');
    db.exec('CREATE TABLE feedback (id INTEGER PRIMARY KEY, version TEXT NOT NULL, text TEXT NOT NULL, name TEXT, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP) STRICT');
    const store = new SqliteFeedbackStore(db, 2);
    const opinion = { text: 'Hola', name: null, version: '0.13.0' };
    expect([store.add(opinion) !== null, store.add(opinion) !== null, store.add(opinion)]).toEqual([true, true, null]);
    expect(readFeedback(db)).toHaveLength(2);
    expect(FEEDBACK_ROWS_MAX).toBe(5000);
  });

  it('never gives the number of a deleted opinion to a new one, not even the newest', () => {
    seed(OPINIONS);
    expect(runFeedbackReport(['--delete', '3', '--yes'], { DATA_DIR: folder }).code).toBe(0);
    const storage = openStorage(databasePath(folder));
    expect(storage.feedback.add({ text: 'Nueva', name: null, version: '0.13.0' })?.id).toBe(4);
    storage.close();
  });

  it('pages from the newest to the oldest, with a cursor, and says whether more follow', () => {
    const storage = openStorage(':memory:');
    for (let n = 1; n <= 7; n += 1) {storage.feedback.add({ text: `Opinión ${n}`, name: null, version: '0.13.0' });}
    const first = storage.feedback.page(null, 3);
    expect(first.opinions.map((opinion) => opinion.id)).toEqual([7, 6, 5]);
    expect(first.more).toBe(true);
    const second = storage.feedback.page(5, 3);
    expect(second.opinions.map((opinion) => opinion.id)).toEqual([4, 3, 2]);
    expect(second.more).toBe(true);
    const last = storage.feedback.page(2, 3);
    expect(last.opinions.map((opinion) => opinion.id)).toEqual([1]);
    expect(last.more).toBe(false);
    expect(storage.feedback.page(null, 7).more).toBe(false);
    storage.close();
  });
});

describe('the feedback limiter', () => {
  it('can be asked without spending anything', () => {
    const limiter = new FeedbackLimiter(1);
    expect([limiter.allows('a'), limiter.allows('a')]).toEqual([true, true]);
    limiter.take('a');
    expect([limiter.allows('a'), limiter.allows('b')]).toEqual([false, true]);
  });

  it('lets an address send its share in a day, and the next day again', () => {
    let now = 0;
    const limiter = new FeedbackLimiter(2, () => now);
    expect([limiter.take('a'), limiter.take('a'), limiter.take('a'), limiter.take('b')]).toEqual([true, true, false, true]);
    now = 24 * 60 * 60_000 - 1;
    expect(limiter.take('a')).toBe(false);
    now += 1;
    expect(limiter.take('a')).toBe(true);
  });
});

describe('the deploy guide', () => {
  const guide = readFileSync(new URL('../../docs/DEPLOY.md', import.meta.url), 'utf8');
  const scripts = (JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8')) as { scripts: Record<string, string> }).scripts;

  it('documents the plain form, which npm decorates with a banner, and the form for pipes, which it does not', () => {
    expect(scripts.feedback).toBe('node src/feedbackCommand.ts');
    expect(guide).toContain('docker compose exec retroquack npm run feedback --workspace server');
    expect(guide).toContain('docker compose exec -T retroquack node server/src/feedbackCommand.ts --json | jq');
    expect(guide).toContain('--prune-before');
    expect(guide).toContain('feedback.sh --delete 12 --yes');
    expect(guide).not.toMatch(/only the developer|solo la lee/);
    expect(guide).toContain('CLIENT_IP_HEADER');
  });
});

describe('the feedback command', () => {
  const run = (...args: string[]) => runFeedbackReport(args, { DATA_DIR: folder });

  it('prints every opinion with its version, date and name, the oldest first', () => {
    seed(OPINIONS);
    const { code, out } = run();
    expect(code).toBe(0);
    expect(out).toBe(
      [
        '#1  2026-12-21 10:30 UTC  v0.13.0  Ana\n  Muy lindo el pato.',
        '#2  2026-12-22 08:00 UTC  v0.13.0  (anonymous)\n  El tablero va lento.\n  A veces se traba.',
        '#3  2027-01-05 16:45 UTC  v0.14.0  Luis\n  Falta un modo oscuro.',
        '3 opinions.',
      ].join('\n\n'),
    );
  });

  it('filters by date and by version, and keeps the newest when it is limited', () => {
    seed(OPINIONS);
    expect(JSON.parse(run('--json', '--since', '2026-12-22').out).map((row: { id: number }) => row.id)).toEqual([2, 3]);
    expect(JSON.parse(run('--json', '--since', '2026-12-22T08:00:01Z').out).map((row: { id: number }) => row.id)).toEqual([3]);
    expect(JSON.parse(run('--json', '--version', '0.13.0').out).map((row: { id: number }) => row.id)).toEqual([1, 2]);
    expect(JSON.parse(run('--json', '--limit', '2').out).map((row: { id: number }) => row.id)).toEqual([2, 3]);
    expect(JSON.parse(run('--json', '--version', '0.13.0', '--since', '2026-12-22').out).map((row: { id: number }) => row.id)).toEqual([2]);
  });

  it('prints the records as JSON with their camel case fields', () => {
    seed(OPINIONS);
    expect(JSON.parse(run('--json', '--limit', '1').out)).toEqual([{ id: 3, version: '0.14.0', text: 'Falta un modo oscuro.', name: 'Luis', createdAt: '2027-01-05T16:45:00.000Z' }]);
  });

  it('says so when nothing matches', () => {
    seed(OPINIONS);
    expect(run('--version', '9.9.9').out).toBe('No opinions match.');
  });

  it('reads a database that an older server created, which has no feedback table', () => {
    const old = mkdtempSync(join(tmpdir(), 'retroquack-old-'));
    try {
      const db = new DatabaseSync(databasePath(old));
      db.exec('CREATE TABLE retro (id TEXT)');
      db.close();
      expect(runFeedbackReport([], { DATA_DIR: old })).toEqual({ code: 0, out: 'No opinions match.', err: '' });
    } finally {
      rmSync(old, { recursive: true, force: true });
    }
  });

  it('refuses what it does not understand, and a folder without a database', () => {
    expect(run('--since', 'yesterday').code).toBe(1);
    expect(run('--version', '1.0').code).toBe(1);
    expect(run('--limit', '0').code).toBe(1);
    expect(run('--nope').code).toBe(1);
    expect(run().err).toContain('There is no database');
    expect(run('--help').out).toContain('usage:');
  });

  it('strips the control characters of a terminal from text and name, in a row that was put in by hand', () => {
    seed([{ text: 'ok', name: null, version: '0.13.0', at: '2026-12-21T10:30:00.000Z' }]);
    const db = new DatabaseSync(databasePath(folder));
    db.prepare('UPDATE feedback SET text = ?, name = ?').run('Hola\x1b[2J\x1b]0;titulo\x07\x9b31mrojo\u0085\r\nfin', 'An\x1b[1ma\x9b');
    db.close();
    const { out } = run();
    // eslint-disable-next-line no-control-regex
    expect(out).not.toMatch(/[\x00-\x09\x0b-\x1f\x7f-\x9f]/);
    expect(out).toBe('#1  2026-12-21 10:30 UTC  v0.13.0  An[1ma\n  Hola[2J]0;titulo31mrojo\n  fin\n\n1 opinion.');
    // The JSON keeps what is stored: it is for programs, which do not draw it on a terminal.
    expect(JSON.parse(run('--json').out)[0].text).toContain('\x1b[2J');
  });

  it('indents every line of the text, so that none can pass for the header of an opinion', () => {
    seed([{ text: '#9  2026-01-01 00:00 UTC  v0.1.0  Falso\nsigue\n\n#10  otra', name: null, version: '0.13.0', at: '2026-12-21T10:30:00.000Z' }]);
    const lines = run().out.split('\n');
    expect(lines.filter((line) => line.startsWith('#'))).toEqual(['#1  2026-12-21 10:30 UTC  v0.13.0  (anonymous)']);
    expect(lines.slice(1, 5)).toEqual(['  #9  2026-01-01 00:00 UTC  v0.1.0  Falso', '  sigue', '  ', '  #10  otra']);
  });

  it('only counts the old opinions to prune until it is told with --yes', () => {
    seed(OPINIONS);
    expect(run('--prune-before', '2026-12-22')).toEqual({ code: 0, out: '1 opinion older than 2026-12-22T00:00:00.000Z would be deleted. Run again with --yes to delete it.', err: '' });
    expect(JSON.parse(run('--json').out)).toHaveLength(3);
  });

  it('deletes the opinions older than the date with --yes, and keeps the rest', () => {
    seed(OPINIONS);
    expect(run('--prune-before', '2027-01-01', '--yes').out).toBe('Deleted 2 opinions older than 2027-01-01T00:00:00.000Z.');
    expect(JSON.parse(run('--json').out).map((row: { id: number }) => row.id)).toEqual([3]);
    expect(run('--prune-before', '2027-01-01', '--yes').out).toBe('Deleted 0 opinions older than 2027-01-01T00:00:00.000Z.');
  });

  it('shows an opinion to delete until it is told with --yes, and then deletes that one only', () => {
    seed(OPINIONS);
    const shown = run('--delete', '2');
    expect(shown.code).toBe(0);
    expect(shown.out).toBe('#2  2026-12-22 08:00 UTC  v0.13.0  (anonymous)\n  El tablero va lento.\n  A veces se traba.\n\n1 opinion.\n\nRun again with --yes to delete it.');
    expect(JSON.parse(run('--json').out)).toHaveLength(3);
    expect(run('--delete', '2', '--yes')).toEqual({ code: 0, out: 'Deleted opinion #2.', err: '' });
    expect(JSON.parse(run('--json').out).map((row: { id: number }) => row.id)).toEqual([1, 3]);
  });

  it('refuses to delete what is not there, a number that is not one, or with anything else', () => {
    seed(OPINIONS);
    expect(run('--delete', '9', '--yes').err).toBe('There is no opinion #9.');
    expect(run('--delete', 'all', '--yes').code).toBe(1);
    expect(run('--delete', '0', '--yes').code).toBe(1);
    expect(run('--delete', '1', '--json').code).toBe(1);
    expect(run('--delete', '1', '--prune-before', '2027-01-01').code).toBe(1);
    expect(JSON.parse(run('--json').out)).toHaveLength(3);
    expect(runFeedbackReport(['--delete', '1', '--yes'], { DATA_DIR: join(folder, 'nowhere') }).err).toContain('There is no database');
  });

  it('refuses to prune with other filters, a bad date, a missing database, and --yes alone', () => {
    seed(OPINIONS);
    expect(run('--prune-before', '2027-01-01', '--since', '2026-12-01').code).toBe(1);
    expect(run('--prune-before', '2027-01-01', '--json').code).toBe(1);
    expect(run('--prune-before', 'soon', '--yes').code).toBe(1);
    expect(run('--yes').code).toBe(1);
    expect(JSON.parse(run('--json').out)).toHaveLength(3);
    expect(runFeedbackReport(['--prune-before', '2027-01-01', '--yes'], { DATA_DIR: join(folder, 'nowhere') }).err).toContain('There is no database');
  });

  it('writes a single opinion in the singular', () => {
    expect(formatText([{ id: 1, version: '0.13.0', text: 'Hola', name: null, createdAt: '2026-12-21T10:30:00.000Z' }])).toContain('\n\n1 opinion.');
  });
});
