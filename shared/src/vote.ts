import { z } from 'zod';
import { noteIdSchema } from './notes.ts';
import type { Point } from './path.ts';
import { hasVisibleText, PHASE_RULES, tidyText, type Phase } from './retro.ts';

/** How a vote is answered: by standing in a zone of the office floor, where everybody sees who stands where, or with buttons that nobody can trace. */
export const VOTE_MODES = ['zones', 'anonymous'] as const;
export type VoteMode = (typeof VOTE_MODES)[number];

export const VOTE_OPTIONS_MIN = 2;
/** As many options as the floor has zones. */
export const VOTE_OPTIONS_MAX = 4;
export const VOTE_NOTES_MAX = 4;
export const VOTE_QUESTION_MAX = 120;
export const VOTE_OPTION_MAX = 60;
/** The two options of a vote about one note or a question that is answered with yes or no. */
export const YES_NO_OPTIONS: readonly string[] = ['Sí', 'No'];

/**
 * How many people must answer an anonymous vote before its split is shown or stored. With fewer, the totals would give away answers: one voter makes the split their own answer, and a split of 2 to 0 says what both chose. The facilitator can end the vote at any time, and below this number it ends with how many answered and no split.
 */
export const VOTE_MIN_ANONYMOUS = 3;

/** Votes are about notes that everybody can read, so they open in the phases where the notes are turned over. */
export function votingAllowed(phase: Phase | undefined): boolean {
  return phase !== undefined && PHASE_RULES[phase].voting;
}

const text = (max: number) =>
  z
    .string()
    .max(max * 4)
    .transform(tidyText)
    .pipe(z.string().min(1).max(max))
    .refine(hasVisibleText);

const optionsSchema = z
  .array(text(VOTE_OPTION_MAX))
  .min(VOTE_OPTIONS_MIN)
  .max(VOTE_OPTIONS_MAX)
  .refine((options) => new Set(options.map((option) => option.toLowerCase())).size === options.length, 'options must differ');

/**
 * What the facilitator sends to start a vote. `noteIds` are the notes that the vote is about, none for a free question. A vote about one note is answered with yes or no, and one about several has one option per note, in the same order.
 */
export const voteStartSchema = z.strictObject({
  question: text(VOTE_QUESTION_MAX),
  mode: z.enum(VOTE_MODES),
  options: optionsSchema,
  noteIds: z
    .array(noteIdSchema)
    .max(VOTE_NOTES_MAX)
    .refine((ids) => new Set(ids).size === ids.length, 'notes must differ'),
});
export type VoteStart = z.output<typeof voteStartSchema>;

export const voteMessages = {
  startVote: voteStartSchema,
  endVote: z.strictObject({}),
  /** The facilitator takes the results of the last vote off everybody's screen. */
  dismissVote: z.strictObject({}),
  /** Answers an anonymous vote. `id` is the vote that the person sees, so that a late answer never lands in the next one. */
  castVote: z.strictObject({ id: z.string().min(1).max(64), option: z.number().int().min(0).max(VOTE_OPTIONS_MAX - 1) }),
};

/**
 * What the room tells everybody about the vote that is open or whose results are on show. While an anonymous vote runs it holds only how many people answered, and never the split.
 */
export interface VoteView {
  id: string;
  question: string;
  mode: VoteMode;
  options: string[];
  noteIds: string[];
  status: 'open' | 'ended';
  /** How many people answered an anonymous vote, while it is open and once it ended. */
  answered: number;
  /** How many people chose each option, once the vote ended. It stays null for an anonymous vote that fewer than `VOTE_MIN_ANONYMOUS` people answered. */
  totals: number[] | null;
  /** How many people were in the office when it ended. */
  eligible: number | null;
  /** False when the results could not be stored: they are on show and nowhere else. */
  saved: boolean;
}

