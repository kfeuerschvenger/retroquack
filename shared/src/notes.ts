import { z } from 'zod';
import { regionSchema, tidyText, type Region, type TextDocument } from './retro.ts';

/** The longest text of a note, in characters. */
export const NOTE_TEXT_MAX = 200;
/** How many notes a region, the whole board and one person's connection may hold in a retro. The first keeps the layout of a region able to place every note. */
export const NOTES_PER_REGION = 30;
export const NOTES_PER_BOARD = 120;
export const NOTES_PER_PERSON = 12;

/**
 * The size of the field where the notes of a region are placed, and of a note, in its own units. The interface scales the width of the field to the width that a region has, and the field grows downwards, inside the region, with the notes that it holds.
 * The field is three notes wide, so that a note stays large enough to read in a region of a board that is not expanded, and it is tall enough for the tidy grid to hold `NOTES_PER_REGION` notes, each with the room that a stack of them takes.
 */
export const FIELD = { width: 576, height: 1420 } as const;
export const NOTE_SIZE = { width: 160, height: 110 } as const;
/** The largest share of a note that another one may cover. */
export const MAX_OVERLAP = 0.6;
/** Space between notes when a region is tidied up. A stack leaves its notes a few units apart, which the gap holds. */
export const TIDY_GAP = 32;
export const STACK_STEP = 8;
export const STACK_STEPS_MAX = 4;
/** How far a note moves with one press of an arrow key, and with a press that holds shift. */
export const NUDGE = 16;
export const NUDGE_FAR = 64;

/** The ownership key of a note is generated in the browser of its author, and the id of a note is generated there too. */
export const noteIdSchema = z.string().regex(/^[a-f0-9]{24}$/);
export const ownerKeySchema = z.string().regex(/^[a-f0-9]{48}$/);

/** The plain text of a note, tidied up. It has something to read and is at most `NOTE_TEXT_MAX` characters long. */
export const noteTextSchema = z.string().max(NOTE_TEXT_MAX * 4).transform(tidyText).pipe(z.string().min(1).max(NOTE_TEXT_MAX));

const coordinate = z.number().min(-100_000).max(100_000);

/** Messages about notes, from a client to the room. */
export const noteMessages = {
  /** Asks for the notes that this client may see now. The keys are the ones of the notes that this browser wrote, which is how an author gets their own text back during private writing. */
  requestNotes: z.strictObject({ keys: z.array(ownerKeySchema).max(NOTES_PER_BOARD) }),
  createNote: z.strictObject({ id: noteIdSchema, key: ownerKeySchema, region: regionSchema, text: noteTextSchema, x: coordinate, y: coordinate }),
  /** `key` is the proof of the author. After the reveal anyone moves a note, and `onto` stacks it on another one as similar. */
  moveNote: z.strictObject({ id: noteIdSchema, x: coordinate, y: coordinate, key: ownerKeySchema.optional(), onto: noteIdSchema.optional() }),
  editNote: z.strictObject({ id: noteIdSchema, text: noteTextSchema, key: ownerKeySchema.optional() }),
  deleteNote: z.strictObject({ id: noteIdSchema, key: ownerKeySchema.optional() }),
  unstackNote: z.strictObject({ id: noteIdSchema }),
  /** The facilitator arranges the notes of a region in a grid for everybody. */
  tidyRegion: z.strictObject({ region: regionSchema }),
  /** The facilitator puts a note in front of everybody, or takes it away with `null`. `ask` asks whoever wrote it whether they want to expand on it. */
  spotlightNote: z.strictObject({ id: noteIdSchema.nullable(), ask: z.boolean() }),
};

/** A note that its recipient may not read. Only where it is and in which region. */
export interface HiddenNote {
  id: string;
  region: Region;
  x: number;
  y: number;
  hidden: true;
}

/** A note with its text, which the server sends only to everybody after the reveal, or to the author of the note before it. It never says who wrote it. */
export interface ShownNote {
  id: string;
  region: Region;
  x: number;
  y: number;
  hidden: false;
  stackId: string | null;
  content: TextDocument;
}

export type NoteView = HiddenNote | ShownNote;

export type NoteAction = 'create' | 'move' | 'edit' | 'delete' | 'unstack' | 'tidy' | 'spotlight';

