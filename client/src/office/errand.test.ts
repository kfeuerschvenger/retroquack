import { Floor, FLOOR_BOUNDS, isChairId, OBSTACLES, PLACES, PLAYER_START, walkPath, WALK_SPEED, type Point } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { OBJECT_IDS } from '../objects/registry.ts';
import { Errand, REPLAN_MS, REPLAN_SHIFT, TOLD_MS, type Target, type Walker } from './errand.ts';
import { REACH, stopWithin } from './reach.ts';
import { CONTACT_DISTANCE, STAND_DISTANCE } from './targets.ts';

const FRAME_MS = 20;
const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
const distance = (a: Point, b: Point) => Math.hypot(a.x - b.x, a.y - b.y);

/** A person on the real floor, who walks a frame at a time as the office moves them. */
function person(start: Point = PLAYER_START) {
  const state = { at: start, path: [] as Point[], online: true, locked: false, aiming: false, now: 0 };
  const walker = {
    get at() {
      return state.at;
    },
    free: () => state.online && !state.locked,
    aiming: () => state.aiming,
    endAim: vi.fn(() => (state.aiming = false)),
    route: vi.fn((to: Point) => floor.findPath(state.at, to)),
    walking: () => state.path.length > 0,
    follow: (path: Point[]) => (state.path = path),
    halt: () => (state.path = []),
    mark: vi.fn(),
    heading: vi.fn(),
    tell: vi.fn(),
  } satisfies Walker;
  const errand = new Errand(walker);
  const frames = (count: number) => {
    for (let frame = 0; frame < count; frame += 1) {
      state.now += FRAME_MS;
      const walk = walkPath(state.at, state.path, FRAME_MS / 1000);
      state.at = walk.position;
      state.path = walk.path;
      errand.step(state.now);
    }
  };
  const seek = (target: Target) => errand.seek(target, state.now);
  return { state, walker, errand, frames, seek };
}

function thing(spot: Point, extra: Partial<Target> = {}) {
  const at = { spot: spot as Point | null, usable: true };
  const use = vi.fn();
  const target: Target = { key: 'cabinet', object: 'cabinet', reach: REACH, spot: () => at.spot, ready: () => at.usable, use, ...extra };
  return { at, use, target };
}

const FAR = PLACES.cabinet.spot;
/** Long enough to cross the office. */
const WHOLE_WALK = 600;

describe('using a thing that is near', () => {
  it('uses it at once without a step', () => {
    const { state, walker, seek } = person({ x: FAR.x - REACH + 1, y: FAR.y });
    const cabinet = thing(FAR);
    seek(cabinet.target);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(state.path).toEqual([]);
    expect(walker.route).not.toHaveBeenCalled();
    expect(walker.heading).not.toHaveBeenCalled();
  });

  it('stops a walk of the floor that was going on', () => {
    const { state, seek } = person(FAR);
    state.path = [PLAYER_START];
    seek(thing(FAR).target);
    expect(state.path).toEqual([]);
  });
});

