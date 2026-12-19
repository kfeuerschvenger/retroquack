import type { DatabaseSync } from 'node:sqlite';
import { imageHashes, type Region } from '@retroquack/shared';
import type { Json } from './Storage.ts';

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

export interface NoteStore {
  /** Keeps a note. It throws when the id is taken or the retro does not exist. */
  create(note: NewNote): NoteRecord;
  find(id: string): NoteRecord | undefined;
  /** The notes of a retro, the oldest first. */
  list(retroId: string): NoteRecord[];
  /** How many notes a retro has, in all its regions or in one. */
  count(retroId: string, region?: Region): number;
  setContent(id: string, content: Json): void;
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
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

const NOW = "strftime('%Y-%m-%dT%H:%M:%fZ', 'now')";

export class SqliteNoteStore implements NoteStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  create({ id, retroId, region, content, ownerKeyHash, x, y }: NewNote): NoteRecord {
    this.db.prepare('INSERT INTO note (id, retro_id, region, content, owner_key_hash, x, y) VALUES (?, ?, ?, ?, ?, ?, ?)').run(id, retroId, region, JSON.stringify(content), ownerKeyHash, x, y);
    return this.find(id)!;
  }

  find(id: string): NoteRecord | undefined {
    const row = this.db.prepare('SELECT * FROM note WHERE id = ?').get(id) as NoteRow | undefined;
    return row && toRecord(row);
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

  setContent(id: string, content: Json): void {
    this.requireOne(this.db.prepare(`UPDATE note SET content = ?, updated_at = ${NOW} WHERE id = ?`).run(JSON.stringify(content), id).changes, id);
  }

  imageHashes(): Set<string> {
    // Only the notes whose JSON mentions an image are read. A word in the text matches too, and is parsed for nothing, which costs little.
    const rows = this.db.prepare(`SELECT content FROM note WHERE content LIKE '%image%'`).all() as unknown as { content: string }[];
    return new Set(rows.flatMap((row) => imageHashes(JSON.parse(row.content))));
  }

  place(placements: readonly NotePlacement[]): void {
    const update = this.db.prepare(`UPDATE note SET x = ?, y = ?, stack_id = ?, updated_at = ${NOW} WHERE id = ?`);
    this.db.exec('BEGIN IMMEDIATE');
    try {
      for (const { id, x, y, stackId } of placements) this.requireOne(update.run(x, y, stackId, id).changes, id);
      this.db.exec('COMMIT');
    } catch (error) {
      this.db.exec('ROLLBACK');
      throw error;
    }
  }

  remove(id: string): void {
    this.requireOne(this.db.prepare('DELETE FROM note WHERE id = ?').run(id).changes, id);
  }

  private requireOne(changes: number | bigint, id: string): void {
    if (Number(changes) === 0) throw new Error(`The note ${id} does not exist`);
  }
}
