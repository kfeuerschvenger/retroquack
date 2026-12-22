import type { DatabaseSync } from 'node:sqlite';
import type { VoteMode } from '@retroquack/shared';

/** A vote that ended, as it is stored. It holds how many people chose each option and nothing about who did. */
export interface VoteRecord {
  id: string;
  retroId: string;
  question: string;
  mode: VoteMode;
  options: string[];
  noteIds: string[];
  /** How many people chose each option, in the order of the options, or null for an anonymous vote that too few people answered to show a split without revealing answers. */
  totals: number[] | null;
  /** How many people answered. */
  answered: number;
  /** How many people were in the office when the vote ended. */
  eligible: number;
  createdAt: string;
  endedAt: string;
}

export type NewVote = Omit<VoteRecord, 'endedAt'>;

export interface VoteStore {
  /** Keeps a vote that ended. It throws when the id is taken or the retro does not exist. */
  save(vote: NewVote): VoteRecord;
  /** The votes of a retro, the first one first. */
  list(retroId: string): VoteRecord[];
}

interface VoteRow {
  id: string;
  retro_id: string;
  question: string;
  mode: VoteMode;
  options: string;
  note_ids: string;
  totals: string | null;
  answered: number;
  eligible: number;
  created_at: string;
  ended_at: string;
}

function toRecord(row: VoteRow): VoteRecord {
  return {
    id: row.id,
    retroId: row.retro_id,
    question: row.question,
    mode: row.mode,
    options: JSON.parse(row.options) as string[],
    noteIds: JSON.parse(row.note_ids) as string[],
    totals: row.totals === null ? null : (JSON.parse(row.totals) as number[]),
    answered: row.answered,
    eligible: row.eligible,
    createdAt: row.created_at,
    endedAt: row.ended_at,
  };
}

export class SqliteVoteStore implements VoteStore {
  private readonly db: DatabaseSync;

  constructor(db: DatabaseSync) {
    this.db = db;
  }

  save({ id, retroId, question, mode, options, noteIds, totals, answered, eligible, createdAt }: NewVote): VoteRecord {
    // A vote belongs to a retro that is open: the archive never gains one afterwards.
    const { changes } = this.db
      .prepare('INSERT INTO vote (id, retro_id, question, mode, options, note_ids, totals, answered, eligible, created_at) SELECT ?, id, ?, ?, ?, ?, ?, ?, ?, ? FROM retro WHERE id = ? AND closed_at IS NULL')
      .run(id, question, mode, JSON.stringify(options), JSON.stringify(noteIds), totals === null ? null : JSON.stringify(totals), answered, eligible, createdAt, retroId);
    if (Number(changes) === 0) {throw new Error(`The retro ${retroId} is closed or does not exist`);}
    return toRecord(this.db.prepare('SELECT * FROM vote WHERE id = ?').get(id) as unknown as VoteRow);
  }

  list(retroId: string): VoteRecord[] {
    return (this.db.prepare('SELECT * FROM vote WHERE retro_id = ? ORDER BY ended_at, rowid').all(retroId) as unknown as VoteRow[]).map(toRecord);
  }
}
