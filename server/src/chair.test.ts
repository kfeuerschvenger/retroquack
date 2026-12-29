import { BUMP_PAIR_MS, CHAIR_HOME, CHAIR_IDLE_HOME_MS, CHAIR_REACH, CHAIR_RIDE_MS, CHAIR_SPEED, ChairState, ChaosState, Floor, MOVE_INTERVAL_MS, OfficeRoomState, Person, PLACES, WALK_SPEED, travelSpeed, type Point } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { RoomContext } from './handlers/context.ts';
import { presenceHandlers } from './handlers/presence.ts';
import { MoveGuard } from './MoveGuard.ts';
import { parkedBadly, RollingChair } from './RollingChair.ts';
import { Throttles } from './Throttles.ts';

/** A free place, away from every object and vote zone. */
const OPEN: Point = { x: 380, y: 250 };

function office() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  state.chair = new ChairState({ rider: '', ...CHAIR_HOME });
  const positions = new Map<string, Point>();
  const enter = (session: string, at: Point) => {
    state.people.set(session, new Person({ name: session, look: '', ...at, online: true }));
    positions.set(session, at);
  };
  const clock = { now: 100_000 };
  const chaos = new ChaosDesk(state, () => 'writing', () => clock.now);
  const bump = vi.fn();
  const chair = new RollingChair({ state, chaos, now: () => clock.now, positionOf: (session) => positions.get(session), bump });
  enter('ana', CHAIR_HOME);
  enter('luis', CHAIR_HOME);
  const walk = (session: string, at: Point) => {
    positions.set(session, at);
    chair.tick();
  };
  const later = (milliseconds: number) => {
    clock.now += milliseconds;
    chair.tick();
  };
  return { state, chaos, chair, clock, bump, enter, walk, later };
}

describe('the speed of a rider', () => {
  it('is the faster of the chair and the coffee, never both together', () => {
    expect([0, 1, 2, 3].map((cups) => travelSpeed(cups, true))).toEqual([CHAIR_SPEED, CHAIR_SPEED, 1.5, 1.5]);
    expect(travelSpeed(0, false)).toBe(1);
  });
});

describe('a move of the rider', () => {
  const pace = (rider: string) => {
    const { state, clock } = office();
    state.chair.rider = rider;
    const guard = new MoveGuard(new Floor({ left: 0, top: 0, right: 5000, bottom: 500 }, []), CHAIR_HOME, clock.now);
    const guests = new Map([['ana', { guard }]]);
    const { move } = presenceHandlers({ state, guests, throttles: new Throttles(() => clock.now), deps: { now: () => clock.now } } as unknown as RoomContext);
    const client = { sessionId: 'ana', send: vi.fn() };
    const step = (WALK_SPEED * CHAIR_SPEED * MOVE_INTERVAL_MS) / 1000;
    for (let taken = 0; taken < 150; taken += 1) {
      clock.now += MOVE_INTERVAL_MS;
      move(client as never, { x: guard.position.x + step, y: CHAIR_HOME.y });
    }
    return client.send;
  };

  it('is accepted at the speed of the chair, and only for who rides it', () => {
    expect(pace('ana')).not.toHaveBeenCalled();
    expect(pace('')).toHaveBeenCalledWith('correct', expect.anything());
    expect(pace('luis')).toHaveBeenCalledWith('correct', expect.anything());
  });
});

