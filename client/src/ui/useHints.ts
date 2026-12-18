import { useCallback, useEffect, useState } from 'react';
import { HINT_IDS, recallSeenHints, rememberSeenHints, type HintId } from '../net/seenHints.ts';

/** What the hints need to know about what the person is doing. */
export interface Situation {
  /** The office is drawn, so there is something to move in. */
  ready: boolean;
  /** The person has walked at least once. */
  hasMoved: boolean;
  /** An object of the office can be used right now. */
  nearObject: boolean;
  /** A window of an object is open. */
  windowOpen: boolean;
  /** The board is open while people write privately, which is when a note can be written. */
  boardWriting: boolean;
  /** Notes can be written on the board. Until they can, the note hint stays unshown and unspent. */
  notesEnabled: boolean;
}

export interface Hints {
  /** The one hint to show now, or null. Never more than one. */
  current: HintId | null;
  /** Retires a hint for good. The notes of task 5 call it with `note` when the first one is written. */
  dismiss: (id: HintId) => void;
  /** Retires every hint for good. */
  skipAll: () => void;
}

/**
 * Three hints in context: move, interact and write a note. Each shows at its moment, one at a time, and goes for good once it was acted on or skipped. A hint is remembered by this browser, and where storage is refused it stays gone for the rest of the visit.
 */
export function useHints({ ready, hasMoved, nearObject, windowOpen, boardWriting, notesEnabled }: Situation): Hints {
  const [seen, setSeen] = useState(recallSeenHints);
  // Coming near an object is when its hint becomes worth saying, and it stays until the person uses one.
  const [armed, setArmed] = useState(false);
  const [noteWasShown, setNoteWasShown] = useState(false);

  const retire = useCallback((ids: readonly HintId[]) => {
    setSeen((previous) => {
      const next = HINT_IDS.filter((id) => previous.includes(id) || ids.includes(id));
      return next.length === previous.length ? previous : next;
    });
  }, []);

  useEffect(() => {
    if (seen.length > 0) rememberSeenHints(seen);
  }, [seen]);

  // What follows from what the person just did is settled while rendering, so that a hint is never shown for one frame after it was answered.
  if (nearObject && !windowOpen && !armed) setArmed(true);
  // Walking is the answer to the first hint, and opening a window is the answer to the second.
  if (hasMoved && !seen.includes('move')) retire(['move']);
  if (windowOpen && hasMoved && !seen.includes('interact')) retire(['interact']);
  // The note hint belongs to a visit to the board, and a visit that showed it is the only one that does.
  const noteHint = notesEnabled && boardWriting &&!seen.includes('note');
  if (noteHint !== noteWasShown) {
    setNoteWasShown(noteHint);
    if (!noteHint) retire(['note']);
  }

  let current: HintId | null = null;
  if (noteHint) current = 'note';
  else if (windowOpen) current = null;
  else if (ready && !hasMoved && !seen.includes('move')) current = 'move';
  else if (armed && (hasMoved || seen.includes('move')) && !seen.includes('interact')) current = 'interact';

  const dismiss = useCallback((id: HintId) => retire([id]), [retire]);
  const skipAll = useCallback(() => retire(HINT_IDS), [retire]);
  return { current, dismiss, skipAll };
}
