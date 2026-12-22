import { z } from 'zod';
import { IMAGE_ALT_MAX, IMAGES_PER_NOTE, isImageHash } from './images.ts';
import { documentText, hasVisibleText, SUBTITLE_MAX_LENGTH, TITLE_MAX_LENGTH } from './retro.ts';

/** The formatting that a piece of text may carry. Notes and titles share it. */
export const TEXT_MARKS = ['bold', 'italic', 'underline', 'strike'] as const;
export type TextMark = (typeof TEXT_MARKS)[number];

/** The sizes of a title, as heading levels. Plain paragraphs are the normal size. */
const SMALLEST_TITLE_LEVEL = 3;
export const TITLE_LEVELS = [1, 2, SMALLEST_TITLE_LEVEL] as const;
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
  /** Attributes that the node cannot do without. */
  required?: readonly string[];
}

/** What a kind of document may hold. Everything that is not named here is refused. */
interface Profile {
  nodes: Record<string, NodeRule>;
  maxDepth: number;
  maxNodes: number;
  maxText: number;
  /** How many images the whole document may hold. */
  maxImages: number;
}

const oneOf = (allowed: readonly unknown[]) => (value: unknown) => allowed.includes(value);
const isNull = (value: unknown) => value === null;
/** The editor writes a null for an alignment that was never set. */
const alignment = { textAlign: oneOf([...TEXT_ALIGNMENTS, null]) };
/** The highest number that an ordered list may start at. */
const ORDERED_START_MAX = 9999;
const ordered = { start: (value: unknown) => Number.isInteger(value) && (value as number) >= 1 && (value as number) <= ORDERED_START_MAX, type: isNull };

/** An image is kept by the hash of its file, with a short description for people who cannot see it. The attributes hold no address, so a note cannot point anywhere outside the server's own files. */
const imageAlt = (value: unknown) => typeof value === 'string' && value.length <= IMAGE_ALT_MAX && !CONTROL_TEST.test(value);

/** Notes: paragraphs, hard line breaks, flat bulleted or numbered lists, and one image. */
export const NOTE_PROFILE: Profile = {
  nodes: {
    doc: { children: ['paragraph', 'bulletList', 'orderedList', 'image'], needsChildren: true },
    image: { attrs: { hash: isImageHash, alt: imageAlt }, required: ['hash'] },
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
  maxImages: IMAGES_PER_NOTE,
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
  maxImages: 0,
};

export const NOTE_NODE_TYPES = Object.keys(NOTE_PROFILE.nodes);
export const TITLE_NODE_TYPES = Object.keys(TITLE_PROFILE.nodes);

const NODE_KEYS = new Set(['type', 'attrs', 'content', 'text', 'marks']);
/** Control and invisible characters turn into spaces, except the one that joins emoji. */
const CONTROL = /(?:(?!\u200D)[\p{C}\p{Zl}\p{Zp}])+/gu;
/** The same characters that the text sanitizer replaces, and with the same exception: the joiner that holds an emoji together is allowed. */
const CONTROL_TEST = /(?!\u200D)[\p{C}\p{Zl}\p{Zp}]/u;

/** A description as it is saved: control and invisible characters turned into spaces, except the joiner of emoji, trimmed and cut to its limit. */
export function cleanImageAlt(alt: string): string {
  let kept = '';
  // Counted the way that the validator counts, in UTF-16 units, and cut between characters, never inside an emoji's surrogate pair.
  for (const character of alt.replace(CONTROL, ' ').trim()) {
    if (kept.length + character.length > IMAGE_ALT_MAX) {break;}
    kept += character;
  }
  return kept.trim();
}

interface Budget {
  nodes: number;
  text: number;
  images: number;
}

const isRecord = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);

/** Whether an attribute may stay: the rule names it, its check accepts the value, and the value is a plain scalar or the editor's null. */
function acceptsAttr(rule: NodeRule, name: string, value: unknown): boolean {
  // Only the attributes that the rule itself names count: a name such as `constructor` or `__proto__` belongs to every object.
  if (!rule.attrs || !Object.hasOwn(rule.attrs, name)) {return false;}
  if (!rule.attrs[name]?.(value)) {return false;}
  return value === null || typeof value === 'string' || typeof value === 'number';
}

/** The attributes of a record that the rule accepts, or null when any of them is refused. */
function collectAttrs(raw: Record<string, unknown>, rule: NodeRule): RichAttrs | null {
  const attrs: RichAttrs = {};
  for (const [name, value] of Object.entries(raw)) {
    if (!acceptsAttr(rule, name, value)) {return null;}
    // A null is the editor saying that the attribute has its default.
    if (value !== null) {attrs[name] = value as string | number;}
  }
  return attrs;
}

function cleanAttrs(raw: unknown, rule: NodeRule): RichAttrs | null | undefined {
  if (raw === undefined || raw === null) {return undefined;}
  if (!isRecord(raw)) {return null;}
  const attrs = collectAttrs(raw, rule);
  if (attrs === null) {return null;}
  return Object.keys(attrs).length > 0 ? attrs : undefined;
}

/** Whether a mark is a record of one known type that the node has not carried yet. */
function isNewMark(mark: unknown, seen: ReadonlySet<string>): boolean {
  if (!isRecord(mark) || Object.keys(mark).length !== 1) {return false;}
  const { type } = mark;
  return typeof type === 'string' && (TEXT_MARKS as readonly string[]).includes(type) && !seen.has(type);
}

function cleanMarks(raw: unknown): { type: TextMark }[] | null | undefined {
  if (raw === undefined) {return undefined;}
  if (!Array.isArray(raw) || raw.length > TEXT_MARKS.length) {return null;}
  const seen = new Set<string>();
  for (const mark of raw) {
    if (!isNewMark(mark, seen)) {return null;}
    seen.add((mark as { type: string }).type);
  }
  return raw.length === 0 ? undefined : (raw as { type: TextMark }[]);
}

