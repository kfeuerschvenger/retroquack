import { CATALOGUE } from '@retroquack/shared';
import type Phaser from 'phaser';
import { LIGHT_SLANT } from './lightSlant.ts';
import { shadowAlpha, shadowSize } from './shadowShape.ts';

/** Reads bytes that are written as hexadecimal pairs, the way colours are. */
function bytes(hex: string): number[] {
  return hex.split(' ').map((pair) => Number.parseInt(pair, 16));
}

/** Where the opacity sits among the four bytes of a pixel. */
const ALPHA_OFFSET = 3;

const GLOW_REACH = 9;
/** Opacity by distance from the sprite: a solid bright edge, then a wide halo. */
const GLOW_ALPHA = bytes('ff ff c8 a0 7c 5c 3e 24 10');
const GLOW_EDGE = bytes('ff fa cd');
const GLOW_HALO = bytes('ff cd 3c');

/** The colour of every shadow. */
const SHADOW_COLOUR = bytes('27 19 20');

/** The patch of daylight is a slanted beam cut in stripes, and it fades in a few steps from top to bottom. */
const DAYLIGHT_COLOUR = bytes('ff f0 be');
const DAYLIGHT_BEAM_WIDTH = 92;
const DAYLIGHT_STRIPE_PERIOD = 31;
const DAYLIGHT_STRIPE_GAP = 2;
const DAYLIGHT_STEPS = 4;
const DAYLIGHT_STEP_ALPHA = 14;

/** Turns a drawn character into a texture with numbered frames. */
export function addSheet(scene: Phaser.Scene, key: string, canvas: HTMLCanvasElement): void {
  const texture = scene.textures.addCanvas(key, canvas);
  if (!texture) {throw new Error(`The texture ${key} already exists`);}
  addFrames(texture, canvas.width / CATALOGUE.frame, canvas.height / CATALOGUE.frame, CATALOGUE.frame, CATALOGUE.frame);
}

/**
 * Builds the glow of a sprite: its silhouette grown by a few pixels, fading outwards. It works per frame, and each frame gets a margin so the glow of one never reaches another.
 */
export function createGlow(scene: Phaser.Scene, key: string, source: string, frameWidth: number, frameHeight: number): void {
  const image = scene.textures.get(source).getSourceImage() as HTMLImageElement;
  const columns = image.width / frameWidth;
  const rows = image.height / frameHeight;
  const width = frameWidth + GLOW_REACH * 2;
  const height = frameHeight + GLOW_REACH * 2;
  const scratch = document.createElement('canvas');
  scratch.width = width;
  scratch.height = height;
  const pen = scratch.getContext('2d', { willReadFrequently: true });
  if (!pen) {
    throw new Error('The browser gave no 2D context for a canvas');
  }
  const texture = createTexture(scene, key, columns * width, rows * height);
  for (let row = 0; row < rows; row += 1) {
    for (let column = 0; column < columns; column += 1) {
      pen.clearRect(0, 0, width, height);
      pen.drawImage(image, column * frameWidth, row * frameHeight, frameWidth, frameHeight, GLOW_REACH, GLOW_REACH, frameWidth, frameHeight);
      texture.context.putImageData(glowOf(pen.getImageData(0, 0, width, height)), column * width, row * height);
    }
  }
  addFrames(texture, columns, rows, width, height);
  texture.refresh();
}

function glowOf(source: ImageData): ImageData {
  const { width, height } = source;
  return new ImageData(glowPixels(width, height, source.data), width, height);
}

/**
 * The glow of a sprite as RGBA pixels: each pixel takes its colour and opacity from its distance to the nearest visible pixel of `data`. The distances come from an exact squared-distance transform in two passes, so the cost grows with the number of pixels and not with the reach of the glow times that number.
 */
export function glowPixels(width: number, height: number, data: ArrayLike<number>): Uint8ClampedArray<ArrayBuffer> {
  const opaque = new Uint8Array(width * height);
  for (let index = 0; index < opaque.length; index += 1) {opaque[index] = data[index * 4 + ALPHA_OFFSET] === 0 ? 0 : 1;}
  const distances = squaredDistances(width, height, opaque);
  const result = new Uint8ClampedArray(width * height * 4);
  for (const [index, distance] of distances.entries()) {
    // Nothing visible within reach leaves an invisible pixel.
    const step = Math.max(0, Math.ceil(Math.sqrt(distance)) - 1);
    result.set([...(step < 2 ? GLOW_EDGE : GLOW_HALO), GLOW_ALPHA[step] ?? 0], index * 4);
  }
  return result;
}

