import { THROW_FLIGHT_MS, THROW_SPLAT_MS, type Point } from '@retroquack/shared';

/** How high over the feet a throw leaves the hand. */
const HAND_HEIGHT = 30;
/** The height of the arc, as a share of its length, and its least and most. */
const ARC_SHARE = 0.25;
const ARC_MIN = 16;
const ARC_MAX = 64;
/** Scales `share * (1 - share)`, which is a quarter at its most, so that the middle of the flight reaches the whole height. */
const PARABOLA_PEAK = 4;
/** How long the splat takes to grow, and the size that it starts at. */
const POP_MS = 120;
const POP_FROM = 0.5;

/** Where a throw is at a moment: in the air, on whom it hit, or over. */
export type ThrowPose = { stage: 'flight'; x: number; y: number } | { stage: 'splat'; scale: number } | { stage: 'done' };

/** The point of the arc at a share of the flight, from the hand of the thrower to the floor. */
export function arcPoint(from: Point, to: Point, share: number): Point {
  const height = Math.min(ARC_MAX, Math.max(ARC_MIN, Math.hypot(to.x - from.x, to.y - from.y) * ARC_SHARE));
  const start = from.y - HAND_HEIGHT;
  return { x: from.x + (to.x - from.x) * share, y: start + (to.y - start) * share - PARABOLA_PEAK * height * share * (1 - share) };
}

/** What a throw shows at an age. With reduced motion the projectile rests on the landing point, and the splat is a still icon. */
export function throwPose({ from, to, hit }: { from: Point; to: Point; hit: string | null }, age: number, reducedMotion: boolean): ThrowPose {
  if (age < THROW_FLIGHT_MS) {
    const at = reducedMotion ? to : arcPoint(from, to, Math.max(0, age) / THROW_FLIGHT_MS);
    return { stage: 'flight', x: at.x, y: at.y };
  }
  const since = age - THROW_FLIGHT_MS;
  if (hit === null || since >= THROW_SPLAT_MS) {return { stage: 'done' };}
  const grown = reducedMotion ? 1 : Math.min(1, since / POP_MS);
  return { stage: 'splat', scale: POP_FROM + (1 - POP_FROM) * grown };
}
