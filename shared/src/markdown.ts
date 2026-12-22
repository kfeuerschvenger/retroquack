import { readingUnits, type ArchivedBoard, type ArchivedNote, type ArchivedVote } from './archive.ts';
import { imagePath } from './images.ts';
import type { ReviewStatus } from './notes.ts';
import { documentText, REGIONS, type Region } from './retro.ts';
import type { RichNode, TextMark } from './richText.ts';

/** The words of an export. The caller owns the language, so that a board is exported in the one that the interface speaks. */
export interface MarkdownLabels {
  regions: Record<Region, string>;
  sprint: (sprint: number) => string;
  closedOn: (date: string) => string;
  noNotes: string;
  stack: (count: number) => string;
  owner: (name: string) => string;
  carried: (retros: number) => string;
  review: Record<ReviewStatus, string>;
  votes: string;
  voteAbout: string;
  voteMode: Record<ArchivedVote['mode'], string>;
  voteAnswered: (answered: number, eligible: number) => string;
  voteHidden: (answered: number) => string;
  image: string;
}

export interface MarkdownOptions {
  /** What goes before the path of an image, such as the address of the office, so that the link works away from it. */
  imageBase?: string;
}

/** The marks from the outermost to the innermost, and how each one opens and closes. */
const WRAPS: readonly (readonly [TextMark, string, string])[] = [
  ['bold', '**', '**'],
  ['italic', '*', '*'],
  ['strike', '~~', '~~'],
  ['underline', '<u>', '</u>'],
];

/** The longest text of a note that a vote quotes. */
const SUMMARY_MAX = 80;

