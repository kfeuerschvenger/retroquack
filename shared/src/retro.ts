import { z } from 'zod';

/** The phases of a retro, in the order that the facilitator walks them. */
export const PHASES = ['waiting', 'writing', 'reveal', 'discussion', 'closing'] as const;
export type Phase = (typeof PHASES)[number];

export const phaseSchema = z.enum(PHASES);

/** The four regions of the board, in the order that they are read. */
export const REGIONS = ['well', 'badly', 'ideas', 'actions'] as const;
export type Region = (typeof REGIONS)[number];

export const regionSchema = z.enum(REGIONS);

/** How a region stands in a phase: it takes new notes, it leads the conversation without taking any, or it is closed. */
export type RegionAccess = 'open' | 'leading' | 'closed';

/**
 * The regions that take new notes in each phase. Private writing opens the first three, and the actions region opens once the group discusses. The ideas region leads the discussion without taking notes of its own.
 */
const OPEN_REGIONS: Record<Phase, readonly Region[]> = {
  waiting: [],
  writing: ['well', 'badly', 'ideas'],
  reveal: [],
  discussion: ['actions'],
  closing: ['actions'],
};

/** What a region does in a phase. */
export function regionAccess(phase: Phase, region: Region): RegionAccess {
  if (OPEN_REGIONS[phase].includes(region)) return 'open';
  return phase === 'discussion' && region === 'ideas' ? 'leading' : 'closed';
}

/** Whether the notes of a retro are turned over for everybody in this phase. Before it, only an author reads their own. */
export function notesRevealed(phase: Phase): boolean {
  return PHASES.indexOf(phase) >= PHASES.indexOf('reveal');
}

export function isRegion(value: string): value is Region {
  return (REGIONS as readonly string[]).includes(value);
}

export const TITLE_MAX_LENGTH = 80;
export const SUBTITLE_MAX_LENGTH = 120;
export const SPRINT_MAX = 999;
/** The title of a retro that opens without anybody typing one. The facilitator edits it while the retro waits. */
export const DEFAULT_TITLE = 'Retro';

/** Bounds of the private writing timer, in minutes. The interface offers presets and a free number inside these. */
export const TIMER_MIN_MINUTES = 1;
export const TIMER_MAX_MINUTES = 120;
export const TIMER_ADD_MAX_MINUTES = 30;
export const TIMER_PRESETS = [5, 10, 15, 20] as const;
export const TIMER_ADD_PRESETS = [2, 5] as const;

/** What a person says about their private writing. `none` takes the mark back. */
export const READY_MARKS = ['ready', 'more'] as const;
export type ReadyMark = (typeof READY_MARKS)[number];
export const markSchema = z.enum([...READY_MARKS, 'none']);

/** Plain text with its control characters turned into spaces and its spaces tidied up. The character that joins emoji stays, so that a family or a flag keeps its shape. */
export function tidyText(text: string): string {
  return text.replace(/(?:(?!\u200D)[\p{C}\p{Zl}\p{Zp}])+/gu, ' ').replace(/\s+/g, ' ').trim();
}

export const sprintSchema = z.number().int().min(1).max(SPRINT_MAX);
export const minutesSchema = z.number().int().min(TIMER_MIN_MINUTES).max(TIMER_MAX_MINUTES);
export const extraMinutesSchema = z.number().int().min(1).max(TIMER_ADD_MAX_MINUTES);

/** A document of one plain paragraph: the simplest document that the rich text accepts. */
export type TextDocument = {
  type: 'doc';
  content: { type: 'paragraph'; content?: { type: 'text'; text: string }[] }[];
};

/** Builds the document of a plain text. An empty text is an empty paragraph, because a text node may not be empty. */
export function textDocument(text: string): TextDocument {
  return { type: 'doc', content: [{ type: 'paragraph', ...(text === '' ? {} : { content: [{ type: 'text', text }] }) }] };
}

/** Characters that take no room or draw nothing: joiners, variation selectors, fillers such as the Hangul and braille blanks. */
const FILLER = /[\p{Default_Ignorable_Code_Point}\u2800]/gu;
const VISIBLE = /[\p{L}\p{N}\p{P}\p{S}]/u;

/** Whether a text has anything to see: a letter, a digit, a punctuation mark or a symbol, an emoji included, once the fillers are set aside. */
export function hasVisibleText(text: string): boolean {
  return VISIBLE.test(text.replace(FILLER, ''));
}

/** The plain text of a stored document: its text nodes, with a space for every line break and between blocks. Anything that is not a document gives an empty text. */
export function documentText(document: unknown): string {
  const parts: string[] = [];
  const walk = (node: unknown): void => {
    if (typeof node !== 'object' || node === null) return;
    const { type, text, content } = node as { type?: unknown; text?: unknown; content?: unknown };
    if (type === 'text' && typeof text === 'string') parts.push(text);
    if (type === 'hardBreak') parts.push(' ');
    if (Array.isArray(content)) {
      content.forEach(walk);
      if (type === 'paragraph' || type === 'heading') parts.push(' ');
    }
  };
  walk(document);
  return tidyText(parts.join(''));
}

export function isPhase(value: string): value is Phase {
  return (PHASES as readonly string[]).includes(value);
}

/** The phase that a move reaches, or undefined past either end. */
export function neighbourPhase(phase: Phase, direction: 'next' | 'back'): Phase | undefined {
  return PHASES[PHASES.indexOf(phase) + (direction === 'next' ? 1 : -1)];
}