const FAR = 1e20;

/** For each pixel, the squared distance to the nearest pixel that is set. A pixel with none gets a number larger than any distance of the image. */
function squaredDistances(width: number, height: number, set: Uint8Array): Float64Array {
  const grid = new Float64Array(width * height);
  for (let index = 0; index < grid.length; index += 1) {grid[index] = set[index] ? 0 : FAR;}
  const size = Math.max(width, height);
  const line = new Float64Array(size);
  const out = new Float64Array(size);
  const hull = new Int32Array(size);
  const bounds = new Float64Array(size + 1);
  for (let x = 0; x < width; x += 1) {
    for (let y = 0; y < height; y += 1) {line[y] = grid[y * width + x];}
    lowerEnvelope(line, out, hull, bounds, height);
    for (let y = 0; y < height; y += 1) {grid[y * width + x] = out[y];}
  }
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {line[x] = grid[y * width + x];}
    lowerEnvelope(line, out, hull, bounds, width);
    for (let x = 0; x < width; x += 1) {grid[y * width + x] = out[x];}
  }
  return grid;
}

/** One pass of the transform of Felzenszwalb and Huttenlocher: the lower envelope of the parabolas that each value of `line` makes, read at every position. */
function lowerEnvelope(line: Float64Array, out: Float64Array, hull: Int32Array, bounds: Float64Array, length: number): void {
  let last = 0;
  hull[0] = 0;
  bounds[0] = -Infinity;
  bounds[1] = Infinity;
  for (let q = 1; q < length; q += 1) {
    let crossing: number;
    for (;;) {
      const p = hull[last];
      crossing = (line[q] + q * q - (line[p] + p * p)) / (2 * q - 2 * p);
      if (crossing > bounds[last]) {break;}
      last -= 1;
    }
    last += 1;
    hull[last] = q;
    bounds[last] = crossing;
    bounds[last + 1] = Infinity;
  }
  last = 0;
  for (let q = 0; q < length; q += 1) {
    while (bounds[last + 1] < q) {last += 1;}
    const p = hull[last];
    out[q] = (q - p) * (q - p) + line[p];
  }
}

/** A soft shadow of an oval `width` pixels wide, cast `reach` rows away from the daylight, drawn pixel by pixel so that it matches the density of the sprites. */
export function shadowTexture(scene: Phaser.Scene, width: number, reach = 0): string {
  const key = `shadow:${width}:${reach}`;
  if (!scene.textures.exists(key)) {
    const size = shadowSize(width, reach);
    const texture = createTexture(scene, key, size.width, size.height);
    paint(texture, (x, y) => [...SHADOW_COLOUR, shadowAlpha(x, y, width, reach)]);
  }
  return key;
}

/** The slanted patch of daylight that the window throws on the floor. */
export function daylightTexture(scene: Phaser.Scene, width: number, height: number): string {
  const key = 'daylight';
  if (!scene.textures.exists(key)) {
    const texture = createTexture(scene, key, width, height);
    paint(texture, (x, y) => {
      const along = x - Math.floor(y * LIGHT_SLANT);
      const inside = along >= 0 && along < DAYLIGHT_BEAM_WIDTH && along % DAYLIGHT_STRIPE_PERIOD > DAYLIGHT_STRIPE_GAP;
      // A few steps instead of a smooth gradient, which would look out of place over pixel art.
      const strength = DAYLIGHT_STEPS - Math.floor((y / height) * DAYLIGHT_STEPS);
      return [...DAYLIGHT_COLOUR, inside ? strength * DAYLIGHT_STEP_ALPHA : 0];
    });
  }
  return key;
}

function paint(texture: Phaser.Textures.CanvasTexture, colour: (x: number, y: number) => number[]): void {
  const image = new ImageData(texture.width, texture.height);
  for (let y = 0; y < texture.height; y += 1) {
    for (let x = 0; x < texture.width; x += 1) {image.data.set(colour(x, y), (y * texture.width + x) * 4);}
  }
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
}

/** A blank canvas texture under a key that must be free. */
export function createTexture(scene: Phaser.Scene, key: string, width: number, height: number): Phaser.Textures.CanvasTexture {
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) {throw new Error(`The texture ${key} already exists`);}
  return texture;
}

function addFrames(texture: Phaser.Textures.CanvasTexture, columns: number, rows: number, width: number, height: number): void {
  for (let index = 0; index < columns * rows; index += 1) {
    texture.add(index, 0, (index % columns) * width, Math.floor(index / columns) * height, width, height);
  }
}