describe('using a thing from afar', () => {
  it('walks, stops as soon as it is close enough and uses it once', () => {
    const { state, walker, frames, seek } = person();
    const cabinet = thing(FAR);
    seek(cabinet.target);
    expect(cabinet.use).not.toHaveBeenCalled();
    const end = walker.mark.mock.calls[0][0] as Point;
    expect(distance(end, FAR)).toBeLessThan(REACH);
    expect(distance(end, FAR)).toBeGreaterThan(REACH - 2);
    frames(WHOLE_WALK);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(state.at).toEqual(end);
    expect(state.path).toEqual([]);
    expect(walker.heading.mock.calls).toEqual([['cabinet'], [null]]);
  });

  it('does not work the route of a still thing out again', () => {
    const { walker, frames, seek } = person();
    seek(thing(FAR).target);
    frames(WHOLE_WALK);
    expect(walker.route).toHaveBeenCalledOnce();
  });

  it('goes on with the same walk when the same thing is asked for again', () => {
    const { walker, frames, seek } = person();
    const cabinet = thing(FAR);
    seek(cabinet.target);
    frames(5);
    seek(thing(FAR).target);
    expect(walker.route).toHaveBeenCalledOnce();
    frames(WHOLE_WALK);
    expect(cabinet.use).toHaveBeenCalledOnce();
  });

  it('forgets the first thing when another one is asked for', () => {
    const { frames, seek } = person();
    const cabinet = thing(FAR);
    const coffee = thing(PLACES.coffee.spot, { key: 'coffee' });
    seek(cabinet.target);
    frames(5);
    seek(coffee.target);
    frames(WHOLE_WALK);
    expect(cabinet.use).not.toHaveBeenCalled();
    expect(coffee.use).toHaveBeenCalledOnce();
  });

  it('uses at once a thing that would do nothing, which says why, and stops', () => {
    const { state, walker, seek, frames } = person();
    seek(thing(PLACES.coffee.spot, { key: 'coffee' }).target);
    const cabinet = thing(FAR);
    cabinet.at.usable = false;
    seek(cabinet.target);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(state.path).toEqual([]);
    frames(WHOLE_WALK);
    expect(walker.route).toHaveBeenCalledOnce();
  });

  it('leaves the rules of arrival to the use, when they change on the way', () => {
    const { frames, seek } = person();
    const cabinet = thing(FAR);
    seek(cabinet.target);
    cabinet.at.usable = false;
    frames(WHOLE_WALK);
    expect(cabinet.use).toHaveBeenCalledOnce();
  });

  it('puts an end to aim mode', () => {
    const { state, frames, seek } = person();
    state.aiming = true;
    const cabinet = thing(FAR);
    seek(cabinet.target);
    frames(WHOLE_WALK);
    expect(state.aiming).toBe(false);
    expect(cabinet.use).toHaveBeenCalledOnce();
  });
});

describe('what ends a walk to a thing without using it', () => {
  it.each([
    ['a movement key, a click on the floor, a correction or the end of the office', ({ errand }: ReturnType<typeof person>) => errand.cancel()],
    ['a window that opens', ({ state }: ReturnType<typeof person>) => (state.locked = true)],
    ['a lost connection', ({ state }: ReturnType<typeof person>) => (state.online = false)],
    ['aim mode', ({ state }: ReturnType<typeof person>) => (state.aiming = true)],
  ])('%s', (_cause, happen) => {
    const walking = person();
    const cabinet = thing(FAR);
    walking.seek(cabinet.target);
    walking.frames(5);
    happen(walking);
    walking.frames(1);
    const stopped = walking.state.at;
    expect(walking.walker.heading).toHaveBeenLastCalledWith(null);
    Object.assign(walking.state, { locked: false, online: true, aiming: false });
    walking.frames(WHOLE_WALK);
    expect(walking.state.at).toEqual(stopped);
    expect(cabinet.use).not.toHaveBeenCalled();
  });

  it('a thing that is no longer there', () => {
    const { state, frames, seek } = person();
    const chair = thing(FAR);
    seek(chair.target);
    frames(5);
    chair.at.spot = null;
    frames(1);
    expect(state.path).toEqual([]);
    frames(WHOLE_WALK);
    expect(chair.use).not.toHaveBeenCalled();
  });

  it('nothing to begin with, while the person may not walk', () => {
    const { state, seek } = person();
    state.online = false;
    const cabinet = thing(FAR);
    seek(cabinet.target);
    expect(state.path).toEqual([]);
    expect(cabinet.use).not.toHaveBeenCalled();
  });
});

describe('walking after a thing that moves', () => {
  it('works the route out again a few times a second, and not on every frame', () => {
    const { walker, frames, seek, state } = person({ x: 100, y: 250 });
    const duck = thing({ x: 600, y: 250 }, { key: 'duck' });
    seek(duck.target);
    const seconds = 2;
    for (let frame = 0; frame < (seconds * 1000) / FRAME_MS; frame += 1) {
      duck.at.spot = { x: 600, y: 250 + frame };
      frames(1);
    }
    expect(walker.route.mock.calls.length).toBeGreaterThan(3);
    expect(walker.route.mock.calls.length).toBeLessThanOrEqual(1 + (seconds * 1000) / REPLAN_MS);
    expect(walker.mark).toHaveBeenCalledOnce();
    expect(state.path.at(-1)?.y).toBeGreaterThan(250);
  });

  it('keeps its route while the thing hardly moves', () => {
    const { walker, frames, seek } = person({ x: 100, y: 250 });
    const duck = thing({ x: 600, y: 250 });
    seek(duck.target);
    duck.at.spot = { x: 600 + REPLAN_SHIFT, y: 250 };
    frames((2 * REPLAN_MS) / FRAME_MS);
    expect(walker.route).toHaveBeenCalledOnce();
  });

  it('catches it and uses it where it has got to', () => {
    const { state, frames, seek } = person({ x: 100, y: 250 });
    const duck = thing({ x: 500, y: 250 });
    seek(duck.target);
    frames(20);
    duck.at.spot = { x: 500, y: 450 };
    frames(WHOLE_WALK);
    expect(duck.use).toHaveBeenCalledOnce();
    expect(distance(state.at, { x: 500, y: 450 })).toBeLessThan(REACH);
  });

  it('lets it be once it was not caught in time', () => {
    const patienceMs = 1000;
    const { state, frames, seek } = person({ x: 20, y: 250 });
    const duck = thing({ x: 940, y: 250 }, { patienceMs });
    seek(duck.target);
    frames(patienceMs / FRAME_MS - 1);
    expect(state.path).not.toEqual([]);
    frames(1);
    expect(state.path).toEqual([]);
    frames(WHOLE_WALK);
    expect(state.at.x - 20).toBeCloseTo((WALK_SPEED * patienceMs) / 1000, -1);
    expect(duck.use).not.toHaveBeenCalled();
  });
});

