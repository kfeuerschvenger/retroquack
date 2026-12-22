import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';
import { dataDir, databasePath } from './storage/dataDir.ts';
import { findFeedback, hasFeedbackTable, readFeedback, type FeedbackFilter, type FeedbackRecord } from './storage/FeedbackStore.ts';

/** What a run of the command gives back: the text for the standard output, the text for the standard error and the exit code. */
export interface Report {
  code: number;
  out: string;
  err: string;
}

export const USAGE = `Prints the opinions that people left in the suggestion box.

usage: npm run feedback --workspace server -- [options]

  --since <date>     only opinions from this moment on, as 2026-12-01 or 2026-12-01T09:30:00Z (UTC)
  --version <x.y.z>  only opinions written in this version of the app
  --limit <n>        only the newest n opinions
  --json             one JSON array, for other tools
  --prune-before <date>  deletes the opinions older than this moment, as --since is written. It only counts them, unless --yes comes too. No other option goes with it.
  --delete <id>      deletes one opinion, by the number that the list shows, for moderation. It only shows it, unless --yes comes too. No other option goes with it.
  --yes              confirms the deletion of --prune-before or --delete

The database is read from DATA_DIR, which is /app/data in the image and ./data in development. It is opened read-only, so the server can keep running, except to prune or delete.`;

const SINCE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}(:\d{2}(\.\d+)?)?Z)?$/;
const VERSION = /^\d+\.\d+\.\d+$/;

/** Drops every control character, the escape of a terminal and the C1 ones included, so that text that somebody typed cannot move the cursor, clear the screen or set the title of the window of whoever reads it. Line breaks stay when `lines` is true. */
function plain(text: string, lines: boolean): string {
  return text.replace(lines ? /(?!\n)\p{C}/gu : /\p{C}/gu, '');
}

/** The opinions as a person reads them in a terminal, the oldest first. Every line of the text is indented, so that none of them can pass for the header of another opinion. */
export function formatText(records: readonly FeedbackRecord[]): string {
  if (records.length === 0) {return 'No opinions match.';}
  const blocks = records.map(({ id, createdAt, version, name, text }) => {
    const header = `#${id}  ${createdAt.slice(0, 16).replace('T', ' ')} UTC  v${plain(version, false)}  ${name === null ? '(anonymous)' : plain(name, false)}`;
    return `${header}\n${plain(text, true).replace(/^/gm, '  ')}`;
  });
  return `${blocks.join('\n\n')}\n\n${records.length} ${records.length === 1 ? 'opinion' : 'opinions'}.`;
}

/** The opinions as JSON, the oldest first. */
export function formatJson(records: readonly FeedbackRecord[]): string {
  return JSON.stringify(records, null, 2);
}

/** Runs the command on its arguments and the environment, without touching the terminal, so that a test can read what it would print. */
export function runFeedbackReport(args: readonly string[], environment: NodeJS.ProcessEnv = process.env): Report {
  const parsed = parseOptions(args);
  if ('code' in parsed) {return parsed;}
  if (parsed.help) {return { code: 0, out: USAGE, err: '' };}

  const path = databasePath(dataDir(environment));
  if (parsed['prune-before'] !== undefined || parsed.delete !== undefined) {return runDestructive(path, parsed);}
  if (parsed.yes) {return fail('--yes only goes with --prune-before or --delete.');}

  const filter = buildFilter(parsed);
  if ('code' in filter) {return filter;}
  return list(path, filter, parsed.json === true);
}

/** The options that the command accepts, as `parseArgs` reads them. */
interface Options {
  since?: string;
  version?: string;
  limit?: string;
  json?: boolean;
  help?: boolean;
  'prune-before'?: string;
  delete?: string;
  yes?: boolean;
}

/** The options of the command line, or the failure that says what is wrong with it. */
function parseOptions(args: readonly string[]): Options | Report {
  try {
    return parseArgs({
      args: [...args],
      options: { since: { type: 'string' }, version: { type: 'string' }, limit: { type: 'string' }, json: { type: 'boolean' }, help: { type: 'boolean' }, 'prune-before': { type: 'string' }, delete: { type: 'string' }, yes: { type: 'boolean' } },
      allowPositionals: false,
    }).values;
  } catch (error) {
    return fail(`${(error as Error).message}\n\n${USAGE}`);
  }
}

/** Whether any option that only goes with the list was given. */
function hasListOption(options: Options): boolean {
  const { since, version, limit, json } = options;
  return since !== undefined || version !== undefined || limit !== undefined || Boolean(json);
}

/** The deletion that `--prune-before` or `--delete` asks for. Either of them goes alone, and neither goes with the options of the list. */
function runDestructive(path: string, options: Options): Report {
  const { 'prune-before': pruneBefore, delete: deleteId } = options;
  if (pruneBefore !== undefined && deleteId !== undefined) {return fail('--prune-before and --delete do not go together.');}
  const option = pruneBefore === undefined ? '--delete' : '--prune-before';
  if (hasListOption(options)) {return fail(`${option} does not go with --since, --version, --limit or --json.`);}
  const confirmed = options.yes === true;
  if (deleteId !== undefined) {return deleteOne(path, deleteId, confirmed);}
  if (pruneBefore === undefined) {return fail(USAGE);}
  return pruneOlder(path, pruneBefore, confirmed);
}

