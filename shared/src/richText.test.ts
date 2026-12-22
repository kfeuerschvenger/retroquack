import { describe, expect, it } from 'vitest';
import { clientMessages } from './protocol.ts';
import { documentText, hasVisibleText, textDocument } from './retro.ts';
import { cleanDocument, cleanImageAlt, imageHashes, NOTE_PROFILE, NOTE_TEXT_MAX, noteDocumentSchema, readDocument, subtitleDocumentSchema, TITLE_PROFILE, titleDocumentSchema } from './richText.ts';

const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) });
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', ...(content.length > 0 && { content }) });
const doc = (...content: unknown[]) => ({ type: 'doc', content });

/** A note that uses every format that notes allow. */
const everyNoteFormat = doc(
  paragraph(text('negrita', 'bold'), text(' '), text('cursiva', 'italic'), text(' '), text('subrayado', 'underline'), text(' '), text('tachado', 'strike'), text(' todo', 'bold', 'italic', 'underline', 'strike')),
  paragraph(text('uno'), { type: 'hardBreak' }, text('dos \u{1F986}\u{1F468}\u200D\u{1F469}\u200D\u{1F467}')),
  { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('viñeta'))] }, { type: 'listItem', content: [paragraph(text('otra', 'bold'))] }] },
  { type: 'orderedList', attrs: { start: 3 }, content: [{ type: 'listItem', content: [paragraph(text('tres'))] }] },
);

/** A title that uses every format that titles allow. */
const everyTitleFormat = doc(
  { type: 'heading', attrs: { level: 1, textAlign: 'center' }, content: [text('Grande', 'bold')] },
  { type: 'heading', attrs: { level: 2 }, content: [text('Mediano'), { type: 'hardBreak' }, text('dos', 'underline')] },
  { type: 'heading', attrs: { level: 3, textAlign: 'right' }, content: [text('Pequeño', 'italic', 'strike')] },
  { type: 'paragraph', attrs: { textAlign: 'left' }, content: [text('Normal')] },
);

