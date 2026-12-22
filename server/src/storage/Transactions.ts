import type { DatabaseSync } from 'node:sqlite';

/**
 * One unit of work that can nest. The outermost call opens a transaction, and every call inside it opens a savepoint, so a change that writes to several stores is all or none, and a store method that is a unit by itself can still run inside a larger one. A failure undoes only the unit that it happened in, and travels up to whoever called it.
 */
export class Transactions {
  private readonly db: DatabaseSync;
  private depth = 0;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  /** Runs `change` as one step: when it throws, nothing that it wrote is kept. */
  run<T>(change: () => T): T {
    const outermost = this.depth === 0;
    const savepoint = `unit${this.depth}`;
    this.db.exec(outermost ? 'BEGIN IMMEDIATE' : `SAVEPOINT ${savepoint}`);
    this.depth += 1;
    try {
      const result = change();
      this.db.exec(outermost ? 'COMMIT' : `RELEASE ${savepoint}`);
      return result;
    } catch (error) {
      if (outermost) {this.db.exec('ROLLBACK');}
      else {this.db.exec(`ROLLBACK TO ${savepoint}; RELEASE ${savepoint}`);}
      throw error;
    } finally {
      this.depth -= 1;
    }
  }
}
