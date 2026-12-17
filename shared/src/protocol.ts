import { z } from 'zod';
import { lookSchema } from './look.ts';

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
export const REFUSAL = { wrongKey: 401, tooManyAttempts: 429, invalid: 400, notFacilitator: 403, absent: 404, taken: 409, unavailable: 503 } as const;

/** Control, space and invisible characters, except the two that join emoji. The braille blank counts as a symbol, so it is listed by its code. */
const BLANK = /(?:(?!\u200D|\uFE0F)[\p{C}\p{Z}\p{Default_Ignorable_Code_Point}\u2800])+/gu;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** A name with its spaces tidied up, which always has something to see. */
export const nameSchema = z
  .string()
  .max(200)
  .transform((name) => name.replace(BLANK, ' ').trim())
  .pipe(z.string().regex(VISIBLE).max(MAX_NAME_LENGTH));

export const characterSchema = z.strictObject({ name: nameSchema, look: lookSchema });
export type Character = z.output<typeof characterSchema>;

/** What a client sends to enter. */
export const entrySchema = z.object({ key: z.string().max(200), character: characterSchema });

export const EMOTES = ['wave', 'heart', 'laugh', 'surprise', 'question', 'idea'] as const;
export type Emote = (typeof EMOTES)[number];

/** Messages from a client to the room, with their shape. */
export const clientMessages = {
  move: z.strictObject({ x: z.number(), y: z.number() }),
  emote: z.strictObject({ emote: z.enum(EMOTES) }),
  character: characterSchema,
  pokeDuck: z.strictObject({}),
  /** Asks for the role of facilitator, with its key. */
  claimFacilitator: z.strictObject({ key: z.string().max(200) }),
  /** The facilitator gives the role to another person in the room, by their session id. */
  handOverFacilitator: z.strictObject({ to: z.string().min(1).max(64) }),
  /** The facilitator leaves the role vacant. */
  dropFacilitator: z.strictObject({}),
};

export type FacilitatorAction = 'claim' | 'handOver' | 'drop';

/** What the server tells the person who asked for something about the role. A refusal carries the code of REFUSAL. */
export type FacilitatorAnswer = { action: FacilitatorAction; ok: true } | { action: FacilitatorAction; ok: false; code: number };

/** Messages from the room to its clients. */
export interface ServerMessages {
  /** The server did not accept a move, and this is where the character really is. */
  correct: { x: number; y: number };
  emote: { id: string; emote: Emote };
  duck: DuckEvent;
  facilitatorAnswer: FacilitatorAnswer;
}

export interface DuckEvent {
  action: 'quack' | 'spin';
}
