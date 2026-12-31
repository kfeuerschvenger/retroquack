import { CHAIRS, RESIDENT_DUCK_ID, type OfficeRoomState } from '@retroquack/shared';
import type { ObjectId } from '../bridge/officeBridge.ts';
import type { ResponseName } from './responses.ts';

/** A response that the shared state asks for. */
export interface Cue {
  id: ObjectId;
  response: ResponseName;
}

/** What of the shared state the responses come from. */
interface Seen {
  /** The running event of the red button, or null while the room has not sent its chaos. */
  event: string | null;
  ducks: ReadonlySet<string>;
  cups: ReadonlyMap<string, number>;
  riders: ReadonlyMap<ObjectId, string>;
}

function look({ chaos, ducks, people, chairs }: OfficeRoomState): Seen {
  return {
    event: chaos?.event ?? null,
    ducks: new Set([...ducks].filter(([id, duck]) => !duck.rain && id !== RESIDENT_DUCK_ID).map(([id]) => id)),
    cups: new Map([...people].map(([id, person]) => [id, person.coffee ?? 0])),
    riders: new Map(CHAIRS.flatMap(({ id }) => {
      const chair = chairs?.get(id);
      return chair ? [[id, chair.rider] as const] : [];
    })),
  };
}

/** Somebody else has one more cup. Who drinks hears of their own cup from the server, also of one that changes no count. */
function served(before: Seen, after: Seen, me: string): boolean {
  return [...after.cups].some(([id, cups]) => id !== me && cups > (before.cups.get(id) ?? Number.POSITIVE_INFINITY));
}

function mounted(before: Seen, after: Seen): Cue[] {
  return [...after.riders]
    .filter(([id, rider]) => rider !== '' && before.riders.has(id) && before.riders.get(id) !== rider)
    .map(([id]) => ({ id, response: 'dip' as const }));
}

function changes(before: Seen, after: Seen, me: string): Cue[] {
  const cues = mounted(before, after);
  if (before.event === '' && after.event) {cues.push({ id: 'redButton', response: 'press' });}
  if ([...after.ducks].some((id) => !before.ducks.has(id))) {cues.push({ id: 'duckCrate', response: 'pop' });}
  if (served(before, after, me)) {cues.push({ id: 'coffee', response: 'serve' });}
  return cues;
}

/**
 * Reads the shared state for what just happened. It only compares with what it saw before, so who enters, or comes back after `forget`, is told nothing of what had already happened.
 */
export class ResponseCues {
  private seen: Seen | null = null;

  read(state: OfficeRoomState, me: string): Cue[] {
    const after = look(state);
    const before = this.seen;
    this.seen = after;
    return before ? changes(before, after, me) : [];
  }

  /** What happens from now on is compared with the next state, whatever it holds. */
  forget(): void {
    this.seen = null;
  }
}
