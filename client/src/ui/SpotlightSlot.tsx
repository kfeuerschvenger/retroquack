import { useCallback } from 'react';
import { useNotes } from '../net/useNotes.ts';
import { needsSpotlightNotice } from './noticeRules.ts';
import { useOffice, useRoom } from './OfficeContext.tsx';
import { SpotlightNotice } from './SpotlightNotice.tsx';

/** The notice that a note is on show on the board, for somebody who has the board closed. It reads only whether there is such a note, so a note that moves does not draw it again. */
export function SpotlightSlot({ boardOpen }: Readonly<{ boardOpen: boolean }>) {
  const { session, windows } = useOffice();
  const { facilitating } = useRoom();
  const spotlit = useNotes(session.notes, (state) => Boolean(state.spotlight && state.notes.some((note) => note.id === state.spotlight?.id)));
  const openBoard = useCallback(() => windows.open('board'), [windows]);
  return <SpotlightNotice active={needsSpotlightNotice(spotlit, facilitating)} boardOpen={boardOpen} onOpen={openBoard} />;
}
