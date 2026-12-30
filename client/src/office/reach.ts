import type { Point } from '@retroquack/shared';

/** How close a character must be to use an object. */
export const REACH = 58;

export function isWithin(from: Point, spot: Point, reach: number): boolean {
  return Math.hypot(spot.x - from.x, spot.y - from.y) < reach;
}

/** Where a straight stretch that starts outside a circle first enters it, or null when it never does. */
function entryOf(a: Point, b: Point, centre: Point, radius: number): Point | null {
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const fromX = a.x - centre.x;
  const fromY = a.y - centre.y;
  const length = dx * dx + dy * dy;
  const along = fromX * dx + fromY * dy;
  const discriminant = along * along - length * (fromX * fromX + fromY * fromY - radius * radius);
  if (length === 0 || discriminant < 0) {return null;}
  const share = (-along - Math.sqrt(discriminant)) / length;
  return share >= 0 && share <= 1 ? { x: a.x + dx * share, y: a.y + dy * share } : null;
}

/** A path from a point outside the radius of a spot, cut where it first comes that close, or null when it never does. */
export function stopWithin(from: Point, path: readonly Point[], spot: Point, radius: number): Point[] | null {
  let start = from;
  for (const [index, end] of path.entries()) {
    const entry = entryOf(start, end, spot, radius);
    if (entry) {return [...path.slice(0, index), entry];}
    start = end;
  }
  return null;
}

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