/** `--delete`: one opinion, by the number that the list shows. */
function deleteOne(path: string, deleteId: string, confirmed: boolean): Report {
  if (!/^[1-9]\d*$/.test(deleteId)) {return fail('--delete needs the number of an opinion, such as 12.');}
  return remove(path, Number(deleteId), confirmed);
}

/** `--prune-before`: the opinions older than a moment. */
function pruneOlder(path: string, pruneBefore: string, confirmed: boolean): Report {
  const before = moment(pruneBefore, '--prune-before');
  if (typeof before !== 'string') {return before;}
  return prune(path, before, confirmed);
}

/** The filter that `--since`, `--version` and `--limit` ask for, or the first of them that is badly written. */
function buildFilter(options: Options): FeedbackFilter | Report {
  const filter: FeedbackFilter = {};
  return sinceInto(options, filter) ?? versionInto(options, filter) ?? limitInto(options, filter) ?? filter;
}

function sinceInto({ since: raw }: Options, filter: FeedbackFilter): Report | undefined {
  if (raw === undefined) {return undefined;}
  const since = moment(raw, '--since');
  if (typeof since !== 'string') {return since;}
  filter.since = since;
  return undefined;
}

function versionInto({ version }: Options, filter: FeedbackFilter): Report | undefined {
  if (version === undefined) {return undefined;}
  if (!VERSION.test(version)) {return fail('--version needs three numbers separated by dots, such as 0.13.0.');}
  filter.version = version;
  return undefined;
}

function limitInto({ limit: raw }: Options, filter: FeedbackFilter): Report | undefined {
  if (raw === undefined) {return undefined;}
  const limit = Number(raw);
  if (!Number.isInteger(limit) || limit < 1) {return fail('--limit needs a whole number of 1 or more.');}
  filter.limit = limit;
  return undefined;
}

/** Prints the opinions that match, from a database that is opened read-only. */
function list(path: string, filter: FeedbackFilter, asJson: boolean): Report {
  if (!existsSync(path)) {return fail(missing(path));}
  const db = new DatabaseSync(path, { readOnly: true });
  try {
    // A database that this version of the server has not opened yet has no table, which is the same as no opinions.
    const records = hasFeedbackTable(db) ? readFeedback(db, filter) : [];
    return { code: 0, out: asJson ? formatJson(records) : formatText(records), err: '' };
  } finally {
    db.close();
  }
}

const missing = (path: string) => `There is no database at ${path}. Set DATA_DIR to the folder that holds it.`;

/** A date or a date and time in UTC as the ISO moment that the database compares against, or the failure that says how to write it. */
function moment(text: string, option: string): string | Report {
  const date = new Date(text);
  if (!SINCE.test(text) || Number.isNaN(date.getTime())) {return fail(`${option} needs a date such as 2026-12-01, or a date and time in UTC such as 2026-12-01T09:30:00Z.`);}
  return date.toISOString();
}

/** Deletes the opinions older than a moment. The database opens for writing only here, and without `confirmed` nothing is deleted: it says how many would be. */
function prune(path: string, before: string, confirmed: boolean): Report {
  if (!existsSync(path)) {return fail(missing(path));}
  const db = new DatabaseSync(path, { readOnly: !confirmed });
  try {
    if (!hasFeedbackTable(db)) {return { code: 0, out: 'There are no opinions to delete.', err: '' };}
    const { total } = db.prepare('SELECT COUNT(*) AS total FROM feedback WHERE created_at < ?').get(before) as { total: number };
    const noun = total === 1 ? 'opinion' : 'opinions';
    if (!confirmed) {return { code: 0, out: `${total} ${noun} older than ${before} would be deleted. Run again with --yes to delete ${total === 1 ? 'it' : 'them'}.`, err: '' };}
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('DELETE FROM feedback WHERE created_at < ?').run(before);
    return { code: 0, out: `Deleted ${total} ${noun} older than ${before}.`, err: '' };
  } finally {
    db.close();
  }
}

/** Deletes one opinion, for moderation. Without `confirmed` the database stays read-only and the opinion is shown instead. */
function remove(path: string, id: number, confirmed: boolean): Report {
  if (!existsSync(path)) {return fail(missing(path));}
  const db = new DatabaseSync(path, { readOnly: !confirmed });
  try {
    const found = hasFeedbackTable(db) ? findFeedback(db, id) : undefined;
    if (!found) {return fail(`There is no opinion #${id}.`);}
    if (!confirmed) {return { code: 0, out: `${formatText([found])}\n\nRun again with --yes to delete it.`, err: '' };}
    db.exec('PRAGMA busy_timeout = 5000');
    db.prepare('DELETE FROM feedback WHERE id = ?').run(id);
    return { code: 0, out: `Deleted opinion #${id}.`, err: '' };
  } finally {
    db.close();
  }
}

function fail(message: string): Report {
  return { code: 1, out: '', err: message };
}
