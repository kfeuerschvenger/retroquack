import { RUG, TILE, WALL_HEIGHT, WALL_PROPS, WORLD } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { addBackdrop, backdropPieces } from './backdrop.ts';

const COLUMNS = WORLD.width / TILE;
const FLOOR_ROWS = (WORLD.height - WALL_HEIGHT) / TILE;
const SIZES: Record<string, { width: number; height: number }> = {
  wall: { width: 32, height: 96 },
  rug: { width: 160, height: 96 },
  clock: { width: 22, height: 22 },
  poster: { width: 30, height: 40 },
};

/** A scene whose pictures are only their names and sizes, and which remembers where each one was painted and added. */
function fakeScene() {
  const painted: { sprite: string; x: number; y: number }[] = [];
  const made = new Map<string, { width: number; height: number }>();
  const refresh = vi.fn();
  const added: { key: string; x: number; y: number; origin: number[] }[] = [];
  const scene = {
    add: {
      image: (x: number, y: number, key: string) => ({ setOrigin: (originX: number, originY = originX) => added.push({ key, x, y, origin: [originX, originY] }) }),
    },
    textures: {
      get: (sprite: string) => ({ getSourceImage: () => ({ sprite, ...(SIZES[sprite] ?? { width: TILE, height: TILE }) }) }),
      createCanvas: (key: string, width: number, height: number) => {
        made.set(key, { width, height });
        return { context: { drawImage: (image: { sprite: string }, x: number, y: number) => painted.push({ sprite: image.sprite, x, y }) }, refresh };
      },
    },
  };
  return { scene: scene as unknown as Phaser.Scene, painted, made, added, refresh };
}

describe('the pieces of the backdrop', () => {
  it('cover the floor under the wall with one tile for each place', () => {
    const floor = backdropPieces().filter((piece) => piece.sprite.startsWith('floor-'));
    expect(floor).toHaveLength(COLUMNS * FLOOR_ROWS);
    expect(new Set(floor.map((piece) => `${piece.x},${piece.y}`)).size).toBe(floor.length);
    expect(Math.min(...floor.map((piece) => piece.y))).toBe(WALL_HEIGHT);
    expect(new Set(floor.map((piece) => piece.sprite))).toEqual(new Set(['floor-1', 'floor-2', 'floor-3', 'floor-4']));
  });

  it('pick each floor tile from its place, the same every time', () => {
    const at = (column: number, row: number) => backdropPieces().find((piece) => piece.sprite.startsWith('floor-') && piece.x === column * TILE && piece.y === row * TILE)?.sprite;
    expect([at(0, 3), at(1, 3), at(2, 3), at(0, 4), at(5, 9)]).toEqual(['floor-4', 'floor-3', 'floor-2', 'floor-1', 'floor-1']);
  });

  it('paint the wall, then the rug, then what hangs on the wall, over the floor', () => {
    const sprites = backdropPieces().map((piece) => piece.sprite).slice(COLUMNS * FLOOR_ROWS);
    expect(sprites).toEqual([...Array<string>(COLUMNS).fill('wall'), 'rug', 'clock', 'poster']);
  });

  it('leave out the windows', () => {
    expect(backdropPieces().some((piece) => piece.sprite === 'window')).toBe(false);
  });
});

describe('the backdrop of a scene', () => {
  it('is as large as the office, with each picture at its anchor', () => {
    const { scene, painted, made, refresh } = fakeScene();
    addBackdrop(scene);
    expect([...made.values()]).toEqual([WORLD]);
    expect(painted).toHaveLength(backdropPieces().length);
    expect(painted.find((piece) => piece.sprite === 'rug')).toEqual({ sprite: 'rug', x: RUG.x - 80, y: RUG.y - 48 });
    expect(painted.find((piece) => piece.sprite === 'clock')).toEqual({ sprite: 'clock', x: 519, y: 20 });
    expect(painted.filter((piece) => piece.sprite === 'wall').at(-1)).toEqual({ sprite: 'wall', x: WORLD.width - TILE, y: 0 });
    expect(refresh).toHaveBeenCalledOnce();
  });

  it('lies at the top left corner of the office, with each window over it on its own', () => {
    const { scene, made, added } = fakeScene();
    addBackdrop(scene);
    const [backdrop, ...windows] = added;
    expect(backdrop).toEqual({ key: [...made.keys()][0], x: 0, y: 0, origin: [0, 0] });
    const hung = WALL_PROPS.filter((prop) => prop.sprite === 'window');
    expect(hung).toHaveLength(2);
    expect(windows).toEqual(hung.map(({ x, y }) => ({ key: 'window', x, y, origin: [0.5, 1] })));
  });
});
