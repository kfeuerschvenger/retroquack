import { FLOOR_BOUNDS, OBSTACLES } from './layout.ts';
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

/** The most marks that stay on the floor of the room. A new one past it takes the place of the oldest. */
export const THROW_MARK_MAX = 40;
/** The bounces of a ball of paper after it lands: how long each takes, how high it jumps and how far it goes on, in world pixels. */
export const PAPER_BOUNCES = [
  { ms: 180, height: 7, distance: 8 },
  { ms: 120, height: 3, distance: 4 },
] as const;
/** How far a ball of paper goes on in all its bounces, in world pixels. */
export const PAPER_ROLL = PAPER_BOUNCES.reduce((sum, { distance }) => sum + distance, 0);

/** Where a throw comes to rest, which is where its mark lies: a tomato where it lands, and paper a little further on, the way it was going. */
export function restPoint(kind: ThrowKind, from: Point, to: Point): Point {
  if (kind !== 'paper') {return to;}
  const x = to.x + (to.x > from.x ? PAPER_ROLL : -PAPER_ROLL);
  return { x: Math.min(FLOOR_BOUNDS.right, Math.max(FLOOR_BOUNDS.left, x)), y: to.y };
}

/** Whether furniture stands on a point of the floor, which would hide a mark that lies there. */
export function isCovered({ x, y }: Point): boolean {
  return OBSTACLES.some((o) => x >= o.x && x <= o.x + o.width && y >= o.y && y <= o.y + o.height);
}

/** Whether a person standing at `from` may throw at `to`: a point of the floor within reach. */
export function canThrowAt(from: Point, to: Point): boolean {
  const onFloor = to.x >= FLOOR_BOUNDS.left && to.x <= FLOOR_BOUNDS.right && to.y >= FLOOR_BOUNDS.top && to.y <= FLOOR_BOUNDS.bottom;
  return onFloor && Math.hypot(to.x - from.x, to.y - from.y) <= THROW_REACH;
}
