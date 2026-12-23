import { coffeeShakes } from '@retroquack/shared';

/** How long a shaking character stays on each side, and how far it goes, in world pixels. */
const SHAKE_STEP_MS = 60;
const SHAKE_PIXELS = 1;

/** How far to the side the character of somebody with these cups is drawn at a moment. It is only drawn there: they stand and walk where they did. */
export function shakeOffset(cups: number, time: number, reducedMotion: boolean): number {
  if (reducedMotion || !coffeeShakes(cups)) {return 0;}
  return Math.floor(time / SHAKE_STEP_MS) % 2 === 0 ? SHAKE_PIXELS : -SHAKE_PIXELS;
}

/** With reduced motion a small cup beside the head stands for the shake. */
export const showsCup = (cups: number, reducedMotion: boolean): boolean => reducedMotion && coffeeShakes(cups);
