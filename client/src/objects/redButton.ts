import { isPhase, isPrivateWriting, type OfficeRoomState } from '@retroquack/shared';
import { formatClock } from '../net/useRetro.ts';
import { es } from '../ui/es.ts';

/** What decides whether the red button can be pressed, as the shared state holds it. */
export interface ButtonState {
  focus: boolean;
  event: string;
  restEndsAt: number;
  phase: string;
}

/** A room that has not sent its chaos yet has a button that is ready. */
export function buttonState({ chaos, retro }: OfficeRoomState): ButtonState {
  return { focus: chaos?.focus ?? false, event: chaos?.event ?? '', restEndsAt: chaos?.restEndsAt ?? 0, phase: retro?.phase ?? '' };
}

/** Why the red button does nothing at a time of the server, in the words of its label, or null when it can be pressed. The server decides, and this only says what it will answer. */
export function redButtonRefusal({ focus, event, restEndsAt, phase }: ButtonState, now: number): string | null {
  if (focus) {return es.chaos.refused.focus;}
  if (isPhase(phase) && isPrivateWriting(phase)) {return es.chaos.refused.writing;}
  if (event !== '') {return es.chaos.refused.running;}
  return now < restEndsAt ? es.chaos.refused.resting(formatClock(restEndsAt - now)) : null;
}
