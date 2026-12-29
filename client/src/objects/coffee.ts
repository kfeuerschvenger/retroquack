import { COFFEE_INTERVAL_MS } from '@retroquack/shared';
import type { OfficeSession } from '../net/session.ts';
import { formatClock } from '../net/useRetro.ts';
import { es } from '../ui/es.ts';

/** What decides whether a cup can be had: focus mode and the wait of this connection. */
export interface CoffeeState {
  focus: boolean;
  waitEndsAt: number;
}

export function coffeeState({ state, coffeeWait }: OfficeSession): CoffeeState {
  return { focus: state.chaos?.focus ?? false, waitEndsAt: coffeeWait.get() };
}

/** Why the coffee machine serves nothing at a time of the server, in the words of its label, or null when it serves a cup. */
export function coffeeRefusal({ focus, waitEndsAt }: CoffeeState, now: number): string | null {
  if (focus) {return es.chaos.refused.focus;}
  // The clock of the server is measured again now and then, which must never show more than the whole wait.
  return now < waitEndsAt ? es.coffee.waiting(formatClock(Math.min(waitEndsAt - now, COFFEE_INTERVAL_MS))) : null;
}

/** What the label of the machine says: the cups that work, followed by why it serves nothing or by what using it does. */
export function coffeeWords(cups: number, refusal: string | null): { action: string; refusal: string | null } {
  const had = cups > 0 ? `${es.coffee.cups(cups)}. ` : '';
  return { action: `${had}${es.objects.coffee.action}`, refusal: refusal && `${had}${refusal}` };
}
