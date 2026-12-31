/**
 * The clouds that drift past the windows and how much of the sun they take. Both are functions of the shared time alone, so every page shows the same sky without a message.
 */

/** The part of a window that shows the sky, from its top left corner. The right and the bottom edges are outside it. */
export const GLASS = { left: 5, right: 91 };
/** The size of the picture of a cloud. */
export const CLOUD_FRAME = { width: 20, height: 6 };

/** Where each cloud starts in its window, how wide it is drawn and how long it takes to move a pixel. */
export const CLOUDS = [
  { x: 12, y: 15, width: 14, stepMs: 400 },
  { x: 58, y: 19, width: 18, stepMs: 550 },
  { x: 38, y: 30, width: 16, stepMs: 700 },
] as const;

/** A cloud that leaves on the right comes back from the left of the window. */
const LOOP_START = -CLOUD_FRAME.width;
const LOOP_LENGTH = 116;
/** How far apart in time the two windows are, so that each has its own moment. */
const WINDOW_APART_MS = 23_000;

/** The columns of a window whose clouds take from its beam. */
const SUN = { left: 33, right: 62 };
/** The strength of a beam by how much of the width of the sun one cloud covers, the most covered first. */
const DIMMING = [
  { over: 15, strength: 0.67 },
  { over: 9, strength: 0.8 },
  { over: 0, strength: 0.9 },
] as const;

/** The left edge of a cloud in a window, in whole pixels. With reduced motion it rests where it starts. */
export function cloudLeft(cloud: number, side: number, time: number, reducedMotion: boolean): number {
  const { x, stepMs } = CLOUDS[cloud];
  if (reducedMotion) {return x;}
  const moved = Math.floor((time + side * WINDOW_APART_MS) / stepMs);
  return ((x - LOOP_START + moved) % LOOP_LENGTH) + LOOP_START;
}

/**
 * How strong the beam of a window is, from 1 under a clear sun down to two thirds. It goes by the cloud that covers most, and not by their sum, which would step back and forth as one comes in while another leaves. With reduced motion the beam does not change.
 */
export function beamStrength(side: number, time: number, reducedMotion: boolean): number {
  if (reducedMotion) {return 1;}
  const covered = Math.max(
    ...CLOUDS.map(({ width }, cloud) => {
      const left = cloudLeft(cloud, side, time, false);
      return Math.min(left + width, SUN.right) - Math.max(left, SUN.left);
    }),
  );
  return DIMMING.find(({ over }) => covered > over)?.strength ?? 1;
}
