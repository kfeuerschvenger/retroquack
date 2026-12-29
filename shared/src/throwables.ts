import { FLOOR_BOUNDS } from './layout.ts';
import type { Point } from './path.ts';

/** What can be thrown from the emote bar. */
export const THROW_KINDS = ['paper', 'tomato'] as const;
export type ThrowKind = (typeof THROW_KINDS)[number];

/** How often one connection may throw. */
export const THROW_INTERVAL_MS = 1500;
/** How far a throw reaches, from the feet of the thrower to the landing point, in world pixels. */
export const THROW_REACH = 320;
/** How many throws of the whole room may be in the air at once. */
export const THROW_IN_FLIGHT_MAX = 8;
/** How near the landing point a person must stand to be hit. */
export const THROW_HIT_DISTANCE = 18;
/** How long a throw is in the air, whatever its length. */
export const THROW_FLIGHT_MS = 600;
/** How long the person who was hit shows the splat. */
export const THROW_SPLAT_MS = 1000;

/** Whether a person standing at `from` may throw at `to`: a point of the floor within reach. */
export function canThrowAt(from: Point, to: Point): boolean {
  const onFloor = to.x >= FLOOR_BOUNDS.left && to.x <= FLOOR_BOUNDS.right && to.y >= FLOOR_BOUNDS.top && to.y <= FLOOR_BOUNDS.bottom;
  return onFloor && Math.hypot(to.x - from.x, to.y - from.y) <= THROW_REACH;
}