describe('a thing that no route gets near', () => {
  it.each([
    ['there is no way to it', [] as Point[]],
    ['the way ends out of reach', [{ x: 470, y: 235 }]],
  ])('is used from where the person stands when %s', (_case, route) => {
    const { state, walker, seek } = person();
    walker.route.mockReturnValue(route);
    const cabinet = thing(FAR);
    seek(cabinet.target);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(state.path).toEqual([]);
    expect(walker.mark).not.toHaveBeenCalled();
  });
});

describe('a walk that goes on inside the reach', () => {
  const stop = STAND_DISTANCE;

  it('ends close to the spot, in front of the thing and not of its neighbour', () => {
    const { state, frames, seek } = person({ x: 400, y: FAR.y });
    const cabinet = thing(FAR, { stop });
    seek(cabinet.target);
    frames(WHOLE_WALK);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(distance(state.at, FAR)).toBeLessThan(stop);
    expect(distance(state.at, FAR)).toBeLessThan(distance(state.at, PLACES.gong.spot));
  });

  it('is not taken by somebody who is within reach already', () => {
    const { state, seek } = person({ x: FAR.x - REACH + 1, y: FAR.y });
    const cabinet = thing(FAR, { stop });
    seek(cabinet.target);
    expect(cabinet.use).toHaveBeenCalledOnce();
    expect(state.path).toEqual([]);
  });

  it('uses the thing where the route ends, when it ends within reach and no closer', () => {
    const { state, walker, frames, seek } = person({ x: 400, y: FAR.y });
    const end = { x: FAR.x - REACH + 8, y: FAR.y };
    walker.route.mockReturnValue([end]);
    const cabinet = thing(FAR, { stop });
    seek(cabinet.target);
    expect(cabinet.use).not.toHaveBeenCalled();
    frames(WHOLE_WALK);
    expect(state.at).toEqual(end);
    expect(cabinet.use).toHaveBeenCalledOnce();
  });
});

describe('a thing that is taken on the way', () => {
  const reason = 'Somebody has it';

  function taken() {
    const walking = person();
    const chair = thing(FAR, { key: 'redChair', object: 'redChair', why: () => reason });
    walking.seek(chair.target);
    walking.frames(5);
    chair.at.spot = null;
    walking.frames(1);
    return { ...walking, chair };
  }

  it('says why once, and stops saying it after a moment', () => {
    const { walker, frames } = taken();
    expect(walker.tell.mock.calls).toEqual([[{ id: 'redChair', reason }]]);
    frames(TOLD_MS / FRAME_MS - 1);
    expect(walker.tell).toHaveBeenCalledOnce();
    frames(2);
    expect(walker.tell.mock.calls.slice(1)).toEqual([[null]]);
  });

  it('stops saying it as soon as something else is used', () => {
    const { walker, seek } = taken();
    seek(thing(PLACES.coffee.spot, { key: 'coffee' }).target);
    expect(walker.tell).toHaveBeenLastCalledWith(null);
  });

  it('says nothing of a walk that ends for another reason', () => {
    const { walker, state, frames, seek } = person();
    seek(thing(FAR, { why: () => reason }).target);
    state.online = false;
    frames(1);
    expect(walker.tell).not.toHaveBeenCalled();
  });
});

