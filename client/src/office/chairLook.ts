/** How long a person who was bumped staggers, how long they stay on each side and how far they go, in world pixels. */
export const STAGGER_MS = 600;
const STAGGER_STEP_MS = 100;
const STAGGER_PIXELS = 3;

/** How far the rider is drawn over the floor, so that they sit on the seat. */
export const SEAT_LIFT = 3;

/** How far to the side a person who was bumped at a moment is drawn. It is only drawn there: they stand where they did. */
export function staggerOffset(bumpedAt: number, time: number, reducedMotion: boolean): number {
  const passed = time - bumpedAt;
  if (reducedMotion || passed < 0 || passed >= STAGGER_MS) {return 0;}
  return Math.floor(passed / STAGGER_STEP_MS) % 2 === 0 ? STAGGER_PIXELS : -STAGGER_PIXELS;
}

/** With reduced motion a still icon over the head stands for the stagger. */
export const showsDaze = (bumpedAt: number, time: number, reducedMotion: boolean): boolean => reducedMotion && time >= bumpedAt && time - bumpedAt < STAGGER_MS;
