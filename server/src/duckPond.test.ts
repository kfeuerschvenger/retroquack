import { CHAOS_BEACON_MS, CHAOS_EVENT_MS, CHAOS_EVENTS, ChaosState, DUCK_CAP, DUCK_LIFETIME_MS, DUCK_RAIN_COUNT, DUCK_RAIN_SETTLE_MS, Floor, FLOOR_BOUNDS, GOOSE_DOOR, GOOSE_VISIT_MS, OBSTACLES, OfficeRoomState, Person, PLACES, PLAYER_START, RESIDENT_DUCK_ID, DUCK_START, type DuckEvent, type Phase, type Point } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { QUIET_BEFORE_NAP_SECONDS } from './DuckBrain.ts';
import { DUCK_STARTLE_REACH, DUCK_WAKE_REACH, DuckPond } from './DuckPond.ts';
import { GooseBrain } from './GooseBrain.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { RoomContext } from './handlers/context.ts';
import { Throttles } from './Throttles.ts';

const TICK_SECONDS = 0.05;
const TICK_MS = 50;
const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

function pond(roll?: () => number) {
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
  const ducks = new DuckPond({ state, floor, chaos, now: () => clock.now, emit: (event) => events.push(event), random: roll ?? random });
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

describe('a duck rain', () => {
  /** A pond whose red button has just rained, with the beacon over. */
  function rainyPond() {
    const made = pond();
    made.state.chaos.event = 'duckRain';
    made.state.chaos.eventEndsAt = made.clock.now + CHAOS_EVENT_MS + CHAOS_BEACON_MS;
    const rained = () => made.ids().filter((id) => id.startsWith('rain-'));
    const pour = () => made.run(CHAOS_BEACON_MS);
    return { ...made, rained, pour };
  }
  const positions = (state: OfficeRoomState) => [...state.ducks.entries()].filter(([, duck]) => duck.rain).map(([, { x, y }]) => ({ x, y }));

  it('can be picked by the red button', () => {
    expect(CHAOS_EVENTS).toContain('duckRain');
  });

  it('waits for the beacon, then lands ten ducks clear of the furniture, which hold still and then wander', () => {
    const { state, run, pour, rained } = rainyPond();
    run(CHAOS_BEACON_MS - TICK_MS);
    expect(rained()).toEqual([]);
    run(TICK_MS);
    expect(rained()).toHaveLength(DUCK_RAIN_COUNT);
    const landed = positions(state);
    expect(landed.filter(({ x, y }) => !floor.isFree(x, y))).toEqual([]);
    run(DUCK_RAIN_SETTLE_MS - TICK_MS);
    expect(positions(state)).toEqual(landed);
    pour();
    expect(positions(state)).not.toEqual(landed);
    expect(rained()).toHaveLength(DUCK_RAIN_COUNT);
  });

  /** The two rolls, across and then down, that pick a place of the floor. */
  const rollsFor = ({ x, y }: Point) => [(x - FLOOR_BOUNDS.left) / (FLOOR_BOUNDS.right - FLOOR_BOUNDS.left), (y - FLOOR_BOUNDS.top) / (FLOOR_BOUNDS.bottom - FLOOR_BOUNDS.top)];
  /** The middle of a piece of furniture. */
  const BLOCKED = { x: 450, y: 415 };
  const CLEAR = PLAYER_START;

  /** Where the rain ducks land when the floor is picked with these rolls, over and over. The rain pours on the first tick, so no duck has rolled before. */
  function landings(rolls: number[]) {
    let next = 0;
    const made = pond(() => rolls[next++ % rolls.length] ?? 0);
    made.state.chaos.event = 'duckRain';
    made.state.chaos.eventEndsAt = made.clock.now + CHAOS_EVENT_MS;
    made.run(TICK_MS);
    return positions(made.state);
  }

  it('rolls again for a place that furniture covers', () => {
    expect([floor.isFree(BLOCKED.x, BLOCKED.y), floor.isFree(CLEAR.x, CLEAR.y)]).toEqual([false, true]);
    expect(landings([...rollsFor(BLOCKED), ...rollsFor(CLEAR)])).toEqual(Array.from({ length: DUCK_RAIN_COUNT }, () => CLEAR));
  });

  it('lands a duck where the resident one started when no roll finds a clear place', () => {
    expect(landings(rollsFor(BLOCKED))).toEqual(Array.from({ length: DUCK_RAIN_COUNT }, () => DUCK_START));
  });

  it('never searches for a path, however long they wander', () => {
    const { state, run, pour } = rainyPond();
    const findPath = vi.spyOn(floor, 'findPath');
    pour();
    for (let passed = 0; passed < CHAOS_EVENT_MS - TICK_MS; passed += TICK_MS) {
      const resident = state.ducks.get(RESIDENT_DUCK_ID);
      const at = { x: resident?.x, y: resident?.y };
      findPath.mockClear();
      run(TICK_MS);
      // Whoever asked for a way stood where the resident duck stood.
      expect(findPath.mock.calls.filter(([from]) => Math.round(from.x) !== at.x || Math.round(from.y) !== at.y)).toEqual([]);
    }
    findPath.mockRestore();
  });

  it('never counts toward the cap, brings no goose and ignores pokes', () => {
    const { state, ducks, release, pour, ids, events } = rainyPond();
    pour();
    release(DUCK_CAP - 1);
    expect(state.goose.present).toBe(false);
    expect(ids()).toHaveLength(DUCK_CAP + DUCK_RAIN_COUNT);
    const heard = events.length;
    ducks.poke(ids().find((id) => id.startsWith('rain-')) ?? '');
    expect(events).toHaveLength(heard);
  });

  it('is left alone by the goose', () => {
    const { state, release, pour, run, rained } = rainyPond();
    pour();
    release(DUCK_CAP);
    run(GOOSE_VISIT_MS);
    expect(state.goose.present).toBe(false);
    expect(rained()).toHaveLength(DUCK_RAIN_COUNT);
  });

  it.each([
    ['its time is up', ({ clock }: ReturnType<typeof rainyPond>) => void (clock.now += CHAOS_EVENT_MS)],
    ['private writing starts', ({ clock }: ReturnType<typeof rainyPond>) => void (clock.phase = 'writing')],
    ['focus mode turns on', ({ chaos }: ReturnType<typeof rainyPond>) => void chaos.setFocus(true)],
  ])('leaves no duck behind once %s', (_when, end) => {
    const made = rainyPond();
    made.pour();
    end(made);
    made.chaos.tick();
    made.run(TICK_MS);
    expect(made.ids()).toEqual([RESIDENT_DUCK_ID]);
    made.run(CHAOS_BEACON_MS);
    expect(made.ids()).toEqual([RESIDENT_DUCK_ID]);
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

describe('the nap of the resident duck', () => {
  /** Far longer than the quiet that it needs, with time to roll for a nap. */
  const LONG_QUIET_MS = (QUIET_BEFORE_NAP_SECONDS + 60) * 1000;

  const resident = (state: OfficeRoomState) => state.ducks.get(RESIDENT_DUCK_ID);
  const asleep = (state: OfficeRoomState) => resident(state)?.asleep;

  /** A pond whose duck has been left alone for long, and so sleeps. */
  function sleeping() {
    const made = pond();
    made.run(LONG_QUIET_MS);
    const at = () => ({ x: resident(made.state)?.x ?? 0, y: resident(made.state)?.y ?? 0 });
    const visit = (aside: number) => {
      made.state.people.set('ana', new Person({ name: 'Ana', look: '', x: at().x + aside, y: at().y, online: true }));
      made.run(TICK_MS);
    };
    const quacks = () => made.events.filter((event) => event.action === 'quack').length;
    return { ...made, at, visit, quacks };
  }

  it('starts after a quiet while, and not before', () => {
    const { state, run } = pond();
    run((QUIET_BEFORE_NAP_SECONDS - 1) * 1000);
    expect(asleep(state)).toBe(false);
    run(LONG_QUIET_MS);
    expect(asleep(state)).toBe(true);
  });

  it('has been written by the time that the quack of a poke or of a throw is sent', () => {
    for (const scare of [(ducks: DuckPond) => ducks.poke(RESIDENT_DUCK_ID), (ducks: DuckPond, at: Point) => ducks.disturb(at)]) {
      const { state, events, ducks, at } = sleeping();
      const heard: boolean[] = [];
      const push = events.push.bind(events);
      events.push = (...sent) => {
        heard.push(Boolean(asleep(state)));
        return push(...sent);
      };
      scare(ducks, at());
      expect(heard).toEqual([false]);
    }
  });

  it('never starts where the duck would be out of sight', () => {
    const { state, ducks, run } = pond();
    const { members } = ducks as unknown as { members: Map<string, { brain: object }> };
    for (let passed = 0; passed < LONG_QUIET_MS; passed += TICK_MS) {
      // Behind the sofa, where it is held.
      Object.assign(members.get(RESIDENT_DUCK_ID)?.brain ?? {}, { position: { x: 450, y: 334 }, path: [] });
      run(TICK_MS);
    }
    expect(asleep(state)).toBe(false);
  });

  it('keeps the duck where it is', () => {
    const { run, at } = sleeping();
    const before = at();
    run(LONG_QUIET_MS);
    expect(at()).toEqual(before);
  });

  it('is only for the resident duck', () => {
    const { state, release, run } = pond();
    release(2);
    run(DUCK_LIFETIME_MS - TICK_MS);
    expect([...state.ducks.entries()].filter(([, duck]) => duck.asleep).map(([id]) => id)).toEqual([RESIDENT_DUCK_ID]);
  });

  it('ends with a quack when somebody comes near, and not for somebody far off', () => {
    const { state, visit, quacks } = sleeping();
    const before = quacks();
    visit(DUCK_WAKE_REACH + 5);
    expect(asleep(state)).toBe(true);
    visit(DUCK_WAKE_REACH - 5);
    expect(asleep(state)).toBe(false);
    expect(quacks()).toBe(before + 1);
  });

  it('does not start while somebody stays near', () => {
    const { state, run, ducks } = pond();
    state.people.set('ana', new Person({ name: 'Ana', look: '', ...DUCK_START, online: true }));
    for (let passed = 0; passed < LONG_QUIET_MS; passed += TICK_MS) {
      const near = resident(state);
      Object.assign(state.people.get('ana') ?? {}, { x: near?.x, y: near?.y });
      run(TICK_MS);
    }
    ducks.tick(TICK_SECONDS);
    expect(asleep(state)).toBe(false);
  });

  it('ends with a poke', () => {
    const { state, ducks, run } = sleeping();
    ducks.poke(RESIDENT_DUCK_ID);
    run(TICK_MS);
    expect(asleep(state)).toBe(false);
  });

  it('ends with a throw that lands close, and not with one that lands far', () => {
    const { state, ducks, run, at } = sleeping();
    const { x, y } = at();
    ducks.disturb({ x: x + DUCK_STARTLE_REACH + 5, y });
    run(TICK_MS);
    expect(asleep(state)).toBe(true);
    ducks.disturb({ x: x + DUCK_STARTLE_REACH - 5, y });
    run(TICK_MS);
    expect(asleep(state)).toBe(false);
  });

  it('ends with an event, which it stays awake through', () => {
    const { state, run, clock } = sleeping();
    state.chaos.event = 'disco';
    state.chaos.eventEndsAt = clock.now + LONG_QUIET_MS * 2;
    run(TICK_MS);
    expect(asleep(state)).toBe(false);
    run(LONG_QUIET_MS);
    expect(asleep(state)).toBe(false);
  });

  it('ends with the goose, which it stays awake through', () => {
    const { state, release, run } = sleeping();
    release(DUCK_CAP);
    run(TICK_MS);
    expect(state.goose.present).toBe(true);
    expect(asleep(state)).toBe(false);
  });

  it('ends at once with focus mode, and needs the quiet again once focus is over', () => {
    const { state, chaos, clock, run } = sleeping();
    chaos.setFocus(true);
    expect(asleep(state)).toBe(false);
    run(LONG_QUIET_MS);
    clock.now += 1000;
    chaos.setFocus(false);
    run((QUIET_BEFORE_NAP_SECONDS - 1) * 1000);
    expect(asleep(state)).toBe(false);
    run(LONG_QUIET_MS);
    expect(asleep(state)).toBe(true);
  });
});
