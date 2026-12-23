import { describe, expect, it } from 'vitest';
import { DUCK_START, FLOOR_BOUNDS, GOOSE_DOOR, OBSTACLES, PLACES, PLAYER_START } from './layout.ts';
import { Floor, type Point } from './path.ts';

/** Where each object is used, whichever objects the office has. */
const SPOTS = Object.values(PLACES).map((place) => place.spot);
const { at: FEEDBACK, spot: FEEDBACK_SPOT } = PLACES.feedback;
const NEWS_SPOT = PLACES.news.spot;
/** The sweep over every free spot runs hundreds of path searches, which the coverage instrumentation slows past the default 5 s. */
const SWEEP_TIMEOUT_MS = 30_000;
import { voteZones } from './vote.ts';

const bounds = { left: 0, top: 0, right: 200, bottom: 200 };
const wall = { x: 90, y: 0, width: 20, height: 160 };

function expectClear(floor: Floor, from: Point, path: Point[]) {
  let current = from;
  for (const point of path) {
    expect(floor.isClear(current, point)).toBe(true);
    current = point;
  }
}

describe('Floor', () => {
  it('goes straight when nothing is in the way', () => {
    expect(new Floor(bounds, []).findPath({ x: 10, y: 10 }, { x: 150, y: 90 })).toEqual([{ x: 150, y: 90 }]);
  });

  it('walks around an obstacle without touching it', () => {
    const floor = new Floor(bounds, [wall]);
    const from = { x: 20, y: 20 };
    const path = floor.findPath(from, { x: 180, y: 20 });
    expect(path.at(-1)).toEqual({ x: 180, y: 20 });
    expect(path.length).toBeGreaterThan(1);
    expectClear(floor, from, path);
  });

  it('returns no path when the target is sealed off', () => {
    const floor = new Floor(bounds, [{ ...wall, height: 200 }]);
    expect(floor.findPath({ x: 20, y: 20 }, { x: 180, y: 20 })).toEqual([]);
  });

  it('stops beside furniture when the target is inside it', () => {
    const floor = new Floor(bounds, [wall]);
    const goal = floor.findPath({ x: 20, y: 80 }, { x: 95, y: 80 }).at(-1)!;
    expect(floor.isFree(goal.x, goal.y)).toBe(true);
    expect(Math.abs(goal.x - 95)).toBeLessThan(30);
  });

  it('slides along a wall instead of stopping', () => {
    const floor = new Floor(bounds, [wall]);
    expect(floor.slide({ x: 79, y: 50 }, 5, 5)).toEqual({ x: 79, y: 55 });
  });

  it('notices a walk that only grazes a corner', () => {
    const floor = new Floor(bounds, [wall]);
    expect(floor.isClear({ x: 79.5, y: 160 }, { x: 84.5, y: 165 })).toBe(false);
    expect(floor.isClear({ x: 70, y: 164 }, { x: 180, y: 164 })).toBe(true);
  });

  it('takes a position that is not a number for outside', () => {
    expect(new Floor(bounds, []).isFree(Number.NaN, 50)).toBe(false);
  });

  it('never leaves the room', () => {
    expect(new Floor(bounds, []).slide({ x: 199, y: 199 }, 5, 5)).toEqual({ x: 199, y: 199 });
  });
});

