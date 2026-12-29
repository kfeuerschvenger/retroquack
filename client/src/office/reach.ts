import type { Point } from '@retroquack/shared';

/** How close a character must be to use an object. */
export const REACH = 58;

/** The object that a character who stands at a point is offered: of those within reach, the one whose spot is nearest. */
export function nearestInReach<T extends { spot: Point }>(items: readonly T[], point: Point): T | undefined {
  let nearest: T | undefined;
  let best = REACH;
  for (const item of items) {
    const distance = Math.hypot(item.spot.x - point.x, item.spot.y - point.y);
    if (distance < best) {
      nearest = item;
      best = distance;
    }
  }
  return nearest;
}

/** As `nearestInReach`, but what yields is offered only when nothing else is within reach, such as a chair that somebody rides past an object. */
export function nearestYielding<T extends { spot: Point }>(items: readonly T[], point: Point, yields: (item: T) => boolean): T | undefined {
  return nearestInReach(items.filter((item) => !yields(item)), point) ?? nearestInReach(items.filter(yields), point);
}

/** The object that a still character turns to while its window is open. A chair that somebody rides is never one, since its rider would always turn to it. */
export function objectToFace<T extends { id: string; spot: Point }>(items: readonly T[], point: Point, ridden: boolean): T | undefined {
  return nearestInReach(items.filter((item) => !(ridden && item.id === 'chair')), point);
}
