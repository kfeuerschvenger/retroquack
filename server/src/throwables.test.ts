import { ChaosState, OfficeRoomState, Person, THROW_FLIGHT_MS, THROW_HIT_DISTANCE, THROW_IN_FLIGHT_MAX, THROW_INTERVAL_MS, THROW_REACH, type Phase, type Point } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { chaosHandlers } from './handlers/chaos.ts';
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
  const throwables = new Throwables({ state, chaos, now: () => clock.now, positionOf: (session) => positions.get(session) });
  enter('ana', START);
  const launch = (target: Point = TARGET, session = 'ana') => throwables.launch(session, 'tomato', target);
  return { state, chaos, throwables, clock, phase, enter, launch };
}

describe('a throw', () => {
  it('goes from where the server holds the thrower to the point that was asked for', () => {
    expect(office().launch({ x: 400.4, y: 299.6 })).toEqual({ thrower: 'ana', kind: 'tomato', from: START, to: TARGET, hit: null });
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
    expect(announce).toHaveBeenCalledExactlyOnceWith('thrown', { thrower: 'ana', kind: 'paper', from: START, to: TARGET, hit: 'luis' });
    clock.now += 1;
    send(TARGET);
    expect(announce).toHaveBeenCalledTimes(2);
  });
});