describe('the formats that notes allow', () => {
  it('keeps every allowed node and mark exactly as it was written', () => {
    expect(cleanDocument(everyNoteFormat, NOTE_PROFILE)).toEqual(everyNoteFormat);
    expect(noteDocumentSchema.parse(everyNoteFormat)).toEqual(everyNoteFormat);
  });

  it('reads the plain documents that notes were stored as, and an empty paragraph where there is none', () => {
    expect(noteDocumentSchema.parse(textDocument('Hola'))).toEqual(textDocument('Hola'));
    expect(readDocument(textDocument('Hola'), 'note')).toEqual(textDocument('Hola'));
    expect(readDocument(textDocument(''), 'note')).toEqual(textDocument(''));
  });

  it('drops the attributes that the editor leaves at their default', () => {
    const written = doc({ type: 'orderedList', attrs: { start: 1, type: null }, content: [{ type: 'listItem', content: [paragraph(text('a'))] }] }, paragraph(text('b')));
    expect(cleanDocument(written, NOTE_PROFILE)).toEqual(doc({ type: 'orderedList', attrs: { start: 1 }, content: [{ type: 'listItem', content: [paragraph(text('a'))] }] }, paragraph(text('b'))));
  });

  it('lets a hard break carry the marks of the text around it', () => {
    const marked = doc(paragraph(text('a', 'bold'), { type: 'hardBreak', marks: [{ type: 'bold' }] }, text('b', 'bold')));
    expect(cleanDocument(marked, NOTE_PROFILE)).toEqual(marked);
  });

  it.each([
    ['a node that is not on the list', doc({ type: 'image', attrs: { src: 'https://example.com/x.png' } })],
    ['a code block', doc({ type: 'codeBlock', content: [text('x')] })],
    ['a heading, which only titles have', doc({ type: 'heading', attrs: { level: 1 }, content: [text('x')] })],
    ['a blockquote', doc({ type: 'blockquote', content: [paragraph(text('x'))] })],
    ['a mark that is not on the list', doc(paragraph(text('x', 'link')))],
    ['a code mark', doc(paragraph(text('x', 'code')))],
    ['a mark with an attribute', doc(paragraph({ type: 'text', text: 'x', marks: [{ type: 'bold', attrs: { href: 'javascript:alert(1)' } }] }))],
    ['a repeated mark', doc(paragraph(text('x', 'bold', 'bold')))],
    ['an attribute that is not on the list', doc({ type: 'paragraph', attrs: { class: 'x' }, content: [text('x')] })],
    ['an alignment, which only titles have', doc({ type: 'paragraph', attrs: { textAlign: 'center' }, content: [text('x')] })],
    ['a start that is not a number', doc({ type: 'orderedList', attrs: { start: '1" onload="x' }, content: [{ type: 'listItem', content: [paragraph(text('x'))] }] })],
    ['a list that holds another list', doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('x')), { type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('y'))] }] }] }] })],
    ['a list item outside a list', doc({ type: 'listItem', content: [paragraph(text('x'))] })],
    ['a key that nodes do not have', doc({ type: 'paragraph', html: '<b>x</b>', content: [text('x')] })],
    ['a text node with children', doc(paragraph({ type: 'text', text: 'x', content: [text('y')] }))],
    ['an empty text node', doc(paragraph({ type: 'text', text: '' }))],
    ['a text that is not text', doc(paragraph({ type: 'text', text: 5 }))],
    ['a root that is not a document', paragraph(text('x'))],
    ['a document without content', { type: 'doc' }],
    ['an empty list', doc({ type: 'bulletList', content: [] })],
    ['a plain string', 'Hola'],
    ['nothing', null],
    ['a prototype key', JSON.parse('{"type":"doc","__proto__":{"type":"doc"},"content":[{"type":"paragraph"}]}')],
  ])('refuses %s', (_name, value) => {
    expect(cleanDocument(value, NOTE_PROFILE)).toBeNull();
    expect(noteDocumentSchema.safeParse(value).success).toBe(false);
  });

  it('refuses a document that is too deep, with too many nodes or with too much text', () => {
    let nested: unknown = paragraph(text('x'));
    for (let level = 0; level < 20; level += 1) {nested = { type: 'bulletList', content: [{ type: 'listItem', content: [nested] }] };}
    expect(cleanDocument(doc(nested), NOTE_PROFILE)).toBeNull();
    const many = doc(...Array.from({ length: 401 }, () => paragraph()));
    expect(cleanDocument(many, NOTE_PROFILE)).toBeNull();
    const long = doc(paragraph(text('x'.repeat(801))));
    expect(cleanDocument(long, NOTE_PROFILE)).toBeNull();
  });

  it('turns control characters into spaces and keeps the character that joins emoji', () => {
    const cleaned = cleanDocument(doc(paragraph(text('a\u0000b\u202ec\u{1F468}\u200D\u{1F469}'))), NOTE_PROFILE);
    expect(cleaned).toEqual(doc(paragraph(text('a b c\u{1F468}\u200D\u{1F469}'))));
  });
});

describe('names that every object has', () => {
  const NAMES = ['constructor', 'toString', 'hasOwnProperty', 'valueOf', '__proto__'];
  const hostileAttrs = (name: string) => JSON.parse(`{"${name}": {"a": 1}}`) as object;
  const hostileNumber = (name: string) => JSON.parse(`{"${name}": 1}`) as object;
  const list = (attrs: object) => doc({ type: 'orderedList', attrs, content: [{ type: 'listItem', content: [paragraph(text('x'))] }] });
  const block = (attrs: object) => doc({ type: 'paragraph', attrs, content: [text('x')] });
  const heading = (attrs: object) => doc({ type: 'heading', attrs, content: [text('x')] });

  it.each(NAMES)('refuses %s as an attribute of a note, a title and a heading, without throwing', (name) => {
    for (const attrs of [hostileAttrs(name), hostileNumber(name)]) {
      expect(cleanDocument(list(attrs), NOTE_PROFILE)).toBeNull();
      expect(cleanDocument(block(attrs), TITLE_PROFILE)).toBeNull();
      expect(cleanDocument(heading({ level: 1, ...attrs }), TITLE_PROFILE)).toBeNull();
      expect(noteDocumentSchema.safeParse(list(attrs)).success).toBe(false);
      expect(titleDocumentSchema.safeParse(block(attrs)).success).toBe(false);
    }
  });

  it.each(NAMES)('refuses %s as a kind of node or of mark, without throwing', (name) => {
    for (const profile of [NOTE_PROFILE, TITLE_PROFILE]) {
      expect(cleanDocument(doc({ type: name, content: [paragraph(text('x'))] }), profile)).toBeNull();
      expect(cleanDocument(doc(paragraph({ type: 'text', text: 'x', marks: [{ type: name }] })), profile)).toBeNull();
      expect(cleanDocument(doc(paragraph({ type: 'text', text: 'x', marks: [JSON.parse(`{"type":"bold","${name}":1}`)] })), profile)).toBeNull();
      expect(cleanDocument(JSON.parse(`{"type":"doc","${name}":{},"content":[{"type":"paragraph"}]}`), profile)).toBeNull();
    }
  });

  it('keeps only strings and numbers as the value of an attribute', () => {
    expect(cleanDocument(heading({ level: { valueOf: 1 } }), TITLE_PROFILE)).toBeNull();
    expect(cleanDocument(block({ textAlign: ['center'] }), TITLE_PROFILE)).toBeNull();
  });
});

