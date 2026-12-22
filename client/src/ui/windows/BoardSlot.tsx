import { notesRevealed, type Region } from '@retroquack/shared';
import { AnimatePresence } from 'motion/react';
import { useCallback, useMemo, type ReactNode } from 'react';
import { useNotes } from '../../net/useNotes.ts';
import { BoardWindow } from '../BoardWindow.tsx';
import { HintCard } from '../HintCard.tsx';
import { NoteNotice } from '../NoteNotice.tsx';
import { NotesLayer } from '../NotesLayer.tsx';
import { useOffice, useRoom } from '../OfficeContext.tsx';
import { SpotlightNote } from '../SpotlightNote.tsx';
import { useRevealTurn } from '../useRevealTurn.ts';
import { voteTallies } from '../voteTallies.ts';
import { VoteSlot } from '../VoteSlot.tsx';
import type { WindowSlot } from '../windows.ts';

/** The retro board. It is the one window that holds the notes, which reach the interface through the book of the session and nowhere else. */
export function BoardSlot({ open, from, onClose, onFiled }: Readonly<WindowSlot>) {
  const { session, hints } = useOffice();
  const { retro, facilitating } = useRoom();
  const book = session.notes;
  const state = useNotes(book, (current) => current);
  const { phase } = retro;
  const turning = useRevealTurn(phase !== null && notesRevealed(phase), state.notes);
  const tallies = useMemo(() => voteTallies(retro.vote), [retro.vote]);
  const spotlit = state.spotlight && state.notes.find((note) => note.id === state.spotlight?.id);
  const spotlightId = state.spotlight?.id ?? null;
  const { notes } = state;

  const noteWritten = useCallback(() => hints.dismiss('note'), [hints]);
  const expandRegion = useCallback((region: Region | null) => session.expandRegion(region), [session]);
  const askAbout = useCallback(
    (ask: boolean) => {
      if (spotlit) {book.spotlight(spotlit.id, ask);}
    },
    [book, spotlit],
  );
  const closeSpotlight = useCallback(() => book.spotlight(null, false), [book]);
  const dismissProblem = useCallback(() => book.dismissProblem(), [book]);

  const renderNotes = useCallback(
    (region: Region): ReactNode =>
      phase && (
        <NotesLayer
          region={region}
          phase={phase}
          notes={notes.filter((note) => note.region === region)}
          book={book}
          facilitating={facilitating}
          spotlightId={spotlightId}
          turning={turning}
          tallies={tallies}
          onWritten={noteWritten}
        />
      ),
    [phase, notes, book, facilitating, spotlightId, turning, tallies, noteWritten],
  );

  return (
    <BoardWindow
      open={open}
      board={from}
      retro={retro}
      facilitating={facilitating}
      onExpand={expandRegion}
      renderNotes={renderNotes}
      hint={<AnimatePresence>{hints.current === 'note' && <HintCard key="note" id="note" placement="board" onSkip={hints.dismiss} onSkipAll={hints.skipAll} />}</AnimatePresence>}
      overlay={
        <>
          {state.spotlight && spotlit && <SpotlightNote spotlight={state.spotlight} note={spotlit} facilitating={facilitating} onAsk={askAbout} onClose={closeSpotlight} />}
          <NoteNotice problem={state.problem} onDismiss={dismissProblem} />
          <VoteSlot placement="board" />
        </>
      }
      onClose={onClose}
      onFiled={onFiled}
    />
  );
}
