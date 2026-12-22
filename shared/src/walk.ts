import type { Floor, Point } from './path.ts';
import { WALK_SPEED } from './protocol.ts';

/** The longest frame that is walked in full. A tab that was in the background reports far more, and the server would not grant that much distance. */
export const MAX_FRAME_SECONDS = 0.25;
/** The frame rate that the longest stretch assumes at the least. */
const MIN_FRAME_RATE = 30;
/** The longest stretch walked in one go. At walking speed it is under 4 pixels, which is less than the thinnest solid, so no step can pass through one. */
export const MAX_SUBSTEP_SECONDS = 1 / MIN_FRAME_RATE;

/** The time to walk for a frame that took this many milliseconds, which is never negative and never more than a quarter of a second. */
export function frameSeconds(milliseconds: number): number {
  if (!Number.isFinite(milliseconds)) {return 0;}
  return Math.min(Math.max(milliseconds, 1), MAX_FRAME_SECONDS * 1000) / 1000;
}

/**
 * Walks with the keys, in the direction of `(dx, dy)`, for the given time. The distance depends on the time alone, so every direction covers the same ground. A long frame is split into short stretches so that the floor is checked all along the way.
 */
export function walkKeys(floor: Floor, from: Point, dx: number, dy: number, seconds: number, trail?: Point[]): Point {
  const length = Math.hypot(dx, dy);
  if (length === 0) {return from;}
  const stretches = Math.max(1, Math.ceil(seconds / MAX_SUBSTEP_SECONDS));
  const step = (WALK_SPEED * seconds) / stretches;
  let at = from;
  for (let index = 0; index < stretches; index += 1) {
    at = floor.slide(at, (dx / length) * step, (dy / length) * step);
    trail?.push(at);
  }
  return at;
}

/**
 * Where a walk along a path gets to, and what is left of the path. The distance that remains after a point carries on to the next one, so corners cost no time. The points where the route turns are added to `trail`.
 */
export function walkPath(from: Point, path: readonly Point[], seconds: number, trail?: Point[]): { position: Point; path: Point[] } {
  let left = WALK_SPEED * seconds;
  let at = from;
  let index = 0;
  while (index < path.length) {
    const target = path[index];
    const dx = target.x - at.x;
    const dy = target.y - at.y;
    const distance = Math.hypot(dx, dy);
    if (distance > left) {
      at = { x: at.x + (dx / distance) * left, y: at.y + (dy / distance) * left };
      break;
    }
    left -= distance;
    at = target;
    trail?.push(at);
    index += 1;
  }
  return { position: at, path: path.slice(index) };
}

/**
 * The positions to tell the server about a walk from the last one reported. A straight line that touches nothing needs only the end, which is all the server checks. When a frame was long enough to slide around a corner, the straight line cuts it, so the stretches walked go one by one and each can be checked on its own.
 */
export function reportRoute(floor: Floor, last: Point, trail: readonly Point[], end: Point): Point[] {
  if (floor.isClear(last, end)) {return [end];}
  return [...trail, end];
}
