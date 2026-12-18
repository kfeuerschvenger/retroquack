import { z } from 'zod';
import { documentText, hasVisibleText, SUBTITLE_MAX_LENGTH, TITLE_MAX_LENGTH } from './retro.ts';

/** The formatting that a piece of text may carry. Notes and titles share it. */
export const TEXT_MARKS = ['bold', 'italic', 'underline', 'strike'] as const;
export type TextMark = (typeof TEXT_MARKS)[number];

/** The sizes of a title, as heading levels. Plain paragraphs are the normal size. */
export const TITLE_LEVELS = [1, 2, 3] as const;
export const TEXT_ALIGNMENTS = ['left', 'center', 'right'] as const;
export type TextAlignment = (typeof TEXT_ALIGNMENTS)[number];

export type RichAttrs = Record<string, string | number>;

/** A node of a stored document, in the shape that Tiptap's `getJSON` gives. */
export type RichNode = {
  type: string;
  attrs?: RichAttrs;
  content?: RichNode[];
  text?: string;
  marks?: { type: TextMark }[];
};

export type RichDocument = RichNode & { type: 'doc'; content: RichNode[] };

/** The rule for one kind of node: what it may hold, and the attributes that it may carry with how each is checked. */
interface NodeRule {
  children?: readonly string[];
  /** The node holds at least one child. */
  needsChildren?: boolean;
  attrs?: Record<string, (value: unknown) => boolean>;
}

/** What a kind of document may hold. Everything that is not named here is refused. */
interface Profile {
  nodes: Record<string, NodeRule>;
  maxDepth: number;
  maxNodes: number;
  maxText: number;
}

