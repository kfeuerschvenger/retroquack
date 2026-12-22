import { z } from 'zod';

/** The name of each phase. Code that has to name a phase says `PHASE.writing`, and code that has to ask something of one calls a predicate below. */
export const PHASE = { waiting: 'waiting', writing: 'writing', reveal: 'reveal', discussion: 'discussion', closing: 'closing' } as const;

/** The phases of a retro, in the order that the facilitator walks them. */
export const PHASES = [PHASE.waiting, PHASE.writing, PHASE.reveal, PHASE.discussion, PHASE.closing] as const;
export type Phase = (typeof PHASES)[number];

export const phaseSchema = z.enum(PHASES);

/** The four regions of the board, in the order that they are read. */
export const REGIONS = ['well', 'badly', 'ideas', 'actions'] as const;
export type Region = (typeof REGIONS)[number];

export const regionSchema = z.enum(REGIONS);

/** How a region stands in a phase: it takes new notes, it leads the conversation without taking any, or it is closed. */
export type RegionAccess = 'open' | 'leading' | 'closed';

/** What a phase allows and shows. Every rule about phases lives in this one shape, and the table below fills it. */
interface PhaseRule {
  /** The regions that take new notes. */
  open: readonly Region[];
  /** The regions that lead the conversation without taking notes of their own. */
  leading: readonly Region[];
  /** Whether the notes are turned over for everybody. Before it, only an author reads their own, and what each person is sent depends on this alone. */
  revealed: boolean;
  /** Whether people write privately: the timer runs and the marks of being done count. */
  privateWriting: boolean;
  /** Whether the title, the subtitle and the sprint may change, and the retro may be thrown away. */
  editable: boolean;
  /** Whether a vote may open. */
  voting: boolean;
  /** Whether the actions are kept or dropped in this phase, which is also the phase where the retro can close. */
  reviewing: boolean;
  /** Whether arriving here by going back takes the stacks of notes apart, because the phase shows no grouping. */
  dissolvesStacks: boolean;
  /** The phase that a move forward reaches, and the one that a move back reaches. */
  next: Phase | null;
  back: Phase | null;
}

/**
 * The rules of the phases. Private writing opens the first three regions, and the actions region opens once the group discusses. The ideas region leads the discussion without taking notes of its own. A phase that is added or reordered changes this table and nothing else.
 */
export const PHASE_RULES = {
  waiting: { open: [], leading: [], revealed: false, privateWriting: false, editable: true, voting: false, reviewing: false, dissolvesStacks: true, next: PHASE.writing, back: null },
  writing: { open: ['well', 'badly', 'ideas'], leading: [], revealed: false, privateWriting: true, editable: false, voting: false, reviewing: false, dissolvesStacks: true, next: PHASE.reveal, back: PHASE.waiting },
  reveal: { open: [], leading: [], revealed: true, privateWriting: false, editable: false, voting: true, reviewing: false, dissolvesStacks: false, next: PHASE.discussion, back: PHASE.writing },
  discussion: { open: ['actions'], leading: ['ideas'], revealed: true, privateWriting: false, editable: false, voting: true, reviewing: false, dissolvesStacks: false, next: PHASE.closing, back: PHASE.reveal },
  closing: { open: ['actions'], leading: [], revealed: true, privateWriting: false, editable: false, voting: true, reviewing: true, dissolvesStacks: false, next: null, back: PHASE.discussion },
} as const satisfies Record<Phase, PhaseRule>;

/** A phase that may be missing, because no retro is open. Every predicate answers `false` for it. */
type MaybePhase = Phase | null | undefined;

/** What a region does in a phase. */
export function regionAccess(phase: Phase, region: Region): RegionAccess {
  const rule: PhaseRule = PHASE_RULES[phase];
  if (rule.open.includes(region)) {return 'open';}
  return rule.leading.includes(region) ? 'leading' : 'closed';
}

/** Whether the notes of a retro are turned over for everybody in this phase. Before it, only an author reads their own. */
export function notesRevealed(phase: Phase): boolean {
  return PHASE_RULES[phase].revealed;
}

/** Whether people write privately in this phase, which is when the timer and the marks of being done apply. */
export function isPrivateWriting(phase: MaybePhase): boolean {
  return !!phase && PHASE_RULES[phase].privateWriting;
}

/** Whether the retro still waits: its title, subtitle and sprint may change, and it may be thrown away. */
export function retroEditable(phase: MaybePhase): boolean {
  return !!phase && PHASE_RULES[phase].editable;
}

/** Whether the actions are being kept or dropped, and the retro may close. */
export function reviewingActions(phase: MaybePhase): boolean {
  return !!phase && PHASE_RULES[phase].reviewing;
}

/** Whether a retro that reaches this phase has no stacks, so that going back to it takes them apart. */
export function dissolvesStacks(phase: Phase): boolean {
  return PHASE_RULES[phase].dissolvesStacks;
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
/** The lengths that the interface offers, in minutes, for the timer and for the time added to it. */
const SHORT_TIMER_MINUTES = 5;
const QUARTER_HOUR_MINUTES = 15;
const LONG_TIMER_MINUTES = 20;
export const TIMER_PRESETS = [SHORT_TIMER_MINUTES, 10, QUARTER_HOUR_MINUTES, LONG_TIMER_MINUTES] as const;
export const TIMER_ADD_PRESETS = [2, SHORT_TIMER_MINUTES] as const;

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
    if (typeof node !== 'object' || node === null) {return;}
    const { type, text, content } = node as { type?: unknown; text?: unknown; content?: unknown };
    if (type === 'text' && typeof text === 'string') {parts.push(text);}
    if (type === 'hardBreak') {parts.push(' ');}
    if (Array.isArray(content)) {
      for (const child of content) {walk(child);}
      if (type === 'paragraph' || type === 'heading') {parts.push(' ');}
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
  return PHASE_RULES[phase][direction === 'next' ? 'next' : 'back'] ?? undefined;
}