/** Characters that mean something to Markdown wherever they stand. Each one is written after a backslash, which every CommonMark reader takes for the character itself. */
const SPECIAL = /[\\`*_[\]<>~|&]/g;

/** Text that reads as itself in a Markdown line, with no formatting, link, tag, table or entity coming out of it. */
export function escapeMarkdown(text: string): string {
  return text.replace(SPECIAL, String.raw`\$&`);
}

/** What a line must not start with to stay a paragraph: a heading, a list marker, an underline of a heading. */
function guardLineStart(line: string): string {
  return line
    .replace(/^(#{1,6})(?=\s|$)/, String.raw`\$1`)
    .replace(/^([-+])(?=\s|$)/, String.raw`\$1`)
    // A line of only dashes is a rule, or the underline that turns the line above it into a heading.
    .replace(/^(-)(?=-+\s*$)/, String.raw`\$1`)
    .replace(/^(\d{1,9})([.)])(?=\s|$)/, String.raw`$1\$2`)
    .replace(/^(=+)\s*$/, String.raw`\$1`);
}

interface Run {
  text: string;
  marks: readonly TextMark[];
}

function wrap(run: Run): string {
  const text = escapeMarkdown(run.text);
  if (run.marks.length === 0) {return text;}
  // A mark has to touch the text that it holds: "** bold**" is not bold, so the spaces stay outside it.
  const core = text.trim();
  if (core === '') {return text;}
  const lead = text.slice(0, text.length - text.trimStart().length);
  const tail = text.slice(text.trimEnd().length);
  const marked = WRAPS.filter(([mark]) => run.marks.includes(mark));
  return `${lead}${marked.map(([, open]) => open).join('')}${core}${[...marked].reverse().map(([, , close]) => close).join('')}${tail}`;
}

/** Adds text to the end of a line, joining it to the last run when both carry the same marks. */
function addText(line: Run[], text: string, marks: readonly TextMark[]): void {
  const last = line.at(-1);
  if (last?.marks.length === marks.length && marks.every((mark) => last.marks.includes(mark))) {last.text += text;}
  else {line.push({ text, marks });}
}

/** The lines of a block of inline nodes. A hard break ends a line, and a line never starts with something that Markdown would take for structure. */
function inlineLines(nodes: readonly RichNode[] | undefined): string[] {
  let current: Run[] = [];
  const lines: Run[][] = [current];
  for (const node of nodes ?? []) {
    if (node.type === 'hardBreak') {
      current = [];
      lines.push(current);
    } else if (node.type === 'text' && node.text) {
      addText(current, node.text, (node.marks ?? []).map(({ type }) => type));
    }
  }
  return lines.map((line) => guardLineStart(line.map(wrap).join('').trim()));
}

/** A title or a subtitle on one line: its paragraphs and headings one after another, with their marks. */
function inlineOf(document: RichNode): string {
  return (document.content ?? [])
    .flatMap((block) => inlineLines(block.content))
    .filter((line) => line !== '')
    .join(' ');
}

/** The plain text of an image, or what to call it when it has none. */
function altOf(node: RichNode, fallback: string): string {
  const { alt } = node.attrs ?? {};
  return typeof alt === 'string' && alt !== '' ? alt : fallback;
}

/** An address that cannot end the link early: spaces and parentheses are written as the escapes that a URL has. */
function safeAddress(address: string): string {
  return encodeURI(address).replaceAll('(', '%28').replaceAll(')', '%29');
}

/** The lines of one block of a note, where a list item holds blocks of its own. */
function blockLines(node: RichNode, options: MarkdownOptions, labels: MarkdownLabels): string[] {
  switch (node.type) {
    case 'paragraph':
    case 'heading': {
      // A backslash at the end of a line is the hard break of CommonMark, which survives an editor that trims trailing spaces.
      const lines = inlineLines(node.content).filter((line) => line !== '');
      return lines.map((line, index) => (index < lines.length - 1 ? `${line}\\` : line));
    }
    case 'image':
      return imageLines(node, options, labels);
    case 'bulletList':
    case 'orderedList':
      return listLines(node, options, labels);
    default:
      return blocks(node.content, options, labels);
  }
}

/** The line of an image, or none when the node holds no hash. */
function imageLines(node: RichNode, options: MarkdownOptions, labels: MarkdownLabels): string[] {
  const hash = node.attrs?.hash;
  if (typeof hash !== 'string') {return [];}
  const address = safeAddress(`${options.imageBase ?? ''}${imagePath(hash)}`);
  return [`![${escapeMarkdown(altOf(node, labels.image))}](${address})`];
}

/** Where a list starts counting: an ordered list may begin at any number, a bulleted one does not count. */
function listStart(node: RichNode): number {
  const start = node.attrs?.start;
  return node.type === 'orderedList' && typeof start === 'number' ? start : 1;
}

/** The lines of a bulleted or numbered list, each item prefixed by its marker. */
function listLines(node: RichNode, options: MarkdownOptions, labels: MarkdownLabels): string[] {
  const first = listStart(node);
  const ordered = node.type === 'orderedList';
  return (node.content ?? []).flatMap((item, index) => prefixed(ordered ? `${first + index}. ` : '- ', blocks(item.content, options, labels)));
}

/** The blocks of a node, one blank line between them. */
function blocks(nodes: readonly RichNode[] | undefined, options: MarkdownOptions, labels: MarkdownLabels): string[] {
  const parts = (nodes ?? []).map((node) => blockLines(node, options, labels)).filter((lines) => lines.length > 0);
  return parts.flatMap((lines, index) => (index === 0 ? lines : ['', ...lines]));
}

/** Puts a marker on the first line and the same width of space before each of the others, which is how a list item holds more than one line. */
function prefixed(marker: string, lines: readonly string[]): string[] {
  const pad = ' '.repeat(marker.length);
  return lines.map((line, index) => {
    if (index === 0) {return `${marker}${line}`.trimEnd();}
    return line === '' ? '' : `${pad}${line}`;
  });
}

/** One note as the lines of a list item. An action says who is responsible, how many retros it has gone through and what the review decided. */
function noteItem(note: ArchivedNote, options: MarkdownOptions, labels: MarkdownLabels): string[] {
  const content = blocks(note.content.content, options, labels);
  const facts: string[] = [];
  if (note.owner) {facts.push(labels.owner(escapeMarkdown(note.owner)));}
  if (note.carried > 0) {facts.push(labels.carried(note.carried));}
  if (note.review) {facts.push(labels.review[note.review]);}
  const body = facts.length > 0 ? [...content, '', `> ${facts.join(' · ')}`] : content;
  return prefixed('- ', body.length > 0 ? body : [labels.image]);
}

/** The text of a note in one line, for a vote to say what it was about. */
function summary(note: ArchivedNote, labels: MarkdownLabels): string {
  const text = documentText(note.content);
  const alt = findImage(note.content)?.attrs?.alt;
  return escapeMarkdown((text || (typeof alt === 'string' && alt !== '' ? alt : labels.image)).slice(0, SUMMARY_MAX));
}

function findImage(node: RichNode): RichNode | undefined {
  if (node.type === 'image') {return node;}
  for (const child of node.content ?? []) {
    const found = findImage(child);
    if (found) {return found;}
  }
  return undefined;
}

function voteLines(vote: ArchivedVote, notes: ReadonlyMap<string, ArchivedNote>, labels: MarkdownLabels): string[] {
  const lines = [`### ${escapeMarkdown(vote.question)}`, '', labels.voteMode[vote.mode]];
  const about = vote.noteIds.map((id) => notes.get(id)).filter((note): note is ArchivedNote => note !== undefined);
  if (about.length > 0) {lines.push('', `${labels.voteAbout}: ${about.map((note) => summary(note, labels)).join(' / ')}`);}
  lines.push('');
  if (vote.totals) {
    for (const [index, option] of vote.options.entries()) {lines.push(`- ${escapeMarkdown(option)}: ${vote.totals?.[index] ?? 0}`);}
    lines.push('');
  }
  lines.push(vote.totals ? labels.voteAnswered(vote.answered, vote.eligible) : labels.voteHidden(vote.answered));
  return lines;
}