/** A text node: a non-empty string with control characters turned into spaces, charged to the text budget, and nothing nested inside. */
function cleanText(raw: Record<string, unknown>, budget: Budget): RichNode | null {
  const { text: source } = raw;
  if (typeof source !== 'string' || source === '') {return null;}
  if (raw.content !== undefined || raw.attrs !== undefined) {return null;}
  const text = source.replace(CONTROL, ' ');
  if ((budget.text -= text.length) < 0) {return null;}
  const marks = cleanMarks(raw.marks);
  return marks === null ? null : { type: 'text', text, ...(marks && { marks }) };
}

/** The marks of a node that is not text. A hard break is inline, so the editor marks it like the text around it. */
function elementMarks(type: string, raw: unknown): { type: TextMark }[] | null | undefined {
  if (type === 'hardBreak') {return cleanMarks(raw);}
  return raw === undefined ? undefined : null;
}

/** Whether the node lacks an attribute that its rule cannot do without. */
function lacksRequired(rule: NodeRule, attrs: RichAttrs | undefined): boolean {
  return rule.required?.some((name) => attrs === undefined || !Object.hasOwn(attrs, name)) ?? false;
}

/** The children of a node, each cleaned against what the rule allows under it, or null when any is refused or a required child is missing. */
function cleanChildren(raw: unknown, rule: NodeRule, profile: Profile, depth: number, budget: Budget): RichNode[] | null {
  const content: RichNode[] = [];
  if (raw !== undefined) {
    if (!Array.isArray(raw) || !rule.children) {return null;}
    for (const child of raw) {
      const clean = cleanNode(child, profile, rule.children, depth + 1, budget);
      if (!clean) {return null;}
      content.push(clean);
    }
  }
  return rule.needsChildren && content.length === 0 ? null : content;
}

/** Charges an image against the budget, and tells whether that was one image too many. Other nodes cost nothing here. */
function overImageBudget(type: string, budget: Budget): boolean {
  return type === 'image' && (budget.images -= 1) < 0;
}

/** A node that holds other nodes or none at all: its marks, attributes, image budget and children are checked in that order. */
function cleanElement(raw: Record<string, unknown>, type: string, rule: NodeRule, profile: Profile, depth: number, budget: Budget): RichNode | null {
  const marks = elementMarks(type, raw.marks);
  if (raw.text !== undefined || marks === null) {return null;}
  const attrs = cleanAttrs(raw.attrs, rule);
  if (attrs === null || lacksRequired(rule, attrs)) {return null;}
  if (overImageBudget(type, budget)) {return null;}
  const content = cleanChildren(raw.content, rule, profile, depth, budget);
  if (content === null) {return null;}
  return { type, ...(attrs && { attrs }), ...(content.length > 0 && { content }), ...(marks && { marks }) };
}

/** A copy of the node made only of what the profile allows, or null when anything in it is not allowed. */
function cleanNode(raw: unknown, profile: Profile, allowed: readonly string[], depth: number, budget: Budget): RichNode | null {
  if (!isRecord(raw) || depth > profile.maxDepth || (budget.nodes -= 1) < 0) {return null;}
  if (Object.keys(raw).some((key) => !NODE_KEYS.has(key))) {return null;}
  const { type } = raw;
  if (typeof type !== 'string' || !allowed.includes(type) || !Object.hasOwn(profile.nodes, type)) {return null;}
  const rule = profile.nodes[type];
  if (!rule) {return null;}
  return type === 'text' ? cleanText(raw, budget) : cleanElement(raw, type, rule, profile, depth, budget);
}

/**
 * The document that `value` stands for, copied so that it holds only what the profile allows, or null when it holds a node, a mark or an attribute that is not on the list, goes deeper than the profile, or has more nodes or text than it.
 */
export function cleanDocument(value: unknown, profile: Profile): RichDocument | null {
  try {
    return cleanNode(value, profile, ['doc'], 1, { nodes: profile.maxNodes, text: profile.maxText, images: profile.maxImages }) as RichDocument | null;
  } catch {
    // Hostile input is a refusal, never a failure of the caller.
    return null;
  }
}

/** A document as a person wrote it, or null when what is stored is not one that the profile accepts. */
export function readDocument(value: unknown, kind: 'note' | 'title'): RichDocument | null {
  return cleanDocument(value, kind === 'note' ? NOTE_PROFILE : TITLE_PROFILE);
}

/** The hash of every image that a document holds, in the order that they appear. It reads any shape and never throws. */
export function imageHashes(document: unknown): string[] {
  const found: string[] = [];
  const walk = (node: unknown, depth: number): void => {
    if (typeof node !== 'object' || node === null || depth > 8) {return;}
    const { type, attrs, content } = node as { type?: unknown; attrs?: { hash?: unknown }; content?: unknown };
    if (type === 'image' && isImageHash(attrs?.hash)) {found.push(attrs.hash);}
    if (Array.isArray(content)) {
      for (const child of content) {walk(child, depth + 1);}
    }
  };
  walk(document, 0);
  return found;
}

/** A document of one profile, with the length of its plain text held between `min` and `max` characters. */
function documentSchema(profile: Profile, min: number, max: number) {
  return z.unknown().transform((value, context): RichDocument => {
    const clean = cleanDocument(value, profile);
    const plain = clean ? documentText(clean) : '';
    // A note may be only an image: the image is what there is to read.
    const needsText = min > 0 && !(clean && imageHashes(clean).length > 0);
    const tooLong = plain.length > max;
    const unreadable = needsText && (plain.length < min || !hasVisibleText(plain));
    if (!clean || tooLong || unreadable) {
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
