import { CATALOGUE, type Direction, type Point } from '@retroquack/shared';
import { FLAP_POSES, poseOf, type OfficeAnimation } from './officeSheet.ts';

/** Where a character points its headlamp, in radians from the right and clockwise, as the screen counts. */
export const FACING_ANGLE: Readonly<Record<Direction, number>> = { right: 0, down: Math.PI / 2, left: Math.PI, up: -Math.PI / 2 };

/** The row of a character frame where the feet touch the floor. */
const FEET_ROW = 61;
/** The row of a standing character frame where the top of the helmet goes, over the head and hats, and leaving the eyes in view. */
const HELMET_ROW = 12;
/** The size of a helmet picture, and where its lamp is in it for each facing. Facing away the lamp is out of sight, at the front of the head. */
const HELMET_WIDTH = 28;
const LAMP: Readonly<Record<Direction, Point>> = { down: { x: 14, y: 9 }, up: { x: 14, y: 4 }, left: { x: 2, y: 9 }, right: { x: 26, y: 9 } };

const STILL: Point = { x: 0, y: 0 };
/** Whoever flies holds the first idle frame of their body, so the head stays where it is through every pose. */
const FLYING: readonly Point[] = Object.values(FLAP_POSES).map(() => STILL);
const UP_ONE: Point = { x: 0, y: -1 };
const DOWN_ONE: Point = { x: 0, y: 1 };
const RAISED: Point = { x: 0, y: -2 };

/** The two steps of a walk that move the head, seen from the front or the back and from a side. */
const DIPS = { front: { first: 3, second: 7 }, side: { first: 1, second: 5 } };

/** A table of one entry for each frame of a walk: the standing one and eight steps, two of which move the head. */
const stride = (rest: Point, dip: Point, { first, second }: { first: number; second: number }): readonly Point[] => Array.from({ length: CATALOGUE.animations.walk }, (_, step) => (step === first || step === second ? dip : rest));

/** A table of the run, whose two halves are one step with each leg. */
const bothSteps = (step: readonly Point[]): readonly Point[] => [...step, ...step];
/** A step of a run from the front or from a side, where `lean` is how far the head goes to the right of the feet, or to the left when it is negative. */
const runStep = (lean: number): readonly Point[] => bothSteps([{ x: lean, y: 1 }, { x: lean, y: 2 }, { x: lean, y: 1 }, { x: lean, y: -1 }]);
/** How far the head of a runner leans, seen from a side. */
const RUN_LEAN = 2;
/** Facing away the head bounces higher and never dips. */
const RUN_AWAY = bothSteps([UP_ONE, STILL, UP_ONE, { x: 0, y: -3 }]);

/** How far the head of each frame is from the head of the first idle one that faces the same way, as measured on the head sheets of the characters. */
const BOB: Readonly<Record<OfficeAnimation, Readonly<Record<Direction, readonly Point[]>>>> = {
  idle: { down: [STILL, UP_ONE], up: [STILL, UP_ONE], left: [STILL, UP_ONE], right: [STILL, UP_ONE] },
  walk: { down: stride(STILL, DOWN_ONE, DIPS.front), up: stride(UP_ONE, STILL, DIPS.front), left: stride(STILL, DOWN_ONE, DIPS.side), right: stride(STILL, DOWN_ONE, DIPS.side) },
  run: { down: runStep(0), up: RUN_AWAY, left: runStep(-RUN_LEAN), right: runStep(RUN_LEAN) },
  emote: { down: [STILL, STILL, RAISED], up: [STILL, STILL, RAISED], left: [STILL, STILL, { x: 6, y: -2 }], right: [STILL, STILL, { x: -6, y: -2 }] },
  // Only the last frame is shown, on the chair.
  sit: { down: [STILL, STILL, RAISED], up: [STILL, STILL, UP_ONE], left: [STILL, STILL, { x: -3, y: 0 }], right: [STILL, STILL, { x: 3, y: 0 }] },
  flap: { down: FLYING, up: FLYING, left: FLYING, right: FLYING },
};

/** Where the top middle of the helmet goes, for a character with its feet at a place that shows a frame. */
export function helmetAt(feet: Point, frame: number): Point {
  const { animation, direction, step } = poseOf(frame);
  const bob = BOB[animation][direction][step] ?? STILL;
  return { x: feet.x + bob.x, y: feet.y - FEET_ROW + HELMET_ROW + bob.y };
}

/** Where the light of the headlamp starts. */
export function lampAt(feet: Point, frame: number): Point {
  const top = helmetAt(feet, frame);
  const lamp = LAMP[poseOf(frame).direction];
  return { x: top.x - HELMET_WIDTH / 2 + lamp.x, y: top.y + lamp.y };
}
/** How far a beam reaches, and half the angle that it opens. */
export const BEAM_LENGTH = 140;
const HALF_TURN_SHARE = 6;
const BEAM_HALF_ANGLE = Math.PI / HALF_TURN_SHARE;
/** The share of the reach and of the half angle that are at full light, before the edge fades. */
const BEAM_CORE = 0.55;
/** The light that spills around the lamp, which shows the face and the upper body on the side that it faces: how far it goes and how strong it is. */
const SPILL_RADIUS = 28;
const SPILL_STRENGTH = 0.65;
/** The faint light around a duck. */
export const GLOW_RADIUS = 24;
const GLOW_STRENGTH = 0.6;

/** The first coefficient of the smooth step curve, 3t^2 - 2t^3. */
const SMOOTH_SQUARE = 3;

/** Full up to the core share of the limit, then fading smoothly to nothing at the limit. */
function fade(value: number, limit: number, core: number): number {
  const t = Math.max(0, Math.min(1, (limit - value) / (limit * (1 - core))));
  return t * t * (SMOOTH_SQUARE - 2 * t);
}

/** How lit a place is, from 0 to 1, by a headlamp at the origin: `x` and `y` are the place from the lamp. */
export function beamLight(x: number, y: number, direction: Direction): number {
  const distance = Math.hypot(x, y);
  const turned = Math.atan2(y, x) - FACING_ANGLE[direction];
  const off = Math.abs(Math.atan2(Math.sin(turned), Math.cos(turned)));
  const beam = fade(distance, BEAM_LENGTH, BEAM_CORE) * fade(off, BEAM_HALF_ANGLE, BEAM_CORE);
  return Math.max(beam, SPILL_STRENGTH * fade(distance, SPILL_RADIUS, BEAM_CORE));
}

/** How lit a place is by the faint light of a duck, from its middle. */
export function glowLight(x: number, y: number): number {
  return GLOW_STRENGTH * fade(Math.hypot(x, y), GLOW_RADIUS, 0);
}
