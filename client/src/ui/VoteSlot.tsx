import { zoneSpot } from '@retroquack/shared';
import { useCallback } from 'react';
import { spreadSeed } from '../net/useVote.ts';
import { useNotes } from '../net/useNotes.ts';
import { useOffice, useRoom } from './OfficeContext.tsx';
import { VotePanel } from './VotePanel.tsx';

/** The panel of the vote on show, over the office or inside the board, which keeps everything outside it out of reach while it is open. */
export function VoteSlot({ placement }: Readonly<{ placement: 'office' | 'board' }>) {
  const { session, bridge } = useOffice();
  const { retro, facilitating, voted, standing, present } = useRoom();
  const { vote } = retro;
  const noteId = vote?.noteIds.length === 1 ? vote.noteIds[0] : undefined;
  // The text of the note that a vote about one note is about. The panel reads only that text, so it is not drawn for a change of any other note.
  const subject = useNotes(session.notes, (state) => (noteId === undefined ? null : (state.notes.find((note) => !note.hidden && note.id === noteId)?.text ?? null)));
  const voteId = vote?.id;
  const optionCount = vote?.options.length ?? 0;
  const cast = useCallback((option: number) => session.castVote(voteId ?? '', option), [session, voteId]);
  const go = useCallback((option: number) => bridge.emit('walkTo', zoneSpot(optionCount, option, spreadSeed(session.id))), [bridge, session, optionCount]);
  const end = useCallback(() => session.endVote(), [session]);
  const dismiss = useCallback(() => session.dismissVote(), [session]);
  if (!vote) {return null;}
  return (
    <VotePanel
      vote={vote}
      placement={placement}
      facilitating={facilitating}
      voted={voted}
      standing={standing}
      present={present}
      subject={subject}
      onCast={cast}
      onGo={go}
      onEnd={end}
      onDismiss={dismiss}
    />
  );
}