describe('getting on the chair', () => {
  it('takes one rider at a time, also during private writing', () => {
    const { state, chair } = office();
    expect(chair.getOn('ana')).toBe(true);
    expect(chair.getOn('luis')).toBe(false);
    chair.dismount('luis');
    expect(state.chair.rider).toBe('ana');
  });

  it('refuses somebody who is out of its reach or not in the office', () => {
    const { chair, enter } = office();
    enter('far', { x: CHAIR_HOME.x + CHAIR_REACH + 1, y: CHAIR_HOME.y });
    expect(chair.getOn('far')).toBe(false);
    expect(chair.getOn('nobody')).toBe(false);
  });

  it('follows its rider and stays where they get off', () => {
    const { state, chair, walk } = office();
    chair.getOn('ana');
    walk('ana', OPEN);
    chair.dismount('ana');
    expect([state.chair.rider, state.chair.x, state.chair.y]).toEqual(['', OPEN.x, OPEN.y]);
  });

  it('gets the rider off after a minute, on focus and when they leave', () => {
    const { state, chair, chaos, later } = office();
    chair.getOn('ana');
    later(CHAIR_RIDE_MS - 1);
    expect(state.chair.rider).toBe('ana');
    later(1);
    expect(state.chair.rider).toBe('');
    chair.getOn('ana');
    chaos.setFocus(true);
    expect(state.chair.rider).toBe('');
    expect(chair.getOn('ana')).toBe(false);
    chaos.endFocus();
    chair.getOn('ana');
    chair.leave('ana');
    expect(state.chair.rider).toBe('');
  });
});

describe('a bump', () => {
  const ride = () => {
    const test = office();
    test.enter('eva', OPEN);
    test.chair.getOn('ana');
    return test;
  };

  it('needs a chair that moves into somebody', () => {
    const { bump, walk, later } = ride();
    later(50);
    expect(bump).not.toHaveBeenCalled();
    walk('ana', { x: OPEN.x + 40, y: OPEN.y });
    expect(bump).not.toHaveBeenCalled();
    walk('ana', { x: OPEN.x + 10, y: OPEN.y });
    expect(bump).toHaveBeenCalledExactlyOnceWith('eva');
  });

  it('passes through somebody whose connection is lost', () => {
    const { state, bump, walk } = ride();
    state.people.get('eva')!.online = false;
    walk('ana', OPEN);
    expect(bump).not.toHaveBeenCalled();
  });

  it('waits before the same pair bumps again', () => {
    const { bump, walk, clock } = ride();
    walk('ana', OPEN);
    clock.now += BUMP_PAIR_MS - 1;
    walk('ana', { x: OPEN.x + 1, y: OPEN.y });
    expect(bump).toHaveBeenCalledOnce();
    clock.now += 1;
    walk('ana', OPEN);
    expect(bump).toHaveBeenCalledTimes(2);
  });
});

describe('a parked chair', () => {
  it('is in the way on a vote zone or at the spot of an object, and not at home', () => {
    expect(parkedBadly({ x: 400, y: 480 })).toBe(true);
    expect(parkedBadly(PLACES.gong.spot)).toBe(true);
    expect(parkedBadly(CHAIR_HOME)).toBe(false);
    expect(parkedBadly(OPEN)).toBe(false);
  });

  it('rolls home a minute after being left in the way, and stays anywhere else', () => {
    const { state, chair, walk, later } = office();
    chair.getOn('ana');
    walk('ana', PLACES.gong.spot);
    chair.dismount('ana');
    later(CHAIR_IDLE_HOME_MS - 1);
    expect(state.chair.x).toBe(PLACES.gong.spot.x);
    later(1);
    expect([state.chair.x, state.chair.y]).toEqual([CHAIR_HOME.x, CHAIR_HOME.y]);
    walk('ana', CHAIR_HOME);
    chair.getOn('ana');
    walk('ana', OPEN);
    chair.dismount('ana');
    later(CHAIR_IDLE_HOME_MS * 2);
    expect(state.chair.x).toBe(OPEN.x);
  });
});

describe('the ride message', () => {
  it('lets a connection get on only so often, and always get off', () => {
    const { state, chair, clock } = office();
    const throttles = new Throttles(() => clock.now);
    throttles.join('ana');
    const { ride } = chaosHandlers({ chair, throttles } as unknown as RoomContext);
    const client = { sessionId: 'ana', send: vi.fn() };
    ride(client as never, { on: true });
    ride(client as never, { on: false });
    ride(client as never, { on: true });
    expect(state.chair.rider).toBe('');
    expect(client.send).toHaveBeenCalledExactlyOnceWith('rideStarted', {});
  });
});
