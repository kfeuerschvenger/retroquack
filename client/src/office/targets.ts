import type { Point } from '@retroquack/shared';
import { declarationOf, isWindowObject, runAction, usableNow, type ObjectContext, type ObjectId } from '../objects/registry.ts';
import type { Target } from './errand.ts';
import { REACH } from './reach.ts';

/** How close to the spot of an object a walk to it goes on to, so that the person stands in front of the thing that they use and not of its neighbour. */
export const STAND_DISTANCE = 20;
/** How close a person has to be to a thing that they get on, so that getting on shows no jump. */
export const CONTACT_DISTANCE = 3;
/** How close a character must be to poke a duck. It is wider than the reach of an object, so that a bird on the move is easy to poke. */
export const DUCK_REACH = 120;
/** How long a person goes after a duck before they let it be. */
export const DUCK_PATIENCE_MS = 6000;

/** What the office knows about an object that is used. */
export interface UsedObject {
  item: { readonly spot: Point; open: () => void };
  /** Turns the person towards the object. */
  face: () => void;
}

/** An object of the office as something to walk to and use. */
export function objectTarget(id: ObjectId, { item, face }: UsedObject, context: ObjectContext): Target {
  const { session, bridge } = context;
  const { taken, contact } = declarationOf(id);
  return {
    key: id,
    object: id,
    reach: REACH,
    near: contact ? CONTACT_DISTANCE : REACH,
    stop: contact ? CONTACT_DISTANCE : STAND_DISTANCE,
    spot: () => (taken?.(session) ? null : item.spot),
    why: () => taken?.(session) ?? null,
    ready: () => usableNow(id, session),
    use: () => {
      const usable = usableNow(id, session);
      // Whoever gets on a thing is on it, with nothing to turn to.
      if (usable && !contact) {face();}
      // The office shows the open picture of a window object when it hears that its window opens.
      if (isWindowObject(id)) {
        bridge.emit('open', id);
        return;
      }
      if (usable) {item.open();}
      runAction(id, context);
    },
  };
}

/** A duck as something to walk to and poke. `floor` answers where it is, or null when it is gone or cannot be poked. */
export function duckTarget(id: string, floor: () => Point | null, poke: (at: Point) => void): Target {
  return {
    key: `duck:${id}`,
    reach: DUCK_REACH,
    patienceMs: DUCK_PATIENCE_MS,
    spot: floor,
    ready: () => true,
    use: () => {
      const at = floor();
      if (at) {poke(at);}
    },
  };
}
