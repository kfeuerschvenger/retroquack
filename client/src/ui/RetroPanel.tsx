import { reviewingActions, type ReadyMark } from '@retroquack/shared';
import { useCallback, useMemo, useState } from 'react';
import { useNotes } from '../net/useNotes.ts';
import type { RetroView } from '../net/useRetro.ts';
import { FacilitatorControl } from './FacilitatorControl.tsx';
import { useInputLock, useOffice, useRoom } from './OfficeContext.tsx';
import { RetroBar } from './RetroBar.tsx';
import { RetroControls, type RetroActions } from './RetroControls.tsx';
import type { VoteNote } from './VoteDialog.tsx';

const sameNotes = (a: readonly VoteNote[], b: readonly VoteNote[]) =>
  a.length === b.length &&
  a.every((note, index) => {
    const other = b[index];
    return other?.id === note.id && other.text === note.text;
  });

interface Props {
  /** Whether taking the role could not open a retro, which is worth saying until one is open. */
  openFailed: boolean;
}

/** The bar of the retro and, for the facilitator, its controls. */
export function RetroPanel({ openFailed }: Readonly<Props>) {
  const { session } = useOffice();
  const { retro, facilitating, online } = useRoom();
  const mark = useCallback((ready: ReadyMark | 'none') => session.markReady(ready), [session]);
  return (
    <RetroBar retro={retro} now={session.serverNow} onMark={mark} facilitating={facilitating} online={online}>
      {facilitating && <FacilitatorTools retro={retro} openFailed={openFailed} />}
    </RetroBar>
  );
}

/** The controls of the facilitator. They read the notes themselves, so only the facilitator pays for a change in them. */
function FacilitatorTools({ retro, openFailed }: Readonly<{ retro: RetroView; openFailed: boolean }>) {
  const { session } = useOffice();
  const { focus } = useRoom();
  const [busy, setBusy] = useState(false);
  useInputLock(busy);
  const setFocus = useCallback((on: boolean) => session.setFocus(on), [session]);
  const actions = useMemo<RetroActions>(
    () => ({
      onStartVote: (request) => session.startVote(request),
      onCreate: () => session.createRetro(),
      onEdit: (title, subtitle, sprint) => session.editRetro(title, subtitle, sprint),
      onDiscard: () => session.discardRetro(),
      onMove: (from, direction) => session.moveRetro(from, direction),
      onClose: () => session.closeRetro(),
      onStartTimer: (minutes) => session.startTimer(minutes),
      onAddTime: (minutes) => session.addTime(minutes),
      onStopTimer: () => session.stopTimer(),
    }),
    [session],
  );
  const closing = reviewingActions(retro.phase);
  // The notes that a vote may be about are the ones that this person can read.
  const voteNotes = useNotes(session.notes, (state) => state.notes.filter((note) => !note.hidden).map((note) => ({ id: note.id, text: note.text })), sameNotes);
  /** The closing review decides about every action before the retro closes. */
  const unreviewed = useNotes(session.notes, (state) => (closing ? state.notes.filter((note) => note.region === 'actions' && note.review === null).length : 0));
  return (
    <RetroControls retro={retro} voteNotes={voteNotes} onBusy={setBusy} openFailed={openFailed} unreviewed={unreviewed} focus={focus} onSetFocus={setFocus} {...actions} />
  );
}

/** The role of facilitator, which anybody may take with the key and the holder may hand over or drop. */
export function FacilitatorPanel({ onOpenFailed }: Readonly<{ onOpenFailed: (failed: boolean) => void }>) {
  const { session } = useOffice();
  const { roster } = useRoom();
  const [busy, setBusy] = useState(false);
  useInputLock(busy);
  const claim = useCallback(
    async (key: string) => {
      const answer = await session.claimFacilitator(key);
      onOpenFailed(answer.ok && answer.retroFailed === true);
      return answer;
    },
    [session, onOpenFailed],
  );
  const handOver = useCallback((to: string) => session.handOverFacilitator(to), [session]);
  const drop = useCallback(() => session.dropFacilitator(), [session]);
  return <FacilitatorControl roster={roster} myId={session.id} onClaim={claim} onHandOver={handOver} onDrop={drop} onBusy={setBusy} />;
}
