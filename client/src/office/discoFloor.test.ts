import { TILE, WALL_HEIGHT, WORLD } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { DiscoFloor } from './DiscoFloor.ts';

const COLOURS = ['#c0507e', '#4a86cc', '#74b356', '#fcd24a', '#a574cf'];

/** An object of the scene that keeps whether it shows. Every method answers it, so that calls chain. */
function shape() {
  const made = {
    visible: true,
    writes: 0,
    offset: 0,
    get tilePositionX() {
      return made.offset;
    },
    set tilePositionX(value: number) {
      made.offset = value;
      made.writes += 1;
    },
    setOrigin: vi.fn(() => made),
    setAlpha: vi.fn(() => made),
    setDepth: vi.fn(() => made),
    setVisible: vi.fn((visible: boolean) => {
      made.visible = visible;
      return made;
    }),
  };
  return made;
}

function fakeScene() {
  const tiles = shape();
  const still = shape();
  /** The colour of each square painted on the pattern, by its column and row. */
  const pattern = new Map<string, string>();
  const context = {
    fillStyle: '',
    fillRect: (x: number, y: number) => pattern.set(`${x / TILE},${y / TILE}`, context.fillStyle),
  };
  const createCanvas = vi.fn<(key: string, width: number, height: number) => unknown>(() => ({ context, refresh: vi.fn() }));
  const tileSprite = vi.fn<(x: number, y: number, width: number, height: number, key: string) => unknown>(() => tiles);
  const rectangle = vi.fn<(x: number, y: number, width: number, height: number, colour: number, alpha: number) => unknown>(() => still);
  const scene = { add: { tileSprite, rectangle }, textures: { createCanvas } };
  /** The colour that a tile of the floor shows now, with the pattern repeated over the floor. */
  const colourAt = (column: number, row: number) => pattern.get(`${(column + tiles.offset / TILE) % COLOURS.length},${row % COLOURS.length}`);
  return { scene: scene as unknown as Phaser.Scene, tiles, still, createCanvas, tileSprite, rectangle, colourAt };
}

describe('the floor of the disco', () => {
  it('covers the floor under the wall with the pattern, hidden at first', () => {
    const { scene, tiles, tileSprite, createCanvas } = fakeScene();
    new DiscoFloor(scene);
    expect(createCanvas).toHaveBeenCalledWith('disco-floor', COLOURS.length * TILE, COLOURS.length * TILE);
    expect(tileSprite).toHaveBeenCalledWith(0, WALL_HEIGHT, WORLD.width, WORLD.height - WALL_HEIGHT, 'disco-floor');
    expect(tiles.setOrigin).toHaveBeenCalledWith(0);
    expect(tiles.setAlpha).toHaveBeenCalledWith(0.4);
    expect(tiles.setDepth).toHaveBeenCalledWith(0.25);
    expect(tiles.visible).toBe(false);
  });

  it('lays the still tint over the same floor, at the same depth, hidden at first', () => {
    const { scene, still, rectangle } = fakeScene();
    new DiscoFloor(scene);
    expect(rectangle).toHaveBeenCalledWith(0, WALL_HEIGHT, WORLD.width, WORLD.height - WALL_HEIGHT, 0xa574cf, 0.25);
    expect(still.setOrigin).toHaveBeenCalledWith(0);
    expect(still.setDepth).toHaveBeenCalledWith(0.25);
    expect(still.visible).toBe(false);
  });

  it.each([0, 1, 2, 5, 13])('runs the colours in diagonals, moved on by one tile for each step, at step %i', (step) => {
    const { scene, colourAt } = fakeScene();
    new DiscoFloor(scene).show(step);
    for (let row = 0; row < (WORLD.height - WALL_HEIGHT) / TILE; row += 1) {
      for (let column = 0; column < WORLD.width / TILE; column += 1) {
        expect(colourAt(column, row)).toBe(COLOURS[(column + row * 2 + step) % COLOURS.length]);
      }
    }
  });

  it('moves the pattern only when the step changes', () => {
    const { scene, tiles } = fakeScene();
    const floor = new DiscoFloor(scene);
    floor.show(1);
    floor.show(1);
    expect(tiles.writes).toBe(1);
    floor.show(2);
    expect(tiles.writes).toBe(2);
  });

  it('shows either the tiles or the still tint, and neither once hidden', () => {
    const { scene, tiles, still } = fakeScene();
    const floor = new DiscoFloor(scene);
    floor.show(0);
    expect([tiles.visible, still.visible]).toEqual([true, false]);
    floor.showStill();
    expect([tiles.visible, still.visible]).toEqual([false, true]);
    floor.hide();
    expect([tiles.visible, still.visible]).toEqual([false, false]);
  });

});
