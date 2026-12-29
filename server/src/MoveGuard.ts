import { WALK_SPEED, type Floor, type Point } from '@retroquack/shared';

/** Extra speed that absorbs clocks that do not agree. */
const TOLERANCE = 1.15;
/** Seconds of walking that a connection may catch up after a pause in the network. */
const RESERVE_SECONDS = 1.5;
const RESERVE = WALK_SPEED * RESERVE_SECONDS;
/** A step this short cannot cross any furniture, so it needs no path. */
const SHORT_STEP = 12;

/**
 * Decides whether a reported move is possible. Distance is earned with time, so late messages that arrive together are fine and a jump across the room is not.
 */
export class MoveGuard {
  private readonly floor: Floor;
  /** The last accepted position, exact. The shared state rounds it. */
  position: Point;
  private budget = RESERVE;
  private last: number;

  constructor(floor: Floor, start: Point, now: number) {
    this.floor = floor;
    this.position = start;
    this.last = now;
  }

  /** Returns whether the character may be at the target, and remembers it when so. `factor` is how much faster than usual this person walks now. */
  accept(target: Point, now: number, factor = 1): boolean {
    // The limit follows the factor, so what was earned at a faster walk is lost as soon as it ends.
    this.budget = Math.min(RESERVE * factor, this.budget + ((now - this.last) / 1000) * WALK_SPEED * factor * TOLERANCE);
    this.last = now;
    if (!this.floor.isFree(target.x, target.y)) {return false;}
    const length = this.walkingDistance(target);
    if (length > this.budget) {return false;}
    this.budget -= length;
    this.position = target;
    return true;
  }

  private walkingDistance(target: Point): number {
    const straight = Math.hypot(target.x - this.position.x, target.y - this.position.y);
    // Too far in any case. Answering now avoids a costly path search that a client could ask for again and again.
    if (straight > this.budget) {return Infinity;}
    if (straight <= SHORT_STEP || this.floor.isClear(this.position, target)) {return straight;}
    let from = this.position;
    let length = 0;
    const path = this.floor.findPath(from, target);
    for (const point of path) {
      length += Math.hypot(point.x - from.x, point.y - from.y);
      from = point;
    }
    return path.length > 0 ? length : Infinity;
  }
}
