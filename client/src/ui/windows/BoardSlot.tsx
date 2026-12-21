import { notesRevealed, type Region } from '@retroquack/shared';
import { AnimatePresence } from 'motion/react';
import type { ReactNode } from 'react';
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
export function BoardSlot({ open, from, onClose, onFiled }: WindowSlot) {
  const { session, hints } = useOffice();
  const { retro, facilitating } = useRoom();
  const book = session.notes;
  const state = useNotes(book, (current) => current);
  const { phase } = retro;
  const turning = useRevealTurn(phase !== null && notesRevealed(phase), state.notes);
  const tallies = voteTallies(retro.vote);
  const spotlit = state.spotlight && state.notes.find((note) => note.id === state.spotlight?.id);

  const renderNotes = (region: Region): ReactNode =>
    phase && (
      <NotesLayer
        region={region}
        phase={phase}
        notes={state.notes.filter((note) => note.region === region)}
        book={book}
        facilitating={facilitating}
        spotlightId={state.spotlight?.id ?? null}
        turning={turning}
        tallies={tallies}
        onWritten={() => hints.dismiss('note')}
      />
    );

  return (
    <BoardWindow
      open={open}
      board={from}
      retro={retro}
      facilitating={facilitating}
      onExpand={(region) => session.expandRegion(region)}
      renderNotes={renderNotes}
      hint={<AnimatePresence>{hints.current === 'note' && <HintCard key="note" id="note" placement="board" onSkip={hints.dismiss} onSkipAll={hints.skipAll} />}</AnimatePresence>}
      overlay={
        <>
          {state.spotlight && spotlit && (
            <SpotlightNote
              spotlight={state.spotlight}
              note={spotlit}
              facilitating={facilitating}
              onAsk={(ask) => book.spotlight(spotlit.id, ask)}
              onClose={() => book.spotlight(null, false)}
            />
          )}
          <NoteNotice problem={state.problem} onDismiss={() => book.dismissProblem()} />
          <VoteSlot placement="board" />
        </>
      }
      onClose={onClose}
      onFiled={onFiled}
    />
  );
}
