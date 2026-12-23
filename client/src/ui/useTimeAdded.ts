import { useEffect, useState } from 'react';

/** How long the added minutes stay on screen, which covers the rise of the style sheet. */
const SHOWN_MS = 1000;
const MINUTE_MS = 60_000;
export interface Added {
  /** Tells two additions apart, so that the second one rises again. */
  serial: number;
  minutes: number;
}

interface Seen {
  retroId: string;
  endsAt: number;
  online: boolean;
}

/** Whether the same running timer of the same retro now ends later, with the connection up before and after. */
function wasExtended(before: Seen, after: Seen): boolean {
  if (!before.online || !after.online || before.retroId !== after.retroId) {return false;}
  return before.endsAt > 0 && after.endsAt > before.endsAt;
}

/**
 * The minutes that were just added to a running timer, or null. It is read from the end of the timer moving forward, so that everybody sees it and not only who pressed the button. A timer that ran out counts from now, which is why the minutes are measured from the later of the old end and the present. What changed while the connection was down only sets where to compare from, since it may be old or be another timer.
 */
export function useTimeAdded(retroId: string, endsAt: number, now: () => number, online: boolean): Added | null {
  const [seen, setSeen] = useState({ retroId, endsAt, online });
  const [added, setAdded] = useState<Added | null>(null);
  // Adjusted while rendering, as React advises for state that follows a change of its input.
  if (seen.retroId !== retroId || seen.endsAt !== endsAt || seen.online !== online) {
    setSeen({ retroId, endsAt, online });
    const minutes = wasExtended(seen, { retroId, endsAt, online }) ? Math.round((endsAt - Math.max(seen.endsAt, now())) / MINUTE_MS) : 0;
    if (minutes > 0) {setAdded({ serial: endsAt, minutes });}
  }
  useEffect(() => {
    if (!added) {return undefined;}
    const timer = setTimeout(() => setAdded(null), SHOWN_MS);
    return () => clearTimeout(timer);
  }, [added]);
  return added;
}