const oneOf = (allowed: readonly unknown[]) => (value: unknown) => allowed.includes(value);
const isNull = (value: unknown) => value === null;
/** The editor writes a null for an alignment that was never set. */
const alignment = { textAlign: oneOf([...TEXT_ALIGNMENTS, null]) };
const ordered = { start: (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= 9999, type: isNull };

/** Notes: paragraphs, hard line breaks and flat bulleted or numbered lists. */
export const NOTE_PROFILE: Profile = {
  nodes: {
    doc: { children: ['paragraph', 'bulletList', 'orderedList'], needsChildren: true },
    paragraph: { children: ['text', 'hardBreak'] },
    bulletList: { children: ['listItem'], needsChildren: true },
    orderedList: { children: ['listItem'], needsChildren: true, attrs: ordered },
    listItem: { children: ['paragraph'], needsChildren: true },
    hardBreak: {},
    text: {},
  },
  maxDepth: 5,
  maxNodes: 400,
  maxText: 800,
};

/** Titles and subtitles: paragraphs and headings of three sizes, aligned, with hard line breaks. No lists. */
export const TITLE_PROFILE: Profile = {
  nodes: {
    doc: { children: ['paragraph', 'heading'], needsChildren: true },
    paragraph: { children: ['text', 'hardBreak'], attrs: alignment },
    heading: { children: ['text', 'hardBreak'], attrs: { ...alignment, level: oneOf(TITLE_LEVELS) } },
    hardBreak: {},
    text: {},
  },
  maxDepth: 3,
  maxNodes: 200,
  maxText: 480,
};

export const NOTE_NODE_TYPES = Object.keys(NOTE_PROFILE.nodes);
export const TITLE_NODE_TYPES = Object.keys(TITLE_PROFILE.nodes);

const NODE_KEYS = new Set(['type', 'attrs', 'content', 'text', 'marks']);
/** Control and invisible characters turn into spaces, except the one that joins emoji. */
const CONTROL = /(?:(?!\u200D)[\p{C}\p{Zl}\p{Zp}])+/gu;

interface Budget {
  nodes: number;
  text: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

function cleanAttrs(raw: unknown, rule: NodeRule): RichAttrs | null | undefined {
  if (raw === undefined || raw === null) return undefined;
  if (!isRecord(raw)) return null;
  const attrs: RichAttrs = {};
  for (const [name, value] of Object.entries(raw)) {
    // Only the attributes that the rule itself names count: a name such as `constructor` or `__proto__` belongs to every object.
    if (!rule.attrs || !Object.hasOwn(rule.attrs, name)) return null;
    const check = rule.attrs[name]!;
    if (!check(value)) return null;
    if (value !== null && typeof value !== 'string' && typeof value !== 'number') return null;
    // A null is the editor saying that the attribute has its default.
    if (value !== null) attrs[name] = value;
  }
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

function cleanMarks(raw: unknown): { type: TextMark }[] | null | undefined {
  if (raw === undefined) return undefined;
  if (!Array.isArray(raw) || raw.length > TEXT_MARKS.length) return null;
  const seen = new Set<string>();
  for (const mark of raw) {
    if (!isRecord(mark) || Object.keys(mark).length !== 1 || typeof mark.type !== 'string' || !(TEXT_MARKS as readonly string[]).includes(mark.type) || seen.has(mark.type)) return null;
    seen.add(mark.type);
  }
  return raw.length === 0 ? undefined : (raw as { type: TextMark }[]);
}

/** A copy of the node made only of what the profile allows, or null when anything in it is not allowed. */
function cleanNode(raw: unknown, profile: Profile, allowed: readonly string[], depth: number, budget: Budget): RichNode | null {
  if (!isRecord(raw) || depth > profile.maxDepth || (budget.nodes -= 1) < 0) return null;
  if (Object.keys(raw).some((key) => !NODE_KEYS.has(key))) return null;
  const { type } = raw;
  if (typeof type !== 'string' || !allowed.includes(type) || !Object.hasOwn(profile.nodes, type)) return null;
  const rule = profile.nodes[type]!;

  if (type === 'text') {
    if (typeof raw.text !== 'string' || raw.text === '' || raw.content !== undefined || raw.attrs !== undefined) return null;
    const text = raw.text.replace(CONTROL, ' ');
    if ((budget.text -= text.length) < 0) return null;
    const marks = cleanMarks(raw.marks);
    return marks === null ? null : { type, text, ...(marks && { marks }) };
  }
  // A hard break is inline, so the editor marks it like the text around it.
  const marks = type === 'hardBreak' ? cleanMarks(raw.marks) : raw.marks === undefined ? undefined : null;
  if (raw.text !== undefined || marks === null) return null;
  const attrs = cleanAttrs(raw.attrs, rule);
  if (attrs === null) return null;
  const content: RichNode[] = [];
  if (raw.content !== undefined) {
    if (!Array.isArray(raw.content) || !rule.children) return null;
    for (const child of raw.content) {
      const clean = cleanNode(child, profile, rule.children, depth + 1, budget);
      if (!clean) return null;
      content.push(clean);
    }
  }
  if (rule.needsChildren && content.length === 0) return null;
  return { type, ...(attrs && { attrs }), ...(content.length > 0 && { content }), ...(marks && { marks }) };
}

/**
 * The document that `value` stands for, copied so that it holds only what the profile allows, or null when it holds a node, a mark or an attribute that is not on the list, goes deeper than the profile, or has more nodes or text than it.
 */
export function cleanDocument(value: unknown, profile: Profile): RichDocument | null {
  try {
    return cleanNode(value, profile, ['doc'], 1, { nodes: profile.maxNodes, text: profile.maxText }) as RichDocument | null;
  } catch {
    // Hostile input is a refusal, never a failure of the caller.
    return null;
  }
}

/** A document as a person wrote it, or null when what is stored is not one that the profile accepts. */
export function readDocument(value: unknown, kind: 'note' | 'title'): RichDocument | null {
  return cleanDocument(value, kind === 'note' ? NOTE_PROFILE : TITLE_PROFILE);
}

/** A document of one profile, with the length of its plain text held between `min` and `max` characters. */
function documentSchema(profile: Profile, min: number, max: number) {
  return z.unknown().transform((value, context): RichDocument => {
    const clean = cleanDocument(value, profile);
    const plain = clean ? documentText(clean) : '';
    if (!clean || plain.length < min || plain.length > max || (min > 0 && !hasVisibleText(plain))) {
      context.addIssue({ code: 'custom', message: 'The document is not an allowed one' });
      return z.NEVER;
    }
    return clean;
  });
}

/** The longest text of a note, in characters. It is counted on the plain text of the document. */
export const NOTE_TEXT_MAX = 200;

export const noteDocumentSchema = documentSchema(NOTE_PROFILE, 1, NOTE_TEXT_MAX);
export const titleDocumentSchema = documentSchema(TITLE_PROFILE, 1, TITLE_MAX_LENGTH);
/** A subtitle may be empty, which means that there is none. */
export const subtitleDocumentSchema = documentSchema(TITLE_PROFILE, 0, SUBTITLE_MAX_LENGTH);
