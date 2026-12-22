import { useEffect, useState } from 'react';

/** How long the turn lasts on screen, with a margin over its 300 ms. */
export const TURN_MS = 400;
/**
 * How long the board waits for the text of the notes of others after the reveal before it turns anyway. The server sends the notes as soon as the phase changes, so on a healthy connection they arrive within a round trip, a few hundred milliseconds at most. A second and a half covers a slow one and still reads as a reveal and not as a stall, and a lost message cannot hold the board face down for longer.
 */
export const TURN_WAIT_MS = 1500;

/**
 * Whether the notes of the whole board are turning over from the duck to their text. It is decided for the board and not for each region, because a region of only this person's notes is readable the moment the phase changes, and one that turned before the others would show which notes are this person's. It starts when the reveal has happened and no note of the board is hidden, or after `TURN_WAIT_MS` if some still are. A board that is opened after the reveal does not turn.
 */
export function useRevealTurn(revealed: boolean, notes: readonly { hidden: boolean }[]): boolean {
  const readable = revealed && notes.every((note) => !note.hidden);
  const [wasRevealed, setWasRevealed] = useState(revealed);
  // The reveal happened and the board has not turned for it yet.
  const [waiting, setWaiting] = useState(false);
  const [turning, setTurning] = useState(false);

  if (revealed !== wasRevealed) {
    setWasRevealed(revealed);
    setWaiting(revealed);
  }
  if (waiting && readable) {
    setWaiting(false);
    setTurning(true);
  }

  useEffect(() => {
    if (!waiting) {return undefined;}
    const timer = setTimeout(() => {
      setWaiting(false);
      setTurning(true);
    }, TURN_WAIT_MS);
    return () => clearTimeout(timer);
  }, [waiting]);

  useEffect(() => {
    if (!turning) {return undefined;}
    const timer = setTimeout(() => setTurning(false), TURN_MS);
    return () => clearTimeout(timer);
  }, [turning]);

  return turning;
}
