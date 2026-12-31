import { CHAIR_RIDE_INTERVAL_MS, CHAIRS, chairRiddenBy, type Chair, type ChairId } from '@retroquack/shared';
import type { OfficeSession } from '../net/session.ts';
import { formatClock } from '../net/useRetro.ts';
import { chairFrame } from '../office/chairSheet.ts';
import { es } from '../ui/es.ts';
import type { ObjectContext, ObjectDeclaration } from './registry.ts';

/** What decides whether this person can get on or off one chair. */
export interface ChairUse {
  focus: boolean;
  /** Who rides this chair, or an empty text while it is free. */
  rider: string;
  me: string;
  /** Whether this person sits on another chair. */
  elsewhere: boolean;
  waitEndsAt: number;
}

export function chairUse({ state, id, rideWait }: OfficeSession, chair: ChairId): ChairUse {
  const ridden = chairRiddenBy(state.chairs, id);
  return { focus: state.chaos?.focus ?? false, rider: state.chairs?.get(chair)?.rider ?? '', me: id, elsewhere: ridden !== undefined && ridden !== chair, waitEndsAt: rideWait.get() };
}

/** Whether somebody else sits on the chair. */
export const chairTaken = ({ rider, me }: Pick<ChairUse, 'rider' | 'me'>): boolean => rider !== '' && rider !== me;

/** Why this person cannot get on a chair that is not theirs, apart from focus mode and the wait: somebody else has it, or they sit on another. */
function occupied({ rider, me, elsewhere }: ChairUse): string | null {
  if (chairTaken({ rider, me })) {return es.chair.taken;}
  return elsewhere ? es.chair.another : null;
}

const waiting = (waitEndsAt: number, now: number): string | null => (now < waitEndsAt ? es.chair.waiting(formatClock(Math.min(waitEndsAt - now, CHAIR_RIDE_INTERVAL_MS))) : null);

/** Why using the chair would do nothing at a time of the server, in the words of its label, or null when the person can get on, or off their own ride. */
export function chairRefusal(use: ChairUse, now: number): string | null {
  if (use.focus) {return es.chaos.refused.focus;}
  if (use.rider === use.me) {return null;}
  return occupied(use) ?? waiting(use.waitEndsAt, now);
}

/** What using the chair does for this person. */
export const chairAction = ({ rider, me }: ChairUse): string => (rider === me ? es.chair.mine : es.objects.chair.action);

/** A server without a list of chairs has none to get on, and a message that names one would cost the connection. */
const refused = (session: OfficeSession, chair: ChairId, use = chairUse(session, chair)): boolean => !session.state.chairs?.get(chair) || chairRefusal(use, session.serverNow()) !== null;

/** The rider gets off, and somebody else gets on when the label says that they can. */
const ride = (chair: ChairId) => ({ session }: ObjectContext): void => {
  const use = chairUse(session, chair);
  if (!refused(session, chair, use)) {session.ride(use.rider !== session.id, chair);}
};

/** What the label of a chair says once somebody else is on it, or null while nobody is. */
function takenFrom(session: OfficeSession, chair: ChairId): string | null {
  const use = chairUse(session, chair);
  return chairTaken(use) ? chairRefusal(use, session.serverNow()) : null;
}

/** What the office knows about one chair as an object. All chairs share their words, their arrow and their rules, and each has its own picture and colour. */
const declarationOfChair = ({ id, row }: Chair): ObjectDeclaration => ({
  sprites: { closed: 'chairs', frame: chairFrame(row, 'down') },
  label: { ...es.objects.chair, detail: es.chair.colours[id] },
  use: { kind: 'action', run: ride(id) },
  ready: (session) => !refused(session, id),
  attention: 'untilUsed',
  kind: 'chair',
  contact: true,
  taken: (session) => takenFrom(session, id),
  shadow: 30,
  // The frame of a chair is a whole tile, and the chair fills three quarters of it.
  castHeight: 24,
});

export const CHAIR_OBJECTS = Object.fromEntries(CHAIRS.map((chair) => [chair.id, declarationOfChair(chair)])) as Record<ChairId, ObjectDeclaration>;
