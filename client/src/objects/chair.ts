import { CHAIR_RIDE_INTERVAL_MS } from '@retroquack/shared';
import type { OfficeSession } from '../net/session.ts';
import { formatClock } from '../net/useRetro.ts';
import { es } from '../ui/es.ts';

/** What decides whether this person can get on or off the chair. */
export interface ChairUse {
  focus: boolean;
  rider: string;
  me: string;
  waitEndsAt: number;
}

export function chairUse({ state, id, rideWait }: OfficeSession): ChairUse {
  return { focus: state.chaos?.focus ?? false, rider: state.chair?.rider ?? '', me: id, waitEndsAt: rideWait.get() };
}

/** Whether somebody else sits on the chair. */
export const chairTaken = ({ rider, me }: Pick<ChairUse, 'rider' | 'me'>): boolean => rider !== '' && rider !== me;

/** Why using the chair would do nothing at a time of the server, in the words of its label, or null when the person can get on, or off their own ride. */
export function chairRefusal({ focus, rider, me, waitEndsAt }: ChairUse, now: number): string | null {
  if (focus) {return es.chaos.refused.focus;}
  if (rider === me) {return null;}
  if (chairTaken({ rider, me })) {return es.chair.taken;}
  return now < waitEndsAt ? es.chair.waiting(formatClock(Math.min(waitEndsAt - now, CHAIR_RIDE_INTERVAL_MS))) : null;
}

/** What using the chair does for this person. */
export const chairAction = ({ rider, me }: ChairUse): string => (rider === me ? es.chair.mine : es.objects.chair.action);
