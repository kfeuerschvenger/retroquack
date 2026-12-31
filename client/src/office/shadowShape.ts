/**
 * The shape of a shadow, which needs no Phaser: an oval at the foot of what casts it, and behind it the same oval swept away from the daylight. The oval at the foot says where the thing stands whatever the sweep does, so a shadow without one still marks the same place.
 */
import { LIGHT_SLANT } from './lightSlant.ts';

/** The oval at the foot is denser at its core than at its rim. The core reaches this share of the squared distance to the rim. */
const CORE_ALPHA = 80;
const RIM_ALPHA = 40;
const CORE_REACH = 0.6;
/** The height of the oval follows its width, within these limits. */
const HEIGHT_RATIO = 0.35;
const MIN_HEIGHT = 6;
const MAX_HEIGHT = 14;
/** Rows of cast shadow for each row of height of what casts it, and the most that any shadow gets. */
const REACH_PER_HEIGHT = 0.22;
const REACH_MAX = 16;
/** How much narrower the far end of a cast shadow is than its foot. */
const TAPER = 0.3;
/** Wide and low furniture hides most of its shadow under itself, and a long one shows as a second oval. */
const LOW_WIDTH = 70;
const LOW_HEIGHT = 80;
const LOW_REACH = 3;

/** How many rows the shadow of something runs away from its foot. `width` is that of its oval, and `height` that of the thing. */
export function reachOf(height: number, width: number): number {
  if (width >= LOW_WIDTH && height < LOW_HEIGHT) {return LOW_REACH;}
  return Math.min(REACH_MAX, Math.round(height * REACH_PER_HEIGHT));
}

const ovalHeight = (width: number): number => Math.max(MIN_HEIGHT, Math.round(Math.min(width * HEIGHT_RATIO, MAX_HEIGHT)));

/** The size of the picture of a shadow. */
export function shadowSize(width: number, reach: number): { width: number; height: number } {
  return { width: width + Math.round(reach * LIGHT_SLANT), height: ovalHeight(width) + reach };
}

/** The origin that puts the middle of the oval at the foot on the position of the picture, whatever its reach. */
export function shadowOrigin(width: number, reach: number): { x: number; y: number } {
  const size = shadowSize(width, reach);
  return { x: Math.floor(width / 2) / size.width, y: Math.floor(ovalHeight(width) / 2) / size.height };
}

/** The squared distance of a place from the middle of the oval that lies `step` rows down the sweep, where 1 is its rim. */
function distance(x: number, y: number, width: number, reach: number, step: number): number {
  const half = width / 2;
  const radius = half * (1 - (TAPER * step) / Math.max(1, reach));
  const u = (x - half - step * LIGHT_SLANT) / radius;
  const v = (y - step) / (ovalHeight(width) / 2) - 1;
  return u * u + v * v;
}

/** The opacity of a pixel of a shadow. */
export function shadowAlpha(column: number, row: number, width: number, reach: number): number {
  const x = column + 0.5;
  const y = row + 0.5;
  const foot = distance(x, y, width, reach, 0);
  if (foot <= 1) {
    return foot > CORE_REACH ? RIM_ALPHA : CORE_ALPHA;
  }
  for (let step = 1; step <= reach; step += 1) {
    if (distance(x, y, width, reach, step) <= 1) {return RIM_ALPHA;}
  }
  return 0;
}
