import type { DatabaseSync } from 'node:sqlite';
import { MIGRATIONS, type Migration } from './migrations.ts';

/** The version of the schema that a database is at. A database that has never been migrated is at 0. */
export function currentVersion(db: DatabaseSync): number {
  const table = db.prepare("SELECT 1 AS found FROM sqlite_master WHERE type = 'table' AND name = 'schema_version'").get();
  if (!table) {return 0;}
  const row = db.prepare('SELECT MAX(version) AS version FROM schema_version').get() as { version: number | null };
  return row.version ?? 0;
}

/**
 * Applies the steps that a database has not seen yet, in order, each one in its own transaction with its record, so that a failure leaves the database at the last step that worked. Returns the versions that it applied.
 */
export function migrate(db: DatabaseSync, migrations: readonly Migration[] = MIGRATIONS): number[] {
  for (const [index, { version }] of migrations.entries()) {
    if (version !== index + 1) {throw new Error(`Migrations must be numbered 1, 2, 3 without gaps, but found ${version} at position ${index + 1}`);}
  }
  db.exec('CREATE TABLE IF NOT EXISTS schema_version (version INTEGER PRIMARY KEY, name TEXT NOT NULL, applied_at TEXT NOT NULL) STRICT');
  const current = currentVersion(db);
  if (current > migrations.length) {throw new Error(`The database is at version ${current}, which is newer than this server knows (${migrations.length})`);}

  const applied: number[] = [];
  for (const migration of migrations.slice(current)) {
    db.exec('BEGIN IMMEDIATE');
    try {
      db.exec(migration.sql);
      db.prepare('INSERT INTO schema_version (version, name, applied_at) VALUES (?, ?, ?)').run(migration.version, migration.name, new Date().toISOString());
      db.exec('COMMIT');
    } catch (error) {
      db.exec('ROLLBACK');
      throw new Error(`Migration ${migration.version} (${migration.name}) failed`, { cause: error });
    }
    applied.push(migration.version);
  }
  return applied;
}