describe('text with nothing to see', () => {
  const FILLERS = ['\u200D\u200D', '\u3164', '\u2800', '\uFE0F', '\uFE0F\uFE0E', '\u200B', '\u115F', '\u034F', '\u{E0100}', '\u200D \u3164 \u2800'];

  it.each(FILLERS)('is not a note, a title or a subtitle: %j', (filler) => {
    expect(noteDocumentSchema.safeParse(doc(paragraph(text(filler)))).success).toBe(false);
    expect(noteDocumentSchema.safeParse(doc(paragraph(text(filler, 'bold')))).success).toBe(false);
    expect(titleDocumentSchema.safeParse(doc(paragraph(text(filler)))).success).toBe(false);
    expect(hasVisibleText(filler)).toBe(false);
  });

  it('is not a title or a note when the fillers are spread over several nodes', () => {
    expect(noteDocumentSchema.safeParse(doc(paragraph(text('\u200D'), { type: 'hardBreak' }, text('\u3164', 'italic')), paragraph(text('\u2800')))).success).toBe(false);
  });

  it('still accepts letters, digits, punctuation and a real emoji sequence, with or without fillers around', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    for (const visible of ['a', '7', '?', '\u{1F986}', family, '\u2764\uFE0F', '\u{1F1E6}\u{1F1F7}', '\u3164a\u3164']) {
      expect(noteDocumentSchema.safeParse(doc(paragraph(text(visible)))).success).toBe(true);
      expect(hasVisibleText(visible)).toBe(true);
    }
    expect(noteDocumentSchema.parse(doc(paragraph(text(family))))).toEqual(doc(paragraph(text(family))));
  });

  it('lets a subtitle be empty or only fillers, which means that it has none', () => {
    expect(subtitleDocumentSchema.safeParse(doc(paragraph(text('\u200D')))).success).toBe(true);
  });
});

describe('the limit of a note, counted on its plain text', () => {
  const split = (length: number) => doc(paragraph(text('x'.repeat(Math.floor(length / 2)), 'bold'), text('y'.repeat(Math.ceil(length / 2)), 'italic')));

  it('accepts the plain text up to the limit and refuses one character more, whatever the marks', () => {
    expect(noteDocumentSchema.safeParse(split(NOTE_TEXT_MAX)).success).toBe(true);
    expect(noteDocumentSchema.safeParse(split(NOTE_TEXT_MAX + 1)).success).toBe(false);
  });

  it('counts a line break and a new paragraph as one space, and the formatting as nothing', () => {
    const half = 'x'.repeat(99);
    expect(documentText(doc(paragraph(text(half), { type: 'hardBreak' }, text(half))))).toHaveLength(199);
    expect(documentText(doc(paragraph(text(half)), paragraph(text(half))))).toHaveLength(199);
    expect(documentText(doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('a'))] }, { type: 'listItem', content: [paragraph(text('b'))] }] }))).toBe('a b');
    const atLimit = doc(paragraph(text('x'.repeat(100))), paragraph(text('y'.repeat(99), 'bold')));
    expect(noteDocumentSchema.safeParse(atLimit).success).toBe(true);
    const over = doc(paragraph(text('x'.repeat(100))), paragraph(text('y'.repeat(100), 'bold')));
    expect(noteDocumentSchema.safeParse(over).success).toBe(false);
  });

  it('refuses a note with nothing to read, however it is formatted', () => {
    expect(noteDocumentSchema.safeParse(doc(paragraph())).success).toBe(false);
    expect(noteDocumentSchema.safeParse(doc(paragraph(text('   ', 'bold')))).success).toBe(false);
    expect(noteDocumentSchema.safeParse(doc(paragraph({ type: 'hardBreak' }))).success).toBe(false);
  });

  it('is the limit of the messages that carry a note', () => {
    const base = { id: 'a'.repeat(24), key: 'b'.repeat(48) };
    expect(clientMessages.editNote.safeParse({ ...base, content: split(NOTE_TEXT_MAX) }).success).toBe(true);
    expect(clientMessages.editNote.safeParse({ ...base, content: split(NOTE_TEXT_MAX + 1) }).success).toBe(false);
    expect(clientMessages.createNote.safeParse({ ...base, region: 'well', content: everyTitleFormat, x: 0, y: 0 }).success).toBe(false);
  });
});

