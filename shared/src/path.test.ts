import { describe, expect, it } from 'vitest';
import { BOARD_SPOT, CABINET_SPOT, DUCK_START, FLOOR_BOUNDS, NEWS_SPOT, OBSTACLES, PLAYER_START, WARDROBE_SPOT } from './layout.ts';
import { Floor, type Point } from './path.ts';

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
    for (const spot of [PLAYER_START, DUCK_START, CABINET_SPOT, WARDROBE_SPOT, NEWS_SPOT, BOARD_SPOT]) expect(floor.isFree(spot.x, spot.y)).toBe(true);
  });

  it('lets a character walk to the place where each object is used', () => {
    for (const spot of [CABINET_SPOT, WARDROBE_SPOT, NEWS_SPOT, BOARD_SPOT]) {
      const path = floor.findPath(PLAYER_START, spot);
      expect(path.at(-1)).toEqual(spot);
      expectClear(floor, PLAYER_START, path);
    }
  });

  it('lets a character reach every free spot', () => {
    for (let x = FLOOR_BOUNDS.left; x <= FLOOR_BOUNDS.right; x += 24) {
      for (let y = FLOOR_BOUNDS.top; y <= FLOOR_BOUNDS.bottom; y += 24) {
        if (!floor.isFree(x, y)) continue;
        const path = floor.findPath(PLAYER_START, { x, y });
        expect(path.at(-1), `no way to ${x},${y}`).toEqual({ x, y });
        expectClear(floor, PLAYER_START, path);
      }
    }
  });
});
