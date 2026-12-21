import { randomUUID } from 'node:crypto';
import { mkdirSync } from 'node:fs';
import { dirname } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { PHASES } from '@retroquack/shared';
import { migrate } from './migrate.ts';
import { SqliteNoteStore, type NoteStore } from './NoteStore.ts';
import { SqliteVoteStore, type VoteStore } from './VoteStore.ts';

const FIRST_PHASE = PHASES[0];

/** Anything that JSON can hold, where a property left undefined is simply not written. Titles and notes are editor documents. */
export type Json = string | number | boolean | null | Json[] | { [key: string]: Json | undefined };

export interface RetroRecord {
  id: string;
  title: Json;
  subtitle: Json | null;
  /** The sprint that the retro is about, or null for a retro that was kept without one. */
  sprint: number | null;
  phase: string;
  /** When the timer of private writing ends, in milliseconds since the epoch, or null without a timer. */
  timerEndsAt: number | null;
  /** When the retro was closed, or null while it is open. */
  closedAt: string | null;
  createdAt: string;
}

export interface NewRetro {
  title: Json;
  subtitle?: Json | null;
  sprint?: number | null;
}

export interface RetroStore {
  /** Opens a retro in its first phase. It throws while another retro is open, because the database itself allows only one. */
  create(retro: NewRetro): RetroRecord;
  /** Replaces the title, the subtitle and the sprint of an open retro. It throws for a retro that is closed or missing. */
  update(id: string, retro: NewRetro): RetroRecord;
  find(id: string): RetroRecord | undefined;
  /** The retro that is not closed yet, if any. */
  open(): RetroRecord | undefined;
  /** Every retro, the newest first. */
  list(): RetroRecord[];
  /** The sprint that follows the most recent retro that has one, or 1 when there is none. */
  nextSprint(): number;
  /** Moves an open retro to a phase, and clears its timer. It throws for a retro that is closed or missing. */
  setPhase(id: string, phase: string): void;
  /** Sets or clears the end of the timer of an open retro. It throws for a retro that is closed or missing. */
  setTimer(id: string, endsAt: number | null): void;
  /** Deletes an open retro that has no notes, as if it had never been opened. It throws for a retro that is closed, missing or holding notes. */
  discard(id: string): void;
  /** Closes an open retro, which makes it read-only. It throws for a retro that is already closed or missing. */
  close(id: string): RetroRecord;
}

/** What the room depends on. Nothing outside this folder knows that the data lives in SQLite. */
export interface Storage {
  readonly retros: RetroStore;
  readonly notes: NoteStore;
  readonly votes: VoteStore;
  close(): void;
}

interface RetroRow {
  id: string;
  title: string;
  subtitle: string | null;
  sprint: number | null;
  phase: string;
  timer_ends_at: number | null;
  closed_at: string | null;
  created_at: string;
}

function toRecord(row: RetroRow): RetroRecord {
  return {
    id: row.id,
    title: JSON.parse(row.title) as Json,
    subtitle: row.subtitle === null ? null : (JSON.parse(row.subtitle) as Json),
    sprint: row.sprint,
    phase: row.phase,
    timerEndsAt: row.timer_ends_at,
    closedAt: row.closed_at,
    createdAt: row.created_at,
  };
}

