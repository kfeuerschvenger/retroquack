import type { Bounds, Obstacle, Point } from './path.ts';

export const TILE = 32;
export const WORLD = { width: 960, height: 640 };
export const WALL_HEIGHT = 96;

/** A still sprite. `x` is its centre and `y` the line where it touches the floor, which also sets its depth. */
export interface Prop extends Point {
  sprite: string;
  /** Which picture of the sprite, when its file holds several side by side. */
  frame?: number;
  /** Added to the depth, for things that rest on top of others. */
  lift?: number;
  /** Width of the soft shadow under it. */
  shadow?: number;
}

/** Where an object that people use stands in the office. */
export interface Place {
  /** Where it stands. `x` is its centre and `y` the line where it touches the floor. */
  at: Point;
  /** Where a character stands to use it. */
  spot: Point;
  /** The floor that it takes, when it stands on the floor and is not a part of a piece of furniture that already has an obstacle. */
  obstacle?: Obstacle;
}

/**
 * The rolling chairs, by the upper, the middle and the lower desk. The server, the protocol, the registry of objects and the scene all build theirs from this list, so another chair is one line here, one ramp in `UPHOLSTERY` of `tools/pixelart/office.py` and its colour in `es.chair.colours` of the client. `row` is its row in the chair sheet, and `home` is where it starts and where it goes back to when it was left in the way.
 */
export const CHAIRS = [
  { id: 'purpleChair', row: 0, home: { x: 130, y: 190 } },
  { id: 'redChair', row: 1, home: { x: 146, y: 386 } },
  { id: 'greenChair', row: 2, home: { x: 150, y: 556 } },
] as const;

export type Chair = (typeof CHAIRS)[number];
export type ChairId = Chair['id'];
export const CHAIR_IDS: readonly ChairId[] = CHAIRS.map(({ id }) => id);

export const isChairId = (value: string): value is ChairId => (CHAIR_IDS as readonly string[]).includes(value);

/** A chair moves, so it takes no floor and its place is only where it starts. */
const CHAIR_PLACES = Object.fromEntries(CHAIRS.map(({ id, home }) => [id, { at: home, spot: home }])) as Record<ChairId, Place>;

/**
 * Every object that people use: where it is, where to stand to use it, and what it takes of the floor. It is the one place that the layout, the path finding and the interface read, so an object that is added here is on the floor, walkable around and reachable.
 */
export const PLACES = {
  /** The retro board hangs on the wall, and a character stands on the floor below it. */
  board: { at: { x: 420, y: 80 }, spot: { x: 420, y: 130 } },
  cabinet: { at: { x: 580, y: 128 }, spot: { x: 580, y: 146 }, obstacle: { x: 558, y: 100, width: 44, height: 28 } },
  wardrobe: { at: { x: 224, y: 128 }, spot: { x: 224, y: 146 }, obstacle: { x: 202, y: 104, width: 44, height: 24 } },
  /** The news notebook lies on the table of the meeting room, which has its own obstacle. */
  news: { at: { x: 760, y: 342 }, spot: { x: 760, y: 396 } },
  /** The suggestion box stands on the open floor at the right edge of the office, between the plant in the corner and the table of the news notebook. */
  feedback: { at: { x: 900, y: 300 }, spot: { x: 900, y: 320 }, obstacle: { x: 890, y: 284, width: 20, height: 16 } },
  /** The gong stands against the wall between the board and the filing cabinet. Between its spot and the one of the cabinet both are within reach, and the nearer one is offered. */
  gong: { at: { x: 520, y: 128 }, spot: { x: 520, y: 146 }, obstacle: { x: 502, y: 112, width: 36, height: 16 } },
  /** The red button stands in the open floor left of the middle, halfway between the bookshelf and the lower wall. */
  redButton: { at: { x: 282, y: 387 }, spot: { x: 282, y: 405 }, obstacle: { x: 267, y: 371, width: 30, height: 16 } },
  /** The duck crate stands on the open floor at the lower right, below the meeting table and clear of the vote zones. */
  duckCrate: { at: { x: 860, y: 500 }, spot: { x: 860, y: 518 }, obstacle: { x: 842, y: 484, width: 36, height: 16 } },
  /** The coffee machine is the counter against the wall, at the right of the water cooler. The counter is furniture with its own obstacle. A character stands in front of the machine, which is on the left of the counter. */
  coffee: { at: { x: 800, y: 138 }, spot: { x: 782, y: 156 } },
  ...CHAIR_PLACES,
} as const satisfies Record<string, Place>;

export type PlaceId = keyof typeof PLACES;

/** The sheet of the marks of a lived-in wall, and its pictures by their order in it. */
const MARKS = 'wall-marks';
const MARK = { crack: 0, pictureTrace: 1, socket: 2, scuff: 3, longScuff: 4 } as const;

export const WALL_PROPS: readonly Prop[] = [
  { sprite: 'window', x: 130, y: 74 },
  { sprite: 'clock-face', x: 530, y: 42 },
  { sprite: 'poster', x: 640, y: 66 },
  { sprite: 'window', x: 800, y: 74 },
  { sprite: MARKS, frame: MARK.crack, x: 680, y: 34 },
  { sprite: MARKS, frame: MARK.pictureTrace, x: 722, y: 58 },
  { sprite: MARKS, frame: MARK.socket, x: 668, y: 84 },
  { sprite: MARKS, frame: MARK.scuff, x: 618, y: 96 },
  { sprite: MARKS, frame: MARK.longScuff, x: 66, y: 96 },
];

