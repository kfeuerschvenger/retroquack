import type Phaser from 'phaser';
import { reducedMotion } from '../net/motionSetting.ts';
import { isFlipped, markFrame } from './markLook.ts';

/** Over the floor and the rug, under the disco tiles, the vote zones and every shadow. A newer mark lies over an older one. */
export const MARK_DEPTH = 0.1;
const DEPTH_STEP = 1e-7;
/** How long a mark takes to fade when it goes. */
const FADE_MS = 600;

/** A mark as the room state holds it. */
export interface Mark {
  id: number;
  kind: string;
  x: number;
  y: number;
}

/** The marks of the room by their id. */
export interface Marks {
  forEach: (visit: (mark: Mark, key: string) => void) => void;
  get: (key: string) => Mark | undefined;
}

/** The marks on the floor as they are drawn. They never change once they lie there. */
export class MarkLayer {
  private readonly scene: Phaser.Scene;
  /** Whether the throw of a mark is still on screen, which keeps its mark back until it lands. */
  private readonly held: (id: number) => boolean;
  private readonly shown = new Map<string, Phaser.GameObjects.Image>();
  private marks: Marks | undefined;

  constructor(scene: Phaser.Scene, held: (id: number) => boolean) {
    this.scene = scene;
    this.held = held;
  }

  /** Brings the floor up to date with the marks of the room. */
  sync(marks: Marks | undefined): void {
    this.marks = marks;
    this.refresh();
  }

  /** Draws the marks that have landed and fades those that the room no longer holds. */
  refresh(): void {
    for (const [key, image] of this.shown) {
      if (!this.marks?.get(key)) {this.remove(key, image);}
    }
    this.marks?.forEach((mark, key) => {
      if (!this.shown.has(key) && !this.held(mark.id)) {this.shown.set(key, this.draw(mark));}
    });
  }

  private draw({ id, kind, x, y }: Mark): Phaser.GameObjects.Image {
    return this.scene.add.image(x, y, 'throw-marks', markFrame(kind, id)).setFlipX(isFlipped(id)).setDepth(MARK_DEPTH + id * DEPTH_STEP);
  }

  private remove(key: string, image: Phaser.GameObjects.Image): void {
    this.shown.delete(key);
    if (reducedMotion()) {
      image.destroy();
      return;
    }
    this.scene.tweens.add({ targets: image, alpha: 0, duration: FADE_MS, onComplete: () => image.destroy() });
  }
}
