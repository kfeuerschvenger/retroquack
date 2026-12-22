import { z } from 'zod';
import { NOTE_SIZE, type ReviewStatus } from './notes.ts';
import type { Region } from './retro.ts';
import type { RichDocument } from './richText.ts';
import type { VoteMode } from './vote.ts';

/** How many retros the filing cabinet lists. Older ones stay stored and are not offered. */
export const ARCHIVE_LIST_MAX = 100;

/** Messages about the archive, from a client in the office to the room. They are answered only to the person who asked. */
export const archiveMessages = {
  /** Asks for the list of closed retros, the most recent first. */
  requestArchive: z.strictObject({}),
  /** Asks for the whole board of one closed retro. */
  requestArchivedBoard: z.strictObject({ id: z.uuid() }),
};

/** One closed retro in the list that makes the tabs of the folder. */
export interface ArchiveEntry {
  id: string;
  sprint: number | null;
  /** The plain text of the title, for the tab and for a screen reader. */
  title: string;
  closedAt: string;
}

export interface ArchiveList {
  retros: ArchiveEntry[];
  /** How many closed retros there are, which is more than `retros` holds when the list is cut at `ARCHIVE_LIST_MAX`. */
  total: number;
}

/** A note of a closed board. It carries what the people in the room saw when the retro closed, and nothing about who wrote it: not its key, not its hash. */
export interface ArchivedNote {
  id: string;
  region: Region;
  x: number;
  y: number;
  stackId: string | null;
  content: RichDocument;
  owner: string | null;
  carried: number;
  review: ReviewStatus | null;
}

/** A vote of a closed retro, as it was stored: counts and no people. */
export interface ArchivedVote {
  id: string;
  question: string;
  mode: VoteMode;
  options: string[];
  noteIds: string[];
  /** How many people chose each option, or null for an anonymous vote that too few people answered for the split to be shown. */
  totals: number[] | null;
  answered: number;
  eligible: number;
}

export interface ArchivedBoard {
  id: string;
  title: RichDocument;
  subtitle: RichDocument | null;
  sprint: number | null;
  createdAt: string;
  closedAt: string;
  notes: ArchivedNote[];
  votes: ArchivedVote[];
}

/**
 * The notes of one region in the order that they are read: row by row from the top, left to right, with every stack as one unit that sits where its first note does. The notes of a stack stay together, and a unit is a list of one note when the note is alone.
 */
export function readingUnits(notes: readonly ArchivedNote[]): ArchivedNote[][] {
  const units: ArchivedNote[][] = [];
  const stacks = new Map<string, ArchivedNote[]>();
  for (const note of notes) {
    const stack = note.stackId === null ? undefined : stacks.get(note.stackId);
    if (stack) {stack.push(note);}
    else {
      const unit = [note];
      units.push(unit);
      if (note.stackId !== null) {stacks.set(note.stackId, unit);}
    }
  }
  const band = NOTE_SIZE.height / 2;
  const rank = (unit: readonly ArchivedNote[]) => ({ row: Math.floor(Math.min(...unit.map((note) => note.y)) / band), x: Math.min(...unit.map((note) => note.x)) });
  const ordered = units.map((unit) => ({ unit: [...unit].sort((a, b) => a.x + a.y - (b.x + b.y)), ...rank(unit) }));
  return ordered.toSorted((a, b) => a.row - b.row || a.x - b.x).map(({ unit }) => unit);
}

/** The answer to a request for one board. A board that does not exist, or that is still open, is absent: the archive holds closed retros only. A request that came too soon after the last one is throttled, and may be asked again a moment later. */
export type ArchivedBoardAnswer = { ok: true; board: ArchivedBoard } | { ok: false; id: string; reason: 'absent' | 'unavailable' | 'throttled' };
