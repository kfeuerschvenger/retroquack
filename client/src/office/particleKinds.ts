/**
 * What each burst of particles is made of and how every speck of it looks at an age. It knows the sheets and not Phaser: `Effects.ts` draws what it says.
 */

/** The rows of the sheet of puffs, by size. Each row holds the steps of the life of a puff. */
export const PUFF = { small: 0, large: 1, cloud: 2 } as const;
export const PUFF_STEPS = 4;
/** The rows of the sheet of feathers, by colour, and its columns, by the way the feather tips. */
export const FEATHER = { yellow: 0, white: 1 } as const;
export const TILT = { left: 0, level: 1, right: 2 } as const;
const TILTS = Object.keys(TILT).length;

/** How long a feather falls for each pixel of height, how long it then rests and how long it takes to fade. */
const FALL_MS_PER_PIXEL = 70;
export const FEATHER_REST_MS = 5000;
const FEATHER_FADE_MS = 800;
/** How far a falling feather sways to each side, and how long one sway there and back takes. */
const SWAY_PIXELS = 3;
const SWAY_MS = 900;
/** The share of the sway around the middle of a swing, where the feather moves fastest and tips the most. */
const TIPPING = 0.5;

/** How opaque a puff is at each step of its life, so that it thins out as its shape breaks up. */
const THINNING = { broken: 0.85, last: 0.6 };
const PUFF_ALPHA = [1, 1, THINNING.broken, THINNING.last];

/** The columns of the sheets of what a throw flings: a round drop and a falling one, and the turns of a flake of paper. */
export const DROP = { round: 0, falling: 1 } as const;
export const BIT_TURNS = 4;
/** How long a drop and a flake are in the air, off the floor and off a body, and how long a flake shows each of its turns. */
const DROP_MS = 260;
const SHED_DROP_MS = 320;
const BIT_MS = 420;
const BIT_TURN_MS = 60;
/** The share of its fall after which a drop stretches. */
const STRETCHED = 0.6;
/** Scales `share * (1 - share)`, which is a quarter at its most, to the whole height of a jump. */
const JUMP_PEAK = 4;

/** Where a speck lies: on the floor under everybody, resting on it as a feather, or in the air in front of them. */
export type Layer = 'dust' | 'restingFeather' | 'fallingFeather' | 'juice' | 'scraps';

/** How a speck looks at an age: its frame in its sheet, how far it is from where it was born, and how opaque it is. */
export interface Pose {
  frame: number;
  dx: number;
  dy: number;
  alpha: number;
}

export interface Speck {
  readonly layer: Layer;
  readonly lifespan: number;
  /** Writes into `into` the look of the speck at a share of its life, from 0 to 1. It allocates nothing. */
  pose(share: number, into: Pose): void;
  /** The speck that takes its place when it dies, where it came down. */
  readonly next?: Speck;
}

interface PuffShape {
  /** A row of the sheet of puffs. */
  size: number;
  life: number;
  /** Where it is born, from the point of the burst. */
  x?: number;
  y?: number;
  /** How far it rolls to the side and rises over its life. */
  roll?: number;
  rise?: number;
}

function puff({ size, life, x = 0, y = 0, roll = 0, rise = 2 }: PuffShape): Speck {
  return {
    layer: 'dust',
    lifespan: life,
    pose(share, into) {
      const step = Math.min(PUFF_STEPS - 1, Math.floor(share * PUFF_STEPS));
      into.frame = size * PUFF_STEPS + step;
      into.dx = x + Math.round(roll * share);
      into.dy = y - Math.round(rise * share);
      into.alpha = PUFF_ALPHA[step] ?? 1;
    },
  };
}

/** A feather on the floor, which stays still and then fades. */
function resting(colour: number): Speck {
  const lifespan = FEATHER_REST_MS + FEATHER_FADE_MS;
  return {
    layer: 'restingFeather',
    lifespan,
    pose(share, into) {
      into.frame = colour * TILTS + TILT.level;
      into.dx = 0;
      into.dy = 0;
      into.alpha = Math.min(1, ((1 - share) * lifespan) / FEATHER_FADE_MS);
    },
  };
}

function tiltOf(swing: number): number {
  if (swing > TIPPING) {return TILT.right;}
  return swing < -TIPPING ? TILT.left : TILT.level;
}

interface FeatherFall {
  /** A row of the sheet of feathers. */
  colour: number;
  /** How high over the point of the burst it starts, and how far to the side. */
  height: number;
  aside?: number;
  /** The side it sways to first: 1 for the right and -1 for the left. */
  lead?: 1 | -1;
}

/** A feather that comes down, swaying on the way, and then rests on the floor. */
function feather({ colour, height, aside = 0, lead = 1 }: FeatherFall): Speck {
  const lifespan = height * FALL_MS_PER_PIXEL;
  return {
    layer: 'fallingFeather',
    lifespan,
    next: resting(colour),
    pose(share, into) {
      const turn = ((share * lifespan) / SWAY_MS) * Math.PI * 2;
      into.frame = colour * TILTS + tiltOf(Math.cos(turn) * lead);
      into.dx = aside + Math.round(Math.sin(turn) * SWAY_PIXELS * lead);
      into.dy = -Math.round(height * (1 - share));
      into.alpha = 1;
    },
  };
}