describe('the formats that titles allow', () => {
  it('keeps every allowed size, alignment and mark', () => {
    expect(cleanDocument(everyTitleFormat, TITLE_PROFILE)).toEqual(everyTitleFormat);
    expect(titleDocumentSchema.parse(everyTitleFormat)).toEqual(everyTitleFormat);
    expect(subtitleDocumentSchema.parse(everyTitleFormat)).toEqual(everyTitleFormat);
  });

  it('drops an alignment that the editor left unset', () => {
    const written = doc({ type: 'paragraph', attrs: { textAlign: null }, content: [text('x')] });
    expect(cleanDocument(written, TITLE_PROFILE)).toEqual(doc({ type: 'paragraph', content: [text('x')] }));
  });

  it('reads the plain documents that titles were stored as', () => {
    expect(readDocument(textDocument('Retro del estanque'), 'title')).toEqual(textDocument('Retro del estanque'));
  });

  it.each([
    ['a size that is not on the list', doc({ type: 'heading', attrs: { level: 4 }, content: [text('x')] })],
    ['a heading without a size', doc({ type: 'heading', attrs: { level: null }, content: [text('x')] })],
    ['an alignment that is not on the list', doc({ type: 'paragraph', attrs: { textAlign: 'justify' }, content: [text('x')] })],
    ['a list, which only notes have', doc({ type: 'bulletList', content: [{ type: 'listItem', content: [paragraph(text('x'))] }] })],
    ['a node that is not on the list', doc({ type: 'blockquote', content: [paragraph(text('x'))] })],
    ['a mark that is not on the list', doc(paragraph(text('x', 'highlight')))],
    ['an attribute that is not on the list', doc({ type: 'heading', attrs: { level: 1, id: 'x' }, content: [text('x')] })],
  ])('refuses %s', (_name, value) => {
    expect(cleanDocument(value, TITLE_PROFILE)).toBeNull();
    expect(titleDocumentSchema.safeParse(value).success).toBe(false);
  });

  it('refuses an empty title, lets a subtitle be empty, and counts the plain text of both', () => {
    expect(titleDocumentSchema.safeParse(doc(paragraph())).success).toBe(false);
    expect(subtitleDocumentSchema.safeParse(doc(paragraph())).success).toBe(true);
    expect(titleDocumentSchema.safeParse(doc({ type: 'heading', attrs: { level: 1 }, content: [text('x'.repeat(40), 'bold'), text('y'.repeat(40))] })).success).toBe(true);
    expect(titleDocumentSchema.safeParse(doc({ type: 'heading', attrs: { level: 1 }, content: [text('x'.repeat(40), 'bold'), text('y'.repeat(41))] })).success).toBe(false);
    expect(subtitleDocumentSchema.safeParse(doc(paragraph(text('x'.repeat(121))))).success).toBe(false);
  });
});

