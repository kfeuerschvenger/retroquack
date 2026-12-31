import { ChaosState, OfficeRoomState, Person, restPoint, THROW_FLIGHT_MS, THROW_HIT_DISTANCE, THROW_IN_FLIGHT_MAX, THROW_INTERVAL_MS, THROW_MARK_MAX, THROW_REACH, type Phase, type Point, type ThrowKind } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import { FloorMarks } from './FloorMarks.ts';
import type { RoomContext } from './handlers/context.ts';
import { Throttles } from './Throttles.ts';
import { Throwables } from './Throwables.ts';

const START: Point = { x: 200, y: 300 };
const TARGET: Point = { x: 400, y: 300 };

function office() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const positions = new Map<string, Point>();
  const enter = (session: string, at: Point, online = true) => {
    state.people.set(session, new Person({ name: session, look: '', ...at, online }));
    positions.set(session, at);
  };
  const clock = { now: 100_000 };
  const phase: { current: Phase } = { current: 'discussion' };
  const chaos = new ChaosDesk(state, () => phase.current, () => clock.now);
  const marks = new FloorMarks(state, () => {});
  const landed = vi.fn();
  const throwables = new Throwables({ state, chaos, marks, now: () => clock.now, positionOf: (session) => positions.get(session), landed });
  enter('ana', START);
  const launch = (target: Point = TARGET, session = 'ana') => throwables.launch(session, 'tomato', target);
  const land = () => {
    clock.now += THROW_FLIGHT_MS;
    throwables.tick();
  };
  const lying = () => [...state.floorMarks.values()].map(({ id, kind, x, y }) => ({ id, kind, x, y }));
  return { state, chaos, throwables, clock, phase, enter, launch, land, lying, landed };
}

describe('a throw', () => {
  it('tells where it comes down once it lands, and nothing when focus mode cuts it in flight', () => {
    const { launch, land, landed, chaos } = office();
    launch();
    expect(landed).not.toHaveBeenCalled();
    land();
    expect(landed).toHaveBeenCalledExactlyOnceWith(TARGET);
    launch();
    chaos.setFocus(true);
    land();
    expect(landed).toHaveBeenCalledOnce();
  });

  it('goes from where the server holds the thrower to the point that was asked for', () => {
    expect(office().launch({ x: 400.4, y: 299.6 })).toEqual({ thrower: 'ana', kind: 'tomato', from: START, to: TARGET, hit: null, mark: 1 });
  });

  it('is refused past the reach, off the floor and from somebody who is not in', () => {
    const { launch } = office();
    expect(launch({ x: START.x + THROW_REACH, y: START.y })).not.toBeNull();
    expect(launch({ x: START.x + THROW_REACH + 1, y: START.y })).toBeNull();
    expect(launch({ x: START.x, y: 10 })).toBeNull();
    expect(launch(TARGET, 'ghost')).toBeNull();
  });

  it('hits who stands within the distance of the landing point, and not who is farther', () => {
    const { enter, launch } = office();
    enter('luis', { x: TARGET.x + THROW_HIT_DISTANCE + 1, y: TARGET.y });
    expect(launch()?.hit).toBeNull();
    enter('luis', { x: TARGET.x + THROW_HIT_DISTANCE, y: TARGET.y });
    expect(launch()?.hit).toBe('luis');
  });

  it('hits the nearest, and of two at the same distance the one who entered first', () => {
    const { enter, launch } = office();
    enter('luis', { x: TARGET.x + 10, y: TARGET.y });
    enter('mia', { x: TARGET.x - 10, y: TARGET.y });
    expect(launch()?.hit).toBe('luis');
    enter('sol', { x: TARGET.x, y: TARGET.y + 5 });
    expect(launch()?.hit).toBe('sol');
  });

  it('never hits its thrower nor somebody who is offline', () => {
    const { enter, launch } = office();
    enter('luis', TARGET, false);
    expect(launch(START)?.hit).toBeNull();
    expect(launch()?.hit).toBeNull();
  });

  it('is one of only a few in the air for the whole room, until they land', () => {
    const { launch, clock } = office();
    for (let thrown = 0; thrown < THROW_IN_FLIGHT_MAX; thrown += 1) {expect(launch()).not.toBeNull();}
    clock.now += THROW_FLIGHT_MS - 1;
    expect(launch()).toBeNull();
    clock.now += 1;
    expect(launch()).not.toBeNull();
  });

  it('is refused in focus mode and during private writing', () => {
    const { chaos, phase, clock, launch } = office();
    phase.current = 'writing';
    expect(launch()).toBeNull();
    phase.current = 'discussion';
    chaos.setFocus(true);
    expect(launch()).toBeNull();
    clock.now += 1000;
    chaos.setFocus(false);
    expect(launch()).not.toBeNull();
  });

  it('is no longer in the air after focus mode turns on', () => {
    const { chaos, clock, launch } = office();
    for (let thrown = 0; thrown < THROW_IN_FLIGHT_MAX; thrown += 1) {launch();}
    chaos.setFocus(true);
    clock.now += 500;
    chaos.setFocus(false);
    // No throw had landed by now, so the room has place only because focus mode took them all.
    expect(THROW_FLIGHT_MS).toBeGreaterThan(500);
    expect(launch()).not.toBeNull();
  });
});

