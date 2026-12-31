import type { Point } from '@retroquack/shared';
import type { ObjectId, Refusal } from '../bridge/officeBridge.ts';
import { isWithin, stopWithin } from './reach.ts';

/** The least time between two routes to the same thing, which keeps the path finding off most frames. */
export const REPLAN_MS = 250;
/** How far a thing has to move from where the route was worked out for before it is worked out again. */
export const REPLAN_SHIFT = 4;
/** How far inside its stopping distance a walk ends, so that rounding never leaves it outside. */
const ARRIVAL_MARGIN = 1;
/** How long the reason of a walk that was refused on the way stays. */
export const TOLD_MS = 4000;

/** A thing that a person walks to and then uses: where it is, how close they have to get, and what using it does. */
export interface Target {
  /** What tells one thing from another, so that asking twice for the same one goes on with the same walk. */
  key: string;
  /** The object of the office that it is, which the interface names while the person walks. */
  object?: ObjectId;
  /** How close to its spot it can be used from. */
  reach: number;
  /** How close somebody has to be already to use it without a step, when that is closer than its reach. */
  near?: number;
  /** How close a walk goes on to, when that is closer than its reach. A route that ends farther off, but within reach, is used where it ends. */
  stop?: number;
  /** Where to be near, as it is now, or null once the thing is no longer there to be walked to. */
  spot: () => Point | null;
  /** Why it is no longer there, when that is something to tell the person who was on the way. */
  why?: () => string | null;
  /** Whether using it would do something now. When it would not, it is used at once, which says why. */
  ready: () => boolean;
  use: () => void;
  /** The longest the walk may last, for a thing that may never be caught. */
  patienceMs?: number;
}

/** The person who walks, as far as a walk to a thing needs to know them. */
export interface Walker {
  readonly at: Point;
  /** Whether they may walk now: connected, with nothing holding the input. */
  free: () => boolean;
  aiming: () => boolean;
  endAim: () => void;
  /** The points to visit to get to a place, or none when there is no way. */
  route: (to: Point) => Point[];
  walking: () => boolean;
  follow: (path: Point[]) => void;
  halt: () => void;
  /** Shows where a walk will end. */
  mark: (point: Point) => void;
  heading: (object: ObjectId | null) => void;
  tell: (refusal: Refusal | null) => void;
}

/** The one thing that this person is on their way to use, if any. */
export class Errand {
  private readonly walker: Walker;
  private target: Target | null = null;
  private deadline = Number.POSITIVE_INFINITY;
  private plannedFor: Point = { x: 0, y: 0 };
  private plannedAt = 0;
  private toldUntil = Number.POSITIVE_INFINITY;

  constructor(walker: Walker) {
    this.walker = walker;
  }

  /** Uses a thing: at once when it is within reach or would do nothing, and after walking within reach of it otherwise. It takes the place of whatever the person was walking to. */
  seek(target: Target, now: number): void {
    if (this.target?.key === target.key) {return;}
    this.cancel();
    this.hush();
    if (!target.ready()) {
      target.use();
      return;
    }
    const spot = target.spot();
    if (spot) {this.setOff(target, spot, now);}
  }

  /** Follows the walk, and runs on every frame. It does nothing, and allocates nothing, without a thing to walk to. */
  step(now: number): void {
    const { target } = this;
    if (!target) {
      if (now >= this.toldUntil) {this.hush();}
      return;
    }
    const spot = target.spot();
    if (!spot || this.givesUp(now)) {
      this.abandon(target, !spot, now);
      return;
    }
    if (isWithin(this.walker.at, spot, target.stop ?? target.reach) || this.ranOut(target, spot)) {
      this.arrive(target);
      return;
    }
    if (this.outdated(spot, now)) {this.plan(target, spot, now);}
  }

  /** Stops the walk, whether or not it leads to a thing, and forgets the thing. */
  cancel(): void {
    this.walker.halt();
    if (!this.target) {return;}
    this.target = null;
    this.walker.heading(null);
  }

  /** Stops a walk to a thing, and leaves a walk to a place of the floor as it is. */
  letGo(): void {
    if (this.target) {this.cancel();}
  }

  /** Ends a walk that will not get there, and says why when the thing was taken from under it. */
  private abandon(target: Target, gone: boolean, now: number): void {
    this.cancel();
    const reason = gone ? target.why?.() : null;
    if (!reason || !target.object) {return;}
    this.toldUntil = now + TOLD_MS;
    this.walker.tell({ id: target.object, reason });
  }

  private hush(): void {
    if (this.toldUntil === Number.POSITIVE_INFINITY) {return;}
    this.toldUntil = Number.POSITIVE_INFINITY;
    this.walker.tell(null);
  }

  private setOff(target: Target, spot: Point, now: number): void {
    const { walker } = this;
    if (isWithin(walker.at, spot, target.near ?? target.reach)) {
      target.use();
      return;
    }
    if (walker.free()) {
      this.start(target, spot, now);
      return;
    }
    // Who cannot take the last steps still uses what is within reach.
    if (isWithin(walker.at, spot, target.reach)) {target.use();}
  }

  private start(target: Target, spot: Point, now: number): void {
    const { walker } = this;
    walker.endAim();
    this.target = target;
    this.deadline = now + (target.patienceMs ?? Number.POSITIVE_INFINITY);
    walker.heading(target.object ?? null);
    const end = this.plan(target, spot, now);
    if (end) {walker.mark(end);}
  }

  private givesUp(now: number): boolean {
    return !this.walker.free() || this.walker.aiming() || now >= this.deadline;
  }

  /** Whether the route ended short of where the walk meant to stop, within reach of a thing that is still where the route was worked out for. */
  private ranOut(target: Target, spot: Point): boolean {
    return !this.walker.walking() && !this.moved(spot) && isWithin(this.walker.at, spot, target.reach);
  }

  private moved(spot: Point): boolean {
    return Math.hypot(spot.x - this.plannedFor.x, spot.y - this.plannedFor.y) > REPLAN_SHIFT;
  }

  private outdated(spot: Point, now: number): boolean {
    return now - this.plannedAt >= REPLAN_MS && (!this.walker.walking() || this.moved(spot));
  }

  /** Sets the route, and answers where it ends. A thing that no route gets within reach of is used from where the person stands, so that nothing is out of reach for good. */
  private plan(target: Target, spot: Point, now: number): Point | undefined {
    const { walker } = this;
    const route = walker.route(spot);
    const path = stopWithin(walker.at, route, spot, (target.stop ?? target.reach) - ARRIVAL_MARGIN) ?? route;
    const end = path.at(-1);
    if (!end || !isWithin(end, spot, target.reach)) {
      this.arrive(target);
      return undefined;
    }
    this.plannedFor = { x: spot.x, y: spot.y };
    this.plannedAt = now;
    walker.follow(path);
    return end;
  }

  private arrive(target: Target): void {
    this.cancel();
    target.use();
  }
}
