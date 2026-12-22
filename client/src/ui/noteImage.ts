import { cleanImageAlt, imageHashes, type RichDocument, type RichNode } from '@retroquack/shared';

/** The image of a note: the hash that names its file, and the description for whoever cannot see it. */
export interface NoteImage {
  hash: string;
  alt: string;
}

const EMPTY: RichDocument = { type: 'doc', content: [{ type: 'paragraph' }] };

/** Takes the image out of a note. The text editor has no image in it: the image is kept apart, beside the editor, and put back when the note is saved. */
export function splitImage(document: RichDocument | null): { rest: RichDocument | null; image: NoteImage | null } {
  if (!document) {return { rest: null, image: null };}
  const node = document.content.find((child) => child.type === 'image');
  const hash = node?.attrs?.hash;
  const alt = node?.attrs?.alt;
  if (!node || typeof hash !== 'string') {return { rest: document, image: null };}
  const content = document.content.filter((child) => child.type !== 'image');
  return { rest: { ...document, content: content.length > 0 ? content : EMPTY.content }, image: { hash, alt: typeof alt === 'string' ? alt : '' } };
}

/** A paragraph with nothing in it, which is what the editor holds when there is no text. */
function isBlank(node: RichNode): boolean {
  return node.type === 'paragraph' && (node.content ?? []).length === 0;
}

/** Puts the image at the top of the note, and leaves out the empty paragraph of a note that is only an image. */
export function joinImage(text: RichDocument, image: NoteImage | null): RichDocument {
  if (!image) {return text;}
  const body = text.content.filter((node) => node.type !== 'image');
  const alt = cleanImageAlt(image.alt);
  const picture: RichNode = { type: 'image', attrs: { hash: image.hash, ...(alt !== '' && { alt }) } };
  return { ...text, content: [picture,...(body.length === 1 && body[0] && isBlank(body[0]) ? [] : body)] };
}

/** Whether a document holds an image. */
export const hasImage = (document: RichDocument | null): boolean => document !== null && imageHashes(document).length > 0;