/** Where a flung speck ends, from the point of the burst, and how high it jumps on the way. */
interface Way {
  dx: number;
  dy: number;
  high: number;
}

/** A speck that jumps out of a point and is gone where it comes down. */
function fling(layer: Layer, lifespan: number, { dx, dy, high }: Way, frame: (share: number) => number): Speck {
  return {
    layer,
    lifespan,
    pose(share, into) {
      into.frame = frame(share);
      into.dx = Math.round(dx * share);
      into.dy = Math.round(dy * share - JUMP_PEAK * high * share * (1 - share));
      into.alpha = 1;
    },
  };
}

const drops = (lifespan: number, ways: readonly Way[]): Speck[] => ways.map((way) => fling('juice', lifespan, way, (share) => (share < STRETCHED ? DROP.round : DROP.falling)));

/** Flakes of paper, each of which starts at another turn. */
const flakes = (ways: readonly Way[]): Speck[] => ways.map((way, index) => fling('scraps', BIT_MS, way, (share) => (index + Math.floor((share * BIT_MS) / BIT_TURN_MS)) % BIT_TURNS));

export const BURSTS = {
  /** A tomato pops on the floor. */
  splash: drops(DROP_MS, [{ dx: -17, dy: -3, high: 12 }, { dx: 15, dy: -5, high: 15 }, { dx: -10, dy: 6, high: 8 }, { dx: 19, dy: 4, high: 9 }]),
  /** Juice that somebody sheds, from their chest down to the floor. */
  shedJuice: drops(SHED_DROP_MS, [{ dx: -13, dy: 24, high: 9 }, { dx: 12, dy: 22, high: 12 }, { dx: -6, dy: 29, high: 5 }, { dx: 16, dy: 27, high: 6 }]),
  /** A ball of paper lands on the floor. */
  scraps: flakes([{ dx: -20, dy: -5, high: 16 }, { dx: -11, dy: 7, high: 10 }, { dx: 9, dy: -9, high: 20 }, { dx: 17, dy: 6, high: 11 }, { dx: -3, dy: 10, high: 7 }]),
  /** Paper that somebody sheds. */
  shedScraps: flakes([{ dx: -17, dy: 22, high: 12 }, { dx: -8, dy: 30, high: 6 }, { dx: 8, dy: 19, high: 15 }, { dx: 15, dy: 27, high: 8 }, { dx: -2, dy: 31, high: 4 }]),
  /** A step of somebody who walks on one coffee. */
  scuff: [puff({ size: PUFF.small, life: 750 })],
  /** A step of a runner, which lives long enough for a trail of four or five. */
  step: [puff({ size: PUFF.large, life: 900 })],
  /** What the wheels of a chair leave behind. */
  wheel: [puff({ size: PUFF.small, life: 700, rise: 1 })],
  /** A step of a duck that dashes. */
  scamper: [puff({ size: PUFF.small, life: 650 })],
  /** A step of the goose. */
  stomp: [puff({ size: PUFF.large, life: 900, rise: 3 })],
  /** A chair runs into somebody. It bursts wide to both sides, so that the body of whoever was hit does not cover it. */
  crash: [
    puff({ size: PUFF.cloud, life: 1100, y: 8, rise: 1 }),
    puff({ size: PUFF.cloud, life: 1000, x: -17, y: 3, roll: -18, rise: 4 }),
    puff({ size: PUFF.cloud, life: 1000, x: 17, y: 3, roll: 18, rise: 4 }),
    puff({ size: PUFF.large, life: 950, x: -28, y: -9, roll: -18, rise: 9 }),
    puff({ size: PUFF.large, life: 950, x: 28, y: -9, roll: 18, rise: 9 }),
    puff({ size: PUFF.large, life: 850, x: -15, y: -17, roll: -12, rise: 11 }),
    puff({ size: PUFF.large, life: 850, x: 15, y: -17, roll: 12, rise: 11 }),
  ],
  /** A rain duck comes down. */
  landing: [
    puff({ size: PUFF.cloud, life: 850, y: 5, rise: 1 }),
    puff({ size: PUFF.large, life: 900, x: -15, y: 2, roll: -15 }),
    puff({ size: PUFF.large, life: 900, x: 15, y: 2, roll: 15 }),
    puff({ size: PUFF.large, life: 750, x: -18, y: -7, roll: -12, rise: 7 }),
    puff({ size: PUFF.large, life: 750, x: 18, y: -7, roll: 12, rise: 7 }),
  ],
  /** A duck takes off in a hurry. */
  shedOne: [feather({ colour: FEATHER.yellow, height: 20 })],
  /** A poked duck takes off. */
  shedTwo: [feather({ colour: FEATHER.yellow, height: 18, aside: -7, lead: -1 }), feather({ colour: FEATHER.yellow, height: 26, aside: 7 })],
  /** The goose loses a feather as it charges. */
  moult: [feather({ colour: FEATHER.white, height: 30 })],
} as const satisfies Record<string, readonly Speck[]>;

export type Burst = keyof typeof BURSTS;