describe('the office layout', () => {
  const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

  it('starts everyone on free floor', () => {
    for (const spot of [PLAYER_START, DUCK_START, GOOSE_DOOR, ...SPOTS]) {expect(floor.isFree(spot.x, spot.y)).toBe(true);}
  });

  it('takes the floor of the furniture and of the objects, and no other', () => {
    expect([...OBSTACLES].sort((a, b) => a.x - b.x || a.y - b.y)).toEqual(
      [
        { x: 14, y: 116, width: 32, height: 18 }, { x: 78, y: 110, width: 112, height: 44 }, { x: 118, y: 168, width: 24, height: 20 }, { x: 202, y: 104, width: 44, height: 24 },
        { x: 260, y: 100, width: 64, height: 26 }, { x: 267, y: 371, width: 30, height: 16 }, { x: 502, y: 112, width: 36, height: 16 }, { x: 558, y: 100, width: 44, height: 28 }, { x: 676, y: 100, width: 28, height: 26 }, { x: 752, y: 100, width: 96, height: 38 },
        { x: 910, y: 116, width: 32, height: 18 }, { x: 394, y: 338, width: 112, height: 34 }, { x: 414, y: 406, width: 72, height: 18 }, { x: 94, y: 322, width: 112, height: 28 },
        { x: 94, y: 492, width: 112, height: 28 }, { x: 676, y: 344, width: 168, height: 36 }, { x: 890, y: 284, width: 20, height: 16 }, { x: 842, y: 484, width: 36, height: 16 }, { x: 14, y: 606, width: 32, height: 16 },
        { x: 910, y: 606, width: 32, height: 16 }, { x: 232, y: 502, width: 30, height: 14 },
      ].sort((a, b) => a.x - b.x || a.y - b.y),
    );
  });

  it('keeps the place of each object further from the others than a character reaches, so that standing at one never offers two', () => {
    SPOTS.forEach((spot, index) => {
      for (const other of SPOTS.slice(index + 1)) {expect(Math.hypot(spot.x - other.x, spot.y - other.y)).toBeGreaterThanOrEqual(58);}
    });
  });

  it('leaves the suggestion box on the floor, where it blocks the people who walk into it', () => {
    expect(floor.isFree(FEEDBACK.x, FEEDBACK.y - 4)).toBe(false);
  });

  it('keeps the suggestion box off the vote zones, the spot of the news notebook and the table around it', () => {
    const box = OBSTACLES.find((obstacle) => obstacle.x <= FEEDBACK.x && FEEDBACK.x <= obstacle.x + obstacle.width && obstacle.y + obstacle.height === FEEDBACK.y)!;
    expect(box).toBeDefined();
    const overlaps = (a: { x: number; y: number; width: number; height: number }, b: typeof a) => a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height;
    for (const count of [2, 3, 4]) {for (const zone of voteZones(count)) {expect(overlaps(zone, box)).toBe(false);}}
    for (const other of OBSTACLES.filter((obstacle) => obstacle !== box)) {expect(overlaps(other, { x: box.x - 24, y: box.y - 24, width: box.width + 48, height: box.height + 48 })).toBe(false);}
    expect(Math.hypot(FEEDBACK_SPOT.x - NEWS_SPOT.x, FEEDBACK_SPOT.y - NEWS_SPOT.y)).toBeGreaterThan(100);
  });

  it('keeps the duck crate off the vote zones and out of the reach of every other object', () => {
    const { obstacle, spot } = PLACES.duckCrate;
    const overlaps = (zone: { x: number; y: number; width: number; height: number }) => obstacle.x < zone.x + zone.width && zone.x < obstacle.x + obstacle.width && obstacle.y < zone.y + zone.height && zone.y < obstacle.y + obstacle.height;
    for (const count of [2, 3, 4]) {expect(voteZones(count).filter(overlaps)).toEqual([]);}
    const distances = SPOTS.filter((other) => other !== spot).map((other) => Math.hypot(spot.x - other.x, spot.y - other.y));
    expect(Math.min(...distances)).toBeGreaterThan(116);
  });

  // Among routes of the same estimated length, the cell that was opened first is expanded first. These routes pin that order.
  it.each([
    [GOOSE_DOOR, PLACES.board.spot, [{ x: 518, y: 362 }, { x: 518, y: 330 }, { x: 420, y: 130 }]],
    [PLACES.wardrobe.spot, PLACES.duckCrate.spot, [{ x: 830, y: 506 }, { x: 860, y: 518 }]],
    [{ x: 40, y: 560 }, { x: 900, y: 140 }, [{ x: 334, y: 514 }, { x: 518, y: 418 }, { x: 900, y: 140 }]],
    [PLACES.redButton.spot, PLACES.news.spot, [{ x: 398, y: 402 }, { x: 760, y: 396 }]],
  ])('breaks ties the same way from %o to %o', (from, to, path) => {
    expect(floor.findPath(from, to)).toEqual(path);
  });

  it('lets a character walk to the place where each object is used', () => {
    for (const spot of SPOTS) {
      const path = floor.findPath(PLAYER_START, spot);
      expect(path.at(-1)).toEqual(spot);
      expectClear(floor, PLAYER_START, path);
    }
  });

  it('lets a character reach every free spot', () => {
    for (let x = FLOOR_BOUNDS.left; x <= FLOOR_BOUNDS.right; x += 24) {
      for (let y = FLOOR_BOUNDS.top; y <= FLOOR_BOUNDS.bottom; y += 24) {
        if (!floor.isFree(x, y)) {continue;}
        const path = floor.findPath(PLAYER_START, { x, y });
        expect(path.at(-1), `no way to ${x},${y}`).toEqual({ x, y });
        expectClear(floor, PLAYER_START, path);
      }
    }
  }, SWEEP_TIMEOUT_MS);
});
