/**
 * Where a throw is at each moment: its arc to what it hits, then the pop of a tomato or the bounces of a ball of paper. It knows no pictures: `ThrowView.ts` draws what it says.
 */
import { PAPER_BOUNCES, PAPER_ROLL, restPoint, THROW_FLIGHT_MS, type Point, type ThrowKind } from '@retroquack/shared';

/** How high over the feet a throw leaves the hand. */
const HAND_HEIGHT = 30;
/** The height of the arc, as a share of its length, and its least and most. */
const ARC_SHARE = 0.25;
const ARC_MIN = 16;
const ARC_MAX = 64;
/** Scales `share * (1 - share)`, which is a quarter at its most, so that the middle of an arc reaches its whole height. */
const PARABOLA_PEAK = 4;
/** How long a projectile shows each of the frames of a turn, and how many frames a turn has. */
const TURN_MS = 80;
const TURNS = 4;
/** How long the tomato squashes, bursts and lies wet, in the order of the frames of its pop. */
const SQUASH_MS = 60;
const BURST_MS = 80;
const SPREAD_MS = 100;
/** How long the paper takes to give way after its last bounce. */
const SETTLE_MS = 100;
/** How high over the floor the middle of a ball of paper bounces from. */
const BALL_HEIGHT = 4;
/** How long after a landing its impact still shows. A later first sight of it, as when a hidden tab comes back, is old news. */
const FRESH_MS = 150;

/** The steps of the pop, which are the first frames of its sheet. */
export const POP = { squash: 0, burst: 1, spread: 2 } as const;
export type PopStep = (typeof POP)[keyof typeof POP];

export interface Flight {
  kind: ThrowKind;
  from: Point;
  to: Point;
  hit: string | null;
  /** The mark that it leaves, or null where none can lie. */
  mark: number | null;
}

/** What a throw is flying at: the point that it strikes and the floor under it, which are the same unless it hits somebody. */
export interface Aim {
  at: Point;
  floor: Point;
}

/** What a throw shows at an age. `floor` is where its shadow falls, and `unseen` is a throw that shows nothing yet. */
export type ThrowPose =
  | { stage: 'air'; x: number; y: number; floor: Point; turn: number }
  | { stage: 'pop'; step: PopStep }
  | { stage: 'settle'; x: number; y: number }
  | { stage: 'unseen' | 'done' };

const between = (from: number, to: number, share: number): number => from + (to - from) * share;
const parabola = (height: number, share: number): number => PARABOLA_PEAK * height * share * (1 - share);

/** The point of the arc at a share of the flight, from the hand of the thrower to what it strikes. */
export function arcPoint(from: Point, to: Point, share: number): Point {
  const height = Math.min(ARC_MAX, Math.max(ARC_MIN, Math.hypot(to.x - from.x, to.y - from.y) * ARC_SHARE));
  return { x: between(from.x, to.x, share), y: between(from.y - HAND_HEIGHT, to.y, share) - parabola(height, share) };
}

/** Whether a landing that is seen for the first time at this age still shows its impact. */
export const isFresh = (age: number): boolean => age >= THROW_FLIGHT_MS && age < THROW_FLIGHT_MS + FRESH_MS;

function inAir({ from }: Flight, { at, floor }: Aim, age: number): ThrowPose {
  const share = Math.max(0, age) / THROW_FLIGHT_MS;
  const point = arcPoint(from, at, share);
  const shadow = { x: Math.round(between(from.x, floor.x, share)), y: Math.round(between(from.y, floor.y, share)) };
  return { stage: 'air', x: Math.round(point.x), y: Math.round(point.y), floor: shadow, turn: Math.floor(Math.max(0, age) / TURN_MS) % TURNS };
}

/** The squash and the burst, and then the wet mark where the tomato leaves one on the floor. Who was hit takes the burst with them. */
function popping({ hit, mark }: Flight, since: number): ThrowPose {
  if (since < SQUASH_MS) {return { stage: 'pop', step: POP.squash };}
  if (since < SQUASH_MS + BURST_MS) {return { stage: 'pop', step: POP.burst };}
  const spreads = mark !== null && hit === null && since < SQUASH_MS + BURST_MS + SPREAD_MS;
  return spreads ? { stage: 'pop', step: POP.spread } : { stage: 'done' };
}

/** The bounces of a ball of paper on the way to where it rests, falling first from the body that it hit. */
function bouncing({ from, to, mark }: Flight, { at, floor }: Aim, since: number): ThrowPose {
  const rest = restPoint('paper', from, to);
  let left = since;
  let covered = 0;
  for (const [index, { ms, height, distance }] of PAPER_BOUNCES.entries()) {
    if (left < ms) {
      const share = left / ms;
      const travelled = (covered + distance * share) / PAPER_ROLL;
      const ground = { x: Math.round(between(floor.x, rest.x, travelled)), y: Math.round(between(floor.y, rest.y, travelled)) };
      const start = index === 0 ? Math.max(BALL_HEIGHT, floor.y - at.y) : BALL_HEIGHT;
      const lift = between(start, BALL_HEIGHT, share) + parabola(height, share);
      return { stage: 'air', x: ground.x, y: Math.round(ground.y - lift), floor: ground, turn: (index + Math.floor(left / TURN_MS)) % TURNS };
    }
    left -= ms;
    covered += distance;
  }
  return mark !== null && left < SETTLE_MS ? { stage: 'settle', x: rest.x, y: rest.y } : { stage: 'done' };
}

/** What a throw shows at an age. With reduced motion it shows nothing, and only the mark appears when it would have landed. */
export function throwPose(flight: Flight, aim: Aim, age: number, reducedMotion: boolean): ThrowPose {
  if (reducedMotion) {return { stage: age < THROW_FLIGHT_MS ? 'unseen' : 'done' };}
  if (age < THROW_FLIGHT_MS) {return inAir(flight, aim, age);}
  const since = age - THROW_FLIGHT_MS;
  return flight.kind === 'tomato' ? popping(flight, since) : bouncing(flight, aim, since);
}
