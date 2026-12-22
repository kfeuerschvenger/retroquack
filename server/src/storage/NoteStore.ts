import { randomBytes } from 'node:crypto';
import type { DatabaseSync } from 'node:sqlite';
import { imageHashes, tidyCell, type Region, type ReviewStatus } from '@retroquack/shared';
import type { Json } from './Storage.ts';
import type { Transactions } from './Transactions.ts';

/** The hash of a note that nobody holds the key of: no key has this hash, so nobody proves that they wrote it. */
export const NO_OWNER_KEY_HASH = '';

/** A note as it is stored. It holds the hash of its ownership key and nothing that names a person or a connection. */
export interface NoteRecord {
  id: string;
  retroId: string;
  region: Region;
  content: Json;
  ownerKeyHash: string;
  stackId: string | null;
  x: number;
  y: number;
  /** Who is responsible for an action, as free text. */
  responsible: string | null;
  /** What the closing review decided about an action. */
  reviewStatus: ReviewStatus | null;
  /** How many retros an action has been carried through. A note written in its retro has 0. */
  timesCarried: number;
  createdAt: string;
  updatedAt: string;
}

export interface NewNote {
  id: string;
  retroId: string;
  region: Region;
  content: Json;
  ownerKeyHash: string;
  x: number;
  y: number;
}

/** Where a note is, and the stack that it belongs to. */
export interface NotePlacement {
  id: string;
  x: number;
  y: number;
  stackId: string | null;
}

/**
 * Every change to a note is refused when its retro is closed: a closed board is read-only here, in the storage, and not only in the code that decides who may ask. A refused change throws.
 */
export interface NoteStore {
  /** Keeps a note. It throws when the id is taken, or the retro does not exist or is closed. */
  create(note: NewNote): NoteRecord;
  find(id: string): NoteRecord | undefined;
  /** Whether a note with this id exists, in any retro. */
  has(id: string): boolean;
  /** The notes of a retro, the oldest first. */
  list(retroId: string): NoteRecord[];
  /** How many notes a retro has, in all its regions or in one. */
  count(retroId: string, region?: Region): number;
  /** How many notes of a retro were written in it, which leaves out the actions that it received from an earlier retro. */
  countWritten(retroId: string): number;
  setContent(id: string, content: Json): void;
  /** Names who is responsible for an action, or takes the name away with `null`. */
  setResponsible(id: string, responsible: string | null): void;
  /** Marks an action as kept or dropped, or takes the mark back with `null`. */
  setReview(id: string, status: ReviewStatus | null): void;
  /** How many actions of a retro the review has not decided about. */
  countUnreviewed(retroId: string): number;
  /**
   * Copies the actions that the last closed retro kept into an open retro, one more retro carried and with the same owner. The copies have no author key and no stack, and they are set out in a grid. It answers how many it copied, and copies nothing into a retro that already holds a note, so that asking twice never duplicates them.
   */
  carryActions(retroId: string): number;
  /** The hash of every image that a note of any retro shows. */
  imageHashes(): Set<string>;
  /** Moves notes and sets their stacks, all or none. */
  place(placements: readonly NotePlacement[]): void;
  remove(id: string): void;
}

interface NoteRow {
  id: string;
  retro_id: string;
  region: Region;
  content: string;
  owner_key_hash: string;
  stack_id: string | null;
  x: number;
  y: number;
  responsible: string | null;
  review_status: ReviewStatus | null;
  times_carried: number;
  created_at: string;
  updated_at: string;
}

