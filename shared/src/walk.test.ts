import { describe, expect, it } from 'vitest';
import { Floor, type Point } from './path.ts';
import { WALK_SPEED } from './protocol.ts';
import { frameSeconds, MAX_FRAME_SECONDS, reportRoute, walkKeys, walkPath } from './walk.ts';

const open = new Floor({ left: 0, top: 0, right: 2000, bottom: 2000 }, []);
const DIRECTIONS: [string, number, number][] = [
  ['up', 0, -1],
  ['down', 0, 1],
  ['left', -1, 0],
  ['right', 1, 0],
  ['up-left', -1, -1],
  ['up-right', 1, -1],
  ['down-left', -1, 1],
  ['down-right', 1, 1],
];

function run(frame: number, seconds: number, step: (at: Point, frameLength: number) => Point, from: Point): Point {
  let at = from;
  for (let elapsed = 0; elapsed < seconds - 1e-9; elapsed += frame) {at = step(at, frame);}
  return at;
}

describe('frameSeconds', () => {
  it('keeps the time of a frame as it is, up to a quarter of a second', () => {
    expect(frameSeconds(16.7)).toBeCloseTo(0.0167);
    expect(frameSeconds(200)).toBeCloseTo(0.2);
    expect(frameSeconds(60_000)).toBe(MAX_FRAME_SECONDS);
  });

  it('never goes backwards nor to nothing', () => {
    expect(frameSeconds(-5)).toBeCloseTo(0.001);
    expect(frameSeconds(Number.NaN)).toBe(0);
  });
});

describe('walkKeys', () => {
  it.each(DIRECTIONS)('covers the same ground per second going %s', (_name, dx, dy) => {
    const from = { x: 1000, y: 1000 };
    const to = run(1 / 60, 1, (at, frame) => walkKeys(open, at, dx, dy, frame), from);
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeCloseTo(WALK_SPEED, 0);
  });

  it.each([1 / 60, 1 / 30, 0.05, 0.1, 0.25])('covers the same ground at any frame length (%d s)', (frame) => {
    const from = { x: 1000, y: 1000 };
    const to = run(frame, 1, (at, length) => walkKeys(open, at, 1, 1, length), from);
    expect(Math.hypot(to.x - from.x, to.y - from.y)).toBeCloseTo(WALK_SPEED, 0);
  });

  it('stays put when no key is held', () => {
    expect(walkKeys(open, { x: 5, y: 5 }, 0, 0, 0.1)).toEqual({ x: 5, y: 5 });
  });

  it('does not pass through a thin wall in a long frame', () => {
    const wall = { x: 100, y: 0, width: 4, height: 400 };
    const floor = new Floor({ left: 0, top: 0, right: 400, bottom: 400 }, [wall]);
    // The solid spans x 90 to 114 once grown by the feet. One whole step from 88 would land at 116, past it.
    const from = { x: 88, y: 200 };
    const whole = floor.slide(from, WALK_SPEED * MAX_FRAME_SECONDS, 0);
    expect(whole.x).toBeCloseTo(116);
    const at = walkKeys(floor, from, 1, 0, MAX_FRAME_SECONDS);
    expect(at.x).toBeLessThanOrEqual(90 + 1e-6);
    expect(at.x).toBeGreaterThanOrEqual(88);
    expect(floor.isFree(at.x, at.y)).toBe(true);
  });

  it('slides along a wall while it is blocked on one axis', () => {
    const wall = { x: 100, y: 0, width: 40, height: 400 };
    const floor = new Floor({ left: 0, top: 0, right: 400, bottom: 400 }, [wall]);
    const at = walkKeys(floor, { x: 89, y: 100 }, 1, 1, 0.1);
    expect(at.x).toBe(89);
    expect(at.y).toBeGreaterThan(100);
  });
});

describe('reportRoute', () => {
  const corner = new Floor({ left: 0, top: 0, right: 400, bottom: 400 }, [{ x: 100, y: 100, width: 50, height: 50 }]);

  it('reports only the end of a straight walk', () => {
    const trail: Point[] = [];
    const from = { x: 200, y: 300 };
    const end = walkKeys(corner, from, 1, 0, MAX_FRAME_SECONDS, trail);
    expect(trail.length).toBeGreaterThan(1);
    expect(reportRoute(corner, from, trail, end)).toEqual([end]);
  });

  it('reports every stretch when the straight line would cut a corner', () => {
    const trail: Point[] = [];
    const from = { x: 80, y: 137 };
    const end = walkKeys(corner, from, 1, 1, MAX_FRAME_SECONDS, trail);
    const route = reportRoute(corner, from, trail, end);
    expect(route).toHaveLength(trail.length + 1);
    expect(route.at(-1)).toEqual(end);
  });
});

describe('walkPath', () => {
  const corners: Point[] = [
    { x: 100, y: 0 },
    { x: 100, y: 100 },
    { x: 0, y: 100 },
    { x: 0, y: 300 },
  ];
  const length = 100 + 100 + 100 + 200;

  it.each([1 / 60, 1 / 30, 0.05, 0.25])('keeps the speed across waypoints at %d s a frame', (frame) => {
    let at: Point = { x: 0, y: 0 };
    let path = corners;
    let frames = 0;
    while (path.length > 0 && frames < 10_000) {
      const walk = walkPath(at, path, frame);
      at = walk.position;
      path = walk.path;
      frames += 1;
    }
    expect(at).toEqual({ x: 0, y: 300 });
    expect(frames).toBe(Math.ceil(length / (WALK_SPEED * frame) - 1e-9));
  });

  it('carries what is left of a step past a corner', () => {
    const walk = walkPath({ x: 90, y: 0 }, [{ x: 100, y: 0 }, { x: 100, y: 200 }], 0.25);
    expect(walk.position.x).toBe(100);
    expect(walk.position.y).toBeCloseTo(WALK_SPEED * 0.25 - 10);
    expect(walk.path).toEqual([{ x: 100, y: 200 }]);
  });

  it('can cross several short legs in one frame', () => {
    const walk = walkPath({ x: 0, y: 0 }, [{ x: 5, y: 0 }, { x: 5, y: 5 }, { x: 10, y: 5 }], 0.25);
    expect(walk.position).toEqual({ x: 10, y: 5 });
    expect(walk.path).toEqual([]);
  });

  it('does nothing without a path', () => {
    expect(walkPath({ x: 3, y: 4 }, [], 0.1)).toEqual({ position: { x: 3, y: 4 }, path: [] });
  });
});
