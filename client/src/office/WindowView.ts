import type { Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { CLOUD_FRAME, CLOUDS, cloudLeft, GLASS } from './clouds.ts';

/** The pictures of the layers of a window, by their place in their sheet. The night and the lights have one for each window. */
export const WINDOW_FRAMES = { frame: 0, day: 1, night: 2, lights: 4 } as const;
/** The size of a window, whose position names the middle of its bottom edge. */
export const WINDOW_SIZE = { width: 96, height: 60 };

/** The top left corner of a window from its position. */
export const windowCorner = ({ x, y }: Point): Point => ({ x: x - WINDOW_SIZE.width / 2, y: y - WINDOW_SIZE.height });

/** One window of the wall: the sky, the clouds in it and the frame over both. It lies on the wall, under everything that stands in front. */
export class WindowView {
  private readonly side: number;
  private readonly corner: Point;
  private readonly sky: Phaser.GameObjects.Image;
  private readonly clouds: Phaser.GameObjects.Image[];
  /** The left edge of each cloud as it is drawn, so that only a cloud that moved is written. */
  private readonly lefts: number[] = [];
  private night = false;

  constructor(scene: Phaser.Scene, at: Point, side: number) {
    this.side = side;
    this.corner = windowCorner(at);
    const { x, y } = this.corner;
    // All at the depth of the backdrop, where the order in which they are added stacks them.
    this.sky = scene.add.image(x, y, 'window-layers', WINDOW_FRAMES.day).setOrigin(0);
    this.clouds = CLOUDS.map((_cloud, index) => scene.add.image(x, y + CLOUDS[index].y, 'clouds', index).setOrigin(0));
    scene.add.image(x, y, 'window-layers', WINDOW_FRAMES.frame).setOrigin(0);
  }

  /** Shows the night sky, which has no clouds, or the day. */
  setNight(night: boolean): void {
    this.night = night;
    this.sky.setFrame(night ? WINDOW_FRAMES.night + this.side : WINDOW_FRAMES.day);
    for (const [index, cloud] of this.clouds.entries()) {cloud.setVisible(!night && this.inGlass(this.lefts[index] ?? CLOUDS[index].x));}
  }

  /** Moves the clouds to where they are at a time. */
  drift(time: number, reducedMotion: boolean): void {
    for (const [index, cloud] of this.clouds.entries()) {
      const left = cloudLeft(index, this.side, time, reducedMotion);
      if (left === this.lefts[index]) {continue;}
      this.lefts[index] = left;
      // Only what lies over the glass is drawn, or the cloud would show on the wall beside the frame.
      const from = Math.max(0, GLASS.left - left);
      cloud.setX(this.corner.x + left).setCrop(from, 0, Math.min(CLOUD_FRAME.width, GLASS.right - left) - from, CLOUD_FRAME.height);
      cloud.setVisible(!this.night && this.inGlass(left));
    }
  }

  private inGlass(left: number): boolean {
    return left < GLASS.right && left + CLOUD_FRAME.width > GLASS.left;
  }
}
