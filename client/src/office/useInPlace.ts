import type { Point } from '@retroquack/shared';
import { declarationOf, runAction, usableNow, type ActionId, type ObjectContext } from '../objects/registry.ts';
import { REACH } from './reach.ts';

/** What the office knows about the object that is used and about who uses it. */
export interface InPlace {
  item: { spot: Point; open: () => void };
  at: Point;
  walkTo: (point: Point) => void;
}

/** An object is used where the person stands, unless it must be at hand and is not, in which case they walk to it. */
export function useInPlace(id: ActionId, { item, at, walkTo }: InPlace, context: ObjectContext): void {
  const usable = usableNow(id, context.session);
  if (usable && declarationOf(id).atHand && Math.hypot(item.spot.x - at.x, item.spot.y - at.y) >= REACH) {
    if (context.session.getConnection().online) {walkTo(item.spot);}
    return;
  }
  if (usable) {item.open();}
  runAction(id, context);
}
