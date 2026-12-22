import { notesRevealed, readDocument, type NoteView, type Phase, type RichDocument } from '@retroquack/shared';
import type { NoteRecord } from './storage/NoteStore.ts';

const EMPTY: RichDocument = { type: 'doc', content: [{ type: 'paragraph' }] };

/**
 * What one person may be told about a note, and the only place where the text of a note is put into anything that leaves the server. Before the reveal everybody but the author gets the region and the place of a note, never its text and never its stack. The author gets the text of their own note but not its stack either, because a cluster would tell what the others wrote. After the reveal everybody gets the text and the stack. The result never says who wrote the note.
 *
 * `owns` is true when the person proved, in the very request that is being answered, that they hold the key of the note. Nothing remembers that proof afterwards.
 *
 * An action that an earlier retro handed on is the one exception to the hiding. It is carried, so its text was public when that retro closed, and it is not private writing of anybody in this retro: it is shown from the first phase, with no stack because a copy has none. Only the server sets the count of retros that an action has been carried through, and a note that somebody writes starts at zero, so no new note is ever shown early.
 */
export function viewOf(note: NoteRecord, phase: Phase | undefined, owns: boolean): NoteView {
  const { id, region, x, y } = note;
  if (phase === undefined) {return { id, region, x, y, hidden: true };}
  const revealed = notesRevealed(phase);
  const carried = note.timesCarried > 0;
  // What leaves the server is checked against the allow list again, so that a stored document that was edited by hand never reaches a browser.
  if (revealed || owns || carried) {
    return {
      id, region, x, y, hidden: false, stackId: revealed ? note.stackId : null, content: readDocument(note.content, 'note') ?? EMPTY,
      owner: note.responsible, carried: note.timesCarried, review: note.reviewStatus,
    };
  }
  return { id, region, x, y, hidden: true };
}
