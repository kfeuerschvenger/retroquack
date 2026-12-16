import type Phaser from 'phaser';
import { drawOrder, type LayerManifest } from './characters.ts';

const GLOW_REACH = 9;
/** Opacity by distance from the sprite: a solid bright edge, then a wide halo. */
const GLOW_ALPHA = [255, 255, 200, 160, 124, 92, 62, 36, 16];
const GLOW_EDGE = [255, 250, 205];
const GLOW_HALO = [255, 205, 60];

/** Draws the layers of a character into one texture, so the office moves a single sprite. */
export function composeCharacter(scene: Phaser.Scene, key: string, layers: readonly string[], manifest: LayerManifest): void {
  const { frame, columns, animations } = manifest;
  const rows = Object.keys(animations).length * 4;
  const texture = createTexture(scene, key, columns * frame, rows * frame);
  for (const layer of drawOrder(layers, manifest)) {
    texture.context.drawImage(scene.textures.get(`layer:${layer}`).getSourceImage() as HTMLImageElement, 0, 0);
  }
  addFrames(texture, columns, rows, frame, frame);
  texture.refresh();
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
  const pen = scratch.getContext('2d', { willReadFrequently: true })!;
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
  const { width, height, data } = source;
  const result = new ImageData(width, height);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let nearest = Infinity;
      for (let dy = -GLOW_REACH; dy <= GLOW_REACH; dy += 1) {
        for (let dx = -GLOW_REACH; dx <= GLOW_REACH; dx += 1) {
          const sx = x + dx;
          const sy = y + dy;
          if (sx < 0 || sy < 0 || sx >= width || sy >= height || data[(sy * width + sx) * 4 + 3] === 0) continue;
          nearest = Math.min(nearest, Math.hypot(dx, dy));
        }
      }
      const step = Math.max(0, Math.ceil(nearest) - 1);
      result.data.set([...(step < 2 ? GLOW_EDGE : GLOW_HALO), GLOW_ALPHA[step] ?? 0], (y * width + x) * 4);
    }
  }
  return result;
}

/** A soft oval shadow, drawn pixel by pixel so that it matches the density of the sprites. */
export function shadowTexture(scene: Phaser.Scene, width: number): string {
  const key = `shadow:${width}`;
  if (scene.textures.exists(key)) return key;
  const height = Math.max(6, Math.round(Math.min(width * 0.35, 14)));
  const texture = createTexture(scene, key, width, height);
  paint(texture, (x, y) => {
    const u = (x + 0.5) / (width / 2) - 1;
    const v = (y + 0.5) / (height / 2) - 1;
    const distance = u * u + v * v;
    return [39, 25, 32, distance > 1 ? 0 : distance > 0.6 ? 40 : 80];
  });
  return key;
}

/** The slanted patch of daylight that the window throws on the floor. */
export function daylightTexture(scene: Phaser.Scene, width: number, height: number): string {
  const key = 'daylight';
  if (scene.textures.exists(key)) return key;
  const texture = createTexture(scene, key, width, height);
  const beam = 92;
  paint(texture, (x, y) => {
    const along = x - Math.floor(y * 0.55);
    const inside = along >= 0 && along < beam && along % 31 > 2;
    // Four steps instead of a smooth gradient, which would look out of place over pixel art.
    const strength = 4 - Math.floor((y / height) * 4);
    return [255, 240, 190, inside ? strength * 14 : 0];
  });
  return key;
}

function paint(texture: Phaser.Textures.CanvasTexture, colour: (x: number, y: number) => number[]): void {
  const image = new ImageData(texture.width, texture.height);
  for (let y = 0; y < texture.height; y += 1) {
    for (let x = 0; x < texture.width; x += 1) image.data.set(colour(x, y), (y * texture.width + x) * 4);
  }
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
}

function createTexture(scene: Phaser.Scene, key: string, width: number, height: number): Phaser.Textures.CanvasTexture {
  const texture = scene.textures.createCanvas(key, width, height);
  if (!texture) throw new Error(`The texture ${key} already exists`);
  return texture;
}

function addFrames(texture: Phaser.Textures.CanvasTexture, columns: number, rows: number, width: number, height: number): void {
  for (let index = 0; index < columns * rows; index += 1) {
    texture.add(index, 0, (index % columns) * width, Math.floor(index / columns) * height, width, height);
  }
}
