import { notesRevealed, type NoteView, type Phase, type TextDocument } from '@retroquack/shared';
import type { NoteRecord } from './storage/NoteStore.ts';

/**
 * What one person may be told about a note, and the only place where the text of a note is put into anything that leaves the server. Before the reveal everybody but the author gets the region and the place of a note, never its text and never its stack. The author gets the text of their own note but not its stack either, because a cluster would tell what the others wrote. After the reveal everybody gets the text and the stack. The result never says who wrote the note.
 *
 * `owns` is true when the person proved, in the very request that is being answered, that they hold the key of the note. Nothing remembers that proof afterwards.
 */
export function viewOf(note: NoteRecord, phase: Phase | undefined, owns: boolean): NoteView {
  const { id, region, x, y } = note;
  if (phase === undefined) return { id, region, x, y, hidden: true };
  const revealed = notesRevealed(phase);
  if (revealed || owns) return { id, region, x, y, hidden: false, stackId: revealed ? note.stackId : null, content: note.content as TextDocument };
  return { id, region, x, y, hidden: true };
}