class SqliteRetroStore implements RetroStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  create({ title, subtitle = null, sprint = null }: NewRetro): RetroRecord {
    const id = randomUUID();
    // The phase is written out because the default of the column is a phase that no longer exists.
    this.db.prepare('INSERT INTO retro (id, title, subtitle, sprint, phase) VALUES (?, ?, ?, ?, ?)').run(id, JSON.stringify(title), subtitle === null ? null : JSON.stringify(subtitle), sprint, FIRST_PHASE);
    return this.find(id)!;
  }

  update(id: string, { title, subtitle = null, sprint = null }: NewRetro): RetroRecord {
    this.requireOpen(
      this.db.prepare('UPDATE retro SET title = ?, subtitle = ?, sprint = ? WHERE id = ? AND closed_at IS NULL').run(JSON.stringify(title), subtitle === null ? null : JSON.stringify(subtitle), sprint, id).changes,
      id,
    );
    return this.find(id)!;
  }

  open(): RetroRecord | undefined {
    const row = this.db.prepare('SELECT * FROM retro WHERE closed_at IS NULL').get() as RetroRow | undefined;
    return row && toRecord(row);
  }

  nextSprint(): number {
    const row = this.db.prepare('SELECT sprint FROM retro WHERE sprint IS NOT NULL ORDER BY created_at DESC, rowid DESC LIMIT 1').get() as { sprint: number } | undefined;
    return (row?.sprint ?? 0) + 1;
  }

  setPhase(id: string, phase: string): void {
    this.requireOpen(this.db.prepare('UPDATE retro SET phase = ?, timer_ends_at = NULL WHERE id = ? AND closed_at IS NULL').run(phase, id).changes, id);
  }

  setTimer(id: string, endsAt: number | null): void {
    this.requireOpen(this.db.prepare('UPDATE retro SET timer_ends_at = ? WHERE id = ? AND closed_at IS NULL').run(endsAt, id).changes, id);
  }

  close(id: string): RetroRecord {
    this.requireOpen(this.db.prepare("UPDATE retro SET closed_at = strftime('%Y-%m-%dT%H:%M:%fZ', 'now'), timer_ends_at = NULL WHERE id = ? AND closed_at IS NULL").run(id).changes, id);
    return this.find(id)!;
  }

  discard(id: string): void {
    // The foreign key of a note refuses the delete, so a retro that holds notes stays. The votes of a retro without notes are questions that were asked in a phase that the retro then left, and they go with it.
    this.db.exec('BEGIN IMMEDIATE');
    try {
      this.db.prepare('DELETE FROM vote WHERE retro_id IN (SELECT id FROM retro WHERE id = ? AND closed_at IS NULL)').run(id);
      this.requireOpen(this.db.prepare('DELETE FROM retro WHERE id = ? AND closed_at IS NULL').run(id).changes, id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  private requireOpen(changes: number | bigint, id: string): void {
    if (Number(changes) === 0) throw new Error(`The retro ${id} is closed or does not exist`);
  }

  find(id: string): RetroRecord | undefined {
    const row = this.db.prepare('SELECT * FROM retro WHERE id = ?').get(id) as RetroRow | undefined;
    return row && toRecord(row);
  }

  list(): RetroRecord[] {
    return (this.db.prepare('SELECT * FROM retro ORDER BY created_at DESC, rowid DESC').all() as unknown as RetroRow[]).map(toRecord);
  }
}

/** The SQLite implementation of the storage. */
export class SqliteStorage implements Storage {
  readonly retros: RetroStore;
  readonly notes: NoteStore;
  readonly votes: VoteStore;
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
    this.retros = new SqliteRetroStore(db);
    this.notes = new SqliteNoteStore(db);
    this.votes = new SqliteVoteStore(db);
  }

  close(): void {
    this.db.close();
  }
}

/**
 * Opens the database at `path`, or in memory for ':memory:', and brings its schema up to date. A file keeps its folder created.
 */
export function openStorage(path: string): Storage {
  if (path !== ':memory:') mkdirSync(dirname(path), { recursive: true });
  const db = new DatabaseSync(path);
  try {
    // Write-ahead logging lets a copy of the volume be consistent with the file, and a crash never leaves half a write.
    if (path !== ':memory:') db.exec('PRAGMA journal_mode = WAL');
    db.exec('PRAGMA foreign_keys = ON');
    db.exec('PRAGMA busy_timeout = 5000');
    migrate(db);
  } catch (error) {
    db.close();
    throw error;
  }
  return new SqliteStorage(db);
}
