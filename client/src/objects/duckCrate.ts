import { DUCK_RELEASE_INTERVAL_MS, isPhase, isPrivateWriting, type OfficeRoomState } from '@retroquack/shared';
import { formatClock } from '../net/useRetro.ts';
import { es } from '../ui/es.ts';

/** What decides whether a duck can be released: what the shared state holds, and the wait of this connection. */
export interface CrateState {
  focus: boolean;
  goose: boolean;
  phase: string;
  waitEndsAt: number;
}

export function crateState({ chaos, goose, retro }: OfficeRoomState, waitEndsAt: number): CrateState {
  return { focus: chaos?.focus ?? false, goose: goose?.present ?? false, phase: retro?.phase ?? '', waitEndsAt };
}

/** Why the crate does nothing at a time of the server, in the words of its label, or null when it releases a duck. The server decides, and this only says what it will answer. */
export function releaseRefusal({ focus, goose, phase, waitEndsAt }: CrateState, now: number): string | null {
  if (focus) {return es.chaos.refused.focus;}
  if (isPhase(phase) && isPrivateWriting(phase)) {return es.chaos.refused.writing;}
  if (goose) {return es.chaos.refused.goose;}
  // The clock of the server is measured again now and then, which must never show more than the whole wait.
  return now < waitEndsAt ? es.chaos.refused.waiting(formatClock(Math.min(waitEndsAt - now, DUCK_RELEASE_INTERVAL_MS))) : null;
}