describe('images in notes', () => {
  const hash = 'a1'.repeat(32);
  const image = (attrs: Record<string, unknown>) => ({ type: 'image', attrs });

  it('keeps an image with its hash and its description, at any place among the blocks', () => {
    const written = doc(image({ hash, alt: 'Un patito' }), paragraph(text('hola')));
    expect(cleanDocument(written, NOTE_PROFILE)).toEqual(written);
    expect(noteDocumentSchema.parse(written)).toEqual(written);
    expect(imageHashes(written)).toEqual([hash]);
    // The description may be left out.
    expect(cleanDocument(doc(paragraph(text('hola')), image({ hash })), NOTE_PROFILE)).toEqual(doc(paragraph(text('hola')), image({ hash })));
  });

  it('lets a note be only an image, and still asks for text in any other note', () => {
    expect(noteDocumentSchema.safeParse(doc(image({ hash }))).success).toBe(true);
    expect(noteDocumentSchema.safeParse(doc(image({ hash }), paragraph())).success).toBe(true);
    expect(noteDocumentSchema.safeParse(doc(paragraph())).success).toBe(false);
  });

  it('keeps the limit of 200 characters on the text, and never counts the image as text', () => {
    expect(documentText(doc(image({ hash, alt: 'x'.repeat(100) }), paragraph(text('uno'))))).toBe('uno');
    expect(noteDocumentSchema.safeParse(doc(image({ hash }), paragraph(text('x'.repeat(NOTE_TEXT_MAX))))).success).toBe(true);
    expect(noteDocumentSchema.safeParse(doc(image({ hash }), paragraph(text('x'.repeat(NOTE_TEXT_MAX + 1))))).success).toBe(false);
  });

  it('accepts a description with an emoji that is joined, and cleans one that has control characters', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467} \u2764\uFE0F';
    expect(noteDocumentSchema.safeParse(doc(image({ hash, alt: family }))).success).toBe(true);
    expect(cleanImageAlt('a\u0000b\nc\u200Bd')).toBe('a b c d');
    expect(cleanImageAlt(family)).toBe(family);
    expect(cleanImageAlt('x'.repeat(200))).toHaveLength(120);
    expect(cleanImageAlt('\u{1F986}'.repeat(100)).length).toBeLessThanOrEqual(120);
    expect(noteDocumentSchema.safeParse(doc(image({ hash, alt: cleanImageAlt('\u{1F986}'.repeat(100)) }))).success).toBe(true);
  });

  it.each([
    ['a hash that is too short', doc(image({ hash: 'abc' }))],
    ['a hash in capitals', doc(image({ hash: hash.toUpperCase() }))],
    ['a path where the hash goes', doc(image({ hash: '../../etc/passwd' }))],
    ['an address where the hash goes', doc(image({ hash: 'https://example.com/a.png' }))],
    ['a hash that is not a text', doc(image({ hash: 12 }))],
    ['no hash', doc(image({ alt: 'sin archivo' }))],
    ['an image without attributes', doc({ type: 'image' })],
    ['an attribute that is not on the list', doc(image({ hash, src: 'https://example.com/a.png' }))],
    ['a title attribute', doc(image({ hash, title: 'x' }))],
    ['a description that is too long', doc(image({ hash, alt: 'x'.repeat(121) }))],
    ['a description with a control character', doc(image({ hash, alt: 'a\u0000b' }))],
    ['a description that is not a text', doc(image({ hash, alt: 5 }))],
    ['two images', doc(image({ hash }), image({ hash: 'b2'.repeat(32) }))],
    ['two images, one of them inside a list', doc(image({ hash }), { type: 'bulletList', content: [{ type: 'listItem', content: [image({ hash })] }] })],
    ['an image with content', doc({ type: 'image', attrs: { hash }, content: [paragraph(text('x'))] })],
    ['an image with marks', doc({ type: 'image', attrs: { hash }, marks: [{ type: 'bold' }] })],
    ['an image inside a paragraph', doc(paragraph({ type: 'image', attrs: { hash } }))],
    ['a prototype key as an attribute', doc(image(JSON.parse('{"hash":"' + hash + '","__proto__":{"x":1}}')))],
  ])('refuses %s', (_name, value) => {
    expect(cleanDocument(value, NOTE_PROFILE)).toBeNull();
    expect(noteDocumentSchema.safeParse(value).success).toBe(false);
  });

  it('refuses an image in a title or a subtitle', () => {
    expect(cleanDocument(doc(image({ hash }), paragraph(text('x'))), TITLE_PROFILE)).toBeNull();
    expect(titleDocumentSchema.safeParse(doc(image({ hash }), paragraph(text('x')))).success).toBe(false);
  });

  it('finds the images of any shape of document without failing', () => {
    expect(imageHashes(null)).toEqual([]);
    expect(imageHashes('image')).toEqual([]);
    expect(imageHashes({ type: 'image', attrs: { hash: 'nope' } })).toEqual([]);
    expect(imageHashes(doc(image({ hash })))).toEqual([hash]);
  });
});
