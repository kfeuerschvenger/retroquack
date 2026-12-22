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

/** Coming near an object is when its hint becomes worth saying, but only while no window of an object is open. */
function shouldArm({ nearObject, windowOpen }: Situation, armed: boolean): boolean {
  return nearObject && !windowOpen && !armed;
}

/** The hints that what the person just did has answered: walking is the answer to the first hint, and opening a window is the answer to the second. */
function answeredHints({ hasMoved, windowOpen }: Situation, seen: readonly HintId[]): HintId[] {
  const answered: HintId[] = [];
  if (hasMoved && !seen.includes('move')) {answered.push('move');}
  if (windowOpen && hasMoved && !seen.includes('interact')) {answered.push('interact');}
  return answered;
}

/** The note hint belongs to a visit to the board where notes can be written, and it is not shown again once it was spent. */
function noteHintWanted({ notesEnabled, boardWriting }: Situation, seen: readonly HintId[]): boolean {
  return notesEnabled && boardWriting && !seen.includes('note');
}

/** The hint about walking shows once the office is drawn, until the person walks or retires it. */
function moveHintWanted({ ready, hasMoved }: Situation, seen: readonly HintId[]): boolean {
  return ready && !hasMoved && !seen.includes('move');
}

/** The hint about objects shows after the person came near one and has walked, until they open a window or retire it. */
function interactHintWanted({ hasMoved }: Situation, seen: readonly HintId[], armed: boolean): boolean {
  return armed && (hasMoved || seen.includes('move')) && !seen.includes('interact');
}

/** The one hint to show, in this order: the note hint, then none while a window is open, then the one about walking, then the one about objects. */
function hintToShow(situation: Situation, seen: readonly HintId[], armed: boolean, noteHint: boolean): HintId | null {
  if (noteHint) {return 'note';}
  if (situation.windowOpen) {return null;}
  if (moveHintWanted(situation, seen)) {return 'move';}
  return interactHintWanted(situation, seen, armed) ? 'interact' : null;
}

/**
 * Three hints in context: move, interact and write a note. Each shows at its moment, one at a time, and goes for good once it was acted on or skipped. A hint is remembered by this browser, and where storage is refused it stays gone for the rest of the visit.
 */
export function useHints(situation: Situation): Hints {
  const [seen, setSeen] = useState(recallSeenHints);
  // The hint about objects is armed by coming near one, and it stays until the person uses one.
  const [armed, setArmed] = useState(false);
  const [noteWasShown, setNoteWasShown] = useState(false);

  const retire = useCallback((ids: readonly HintId[]) => {
    setSeen((previous) => {
      const next = HINT_IDS.filter((id) => previous.includes(id) || ids.includes(id));
      return next.length === previous.length ? previous : next;
    });
  }, []);

  useEffect(() => {
    if (seen.length > 0) {rememberSeenHints(seen);}
  }, [seen]);

  // What follows from what the person just did is settled while rendering, so that a hint is never shown for one frame after it was answered.
  if (shouldArm(situation, armed)) {setArmed(true);}
  const answered = answeredHints(situation, seen);
  if (answered.length > 0) {retire(answered);}
  // The note hint belongs to a visit to the board, and a visit that showed it is the only one that does.
  const noteHint = noteHintWanted(situation, seen);
  if (noteHint !== noteWasShown) {
    setNoteWasShown(noteHint);
    if (!noteHint) {retire(['note']);}
  }

  const current = hintToShow(situation, seen, armed, noteHint);

  const dismiss = useCallback((id: HintId) => retire([id]), [retire]);
  const skipAll = useCallback(() => retire(HINT_IDS), [retire]);
  return { current, dismiss, skipAll };
}
