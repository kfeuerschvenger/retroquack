import { ChaosState, DUCK_CAP, DUCK_LIFETIME_MS, Floor, FLOOR_BOUNDS, GOOSE_DOOR, GOOSE_VISIT_MS, OBSTACLES, OfficeRoomState, PLACES, RESIDENT_DUCK_ID, type DuckEvent, type Phase } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { DuckPond } from './DuckPond.ts';
import { GooseBrain } from './GooseBrain.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { RoomContext } from './handlers/context.ts';
import { Throttles } from './Throttles.ts';

const TICK_SECONDS = 0.05;
const TICK_MS = 50;
const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

function pond() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const clock = { now: 1000, phase: undefined as Phase | undefined };
  const events: DuckEvent[] = [];
  const chaos = new ChaosDesk(state, () => clock.phase, () => clock.now);
  // A fixed sequence, so that every run walks the same way.
  let seed = 0;
  const random = () => {
    seed = (seed + 0.37) % 1;
    return seed;
  };
  const ducks = new DuckPond({ state, floor, chaos, now: () => clock.now, emit: (event) => events.push(event), random });
  const run = (milliseconds: number) => {
    for (let passed = 0; passed < milliseconds; passed += TICK_MS) {
      clock.now += TICK_MS;
      ducks.tick(TICK_SECONDS);
    }
  };
  const release = (times: number) => Array.from({ length: times }, () => ducks.release());
  const ids = () => [...state.ducks.keys()];
  return { state, clock, events, chaos, ducks, run, release, ids };
}

describe('the duck pond', () => {
  it('starts with the resident duck alone and no goose', () => {
    const { state, ids } = pond();
    expect(ids()).toEqual([RESIDENT_DUCK_ID]);
    expect(state.goose.present).toBe(false);
  });

  it('releases ducks at the crate up to the cap without a goose, and calls it on the release past the cap', () => {
    const { state, release, ids } = pond();
    release(DUCK_CAP - 1);
    expect(ids()).toHaveLength(DUCK_CAP);
    expect(state.goose.present).toBe(false);
    const crate = state.ducks.get('duck-1');
    expect({ x: crate?.x, y: crate?.y }).toEqual(PLACES.duckCrate.spot);
    expect(release(1)).toEqual([true]);
    expect(ids()).toHaveLength(DUCK_CAP);
    expect({ present: state.goose.present, x: state.goose.x, y: state.goose.y }).toEqual({ present: true, ...GOOSE_DOOR });
  });

  it('refuses releases while the goose is in', () => {
    const { release, run, ids } = pond();
    release(DUCK_CAP);
    run(TICK_MS);
    expect(release(1)).toEqual([false]);
    expect(ids()).toHaveLength(DUCK_CAP);
  });

  it('chases every released duck out one by one, leaves in time and takes releases again', () => {
    const { state, release, run, ids, events } = pond();
    release(DUCK_CAP);
    const counts = new Set<number>();
    let elapsed = 0;
    while (state.goose.present && elapsed < GOOSE_VISIT_MS) {
      run(TICK_MS);
      elapsed += TICK_MS;
      counts.add(ids().length);
    }
    expect(state.goose.present).toBe(false);
    expect(ids()).toEqual([RESIDENT_DUCK_ID]);
    expect([...counts]).toEqual([5, 4, 3, 2, 1]);
    expect(events.filter((event) => event.action === 'quack' && event.id !== RESIDENT_DUCK_ID).length).toBeGreaterThanOrEqual(DUCK_CAP - 1);
    expect(release(1)).toEqual([true]);
  });

  it('clears the floor at once when the time of the visit is up', () => {
    const { state, clock, ducks, release, ids } = pond();
    release(DUCK_CAP);
    clock.now += GOOSE_VISIT_MS;
    ducks.tick(TICK_SECONDS);
    expect(state.goose.present).toBe(false);
    expect(ids()).toEqual([RESIDENT_DUCK_ID]);
  });

  it('lets each released duck leave after its lifetime, and never the resident one', () => {
    const { clock, ducks, release, ids } = pond();
    release(1);
    clock.now += 1000;
    release(1);
    clock.now += DUCK_LIFETIME_MS - 1000;
    ducks.tick(TICK_SECONDS);
    expect(ids()).toEqual([RESIDENT_DUCK_ID, 'duck-2']);
    clock.now += DUCK_LIFETIME_MS;
    ducks.tick(TICK_SECONDS);
    expect(ids()).toEqual([RESIDENT_DUCK_ID]);
  });

  it('scares the duck that was poked and no other', () => {
    const { ducks, release, events } = pond();
    release(2);
    ducks.poke('duck-2');
    ducks.poke('duck-99');
    expect(events).toEqual([{ id: 'duck-2', action: 'quack' }]);
  });

  it('refuses releases during private writing and still takes pokes', () => {
    const { clock, ducks, release, events } = pond();
    clock.phase = 'writing';
    expect(release(1)).toEqual([false]);
    ducks.poke(RESIDENT_DUCK_ID);
    expect(events).toHaveLength(1);
  });

  it('sends everyone but the resident duck away in focus mode, which then sits still and ignores pokes', () => {
    const { state, chaos, ducks, release, run, ids, events } = pond();
    release(DUCK_CAP);
    run(1000);
    chaos.setFocus(true);
    expect(ids()).toEqual([RESIDENT_DUCK_ID]);
    expect(state.goose.present).toBe(false);
    const at = () => {
      const duck = state.ducks.get(RESIDENT_DUCK_ID);
      return [duck?.x, duck?.y];
    };
    const before = at();
    const heard = events.length;
    ducks.poke(RESIDENT_DUCK_ID);
    run(10_000);
    expect(at()).toEqual(before);
    expect(events).toHaveLength(heard);
    expect(release(1)).toEqual([false]);
  });
});

describe('a request to release a duck', () => {
  it('costs no wait when it is refused, and is answered to its sender only when a duck comes out', () => {
    const { chaos, clock, ducks, ids } = pond();
    const throttles = new Throttles(() => clock.now);
    throttles.join('ana');
    const handlers = chaosHandlers({ chaos, ducks, throttles } as unknown as RoomContext);
    const client = { sessionId: 'ana', send: vi.fn() };
    const release = () => handlers.releaseDuck(client as never, {});
    clock.phase = 'writing';
    release();
    expect(client.send).not.toHaveBeenCalled();
    clock.phase = undefined;
    release();
    expect(ids()).toHaveLength(2);
    release();
    expect(ids()).toHaveLength(2);
    expect(client.send).toHaveBeenCalledExactlyOnceWith('duckReleased', {});
  });
});

describe('the goose looking for its way', () => {
  it('finds a path again only when what it chases moved far or the path ran out', () => {
    const findPath = vi.spyOn(floor, 'findPath');
    const goose = new GooseBrain(floor);
    goose.update(1, { x: 480, y: 250 });
    goose.update(TICK_SECONDS, { x: 500, y: 250 });
    expect(findPath).toHaveBeenCalledTimes(1);
    goose.update(TICK_SECONDS, { x: 540, y: 250 });
    expect(findPath).toHaveBeenCalledTimes(2);
    goose.update(10, { x: 540, y: 250 });
    goose.update(TICK_SECONDS, { x: 540, y: 250 });
    expect(findPath).toHaveBeenCalledTimes(3);
    findPath.mockRestore();
  });
});