function toRecord(row: NoteRow): NoteRecord {
  return {
    id: row.id,
    retroId: row.retro_id,
    region: row.region,
    content: JSON.parse(row.content) as Json,
    ownerKeyHash: row.owner_key_hash,
    stackId: row.stack_id,
    x: row.x,
    y: row.y,
    responsible: row.responsible,
    reviewStatus: row.review_status,
    timesCarried: row.times_carried,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/** The random bytes of the id of a note that is carried into the next retro. */
const NOTE_ID_BYTES = 12;
const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";
/** Restricts a statement to the notes of a retro that is still open. */
const IN_OPEN_RETRO = 'retro_id IN (SELECT id FROM retro WHERE closed_at IS NULL)';

export class SqliteNoteStore implements NoteStore {
  private readonly db: DatabaseSync;
  private readonly transactions: Transactions;

  constructor(db: DatabaseSync, transactions: Transactions) {
    this.db = db;
    this.transactions = transactions;
  }

  create({ id, retroId, region, content, ownerKeyHash, x, y }: NewNote): NoteRecord {
    const { changes } = this.db
      .prepare('INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y) SELECT ?, id, ?, ?, ?, ?, ? FROM retro WHERE id = ? AND closed_at IS NULL')
      .run(id, region, JSON.stringify(content), ownerKeyHash, x, y, retroId);
    if (Number(changes) === 0) {throw new Error(`The retro ${retroId} is closed or does not exist`);}
    return this.mustFind(id);
  }

  find(id: string): NoteRecord | undefined {
    const row = this.db.prepare('SELECT * FROM note WHERE id = ?').get(id) as NoteRow | undefined;
    return row && toRecord(row);
  }

  has(id: string): boolean {
    return this.db.prepare('SELECT 1 FROM note WHERE id = ?').get(id) !== undefined;
  }

  /** A note that is known to exist, because this code has just written it. */
  private mustFind(id: string): NoteRecord {
    const note = this.find(id);
    if (!note) {throw new Error(`The note ${id} is not in the database`);}
    return note;
  }

  list(retroId: string): NoteRecord[] {
    return (this.db.prepare('SELECT * FROM note WHERE retro_id = ? ORDER BY created_at, rowid').all(retroId) as unknown as NoteRow[]).map(toRecord);
  }

  count(retroId: string, region?: Region): number {
    const row = (region === undefined
      ? this.db.prepare('SELECT COUNT(*) AS total FROM note WHERE retro_id = ?').get(retroId)
      : this.db.prepare('SELECT COUNT(*) AS total FROM note WHERE retro_id = ? AND region = ?').get(retroId, region)) as { total: number };
    return row.total;
  }

  countWritten(retroId: string): number {
    return (this.db.prepare('SELECT COUNT(*) AS total FROM note WHERE retro_id = ? AND times_carried = 0').get(retroId) as { total: number }).total;
  }

  setContent(id: string, content: Json): void {
    this.requireOne(this.db.prepare(`UPDATE note SET content = ?, updated_at = ${NOW} WHERE id = ? AND ${IN_OPEN_RETRO}`).run(JSON.stringify(content), id).changes, id);
  }

  setResponsible(id: string, responsible: string | null): void {
    this.requireOne(this.db.prepare(`UPDATE note SET responsible = ?, updated_at = ${NOW} WHERE id = ? AND region = 'actions' AND ${IN_OPEN_RETRO}`).run(responsible, id).changes, id);
  }

  setReview(id: string, status: ReviewStatus | null): void {
    this.requireOne(this.db.prepare(`UPDATE note SET review_status = ?, updated_at = ${NOW} WHERE id = ? AND region = 'actions' AND ${IN_OPEN_RETRO}`).run(status, id).changes, id);
  }

  countUnreviewed(retroId: string): number {
    return (this.db.prepare("SELECT COUNT(*) AS total FROM note WHERE retro_id = ? AND region = 'actions' AND review_status IS NULL").get(retroId) as { total: number }).total;
  }

  carryActions(retroId: string): number {
    // One step both on its own and inside the transaction that opens the retro.
    return this.transactions.run(() => {
      const target = this.db.prepare('SELECT COUNT(*) AS total FROM note WHERE retro_id = ?').get(retroId) as { total: number };
      // The most recent retro that was closed, which is the one whose review the next retro follows. A retro that was discarded left nothing behind, so it is never the source.
      const source = this.db.prepare('SELECT id FROM retro WHERE closed_at IS NOT NULL ORDER BY closed_at DESC, rowid DESC LIMIT 1').get() as { id: string } | undefined;
      if (target.total > 0 || !source) {return 0;}
      const kept = this.db
        .prepare("SELECT * FROM note WHERE retro_id = ? AND region = 'actions' AND review_status = 'keep' ORDER BY y, x, created_at, rowid")
        .all(source.id) as unknown as NoteRow[];
      const insert = this.db.prepare(
        `INSERT INTO note (id, retro_id, region, content, owner_key_hash, stack_id, x, y, responsible, review_status, times_carried)
         SELECT ?, id, 'actions', ?, ?, NULL, ?, ?, ?, NULL, ? FROM retro WHERE id = ? AND closed_at IS NULL`,
      );
      for (const [index, note] of kept.entries()) {
        const at = tidyCell(index);
        insert.run(randomBytes(NOTE_ID_BYTES).toString('hex'), note.content, NO_OWNER_KEY_HASH, at.x, at.y, note.responsible, note.times_carried + 1, retroId);
      }
      return kept.length;
    });
  }

  imageHashes(): Set<string> {
    // Only the notes whose JSON mentions an image are read. A word in the text matches too, and is parsed for nothing, which costs little.
    const rows = this.db.prepare(`SELECT content FROM note WHERE content LIKE '%image%'`).all() as unknown as { content: string }[];
    return new Set(rows.flatMap((row) => imageHashes(JSON.parse(row.content))));
  }

  place(placements: readonly NotePlacement[]): void {
    const update = this.db.prepare(`UPDATE note SET x = ?, y = ?, stack_id = ?, updated_at = ${NOW} WHERE id = ? AND ${IN_OPEN_RETRO}`);
    this.transactions.run(() => {
      for (const { id, x, y, stackId } of placements) {this.requireOne(update.run(x, y, stackId, id).changes, id);}
    });
  }

  remove(id: string): void {
    this.requireOne(this.db.prepare(`DELETE FROM note WHERE id = ? AND ${IN_OPEN_RETRO}`).run(id).changes, id);
  }

  private requireOne(changes: number | bigint, id: string): void {
    if (Number(changes) === 0) {throw new Error(`The note ${id} does not exist`);}
  }
}
