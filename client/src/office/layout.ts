import type { Bounds, Obstacle, Point } from './path.ts';

export const TILE = 32;
export const WORLD = { width: 640, height: 416 };
export const WALL_HEIGHT = 96;

/** A still sprite. `x` is its centre and `y` the line where it touches the floor, which also sets its depth. */
export interface Prop extends Point {
  sprite: string;
  /** Added to the depth, for things that rest on top of others. */
  lift?: number;
  /** Width of the soft shadow under it. */
  shadow?: number;
}

export const CABINET: Point = { x: 556, y: 128 };
/** Where a character stands to use the cabinet. */
export const CABINET_SPOT: Point = { x: 556, y: 146 };

export const WALL_PROPS: readonly Prop[] = [
  { sprite: 'window', x: 130, y: 74 },
  { sprite: 'board', x: 330, y: 80 },
  { sprite: 'clock', x: 440, y: 42 },
  { sprite: 'poster', x: 490, y: 66 },
];

export const PROPS: readonly Prop[] = [
  { sprite: 'plant', x: 30, y: 134, shadow: 34 },
  { sprite: 'desk', x: 134, y: 154, shadow: 112 },
  { sprite: 'computer', x: 130, y: 118, lift: 40 },
  { sprite: 'mug', x: 168, y: 114, lift: 41 },
  { sprite: 'papers', x: 94, y: 116, lift: 41 },
  { sprite: 'bin', x: 212, y: 138, shadow: 26 },
  { sprite: 'cooler', x: 612, y: 126, shadow: 28 },
  { sprite: 'desk', x: 500, y: 312, shadow: 112 },
  { sprite: 'papers', x: 474, y: 274, lift: 42 },
  { sprite: 'mug', x: 530, y: 272, lift: 43 },
  { sprite: 'plant', x: 608, y: 398, shadow: 34 },
];

export const RUG: Point = { x: 310, y: 258 };
export const CHAIR: Point = { x: 130, y: 190 };

export const OBSTACLES: readonly Obstacle[] = [
  { x: 14, y: 116, width: 32, height: 18 },
  { x: 78, y: 110, width: 112, height: 44 },
  { x: 118, y: 168, width: 24, height: 20 },
  { x: 200, y: 124, width: 30, height: 14 },
  { x: 534, y: 110, width: 44, height: 18 },
  { x: 598, y: 110, width: 28, height: 16 },
  { x: 444, y: 284, width: 112, height: 28 },
  { x: 592, y: 384, width: 32, height: 14 },
  { x: 388, y: 208, width: 20, height: 6 },
];

export const FLOOR_BOUNDS: Bounds = { left: 14, top: 106, right: WORLD.width - 14, bottom: WORLD.height - 8 };

export const PLAYER_START: Point = { x: 300, y: 276 };
export const KNIGHT_SPOT: Point = { x: 398, y: 212 };
export const DUCK_START: Point = { x: 250, y: 330 };
