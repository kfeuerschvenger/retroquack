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
