/**
 * The lit windows of the city, the stars and the moon of one window, drawn over the dark of a blackout. The dark covers the whole office, so the lights go over it, with a hole wherever something stands in front of the window: a person, a name, the coffee machine or its steam hide them as they hide the window by day.
 */
import type { Point } from '@retroquack/shared';
import Phaser from 'phaser';
import { DARKNESS_DEPTH } from './Darkness.ts';
import { WINDOW_FRAMES, WINDOW_SIZE, windowCorner } from './WindowView.ts';

/** Just over the dark, and under the mirror ball and the beacon. */
const DEPTH = DARKNESS_DEPTH + 1;
/** What stands is at least this deep, and under it are the backdrop and what hangs on the wall. Some of what lies on the floor is this deep or deeper, and none of it reaches up to a window. */
const STANDING_DEPTH = 1;
/** How many opacities of what is in front are told apart. The glow of an object pulses on every frame, and a hole that follows it in few steps looks the same as one that follows every one. */
const ALPHA_STEPS = 4;

/** Something of the display list that may stand in front of the window. */
type Thing = Phaser.GameObjects.Image;

export class NightLights {
  private readonly side: number;
  private readonly corner: Point;
  private readonly picture: Phaser.GameObjects.RenderTexture;
  private readonly front: Thing[] = [];
  /** What the picture was drawn with in front of it, or null when it has to be drawn again. */
  private drawn: string | null = null;

  constructor(scene: Phaser.Scene, at: Point, side: number) {
    this.side = side;
    this.corner = windowCorner(at);
    this.picture = scene.add.renderTexture(this.corner.x, this.corner.y, WINDOW_SIZE.width, WINDOW_SIZE.height).setOrigin(0).setDepth(DEPTH).setVisible(false);
    // A lost WebGL context takes what was drawn with it.
    scene.renderer.on(Phaser.Renderer.Events.RESTORE_WEBGL, () => {
      this.drawn = null;
    });
  }

  show(shown: boolean): void {
    this.picture.setVisible(shown);
  }

  /** Cuts out of the lights whatever stands in front of the window now, and draws them again only when that changed. */
  cover(list: readonly Phaser.GameObjects.GameObject[]): void {
    const { front } = this;
    front.length = 0;
    let seen = '';
    for (const object of list) {
      const thing = object as Thing;
      if (!this.covers(thing)) {continue;}
      front.push(thing);
      // The lights are drawn in whole pixels, so a move of less than one changes nothing.
      seen += `${thing.texture.key}:${thing.frame.name}:${thing.width}x${thing.height}:${Math.round(thing.x)}:${Math.round(thing.y)}:${Math.round(thing.alpha * ALPHA_STEPS)};`;
    }
    if (seen === this.drawn) {return;}
    this.drawn = seen;
    this.picture.clear().stamp('window-layers', WINDOW_FRAMES.lights + this.side, 0, 0, { originX: 0, originY: 0 });
    if (front.length > 0) {this.picture.erase(front, -this.corner.x, -this.corner.y);}
    this.picture.render();
  }

  /** Whether it shows, and is between the floor and the dark. */
  private stands({ depth, visible, alpha }: Thing): boolean {
    return visible && alpha > 0 && depth >= STANDING_DEPTH && depth < DARKNESS_DEPTH;
  }

  private covers(thing: Thing): boolean {
    // Shapes and particle emitters have no size and cut no hole. A puff, a feather or a drop that crosses a window shows the lights through it for the moment it lasts, which costs less than measuring every particle on every frame.
    if (!this.stands(thing) || !thing.width) {return false;}
    const left = thing.x - thing.displayOriginX - this.corner.x;
    const top = thing.y - thing.displayOriginY - this.corner.y;
    return left < WINDOW_SIZE.width && left + thing.width > 0 && top < WINDOW_SIZE.height && top + thing.height > 0;
  }
}
