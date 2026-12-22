import { z } from 'zod';
import { hasVisibleText, tidyText } from './retro.ts';

export const FEEDBACK_TEXT_MAX = 1000;
export const FEEDBACK_NAME_MAX = 40;

/** The text of an opinion, with its line breaks kept. Control characters turn into spaces, spaces are tidied up and a run of blank lines becomes one. */
export function tidyOpinion(text: string): string {
  return text
    .replace(/\r\n?/g, '\n')
    .replace(/(?:(?![\u200D\n])[\p{C}\p{Zl}\p{Zp}])+/gu, ' ')
    .replace(/[^\S\n]+/g, ' ')
    .replace(/ ?\n ?/g, '\n')
    .replace(/\n{3,}/g, '\n\n')
    .trim();
}

/**
 * What a person sends from the suggestion box. The name is the only thing that can identify them, and it is whatever they chose to type: an empty one means that they stayed anonymous.
 */
export const feedbackSchema = z.strictObject({
  text: z
    .string()
    .max(FEEDBACK_TEXT_MAX * 4)
    .transform(tidyOpinion)
    .pipe(z.string().min(1).max(FEEDBACK_TEXT_MAX))
    .refine(hasVisibleText),
  name: z
    .string()
    .max(FEEDBACK_NAME_MAX * 4)
    .transform(tidyText)
    .pipe(z.string().max(FEEDBACK_NAME_MAX))
    .refine((name) => name === '' || hasVisibleText(name)),
});
export type FeedbackRequest = z.output<typeof feedbackSchema>;

/** How many opinions one page of the list holds. */
export const FEEDBACK_PAGE = 20;

export const feedbackMessages = {
  sendFeedback: feedbackSchema,
  /** Asks for one page of the opinions, the newest first. `before` is the id of the oldest opinion that the person already has, and `null` asks for the first page. */
  requestFeedback: z.strictObject({ before: z.number().int().min(1).nullable() }),
};

/** An opinion as everybody in the office reads it. These five fields are all that ever leaves the server, and the name is only what its author chose to type. */
export interface FeedbackItem {
  id: number;
  text: string;
  name: string | null;
  version: string;
  createdAt: string;
}

/** Why an opinion was not kept: the connection sent another one a moment ago, this address reached its limit for the day, or the server holds all the opinions it keeps. */
export type FeedbackRefusal = 'throttled' | 'daily' | 'full' | 'unavailable';

/** What the server answers to the person who sent an opinion. When it was kept, the answer carries it as stored, so that its author sees it in the list. */
export type FeedbackAnswer = { action: 'send'; ok: true; opinion: FeedbackItem } | { action: 'send'; ok: false; reason: FeedbackRefusal };

/** One page of the list, only to the person who asked. `before` repeats what was asked, so that an answer is matched with its question. */
export type FeedbackPage =
  | { ok: true; before: number | null; opinions: FeedbackItem[]; /** Whether there are older opinions than these. */ more: boolean }
  | { ok: false; before: number | null; reason: 'throttled' | 'unavailable' };