describe('the mark of a throw', () => {
  it('is left when the throw lands, not when it leaves, also by one that hits somebody', () => {
    const { enter, launch, land, lying, throwables, clock } = office();
    enter('luis', TARGET);
    const thrown = launch();
    clock.now += THROW_FLIGHT_MS - 1;
    throwables.tick();
    expect(lying()).toEqual([]);
    land();
    expect(lying()).toEqual([{ id: thrown?.mark, kind: 'tomato', ...TARGET }]);
  });

  it('holds its id, kind and place and nothing of who threw it', () => {
    const { launch, land, state } = office();
    launch();
    land();
    expect(Object.keys(state.floorMarks.toJSON()['1'] ?? {}).sort()).toEqual(['id', 'kind', 'x', 'y']);
  });

  it('of paper lies where the ball stops after its bounces, to either side', () => {
    const { throwables, land, lying } = office();
    const throwAt = (kind: ThrowKind, x: number) => throwables.launch('ana', kind, { x, y: START.y });
    throwAt('paper', 400);
    throwAt('paper', 100);
    land();
    expect(lying().map(({ x }) => x)).toEqual([412, 88]);
    expect(restPoint('tomato', START, TARGET)).toEqual(TARGET);
  });

  it('is not left where furniture stands, though the throw still goes', () => {
    const { launch, land, lying } = office();
    // Inside the obstacle of the middle desk.
    expect(launch({ x: 150, y: 335 })).toMatchObject({ mark: null });
    land();
    expect(lying()).toEqual([]);
  });

  it('is one of at most 40, and past that the oldest goes first', () => {
    const { launch, land, lying } = office();
    for (let thrown = 0; thrown < THROW_MARK_MAX + 2; thrown += 1) {
      launch();
      land();
    }
    expect(lying().map(({ id }) => id)).toEqual(Array.from({ length: THROW_MARK_MAX }, (_, index) => index + 3));
  });

  it('stays through focus mode and private writing, which cut the throws in the air', () => {
    const { chaos, phase, clock, launch, land, lying, throwables } = office();
    launch();
    land();
    launch();
    chaos.setFocus(true);
    clock.now += 500;
    chaos.setFocus(false);
    land();
    expect(lying()).toHaveLength(1);
    launch();
    phase.current = 'writing';
    land();
    throwables.tick();
    expect(lying()).toHaveLength(1);
  });

  it('goes with the rest when the floor is cleared, and so does a throw still in the air', () => {
    const { launch, land, lying, throwables } = office();
    launch();
    land();
    launch();
    throwables.clear();
    land();
    expect(lying()).toEqual([]);
  });
});

describe('the message of a throw', () => {
  it('announces what the server decided, and makes a connection wait only after a throw that went', () => {
    const { throwables, clock, enter } = office();
    enter('luis', TARGET);
    const throttles = new Throttles(() => clock.now);
    throttles.join('ana');
    const announce = vi.fn();
    const { throw: handle } = chaosHandlers({ announce, throwables, throttles } as unknown as RoomContext);
    const send = (target: Point) => handle({ sessionId: 'ana' } as never, { kind: 'paper', ...target });
    send({ x: START.x, y: 10 });
    send(TARGET);
    send(TARGET);
    clock.now += THROW_INTERVAL_MS - 1;
    send(TARGET);
    expect(announce).toHaveBeenCalledExactlyOnceWith('thrown', { thrower: 'ana', kind: 'paper', from: START, to: TARGET, hit: 'luis', mark: 1 });
    clock.now += 1;
    send(TARGET);
    expect(announce).toHaveBeenCalledTimes(2);
  });
});
