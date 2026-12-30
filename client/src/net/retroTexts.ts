import { readDocument, readVote, type RichDocument } from '@retroquack/shared';

/**
 * Makes a reader keep the last text that it read and what it gave for it. The room sends a patch for every step that somebody takes, and few of them touch the texts of the retro, so checking them again each time would be wasted. A text that did not change gives the same object, so nobody may modify it.
 */
export function rememberLast<T>(read: (text: string) => T): (text: string) => T {
  let last: { text: string; value: T } | null = null;
  return (text) => {
    if (last?.text !== text) {last = { text, value: read(text) };}
    return last.value;
  };
}

/** The document that the room holds as JSON text, or null when it is empty or is not a document that titles accept. */
function readTitleDocument(json: string): RichDocument | null {
  if (json === '') {return null;}
  try {
    return readDocument(JSON.parse(json), 'title');
  } catch {
    return null;
  }
}

/** The readers of the texts that the open retro holds as JSON. Each text has its own, because a reader remembers only one. */
export const titleDocOf = rememberLast(readTitleDocument);
export const subtitleDocOf = rememberLast(readTitleDocument);
export const voteOf = rememberLast(readVote);
