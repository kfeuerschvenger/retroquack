import { DUCK_START, Floor, FLOOR_BOUNDS, MAX_FRAME_SECONDS, OBSTACLES, reportRoute, WALK_SPEED, walkKeys, type DuckEvent, type Point } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { DuckBrain } from './DuckBrain.ts';
import { MoveGuard } from './MoveGuard.ts';
import { hashKey, isKeyHash, matchesKey } from './teamKey.ts';

describe('team key', () => {
  it('accepts only the right key', async () => {
    const hash = await hashKey('patito');
    expect(isKeyHash(hash)).toBe(true);
    expect(await matchesKey('patito', hash)).toBe(true);
    expect(await matchesKey('Patito', hash)).toBe(false);
    expect(await matchesKey('', hash)).toBe(false);
  });

  it.each([undefined, '', 'patito', 'ab:cd'])('does not take %j for a hash', (text) => {
    expect(isKeyHash(text)).toBe(false);
  });
});

describe('AttemptLimiter', () => {
  it('blocks one address after its failures, until the time passes', () => {
    let now = 0;
    const limiter = new AttemptLimiter(3, 1000, () => now);
    for (let attempt = 0; attempt < 3; attempt += 1) {
      expect(limiter.start('a')).toBe(true);
      limiter.finish('a', false);
    }
    expect(limiter.start('a')).toBe(false);
    expect(limiter.start('b')).toBe(true);
    now = 1000;
    expect(limiter.start('a')).toBe(true);
  });

  it('never blocks a team that knows the key', () => {
    const limiter = new AttemptLimiter(3, 1000, () => 0);
    const started = Array.from({ length: 25 }, () => limiter.start('office'));
    expect(started).not.toContain(false);
    started.forEach(() => limiter.finish('office', true));
    expect(limiter.start('office')).toBe(true);
  });

  it('limits the guesses that run at the same time', () => {
    const limiter = new AttemptLimiter(3, 1000, () => 0);
    const started = Array.from({ length: 100 }, () => limiter.start('a')).filter(Boolean);
    expect(started).toHaveLength(25);
  });
});

describe('MoveGuard', () => {
  const wall = { x: 290, y: 0, width: 20, height: 380 };
  const floor = new Floor({ left: 0, top: 0, right: 600, bottom: 400 }, [wall]);
  const start = { x: 270, y: 50 };

  it('accepts someone who walks at full speed', () => {
    const guard = new MoveGuard(floor, { x: 10, y: 50 }, 0);
    for (let tick = 1; tick * 66 < 2000; tick += 1) {
      expect(guard.accept({ x: 10 + (WALK_SPEED * tick * 66) / 1000, y: 50 }, tick * 66)).toBe(true);
    }
  });

  it('accepts messages that arrive together after a pause', () => {
    const guard = new MoveGuard(floor, { x: 10, y: 50 }, 0);
    for (let tick = 1; tick <= 15; tick += 1) {expect(guard.accept({ x: 10 + 7 * tick, y: 50 }, 1000)).toBe(true);}
  });

  it('rejects a jump, a wall and the outside', () => {
    const guard = new MoveGuard(floor, { x: 10, y: 50 }, 0);
    expect(guard.accept({ x: 260, y: 50 }, 66)).toBe(false);
    expect(new MoveGuard(floor, start, 0).accept({ x: 300, y: 50 }, 66)).toBe(false);
    expect(guard.accept({ x: -1, y: 50 }, 66)).toBe(false);
    expect(guard.accept({ x: Number.NaN, y: 50 }, 66)).toBe(false);
  });

  it('rejects a short jump through a wall', () => {
    expect(new MoveGuard(floor, start, 0).accept({ x: 330, y: 50 }, 5000)).toBe(false);
  });

  it('accepts a long frame that slid around a corner when its stretches are reported one by one', () => {
    const corner = new Floor({ left: 0, top: 0, right: 400, bottom: 400 }, [{ x: 100, y: 100, width: 50, height: 50 }]);
    const from = { x: 80, y: 137 };
    const trail: Point[] = [];
    const end = walkKeys(corner, from, 1, 1, MAX_FRAME_SECONDS, trail);
    // The straight line to the end cuts the corner of the furniture, and is longer than a step that needs no path.
    expect(corner.isClear(from, end)).toBe(false);
    expect(Math.hypot(end.x - from.x, end.y - from.y)).toBeGreaterThan(12);
    const route = reportRoute(corner, from, trail, end);
    expect(route.length).toBeGreaterThan(1);
    const guard = new MoveGuard(corner, from, 0);
    for (const point of route) {expect(guard.accept(point, MAX_FRAME_SECONDS * 1000)).toBe(true);}
    expect(guard.position).toEqual(end);
  });

  it('rejects someone who keeps running too fast', () => {
    const guard = new MoveGuard(floor, { x: 10, y: 390 }, 0);
    const accepted = Array.from({ length: 50 }, (_, tick) => guard.accept({ x: 10 + 11 * tick, y: 390 }, tick * 50));
    expect(accepted.at(-1)).toBe(false);
  });
});

describe('DuckBrain', () => {
  const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

  it('keeps moving and stays on free floor for ten minutes', () => {
    const events: DuckEvent[] = [];
    const duck = new DuckBrain(floor, DUCK_START, (event) => events.push(event));
    let travelled = 0;
    for (let tick = 0; tick < 12_000; tick += 1) {
      const before = duck.position;
      duck.update(0.05);
      travelled += Math.hypot(duck.position.x - before.x, duck.position.y - before.y);
      expect(floor.isFree(duck.position.x, duck.position.y)).toBe(true);
    }
    expect(travelled).toBeGreaterThan(10_000);
    expect(new Set(events.map((event) => event.action))).toEqual(new Set(['quack', 'spin']));
  });

  it('quacks once per scare and then runs away', () => {
    const events: DuckEvent[] = [];
    const duck = new DuckBrain(floor, DUCK_START, (event) => events.push(event), () => 0.2);
    for (let click = 0; click < 5; click += 1) {duck.poke();}
    expect(events).toEqual([{ action: 'quack' }]);
    for (let tick = 0; tick < 40; tick += 1) {duck.update(0.05);}
    expect(Math.hypot(duck.position.x - DUCK_START.x, duck.position.y - DUCK_START.y)).toBeGreaterThan(40);
  });
});
