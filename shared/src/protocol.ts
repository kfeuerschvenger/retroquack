import { z } from 'zod';
import { archiveMessages, type ArchivedBoardAnswer, type ArchiveList } from './archive.ts';
import { feedbackMessages, type FeedbackAnswer, type FeedbackPage } from './feedback.ts';
import { CHAIR_IDS } from './layout.ts';
import { lookSchema } from './look.ts';
import { noteMessages, type NoteAnswer, type NotesUpdate, type Spotlight } from './notes.ts';
import { extraMinutesSchema, markSchema, minutesSchema, phaseSchema, regionSchema, sprintSchema } from './retro.ts';
import { subtitleDocumentSchema, titleDocumentSchema } from './richText.ts';
import type { Point } from './path.ts';
import { THROW_KINDS, type ThrowKind } from './throwables.ts';
import { voteMessages, type VoteAnswer } from './vote.ts';

export const ROOM_NAME = 'office';
export const MAX_PEOPLE = 25;
export const MAX_NAME_LENGTH = 20;

/** Walking speed, in world pixels per second. The server checks it and the client uses it. */
export const WALK_SPEED = 112;
/** How often a walking client reports its position. */
export const MOVE_INTERVAL_MS = 66;
/** How often the server sends what changed. */
export const PATCH_INTERVAL_MS = 66;
/** How long the place of a lost connection is kept. */
export const RECONNECTION_SECONDS = 45;

/** Error codes that the server gives when it refuses an entry or a request. They are also the HTTP status that an answer would have. The client uses `unavailable` itself when no answer arrives. */
export const REFUSAL = { wrongKey: 401, tooManyAttempts: 429, invalid: 400, notFacilitator: 403, absent: 404, taken: 409, conflict: 409, unavailable: 503 } as const;

/** Control, space and invisible characters, except the two that join emoji. The braille blank counts as a symbol, so it is listed by its code. */
const BLANK = /(?:(?!\u200D)(?!\uFE0F)[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800])+/gu;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** The longest name and the longest key that are read before they are tidied or checked. */
const NAME_INPUT_MAX = 200;
const KEY_INPUT_MAX = 200;

/** A name with its spaces tidied up, which always has something to see. */
export const nameSchema = z
  .string()
  .max(NAME_INPUT_MAX)
  .transform((name) => name.replace(BLANK, ' ').trim())
  .pipe(z.string().regex(VISIBLE).max(MAX_NAME_LENGTH));

export const characterSchema = z.strictObject({ name: nameSchema, look: lookSchema });
export type Character = z.output<typeof characterSchema>;

/** What a client sends to enter. `knowsLaterState` says that the page knows the state added after 0.17.0, such as `chairs`, which a page that does not know it must never receive. */
export const entrySchema = z.object({ key: z.string().max(KEY_INPUT_MAX), character: characterSchema, knowsLaterState: z.boolean().optional() });

export const EMOTES = ['wave', 'heart', 'laugh', 'surprise', 'question', 'idea'] as const;
export type Emote = (typeof EMOTES)[number];

/** Messages from a client to the room, with their shape. */
export const clientMessages = {
  move: z.strictObject({ x: z.number(), y: z.number() }),
  emote: z.strictObject({ emote: z.enum(EMOTES) }),
  character: characterSchema,
  /** Scares one duck, by its id. */
  pokeDuck: z.strictObject({ id: z.string().min(1).max(16) }),
  /** Anyone lets one more duck out of the crate. Nothing that the room sends says who did. */
  releaseDuck: z.strictObject({}),
  /** Anyone drinks a cup at the coffee machine, which makes them walk faster for a while. */
  drinkCoffee: z.strictObject({}),
  /** Anyone gets on a rolling chair, or the rider gets off theirs. Without a chair it is the one of `LEGACY_CHAIR`. A person rides one chair at a time, so getting off needs none. */
  ride: z.strictObject({ on: z.boolean(), chair: z.enum(CHAIR_IDS).optional() }),
  /** Anyone throws a paper ball or a rubber tomato at a point of the floor. The server decides whether it goes and whom it hits. */
  throw: z.strictObject({ kind: z.enum(THROW_KINDS), x: z.number(), y: z.number() }),
  /** Asks for the role of facilitator, with its key. */
  claimFacilitator: z.strictObject({ key: z.string().max(KEY_INPUT_MAX) }),
  /** The facilitator gives the role to another person in the room, by their session id. */
  handOverFacilitator: z.strictObject({ to: z.string().min(1).max(64) }),
  /** The facilitator leaves the role vacant. */
  dropFacilitator: z.strictObject({}),
  /** The facilitator turns focus mode on or off, which stops all the office chaos. */
  setFocus: z.strictObject({ focus: z.boolean() }),
  /** Anyone presses the red button, which starts an event when the server allows it. */
  pressRedButton: z.strictObject({}),
  /** The facilitator opens the next retro, which waits. What is left out is the default title and the sprint that follows the last one. Taking the role does the same when no retro is open. */
  createRetro: z.strictObject({ title: titleDocumentSchema.optional(), subtitle: subtitleDocumentSchema.optional(), sprint: sprintSchema.optional() }),
  /** The facilitator changes the title, the subtitle and the sprint of a retro that is waiting. A `null` subtitle takes it away. */
  editRetro: z.strictObject({ title: titleDocumentSchema, subtitle: subtitleDocumentSchema.nullable(), sprint: sprintSchema }),
  /** The facilitator throws away a retro that still waits. */
  discardRetro: z.strictObject({}),
  /** The facilitator moves one phase forward or back. `from` is the phase that they see, so a repeated click never moves twice. */
  moveRetro: z.strictObject({ from: phaseSchema, direction: z.enum(['next', 'back']) }),
  /** The facilitator closes the retro, which is possible in the last phase only. */
  closeRetro: z.strictObject({}),
  /** The facilitator starts the timer of private writing. */
  startTimer: z.strictObject({ minutes: minutesSchema }),
  addTime: z.strictObject({ minutes: extraMinutesSchema }),
  stopTimer: z.strictObject({}),
  /** The facilitator expands a region of the board to full screen for everybody, or collapses it with `null`. */
  expandRegion: z.strictObject({ region: regionSchema.nullable() }),
  /** Anyone says whether they are done with their private writing. */
  markReady: z.strictObject({ mark: markSchema }),
  /** Asks for the clock of the server, so that a countdown can be drawn from it. */
  clock: z.strictObject({}),
  /** Asks for the ticket that lets this connection send images over HTTP. */
  requestImageTicket: z.strictObject({}),
  ...noteMessages,
  ...voteMessages,
  ...archiveMessages,
  ...feedbackMessages,
};

