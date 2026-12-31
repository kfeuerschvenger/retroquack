/**
 * The shadows of what stands in the office. Each one leans with the daylight while its thing stands on the floor in daylight, and is only the oval under it while the thing is off the floor or there is no daylight: under a lamp or in the dark nothing says that a shadow should lean, and a leaning one under somebody in the air would tie them to the floor.
 */
import type { Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { reachOf, shadowOrigin } from './shadowShape.ts';
import { shadowTexture } from './textures.ts';

/** Over the floor, what lies on it and the beams of the windows, and under everybody. */
const SHADOW_DEPTH = 1;

/** The shadows of a scene and whether the daylight that they lean with is on. */
interface Cast {
  daylit: boolean;
  shadows: Set<Shadow>;
}

const casts = new WeakMap<Phaser.Scene, Cast>();

function castOf(scene: Phaser.Scene): Cast {
  let cast = casts.get(scene);
  if (!cast) {
    cast = { daylit: true, shadows: new Set() };
    casts.set(scene, cast);
  }
  return cast;
}

export class Shadow {
  private readonly image: Phaser.GameObjects.Image;
  private readonly cast: Cast;
  private readonly width: number;
  private readonly reach: number;
  private lifted = false;
  /** The reach of the picture on show. */
  private shown: number;

  constructor(scene: Phaser.Scene, { x, y }: Point, width: number, height: number) {
    this.cast = castOf(scene);
    this.width = width;
    this.reach = reachOf(height, width);
    this.shown = this.cast.daylit ? this.reach : 0;
    const origin = shadowOrigin(width, this.shown);
    this.image = scene.add.image(x, y - 1, shadowTexture(scene, width, this.shown)).setOrigin(origin.x, origin.y).setDepth(SHADOW_DEPTH);
    this.cast.shadows.add(this);
  }

  /** Follows its thing to a place of the floor. `lifted` is whether the thing is off the floor, or on a seat. */
  moveTo(x: number, y: number, lifted = false): void {
    this.image.setPosition(x, y - 1);
    if (lifted === this.lifted) {return;}
    this.lifted = lifted;
    this.lean();
  }

  setAlpha(alpha: number): void {
    this.image.setAlpha(alpha);
  }

  /** Shows the picture that fits the light of the moment, and only writes it when that changes. */
  lean(): void {
    const reach = this.cast.daylit && !this.lifted ? this.reach : 0;
    if (reach === this.shown) {return;}
    this.shown = reach;
    const origin = shadowOrigin(this.width, reach);
    this.image.setTexture(shadowTexture(this.image.scene, this.width, reach));
    this.image.setOrigin(origin.x, origin.y);
  }

  destroy(): void {
    this.cast.shadows.delete(this);
    this.image.destroy();
  }
}

/** Lays the shadow of something that stays on its place. The scene keeps it, to turn it with the daylight. */
export function castShadow(scene: Phaser.Scene, at: Point, width: number, height: number): Shadow {
  return new Shadow(scene, at, width, height);
}

/** Turns the daylight of every shadow of a scene, also of those that are made later. */
export function lightShadows(scene: Phaser.Scene, daylit: boolean): void {
  const cast = castOf(scene);
  cast.daylit = daylit;
  for (const shadow of cast.shadows) {shadow.lean();}
}
