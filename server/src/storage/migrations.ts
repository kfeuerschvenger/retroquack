/** One step of the schema. Steps are numbered from 1 without gaps, and a step that has been released is never edited: a new step changes it instead. */
export interface Migration {
  version: number;
  name: string;
  sql: string;
}

export const MIGRATIONS: readonly Migration[] = [
  {
    version: 1,
    name: 'create retro',
    sql: `
      CREATE TABLE retro (
        id TEXT PRIMARY KEY,
        title TEXT NOT NULL CHECK (json_valid(title)),
        subtitle TEXT CHECK (subtitle IS NULL OR json_valid(subtitle)),
        phase TEXT NOT NULL DEFAULT 'preparation',
        closed_at TEXT,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;
    `,
  },
  {
    version: 2,
    name: 'retro sprint, timer and a single open retro',
    sql: `
      ALTER TABLE retro ADD COLUMN sprint INTEGER CHECK (sprint IS NULL OR sprint > 0);
      ALTER TABLE retro ADD COLUMN timer_ends_at INTEGER;
      CREATE UNIQUE INDEX one_open_retro ON retro ((1)) WHERE closed_at IS NULL;
    `,
  },
  {
    version: 3,
    name: 'create note',
    // The note holds no author: only the hash of a key that its author keeps in their browser. The last three columns wait for the actions of the closing review.
    sql: `
      CREATE TABLE note (
        id TEXT PRIMARY KEY,
        retro_id TEXT NOT NULL REFERENCES retro(id),
        region TEXT NOT NULL CHECK (region IN ('well', 'badly', 'ideas', 'actions')),
        content TEXT NOT NULL CHECK (json_valid(content)),
        owner_key_hash TEXT NOT NULL,
        stack_id TEXT,
        x INTEGER NOT NULL,
        y INTEGER NOT NULL,
        responsible TEXT,
        review_status TEXT,
        times_carried INTEGER NOT NULL DEFAULT 0,
        created_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now')),
        updated_at TEXT NOT NULL DEFAULT (strftime('%Y-%m-%dT%H:%M:%fZ', 'now'))
      ) STRICT;
      CREATE INDEX note_by_retro ON note (retro_id, region);
    `,
  },
  {
    version: 4,
    name: 'retro waiting phase',
    // The preparation and the arrival became one phase. The default of the column stays as it was created, because SQLite cannot change it without rebuilding the table that the notes point at, so a new retro names its phase.
    sql: `
      UPDATE retro SET phase = 'waiting' WHERE phase IN ('preparation', 'arrival');
    `,
  },
];
