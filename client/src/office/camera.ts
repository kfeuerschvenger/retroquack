import { WORLD, type Point } from '@retroquack/shared';

/** The smallest whole zoom that leaves no empty border around the office. A whole number keeps every sprite pixel the same size on screen. */
/** How far a shake of the view reaches, in world pixels. The backdrop goes that much past the office, so that a shake at its edge shows no strip of nothing. */
export const SHAKE_PIXELS = 2;

export function cameraZoom(width: number, height: number): number {
  return Math.max(1, Math.ceil(Math.max(width / WORLD.width, height / WORLD.height)));
}

/** The room kept between this person and the bottom of the view, in world pixels: the name above the head, the feet, and the emote bar over the lower edge of the screen. */
const FLOOR_MARGIN = 80;

/**
 * How far below the middle of the view this person stands, in world pixels. The wall with the board, the cabinet and the wardrobe is above the place where people appear, and on a short window at zoom 2 a view centred on them cuts the top of the wall off. This puts the top of the view at the top of the office when the person is near enough for that, and no lower than leaves `FLOOR_MARGIN` under them when they are not. The bounds of the camera hold the view inside the office either way.
 */
export function standingOffset(height: number, zoom: number, y: number): number {
  const visible = height / zoom;
  return Math.round(Math.min(Math.max(y - visible / 2, 0), Math.max(visible / 2 - FLOOR_MARGIN, 0)));
}

/** The share of the way that the camera takes to a person each frame. */
const CAMERA_FOLLOW = 0.12;

/** How the camera follows: smoothly, or at once when movement is reduced. */
export function cameraFollow(reduced: boolean): number {
  return reduced ? 1 : CAMERA_FOLLOW;
}

/** Puts the parts of the office that move on their own in line with the setting of the animations. The camera is missing until the office is built. */
export function applyMotion(reduced: boolean, dust: readonly { setVisible: (visible: boolean) => unknown }[], camera?: { setLerp: (x: number, y: number) => unknown }): void {
  for (const emitter of dust) {emitter.setVisible(!reduced);}
  camera?.setLerp(cameraFollow(reduced), cameraFollow(reduced));
}

/** Writes into `into` where the middle of the top edge of the screen is for something that does not scroll with the camera. The camera still zooms such a thing around the middle of the view, so this undoes the zoom. It does not depend on where the camera looks, so what hangs there stays still during a walk. */
export function screenTop({ width, height, zoom }: Readonly<{ width: number; height: number; zoom: number }>, into: Point): void {
  into.x = width / 2;
  into.y = (height - height / zoom) / 2;
}