/** Why a request about a note was refused. */
export type NoteRefusal = 'closed' | 'absent' | 'foreign' | 'notFacilitator' | 'throttled' | 'limitPerson' | 'limitRegion' | 'limitBoard' | 'noSpace' | 'early' | 'invalid' | 'unavailable';

/** What the server tells the person who asked for something about a note. */
export type NoteAnswer = { action: NoteAction; id?: string; ok: true } | { action: NoteAction; id?: string; ok: false; reason: NoteRefusal };

/** The note that the facilitator put in front of everybody, and whether its author is being asked to expand on it. */
export interface Spotlight {
  id: string;
  ask: boolean;
}

/** A change to the notes that a client holds. With `replace`, the notes are all of them and anything else is forgotten. */
export interface NotesUpdate {
  replace: boolean;
  notes: NoteView[];
  removed: string[];
}

export interface Placement {
  x: number;
  y: number;
}

/** The nearest whole position inside the field where a whole note fits. */
export function clampToField({ x, y }: Placement): Placement {
  const clamp = (value: number, max: number) => Math.min(max, Math.max(0, Math.round(value)));
  return { x: clamp(x, FIELD.width - NOTE_SIZE.width), y: clamp(y, FIELD.height - NOTE_SIZE.height) };
}

/** The share of a note that another one at `other` covers, from 0 to 1. */
export function overlapShare(note: Placement, other: Placement): number {
  const width = Math.min(note.x, other.x) + NOTE_SIZE.width - Math.max(note.x, other.x);
  const height = Math.min(note.y, other.y) + NOTE_SIZE.height - Math.max(note.y, other.y);
  return width <= 0 || height <= 0 ? 0 : (width * height) / (NOTE_SIZE.width * NOTE_SIZE.height);
}

/** Whether a note at `at` covers none of the others by more than the share that is allowed. */
export function isClear(at: Placement, others: readonly Placement[]): boolean {
  return others.every((other) => overlapShare(at, other) <= MAX_OVERLAP);
}

const SEARCH_STEP = 12;

/**
 * The place for a note that wants to be at `wanted`: there itself when it covers nothing too much, or else the nearest place inside the field that does not. Without any it answers `null`, which means that the region is too crowded for a free placement.
 */
export function findClearSpot(wanted: Placement, others: readonly Placement[]): Placement | null {
  const first = clampToField(wanted);
  if (isClear(first, others)) return first;
  let best: Placement | null = null;
  let bestDistance = Infinity;
  for (let x = 0; x <= FIELD.width - NOTE_SIZE.width; x += SEARCH_STEP) {
    for (let y = 0; y <= FIELD.height - NOTE_SIZE.height; y += SEARCH_STEP) {
      const distance = Math.hypot(x - first.x, y - first.y);
      if (distance < bestDistance && isClear({ x, y }, others)) {
        best = { x, y };
        bestDistance = distance;
      }
    }
  }
  return best;
}

const TIDY_COLUMNS = Math.floor((FIELD.width + TIDY_GAP) / (NOTE_SIZE.width + TIDY_GAP));
const TIDY_ROWS = Math.floor((FIELD.height + TIDY_GAP) / (NOTE_SIZE.height + TIDY_GAP));
/** How many notes, or stacks of notes, a tidy grid holds. */
export const TIDY_CELLS = TIDY_COLUMNS * TIDY_ROWS;

/** Where the cell `index` of the tidy grid starts. Cells fill row by row. */
export function tidyCell(index: number): Placement {
  return { x: (index % TIDY_COLUMNS) * (NOTE_SIZE.width + TIDY_GAP), y: Math.floor(index / TIDY_COLUMNS) * (NOTE_SIZE.height + TIDY_GAP) };
}

/** How far the note at `index` of a stack sits from the first one, so that every note of the stack shows an edge. */
export function stackOffset(index: number): Placement {
  const step = Math.min(index, STACK_STEPS_MAX) * STACK_STEP;
  return { x: step, y: step };
}

/** The payload of a message about notes, as the server reads it. */
export type NoteRequest<K extends keyof typeof noteMessages> = z.output<(typeof noteMessages)[K]>;
