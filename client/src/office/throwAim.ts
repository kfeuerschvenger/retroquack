import { canThrowAt, THROW_INTERVAL_MS, type Point, type ThrowKind } from '@retroquack/shared';
import type { OfficeBridge } from '../bridge/officeBridge.ts';

/** The body of a person as a target: half of its width, and how high over the drawn feet it reaches. */
const BODY_HALF_WIDTH = 16;
const BODY_HEIGHT = 56;

/** Somebody else as they can be aimed at: where their feet are drawn, and where the shared state holds them on the floor. */
export interface AimBody {
  x: number;
  feet: number;
  floor: Point;
}

/** Where a pointer aims. On the body of somebody it is their place on the floor, the one in front of two that overlap, and anywhere else it is the pointer itself. */
export function snapAim(pointer: Point, bodies: readonly AimBody[]): Point {
  let front: Point | null = null;
  for (const { x, feet, floor } of bodies) {
    const onBody = Math.abs(pointer.x - x) <= BODY_HALF_WIDTH && pointer.y <= feet && pointer.y >= feet - BODY_HEIGHT;
    if (onBody && (front === null || floor.y > front.y)) {front = floor;}
  }
  return front === null ? pointer : { x: front.x, y: front.y };
}

export interface ThrowAimDeps {
  bridge: OfficeBridge;
  /** Whether this person may act in the office now: connected, with no window open. */
  canAct: () => boolean;
  from: () => Point;
  /** Where the pointer aims at this moment. */
  target: () => Point;
  now: () => number;
  throwAt: (kind: ThrowKind, target: Point) => void;
}

/** What a click means in aim mode. It remembers the last throw, so that a click during the wait of the server keeps the aim instead of losing it. */
export class ThrowAim {
  private readonly deps: ThrowAimDeps;
  private thrownAt = Number.NEGATIVE_INFINITY;

  constructor(deps: ThrowAimDeps) {
    this.deps = deps;
  }

  /** Whether a throw would still be refused as too soon. */
  get cooling(): boolean {
    return this.deps.now() - this.thrownAt < THROW_INTERVAL_MS;
  }

  /** In aim mode a click throws instead of doing what it usually does, and it answers whether it was taken. A click that cannot throw keeps the aim. */
  takeClick(): boolean {
    const { bridge, canAct, from, target, now, throwAt } = this.deps;
    const { aim } = bridge.getState();
    if (!aim) {return false;}
    if (!canAct() || this.cooling) {return true;}
    const point = target();
    if (canThrowAt(from(), point)) {
      throwAt(aim, point);
      this.thrownAt = now();
      bridge.update({ aim: null });
    }
    return true;
  }

  /** A click on an object or on a duck: nothing behind an open window, a throw in aim mode, and otherwise its usual use. */
  clickTarget(usual: () => void): void {
    if (this.deps.bridge.inputLocked || this.takeClick()) {return;}
    usual();
  }
}