describe('letting a walk go', () => {
  it('stops a walk to a thing', () => {
    const { state, errand, frames, seek } = person();
    const cabinet = thing(FAR);
    seek(cabinet.target);
    errand.letGo();
    frames(WHOLE_WALK);
    expect(state.at).toEqual(PLAYER_START);
    expect(cabinet.use).not.toHaveBeenCalled();
  });

  it('leaves a walk to a place of the floor as it is', () => {
    const { state, errand } = person();
    state.path = [FAR];
    errand.letGo();
    expect(state.path).toEqual([FAR]);
  });
});

describe('a thing that is got on', () => {
  const home = PLACES.purpleChair.spot;
  const contact = { key: 'redChair', near: CONTACT_DISTANCE, stop: CONTACT_DISTANCE };
  const beside = { x: home.x + REACH - 8, y: home.y };

  it('takes the last steps from within reach, up to contact', () => {
    const { state, frames, seek } = person(beside);
    const chair = thing(home, contact);
    seek(chair.target);
    expect(chair.use).not.toHaveBeenCalled();
    frames(WHOLE_WALK);
    expect(chair.use).toHaveBeenCalledOnce();
    expect(distance(state.at, home)).toBeLessThan(CONTACT_DISTANCE);
  });

  it('is followed when it rolls away in those steps, and not used where it was', () => {
    // So close that the walk is over before its route may be worked out again.
    const { state, frames, seek } = person({ x: home.x + 2 * CONTACT_DISTANCE + 10, y: home.y });
    const chair = thing(home, contact);
    seek(chair.target);
    frames(3);
    const away = { x: home.x, y: home.y + 40 };
    chair.at.spot = away;
    frames(WHOLE_WALK);
    expect(chair.use).toHaveBeenCalledOnce();
    expect(distance(state.at, away)).toBeLessThan(CONTACT_DISTANCE);
  });

  it('is let be when somebody takes it in those steps', () => {
    const { state, frames, seek } = person(beside);
    const chair = thing(home, contact);
    seek(chair.target);
    frames(10);
    chair.at.spot = null;
    frames(WHOLE_WALK);
    expect(chair.use).not.toHaveBeenCalled();
    expect(state.path).toEqual([]);
  });

  it('is used from within reach by somebody who cannot take them', () => {
    const { state, seek } = person(beside);
    state.online = false;
    const chair = thing(home, contact);
    seek(chair.target);
    expect(chair.use).toHaveBeenCalledOnce();
  });
});

describe('every object of the office', () => {
  const { left, top, right, bottom } = FLOOR_BOUNDS;
  const starts = [PLAYER_START, ...[{ x: left, y: top }, { x: right, y: top }, { x: left, y: bottom }, { x: right, y: bottom }].map((corner) => floor.nearestFree(corner))];

  it.each(OBJECT_IDS)('can be walked right up to from the entrance and from the corners: %s', (id) => {
    const { spot } = PLACES[id];
    const stop = isChairId(id) ? CONTACT_DISTANCE : STAND_DISTANCE;
    for (const from of starts) {
      const path = stopWithin(from, floor.findPath(from, spot), spot, stop - 1);
      expect(path, `from ${from.x},${from.y}`).not.toBeNull();
      expect(distance(path?.at(-1) ?? from, spot), `from ${from.x},${from.y}`).toBeLessThan(stop);
    }
  });
});

describe('a path that is cut at a reach', () => {
  const spot = { x: 100, y: 0 };

  it('ends where it first comes that close, even on a stretch that passes through', () => {
    expect(stopWithin({ x: 0, y: 0 }, [{ x: 200, y: 0 }], spot, 10)).toEqual([{ x: 90, y: 0 }]);
    expect(stopWithin({ x: 0, y: 0 }, [{ x: 0, y: 5 }, { x: 0, y: 0 }, { x: 100, y: 0 }, { x: 300, y: 0 }], spot, 10)).toEqual([{ x: 0, y: 5 }, { x: 0, y: 0 }, { x: 90, y: 0 }]);
  });

  it('is none when it never does', () => {
    expect(stopWithin({ x: 0, y: 0 }, [{ x: 50, y: 0 }, { x: 50, y: 0 }], spot, 10)).toBeNull();
    expect(stopWithin({ x: 0, y: 0 }, [{ x: -50, y: 0 }], spot, 10)).toBeNull();
    expect(stopWithin({ x: 0, y: 0 }, [], spot, 10)).toBeNull();
  });
});