const viewSchema = z.object({
  id: z.string(),
  question: z.string(),
  mode: z.enum(VOTE_MODES),
  options: z.array(z.string()).min(VOTE_OPTIONS_MIN).max(VOTE_OPTIONS_MAX),
  noteIds: z.array(z.string()).max(VOTE_NOTES_MAX),
  status: z.enum(['open', 'ended']),
  answered: z.number().int().min(0),
  totals: z.array(z.number().int().min(0)).nullable(),
  eligible: z.number().int().min(0).nullable(),
  saved: z.boolean(),
});

/** The vote that the room holds as JSON text, or null when there is none or the text is not a vote. */
export function readVote(json: string): VoteView | null {
  if (json === '') {return null;}
  try {
    const parsed = viewSchema.safeParse(JSON.parse(json));
    return parsed.success ? parsed.data : null;
  } catch {
    return null;
  }
}

/** Why an answer to a vote was refused. The server never says `unavailable`: the client uses it when no answer arrives. */
export type VoteRefusal = 'closed' | 'already' | 'invalid' | 'throttled' | 'zones' | 'unavailable';

/** What the server tells a person about their answer. It carries the id of the vote and nothing about the option. */
export type VoteAnswer = { action: 'cast'; id: string; ok: true } | { action: 'cast'; id?: string; ok: false; reason: VoteRefusal };

/** A zone of the floor where people stand to answer a vote. */
export interface VoteZone {
  x: number;
  y: number;
  width: number;
  height: number;
}

/**
 * The zones sit on the open floor under the rug, clear of every piece of furniture: the desk and the bin to the left end at x 262, and the rug ends above y 446. Four of them are 478 wide, which fits the 512 that a 1024 pixel window shows.
 * The camera keeps 80 world pixels under whoever stands in a zone, and the buttons at the lower edge take the last 40 of those. The spots where people stand end at y 506, above where those buttons begin at 1440x900, 1280x720 and 1024x768, so nobody who stands in a zone is under one. The duck strolls over the whole floor and is drawn over a zone like over any other floor.
 */
const ZONE = { width: 112, height: 80, gap: 10, top: 446, centre: 520 } as const;
/** How far from the edge of a zone a character is sent to stand, so that nobody is on the line between two options. */
const ZONE_MARGIN = 20;

/** The zones for a vote with `count` options, side by side on the open floor below the rug. */
export function voteZones(count: number): VoteZone[] {
  const total = count * ZONE.width + (count - 1) * ZONE.gap;
  const left = ZONE.centre - total / 2;
  return Array.from({ length: count }, (_, index) => ({ x: left + index * (ZONE.width + ZONE.gap), y: ZONE.top, width: ZONE.width, height: ZONE.height }));
}

/** The zone that a point is in, or -1 outside every zone. */
export function zoneAt(count: number, { x, y }: Point): number {
  return voteZones(count).findIndex((zone) => x >= zone.x && x < zone.x + zone.width && y >= zone.y && y < zone.y + zone.height);
}

/** Where a character walks to for a zone. `seed` in [0, 1) spreads the people of one zone over its floor instead of stacking them. */
export function zoneSpot(count: number, index: number, seed: [number, number] = [0.5, 0.5]): Point {
  const zone = voteZones(count)[index];
  if (!zone) {throw new RangeError(`There is no zone ${index}`);}
  return { x: Math.round(zone.x + ZONE_MARGIN + seed[0] * (zone.width - 2 * ZONE_MARGIN)), y: Math.round(zone.y + ZONE_MARGIN + seed[1] * (zone.height - 2 * ZONE_MARGIN)) };
}

/** How many of the people stand in each zone. Whoever is outside the zones is not counted. */
export function countZones(count: number, people: readonly Point[]): number[] {
  const totals = Array.from({ length: count }, () => 0);
  for (const person of people) {
    const zone = zoneAt(count, person);
    if (zone >= 0) {totals[zone] = (totals[zone] ?? 0) + 1;}
  }
  return totals;
}
