import { RUG, TILE, WALL_HEIGHT, WALL_PROPS, WORLD, type Prop } from '@retroquack/shared';
import type Phaser from 'phaser';
import { floorFrame } from './floor.ts';
import { createTexture } from './textures.ts';

const KEY = 'backdrop';
/** Which point of a picture its position names, as a share of its size. */
const TOP_LEFT = { originX: 0, originY: 0 };
const CENTRE = { originX: 0.5, originY: 0.5 };
const BOTTOM_CENTRE = { originX: 0.5, originY: 1 };

/** What hangs on the wall and stays apart from the backdrop, so that the view outside can change without painting the room again. */
const SEPARATE_WALL_PROPS: readonly Prop[] = WALL_PROPS.filter((prop) => prop.sprite === 'window');

/** A picture that is part of the backdrop. `x` and `y` are where its origin goes. */
interface Piece {
  sprite: string;
  /** Which picture of a sheet, when the sprite is one. */
  frame?: number;
  x: number;
  y: number;
  originX: number;
  originY: number;
}

function floorPieces(): Piece[] {
  const pieces: Piece[] = [];
  for (let row = WALL_HEIGHT / TILE; row < WORLD.height / TILE; row += 1) {
    for (let column = 0; column < WORLD.width / TILE; column += 1) {
      pieces.push({ sprite: 'floor-tiles', frame: floorFrame(column, row), x: column * TILE, y: row * TILE, ...TOP_LEFT });
    }
  }
  return pieces;
}

/** Everything of the room that never changes and lies under everybody, in the order in which it is painted. */
export function backdropPieces(): Piece[] {
  const wall = Array.from({ length: WORLD.width / TILE }, (_, column) => ({ sprite: 'wall', x: column * TILE, y: 0, ...TOP_LEFT }));
  const hung = WALL_PROPS.filter((prop) => !SEPARATE_WALL_PROPS.includes(prop)).map(({ sprite, frame, x, y }) => ({ sprite, frame, x, y, ...BOTTOM_CENTRE }));
  return [...floorPieces(), ...wall, { sprite: 'rug', ...RUG, ...CENTRE }, ...hung];
}

/** Paints the backdrop into one picture, which costs the renderer far less than hundreds of objects. It is a canvas, so it exists with both renderers and comes back after a lost WebGL context. */
function backdropTexture(scene: Phaser.Scene): string {
  const texture = createTexture(scene, KEY, WORLD.width, WORLD.height);
  for (const { sprite, frame, x, y, originX, originY } of backdropPieces()) {
    // Without a frame this is the whole picture. A picture that did not load gives the stand-in of Phaser, so the office opens without it.
    const { source, cutX, cutY, cutWidth, cutHeight } = scene.textures.get(sprite).get(frame);
    const left = x - cutWidth * originX;
    const top = y - cutHeight * originY;
    texture.context.drawImage(source.image as CanvasImageSource, cutX, cutY, cutWidth, cutHeight, left, top, cutWidth, cutHeight);
  }
  texture.refresh();
  return KEY;
}

/** Puts the room under everybody: its backdrop, and over it what hangs on the wall on its own. The pictures of the office must be loaded. */
export function addBackdrop(scene: Phaser.Scene): void {
  scene.add.image(0, 0, backdropTexture(scene)).setOrigin(0);
  for (const { sprite, x, y } of SEPARATE_WALL_PROPS) {scene.add.image(x, y, sprite).setOrigin(BOTTOM_CENTRE.originX, BOTTOM_CENTRE.originY);}
}
