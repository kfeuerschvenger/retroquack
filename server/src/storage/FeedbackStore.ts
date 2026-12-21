import type { DatabaseSync } from 'node:sqlite';

/** How many opinions the table holds. A full table refuses the next one, so that nobody can fill the disk of the Raspberry Pi through the box. */
export const FEEDBACK_ROWS_MAX = 5000;

/** An opinion as it is stored. The name is only what the person chose to type. */
export interface FeedbackRecord {
  id: number;
  /** The version of the app that the server was running when the opinion arrived. */
  version: string;
  text: string;
  name: string | null;
  createdAt: string;
}

export interface NewFeedback {
  text: string;
  name: string | null;
  version: string;
}

export interface FeedbackFilter {
  /** Only opinions created at or after this moment, as an ISO date or date and time. */
  since?: string;
  version?: string;
  /** Keeps the newest `limit` opinions. */
  limit?: number;
}

export interface FeedbackStore {
  /** Keeps an opinion and answers with it as stored, or answers null without keeping it when the table already holds the most it may. */
  add(opinion: NewFeedback): FeedbackRecord | null;
  /** The newest opinions that are older than the one with id `before` (all of them for null), at most `limit`, and whether there are still older ones. */
  page(before: number | null, limit: number): { opinions: FeedbackRecord[]; more: boolean };
}

interface FeedbackRow {
  id: number;
  version: string;
  text: string;
  name: string | null;
  created_at: string;
}

export class SqliteFeedbackStore implements FeedbackStore {
  private readonly db: DatabaseSync;
  private readonly max: number;

  constructor(db: DatabaseSync, max = FEEDBACK_ROWS_MAX) {
    this.db = db;
    this.max = max;
  }

  add({ text, name, version }: NewFeedback): FeedbackRecord | null {
    // The count and the insert are one statement, so that two opinions that arrive together cannot both take the last place.
    const row = this.db
      .prepare('INSERT INTO feedback (version, text, name) SELECT ?, ?, ? WHERE (SELECT COUNT(*) FROM feedback) < ? RETURNING id, version, text, name, created_at')
      .get(version, text, name, this.max) as FeedbackRow | undefined;
    return row ? toRecord(row) : null;
  }

  page(before: number | null, limit: number): { opinions: FeedbackRecord[]; more: boolean } {
    // One more than asked for says whether another page follows, without counting the table.
    const rows = this.db
      .prepare('SELECT id, version, text, name, created_at FROM feedback WHERE (?1 IS NULL OR id < ?1) ORDER BY id DESC LIMIT ?2')
      .all(before, limit + 1) as unknown as FeedbackRow[];
    return { opinions: rows.slice(0, limit).map(toRecord), more: rows.length > limit };
  }
}

function toRecord(row: FeedbackRow): FeedbackRecord {
  return { id: row.id, version: row.version, text: row.text, name: row.name, createdAt: row.created_at };
}

/** Whether the database has the table. A database that no server of this version has opened does not. */
export function hasFeedbackTable(db: DatabaseSync): boolean {
  return db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'feedback'").get() !== undefined;
}

/** One opinion by its number, or undefined. */
export function findFeedback(db: DatabaseSync, id: number): FeedbackRecord | undefined {
  const row = db.prepare('SELECT id, version, text, name, created_at FROM feedback WHERE id = ?').get(id) as FeedbackRow | undefined;
  return row && toRecord(row);
}

/** The opinions that match, the oldest first. */
export function readFeedback(db: DatabaseSync, { since, version, limit }: FeedbackFilter = {}): FeedbackRecord[] {
  const rows = db
    .prepare(
      `SELECT id, version, text, name, created_at FROM (
         SELECT id, version, text, name, created_at FROM feedback
         WHERE (?1 IS NULL OR created_at >= ?1) AND (?2 IS NULL OR version = ?2)
         ORDER BY id DESC LIMIT ?3
       ) ORDER BY id`,
    )
    .all(since ?? null, version ?? null, limit ?? -1) as unknown as FeedbackRow[];
  return rows.map(toRecord);
}
