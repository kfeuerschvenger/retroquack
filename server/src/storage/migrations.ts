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
];
