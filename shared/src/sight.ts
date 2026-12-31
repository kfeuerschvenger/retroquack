/**
 * Where something low on the floor, like a duck, would be out of sight: behind a piece of furniture, or under the bar of actions of the interface. It is a rough test of where its feet are, which is all that a duck needs to choose where to lie down.
 */
import { PLACES, PROPS, WORLD, type Prop } from './layout.ts';
import type { Point } from './path.ts';

/** How much of what stands on the floor is in view over the top of a piece in front of it, and still counts as seen: about half a duck. */
const PEEK = 10;

/** The pictures of what is tall enough to hide a duck, by their sizes. */
const PICTURES: Readonly<Record<string, { width: number; height: number }>> = {
  sofa: { width: 112, height: 54 },
  'low-table': { width: 74, height: 32 },
  'meeting-table': { width: 170, height: 70 },
  desks: { width: 112, height: 58 },
  plants: { width: 44, height: 66 },
  bin: { width: 30, height: 28 },
};

/** The objects that people use and that stand out on the open floor, with the sizes of their pictures. */
const OBJECTS = [
  { ...PLACES.redButton.at, width: 43, height: 46 },
  { ...PLACES.duckCrate.at, width: 40, height: 40 },
  { ...PLACES.feedback.at, width: 28, height: 44 },
];

/** Each thing that hides, as its middle, the line where it touches the floor and the size of its picture. */
const SCREENS = [
  ...PROPS.flatMap(({ sprite, x, y }: Prop) => {
    const picture = PICTURES[sprite];
    return picture ? [{ x, y, ...picture }] : [];
  }),
  ...OBJECTS,
];

/** The floor that the bar of actions covers when the office is in view down to its lower edge: how far from the middle it goes, and how high. */
const BAR = { halfWidth: 130, height: 40 };

const behind = (at: Point, { x, y, width, height }: (typeof SCREENS)[number]): boolean => at.y < y && at.y - PEEK > y - height && Math.abs(at.x - x) < width / 2;

/** Whether something low that stands at a place can be seen. */
export function inSight(at: Point): boolean {
  const underTheBar = at.y > WORLD.height - BAR.height && Math.abs(at.x - WORLD.width / 2) < BAR.halfWidth;
  return !underTheBar && !SCREENS.some((screen) => behind(at, screen));
}