/** The name of every message that a client may send. */
export type ClientMessageType = keyof typeof clientMessages;

/** What a client puts on the wire for a message, before the server parses it. A client sends through this, so a renamed message or field stops compiling there. */
export type Payload<K extends ClientMessageType> = z.input<(typeof clientMessages)[K]>;

/** What the server holds once it parsed a message of that type. A handler receives this, so a renamed message or field stops compiling there too. */
export type ClientRequest<K extends ClientMessageType> = z.output<(typeof clientMessages)[K]>;

export type FacilitatorAction = 'claim' | 'handOver' | 'drop';

/** What the server tells the person who asked for something about the role. A refusal carries the code of REFUSAL. */
export type FacilitatorAnswer = { action: FacilitatorAction; ok: true; /** The role was taken, but the retro that goes with it could not be opened. */ retroFailed?: true } | { action: FacilitatorAction; ok: false; code: number };

export type RetroAction = 'create' | 'edit' | 'discard' | 'move' | 'close' | 'timer' | 'expand' | 'vote';

/** What the server tells the facilitator about a request on the retro. A refusal carries the code of REFUSAL. */
export type RetroAnswer = { action: RetroAction; ok: true } | { action: RetroAction; ok: false; code: number };

/** Messages from the room to its clients. */
export interface ServerMessages {
  /** The server did not accept a move, and this is where the character really is. */
  correct: { x: number; y: number };
  emote: { id: string; emote: Emote };
  duck: DuckEvent;
  /** Only to the person whose release was accepted, whose wait for the next one starts then. */
  duckReleased: Record<string, never>;
  /** Only to the person whose cup was served, whose wait for the next one starts then. */
  coffeeServed: Record<string, never>;
  /** Only to the person who got on a chair, whose wait to get on again starts then. */
  rideStarted: Record<string, never>;
  /** A chair ran into the person with this id. It happens once, so it is not replayed to whoever joins later. */
  bump: { id: string };
  /** Somebody threw something. `hit` is who was at the landing point, or null. It happens once, so it is not replayed to whoever joins later. */
  thrown: { thrower: string; kind: ThrowKind; from: Point; to: Point; hit: string | null; mark: number | null };
  /** The facilitator struck the gong and focus mode turned on. It happens once, so it is not replayed to whoever joins later. */
  gong: Record<string, never>;
  facilitatorAnswer: FacilitatorAnswer;
  retroAnswer: RetroAnswer;
  /** The time of the server, in milliseconds since the epoch. */
  clock: { now: number };
  /** The ticket of this connection for sending images. It proves that the sender is in the office, and it is never stored with an image. */
  imageTicket: { ticket: string };
  marks: MarksUpdate;
  /** Notes travel as these messages and never as shared state, so that the text of a hidden note can leave the server only through the code that decides who may read it. */
  notes: NotesUpdate;
  /** The note that the facilitator put in front of everybody, or null when there is none. */
  spotlight: Spotlight | null;
  /** Only to the person who asked, and for a move, an unstack, a tidy up or a spotlight only when it was refused. */
  noteAnswer: NoteAnswer;
  /** Only to the person who answered an anonymous vote, and again when their connection comes back. It says that the answer counted, never which one it was. */
  voteAnswer: VoteAnswer;
  /** The closed retros, only to the person who asked. */
  archive: ArchiveList;
  /** One closed board, only to the person who asked. */
  archivedBoard: ArchivedBoardAnswer;
  /** Only to the person who sent an opinion. */
  feedbackAnswer: FeedbackAnswer;
  /** One page of the opinions, only to the person who asked. */
  feedbackList: FeedbackPage;
}

/** What the server says about the marks of private writing to one person. `ready` and `more` hold session ids, and only the facilitator receives them. */
export interface MarksUpdate {
  /** The mark of the person who receives the message. */
  mine: 'ready' | 'more' | null;
  ready?: string[];
  more?: string[];
}

export interface DuckEvent {
  /** Which duck does it. */
  id: string;
  action: 'quack' | 'spin';
}
