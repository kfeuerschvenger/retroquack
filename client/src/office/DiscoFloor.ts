import { TILE, WALL_HEIGHT, WORLD } from '@retroquack/shared';
import type Phaser from 'phaser';
import { createTexture } from './textures.ts';

const KEY = 'disco-floor';
/** The colours of the disco floor, from the palette of the office. */
const COLOURS = ['#c0507e', '#4a86cc', '#74b356', '#fcd24a', '#a574cf'];
/** How many colours the pattern moves on from one row to the next, which makes it run in diagonals. */
const ROW_SHIFT = 2;
/** How opaque a lit tile is, and the still tint that replaces the tiles with reduced motion. */
const TILE_ALPHA = 0.4;
const STILL_TINT = 0xa574cf;
const STILL_ALPHA = 0.25;
/** Over the floor and the rug, under the zones of a vote and every shadow. */
const DEPTH = 0.25;

/** Paints one repeat of the pattern, as many tiles wide and high as there are colours, and returns its key. */
function patternTexture(scene: Phaser.Scene): string {
  const size = COLOURS.length * TILE;
  const texture = createTexture(scene, KEY, size, size);
  for (let row = 0; row < COLOURS.length; row += 1) {
    for (const column of COLOURS.keys()) {
      texture.context.fillStyle = COLOURS[(column + row * ROW_SHIFT) % COLOURS.length];
      texture.context.fillRect(column * TILE, row * TILE, TILE, TILE);
    }
  }
  texture.refresh();
  return KEY;
}

/** The lit floor of the disco, hidden until it is shown. */
export class DiscoFloor {
  private readonly tiles: Phaser.GameObjects.TileSprite;
  private readonly still: Phaser.GameObjects.Rectangle;

  constructor(scene: Phaser.Scene) {
    const height = WORLD.height - WALL_HEIGHT;
    this.tiles = scene.add.tileSprite(0, WALL_HEIGHT, WORLD.width, height, patternTexture(scene)).setOrigin(0).setAlpha(TILE_ALPHA).setDepth(DEPTH).setVisible(false);
    this.still = scene.add.rectangle(0, WALL_HEIGHT, WORLD.width, height, STILL_TINT, STILL_ALPHA).setOrigin(0).setDepth(DEPTH).setVisible(false);
  }

  /** Lights the tiles with the colours of a step, each one tile further along the pattern than the step before. */
  show(step: number): void {
    const offset = (step % COLOURS.length) * TILE;
    // With the Canvas renderer every write of the position paints the floor again, also of the same one.
    if (this.tiles.tilePositionX !== offset) {this.tiles.tilePositionX = offset;}
    this.tiles.setVisible(true);
    this.still.setVisible(false);
  }

  /** Tints the whole floor with one colour, for who asked for less motion. */
  showStill(): void {
    this.tiles.setVisible(false);
    this.still.setVisible(true);
  }

  hide(): void {
    this.tiles.setVisible(false);
    this.still.setVisible(false);
  }
}
