import { RUG, TILE, WALL_HEIGHT, WALL_PROPS, WORLD } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { addBackdrop, backdropPieces } from './backdrop.ts';
import { floorFrame } from './floor.ts';

const COLUMNS = WORLD.width / TILE;
const marks = () => WALL_PROPS.filter((prop) => prop.sprite === 'wall-marks');
const FLOOR_ROWS = (WORLD.height - WALL_HEIGHT) / TILE;
const SIZES: Record<string, { width: number; height: number }> = {
  wall: { width: 32, height: 96 },
  rug: { width: 160, height: 96 },
  'clock-face': { width: 22, height: 22 },
  poster: { width: 30, height: 40 },
  'wall-marks': { width: 24, height: 24 },
  'floor-tiles': { width: TILE, height: TILE },
  'skirting-shadow': { width: 32, height: 3 },
};

/** A scene whose pictures are only their names and sizes, and which remembers where each one was painted and added. The `lost` ones did not load. */
function fakeScene(lost: readonly string[] = []) {
  const painted: { sprite: string; frame?: number; x: number; y: number }[] = [];
  const made = new Map<string, { width: number; height: number }>();
  const refresh = vi.fn();
  /** The strips of the painting that are repeated past it, as the arguments of each draw. */
  const bled: number[][] = [];
  const added: { key: string; x: number; y: number; origin: number[] }[] = [];
  const scene = {
    add: {
      image: (x: number, y: number, key: string) => ({ setOrigin: (originX: number, originY = originX) => added.push({ key, x, y, origin: [originX, originY] }) }),
    },
    textures: {
      // The frames of a sheet lie side by side, so the number of a frame says where it is cut.
      get: (key: string) => ({
        get: (frame?: number) => {
          // Phaser gives a stand-in of one frame for a picture that it does not have.
          const sprite = lost.includes(key) ? '__MISSING' : key;
          const { width, height } = SIZES[sprite] ?? { width: TILE, height: TILE };
          return { source: { image: { sprite } }, cutX: sprite === key ? (frame ?? 0) * width : 0, cutY: 0, cutWidth: width, cutHeight: height };
        },
      }),
      createCanvas: (key: string, width: number, height: number) => {
        made.set(key, { width, height });
        const canvas = {};
        const drawImage = (image: { sprite: string }, cutX: number, cutY: number, cutWidth: number, cutHeight: number, x: number, y: number, ...size: number[]) => {
          if (image === canvas) {bled.push([cutX, cutY, cutWidth, cutHeight, x, y, ...size]);}
          else {painted.push({ sprite: image.sprite, frame: cutX / cutWidth, x, y });}
        };
        return { context: { canvas, drawImage }, refresh };
      },
    },
  };
  return { scene: scene as unknown as Phaser.Scene, painted, bled, made, added, refresh };
}

describe('the pieces of the backdrop', () => {
  it('cover the floor under the wall with one tile for each place', () => {
    const floor = backdropPieces().filter((piece) => piece.sprite === 'floor-tiles');
    expect(floor).toHaveLength(COLUMNS * FLOOR_ROWS);
    expect(new Set(floor.map((piece) => `${piece.x},${piece.y}`)).size).toBe(floor.length);
    expect(Math.min(...floor.map((piece) => piece.y))).toBe(WALL_HEIGHT);
  });

  it('take the frame of each floor tile from its place', () => {
    const floor = backdropPieces().filter((piece) => piece.sprite === 'floor-tiles');
    expect(floor.map((piece) => piece.frame)).toEqual(floor.map((piece) => floorFrame(piece.x / TILE, piece.y / TILE)));
  });

  it('lay a shadow along the foot of the whole wall, on the floor and not on the wall', () => {
    const contact = backdropPieces().filter((piece) => piece.sprite === 'skirting-shadow');
    expect(contact.map((piece) => piece.x)).toEqual(Array.from({ length: WORLD.width / 32 }, (_, column) => column * 32));
    expect(new Set(contact.map((piece) => `${piece.y},${piece.originY}`))).toEqual(new Set([`${WALL_HEIGHT},0`]));
  });

  it('paint that shadow over the floor, then the wall, then the rug, then what hangs on the wall', () => {
    const sprites = backdropPieces().map((piece) => piece.sprite).slice(COLUMNS * FLOOR_ROWS);
    expect(sprites).toEqual([...Array<string>(WORLD.width / 32).fill('skirting-shadow'), ...Array<string>(COLUMNS).fill('wall'), 'rug', 'clock-face', 'poster', ...marks().map(() => 'wall-marks')]);
  });

  it('leave out the windows', () => {
    expect(backdropPieces().some((piece) => piece.sprite === 'window')).toBe(false);
  });
});

describe('the backdrop of a scene', () => {
  it('is as large as the office and the reach of a shake around it, with each picture at its anchor', () => {
    const { scene, painted, made, refresh } = fakeScene();
    addBackdrop(scene);
    expect([...made.values()]).toEqual([{ width: WORLD.width + 4, height: WORLD.height + 4 }]);
    expect(painted).toHaveLength(backdropPieces().length);
    expect(painted.find((piece) => piece.sprite === 'rug')).toEqual({ sprite: 'rug', frame: 0, x: RUG.x - 78, y: RUG.y - 46 });
    expect(painted.find((piece) => piece.sprite === 'clock-face')).toEqual({ sprite: 'clock-face', frame: 0, x: 521, y: 22 });
    const [, mark] = marks();
    expect(painted.filter((piece) => piece.sprite === 'wall-marks')[1]).toEqual({ sprite: 'wall-marks', frame: mark?.frame, x: (mark?.x ?? 0) - 10, y: (mark?.y ?? 0) - 22 });
    expect(painted.filter((piece) => piece.sprite === 'wall').at(-1)).toEqual({ sprite: 'wall', frame: 0, x: WORLD.width - TILE + 2, y: 2 });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('repeats its outer rows and then its outer columns past the office, which fills the corners', () => {
    const { scene, bled } = fakeScene();
    addBackdrop(scene);
    const { width, height } = WORLD;
    expect(bled).toEqual([
      [2, 2, width, 1, 2, 0, width, 2],
      [2, height + 1, width, 1, 2, height + 2, width, 2],
      [2, 0, 1, height + 4, 0, 0, 2, height + 4],
      [width + 1, 0, 1, height + 4, width + 2, 0, 2, height + 4],
    ]);
  });

  it('opens with a stand-in for a sheet that did not load', () => {
    const { scene, painted } = fakeScene(['wall-marks']);
    addBackdrop(scene);
    expect(painted).toHaveLength(backdropPieces().length);
    expect(painted.filter((piece) => piece.sprite === '__MISSING')).toHaveLength(marks().length);
  });

  it('lies at the top left corner of the office, without the windows, which the daylight draws', () => {
    const { scene, made, added } = fakeScene();
    addBackdrop(scene);
    expect(added).toEqual([{ key: [...made.keys()][0], x: -2, y: -2, origin: [0, 0] }]);
  });
});
