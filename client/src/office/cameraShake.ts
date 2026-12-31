import Phaser from 'phaser';
import { SHAKE_PIXELS } from './camera.ts';

/** How long the view shakes. It moves whole world pixels at most, which keeps every sprite pixel on its grid. */
export const SHAKE_MS = 120;

/** Shakes the view without moving where the camera looks, so it ends where it was. */
export function shakeView(camera: Phaser.Cameras.Scene2D.Camera): void {
  // Phaser takes the reach as a share of the size of the view times its zoom.
  const reach = new Phaser.Math.Vector2(SHAKE_PIXELS / (camera.width * camera.zoom), SHAKE_PIXELS / (camera.height * camera.zoom));
  camera.shake(SHAKE_MS, reach);
}
