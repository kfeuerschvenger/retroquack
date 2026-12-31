import { DIRECTIONS, WORLD, type Direction, type Point } from '@retroquack/shared';
import Phaser from 'phaser';
import { BEAM_LENGTH, beamLight, GLOW_RADIUS, glowLight, lampAt } from './headlamp.ts';
import { poseOf } from './officeSheet.ts';
import { createTexture } from './textures.ts';

/** The dark covers the office, names and bubbles included. */
export const DARKNESS_DEPTH = 960;
/** The dark is drawn at half the size of the world and scaled up, which costs a quarter and keeps the edges of the lights in pixels. */
const SCALE = 2;
const DARK_COLOUR = 0x0c0812;
const DARK_ALPHA = 0.93;
/** The colour of the light of a headlamp, and how strongly it tints what it shows. */
const LIGHT_COLOUR = { red: 255, green: 232, blue: 170 };
const LIGHT_TINT = 0.14;
/** The opacity of a pixel that hides what is under it. */
const OPAQUE = 255;
const RGBA = 4;

/** Somebody whose headlamp lights the dark: where the feet are, and the frame of the character, which says where the lamp is and which way it points. */
export interface LampCarrier extends Point {
  frame: number;
}

/** A light in the dark: which picture it is, how wide that picture is, and the square that it covers. */
interface Light {
  key: string;
  width: number;
  size: number;
  x: number;
  y: number;
}

/** Makes the picture of a light once, so that drawing the dark only copies it. `light` says how lit each place is, from the middle. The picture is as many pixels wide as `radius`. */
function lightTexture(scene: Phaser.Scene, key: string, radius: number, light: (x: number, y: number) => number): string {
  const half = radius / SCALE;
  const texture = createTexture(scene, key, radius, radius);
  const image = texture.context.createImageData(radius, radius);
  for (let row = 0; row < radius; row += 1) {
    for (let column = 0; column < radius; column += 1) {
      const alpha = light((column - half + 0.5) * SCALE, (row - half + 0.5) * SCALE);
      image.data.set([LIGHT_COLOUR.red, LIGHT_COLOUR.green, LIGHT_COLOUR.blue, Math.round(alpha * OPAQUE)], (row * radius + column) * RGBA);
    }
  }
  texture.context.putImageData(image, 0, 0);
  texture.refresh();
  return key;
}

/** The dark of a blackout, with the headlamps and what glows cut out of it. It is composed from pictures that are already loaded, and only when a light changes. With WebGL that happens on the graphics card, so a light that moves uploads nothing. */
export class Darkness {
  private readonly picture: Phaser.GameObjects.RenderTexture;
  private readonly beams: Record<Direction, string>;
  private readonly glow: string;
  /** The lights of the picture as it is drawn. They are kept and written over, so that a frame in which nothing moves allocates no list. */
  private readonly lights: Light[] = [];
  /** Whether the picture no longer shows its lights. */
  private stale = true;
  /** How the next light is stamped. A stamp is queued with a copy of these values, so one object serves them all. */
  private readonly brush = { originX: 0, originY: 0, scale: 1, alpha: 1, blendMode: Phaser.BlendModes.NORMAL };

  constructor(scene: Phaser.Scene) {
    this.picture = scene.add.renderTexture(0, 0, WORLD.width / SCALE, WORLD.height / SCALE).setOrigin(0).setScale(SCALE).setDepth(DARKNESS_DEPTH).setVisible(false);
    this.beams = Object.fromEntries(
      DIRECTIONS.map((direction) => [direction, lightTexture(scene, `beam-${direction}`, BEAM_LENGTH, (x, y) => beamLight(x, y, direction))]),
    ) as Record<Direction, string>;
    this.glow = lightTexture(scene, 'duck-light', GLOW_RADIUS, glowLight);
    // A lost WebGL context takes what was drawn with it.
    scene.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => {
      this.stale = true;
    });
  }

  /** Darkens the office around these lights, each at `flicker` times its still size. */
  show(carriers: readonly LampCarrier[], glows: readonly Point[], flicker: number): void {
    let count = 0;
    for (const carrier of carriers) {
      this.place(count, this.beams[poseOf(carrier.frame).direction], BEAM_LENGTH, lampAt(carrier, carrier.frame), flicker);
      count += 1;
    }
    for (const at of glows) {
      this.place(count, this.glow, GLOW_RADIUS, at, flicker);
      count += 1;
    }
    if (count < this.lights.length) {
      this.lights.length = count;
      this.stale = true;
    }
    if (this.stale) {this.paint();}
    this.picture.setVisible(true);
  }

  hide(): void {
    this.picture.setVisible(false);
  }

  /** Puts a light around a place of the office, and notes whether that changes the picture. */
  private place(index: number, key: string, width: number, at: Point, flicker: number): void {
    const light = (this.lights[index] ??= { key: '', width: 0, size: 0, x: 0, y: 0 });
    const size = Math.round(width * flicker);
    const x = Math.round(at.x / SCALE - size / 2);
    const y = Math.round(at.y / SCALE - size / 2);
    if (light.key === key && light.size === size && light.x === x && light.y === y) {return;}
    light.key = key;
    light.width = width;
    light.size = size;
    light.x = x;
    light.y = y;
    this.stale = true;
  }

  private paint(): void {
    this.picture.clear().fill(DARK_COLOUR, DARK_ALPHA);
    // Every light takes its dark away before any of them tints, or one would take away the tint of another.
    this.stampLights(Phaser.BlendModes.ERASE, 1);
    this.stampLights(Phaser.BlendModes.NORMAL, LIGHT_TINT);
    this.picture.render();
    this.stale = false;
  }

  private stampLights(blendMode: Phaser.BlendModes, alpha: number): void {
    this.brush.blendMode = blendMode;
    this.brush.alpha = alpha;
    for (const { key, width, size, x, y } of this.lights) {
      this.brush.scale = size / width;
      this.picture.stamp(key, undefined, x, y, this.brush);
    }
  }
}