/** The lines of one reading unit: a note on its own, or a stack announced by its size with its notes indented under it. */
function unitLines(unit: readonly ArchivedNote[], options: MarkdownOptions, labels: MarkdownLabels): string[] {
  const [only] = unit;
  if (unit.length === 1 && only) {return noteItem(only, options, labels);}
  return [`- ${labels.stack(unit.length)}`, ...unit.flatMap((note) => noteItem(note, options, labels).map((line) => (line === '' ? '' : `  ${line}`)))];
}

/** The board of a closed retro as Markdown: its title, its regions with their notes, stacks grouped, the votes and the actions. It carries nothing about who wrote what, because the board it is made from does not either. */
export function boardMarkdown(board: ArchivedBoard, labels: MarkdownLabels, options: MarkdownOptions = {}): string {
  const out: string[] = [];
  const title = inlineOf(board.title);
  out.push(`# ${title}`, '');
  const subtitle = board.subtitle ? inlineOf(board.subtitle) : '';
  if (subtitle) {out.push(subtitle, '');}
  out.push([board.sprint === null ? '' : labels.sprint(board.sprint), labels.closedOn(board.closedAt.slice(0, 10))].filter(Boolean).join(' · '), '');

  for (const region of REGIONS) {
    out.push(`## ${labels.regions[region]}`, '');
    const units = readingUnits(board.notes.filter((note) => note.region === region));
    if (units.length === 0) {out.push(labels.noNotes, '');}
    for (const unit of units) {out.push(...unitLines(unit, options, labels));}
    if (units.length > 0) {out.push('');}
  }

  if (board.votes.length > 0) {
    out.push(`## ${labels.votes}`, '');
    const notes = new Map(board.notes.map((note) => [note.id, note]));
    for (const vote of board.votes) {out.push(...voteLines(vote, notes, labels), '');}
  }
  return `${out.join('\n').trimEnd()}\n`;
}