/** The left edge of the daylight that each window throws on the floor. */
export const DAYLIGHT: readonly number[] = [84, 754];

/** The sheets of what stands on the floor or rests on furniture in variants, and their pictures by their order in each. */
const DESKS = 'desks';
const DESK = { tidy: 0, ringed: 1, old: 2 } as const;
const PLANTS = 'plants';
const PLANT = { leafy: 0, cactus: 1, longLeaves: 2, dry: 3 } as const;
const COMPUTERS = 'computers';
export const COMPUTER = { monitor: 0, laptop: 1 } as const;
const MUGS = 'mugs';
export const MUG = { red: 0, duck: 1, green: 2, purple: 3 } as const;
/** The mug that people carry after they used the coffee machine. */
export const CARRIED_MUG = { sprite: MUGS, frame: MUG.red } as const;
const PAPERS = 'papers';
const PAPER = { folder: 0, stack: 1, messy: 2 } as const;

export const PROPS: readonly Prop[] = [
  { sprite: PLANTS, frame: PLANT.leafy, x: 30, y: 134, shadow: 34 },
  { sprite: DESKS, frame: DESK.ringed, x: 134, y: 154, shadow: 112 },
  { sprite: COMPUTERS, frame: COMPUTER.monitor, x: 130, y: 118, lift: 40 },
  { sprite: MUGS, frame: MUG.red, x: 168, y: 114, lift: 41 },
  { sprite: PAPERS, frame: PAPER.messy, x: 94, y: 116, lift: 41 },
  { sprite: 'bookshelf', x: 292, y: 126, shadow: 66 },
  { sprite: 'cooler-bubbles', frame: 0, x: 690, y: 126, shadow: 28 },
  { sprite: PLANTS, frame: PLANT.cactus, x: 926, y: 134, shadow: 34 },
  { sprite: 'sofa', x: 450, y: 372, shadow: 112 },
  { sprite: 'low-table', x: 450, y: 424, shadow: 74 },
  { sprite: MUGS, frame: MUG.duck, x: 432, y: 404, lift: 21 },
  { sprite: PAPERS, frame: PAPER.stack, x: 468, y: 406, lift: 21 },
  { sprite: DESKS, frame: DESK.tidy, x: 150, y: 350, shadow: 112 },
  { sprite: COMPUTERS, frame: COMPUTER.monitor, x: 146, y: 314, lift: 40 },
  { sprite: PAPERS, frame: PAPER.stack, x: 188, y: 312, lift: 41 },
  { sprite: DESKS, frame: DESK.old, x: 150, y: 520, shadow: 112 },
  { sprite: COMPUTERS, frame: COMPUTER.laptop, x: 152, y: 484, lift: 41 },
  { sprite: PAPERS, frame: PAPER.folder, x: 124, y: 482, lift: 42 },
  { sprite: MUGS, frame: MUG.purple, x: 180, y: 480, lift: 43 },
  { sprite: 'meeting-table', x: 760, y: 380, shadow: 170 },
  { sprite: PAPERS, frame: PAPER.messy, x: 706, y: 334, lift: 50 },
  { sprite: PAPERS, frame: PAPER.folder, x: 812, y: 344, lift: 50 },
  { sprite: MUGS, frame: MUG.green, x: 832, y: 326, lift: 56 },
  { sprite: PLANTS, frame: PLANT.longLeaves, x: 30, y: 622, shadow: 34 },
  { sprite: PLANTS, frame: PLANT.dry, x: 926, y: 622, shadow: 34 },
  { sprite: 'bin', x: 244, y: 516, shadow: 26 },
];

export const RUG: Point = { x: 450, y: 392 };

/** What the furniture takes of the floor, apart from the objects that people use, which bring their own through `PLACES`. */
const FURNITURE: readonly Obstacle[] = [
  { x: 14, y: 116, width: 32, height: 18 },
  { x: 78, y: 110, width: 112, height: 44 },
  { x: 260, y: 100, width: 64, height: 26 },
  { x: 676, y: 100, width: 28, height: 26 },
  { x: 752, y: 100, width: 96, height: 38 },
  { x: 910, y: 116, width: 32, height: 18 },
  { x: 394, y: 338, width: 112, height: 34 },
  { x: 414, y: 406, width: 72, height: 18 },
  { x: 94, y: 322, width: 112, height: 28 },
  { x: 94, y: 492, width: 112, height: 28 },
  { x: 676, y: 344, width: 168, height: 36 },
  { x: 14, y: 606, width: 32, height: 16 },
  { x: 910, y: 606, width: 32, height: 16 },
  { x: 232, y: 502, width: 30, height: 14 },
];

const OBJECT_OBSTACLES: readonly Obstacle[] = Object.values<Place>(PLACES).flatMap((place) => place.obstacle ?? []);

export const OBSTACLES: readonly Obstacle[] = [...FURNITURE, ...OBJECT_OBSTACLES];

export const FLOOR_BOUNDS: Bounds = { left: 14, top: 106, right: WORLD.width - 14, bottom: WORLD.height - 8 };

/** Around here people appear when they enter. */
export const PLAYER_START: Point = { x: 450, y: 235 };
export const DUCK_START: Point = { x: 380, y: 250 };
/** Where the goose comes in and goes out, at the middle of the lower edge of the floor. */
export const GOOSE_DOOR: Point = { x: 480, y: 632 };
