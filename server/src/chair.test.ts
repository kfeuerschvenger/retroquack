import { BUMP_PAIR_MS, CHAIR_IDLE_HOME_MS, CHAIR_REACH, CHAIR_RIDE_MS, CHAIR_SPEED, ChairState, ChaosState, CHAIRS, clientMessages, entrySchema, Floor, LEGACY_CHAIR, MOVE_INTERVAL_MS, OfficeRoomState, Person, PLACES, WALK_SPEED, travelSpeed, type ChairId, type Point } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { RoomContext } from './handlers/context.ts';
import { presenceHandlers } from './handlers/presence.ts';
import { MoveGuard } from './MoveGuard.ts';
import { HOME_CLEARANCE, OfficeChairs } from './OfficeChairs.ts';
import { distance, parkedBadly } from './RollingChair.ts';
import { Throttles } from './Throttles.ts';

/** A free place, away from every object and vote zone. */
const OPEN: Point = { x: 380, y: 250 };

const [PURPLE, RED, GREEN] = CHAIRS;
const HOME = PURPLE.home;

function office() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const positions = new Map<string, Point>();
  const enter = (session: string, at: Point) => {
    state.people.set(session, new Person({ name: session, look: '', ...at, online: true }));
    positions.set(session, at);
  };
  const clock = { now: 100_000 };
  const chaos = new ChaosDesk(state, () => 'writing', () => clock.now);
  const bump = vi.fn();
  const chairs = new OfficeChairs({ state, chaos, now: () => clock.now, positionOf: (session) => positions.get(session), bump });
  enter('ana', HOME);
  enter('luis', HOME);
  const walk = (session: string, at: Point) => {
    positions.set(session, at);
    chairs.tick();
  };
  const later = (milliseconds: number) => {
    clock.now += milliseconds;
    chairs.tick();
  };
  const seat = (id: ChairId) => state.chairs.get(id) ?? new ChairState();
  const riders = () => CHAIRS.map(({ id }) => seat(id).rider);
  const at = (id: ChairId) => ({ x: seat(id).x, y: seat(id).y });
  /** Puts a person next to a chair, on it. */
  const mount = (session: string, id: ChairId) => {
    positions.set(session, at(id));
    return chairs.getOn(session, id);
  };
  /** Rides a chair to a point and gets off there. */
  const park = (session: string, id: ChairId, to: Point) => {
    mount(session, id);
    walk(session, to);
    chairs.dismount(session);
  };
  /** Somebody on each of the three chairs. */
  const rideAll = () => {
    enter('eva', HOME);
    return [mount('ana', PURPLE.id), mount('luis', RED.id), mount('eva', GREEN.id)];
  };
  return { state, chaos, chairs, clock, bump, enter, walk, later, seat, riders, at, mount, park, rideAll };
}

describe('the speed of a rider', () => {
  it('is the faster of the chair and the coffee, never both together', () => {
    expect([0, 1, 2, 3].map((cups) => travelSpeed(cups, true))).toEqual([CHAIR_SPEED, CHAIR_SPEED, 1.5, 1.5]);
    expect(travelSpeed(0, false)).toBe(1);
  });
});

describe('a move of the rider', () => {
  const pace = (rider: string, id: ChairId) => {
    const { state, clock } = office();
    Object.assign(state.chairs.get(id) ?? {}, { rider });
    const guard = new MoveGuard(new Floor({ left: 0, top: 0, right: 5000, bottom: 700 }, []), HOME, clock.now);
    const guests = new Map([['ana', { guard }]]);
    const { move } = presenceHandlers({ state, guests, throttles: new Throttles(() => clock.now), deps: { now: () => clock.now } } as unknown as RoomContext);
    const client = { sessionId: 'ana', send: vi.fn() };
    const step = (WALK_SPEED * CHAIR_SPEED * MOVE_INTERVAL_MS) / 1000;
    for (let taken = 0; taken < 150; taken += 1) {
      clock.now += MOVE_INTERVAL_MS;
      move(client as never, { x: guard.position.x + step, y: HOME.y });
    }
    return client.send;
  };

  it.each(CHAIRS)('is accepted at the speed of the $id, and only for who rides it', ({ id }) => {
    expect(pace('ana', id)).not.toHaveBeenCalled();
    expect(pace('', id)).toHaveBeenCalledWith('correct', expect.anything());
    expect(pace('luis', id)).toHaveBeenCalledWith('correct', expect.anything());
  });
});

describe('the chairs in the state', () => {
  it('start parked, each at its own home, away from every object and vote zone', () => {
    const { riders, at } = office();
    expect(riders()).toEqual(['', '', '']);
    expect(CHAIRS.map(({ id }) => at(id))).toEqual([{ x: 130, y: 190 }, { x: 146, y: 386 }, { x: 150, y: 556 }]);
    expect(CHAIRS.filter(({ home }) => parkedBadly(home))).toEqual([]);
  });

  it('keep the single field of a page that knows one chair on that chair', () => {
    const { state, seat } = office();
    expect(state.chair).toBe(seat(LEGACY_CHAIR));
  });
});

describe('getting on a chair', () => {
  it('takes one rider for each, also during private writing, and three ride at once', () => {
    const { chairs, rideAll, riders, mount } = office();
    expect(rideAll()).toEqual([true, true, true]);
    expect(riders()).toEqual(['ana', 'luis', 'eva']);
    chairs.dismount('luis');
    expect(riders()).toEqual(['ana', '', 'eva']);
    expect(mount('luis', PURPLE.id)).toBe(false);
  });

  it('refuses a second chair to somebody who already rides one', () => {
    const { mount, riders } = office();
    mount('ana', PURPLE.id);
    expect(mount('ana', RED.id)).toBe(false);
    expect(riders()).toEqual(['ana', '', '']);
  });

  it.each(CHAIRS)('refuses somebody who is out of the reach of the $id or not in the office', ({ id, home }) => {
    const { chairs, enter } = office();
    enter('far', { x: home.x + CHAIR_REACH + 1, y: home.y });
    enter('near', { x: home.x + CHAIR_REACH, y: home.y });
    expect(chairs.getOn('far', id)).toBe(false);
    expect(chairs.getOn('nobody', id)).toBe(false);
    expect(chairs.getOn('near', id)).toBe(true);
  });

  it('follows its rider and stays where they get off, and the others stay', () => {
    const { park, at } = office();
    park('ana', RED.id, OPEN);
    expect([at(PURPLE.id), at(RED.id), at(GREEN.id)]).toEqual([PURPLE.home, OPEN, GREEN.home]);
  });
});

describe('the end of a ride', () => {
  it('comes after a minute on one chair and not on the others', () => {
    const { mount, later, riders } = office();
    mount('ana', PURPLE.id);
    later(1000);
    mount('luis', RED.id);
    later(CHAIR_RIDE_MS - 1001);
    expect(riders()).toEqual(['ana', 'luis', '']);
    later(1);
    expect(riders()).toEqual(['', 'luis', '']);
  });

  it('comes for all on focus, and nobody gets on until it ends', () => {
    const { chaos, mount, riders, rideAll } = office();
    rideAll();
    chaos.setFocus(true);
    expect(riders()).toEqual(['', '', '']);
    expect(mount('ana', PURPLE.id)).toBe(false);
    chaos.endFocus();
    expect(mount('ana', PURPLE.id)).toBe(true);
  });

  it('comes for who leaves, and for nobody else', () => {
    const { chairs, riders, rideAll } = office();
    rideAll();
    chairs.leave('luis');
    expect(riders()).toEqual(['ana', '', 'eva']);
  });
});

describe('a bump', () => {
  const ride = (id: ChairId) => {
    const test = office();
    test.enter('eva', OPEN);
    test.mount('ana', id);
    return test;
  };

  it.each(CHAIRS)('by the $id needs a chair that moves into somebody', ({ id }) => {
    const { bump, walk, later } = ride(id);
    later(50);
    expect(bump).not.toHaveBeenCalled();
    walk('ana', { x: OPEN.x + 40, y: OPEN.y });
    expect(bump).not.toHaveBeenCalled();
    walk('ana', { x: OPEN.x + 10, y: OPEN.y });
    expect(bump).toHaveBeenCalledExactlyOnceWith('eva');
  });

  it('passes through somebody whose connection is lost', () => {
    const { state, bump, walk } = ride(PURPLE.id);
    Object.assign(state.people.get('eva') ?? {}, { online: false });
    walk('ana', OPEN);
    expect(bump).not.toHaveBeenCalled();
  });

  it('waits before the same pair bumps again', () => {
    const { bump, walk, clock } = ride(PURPLE.id);
    walk('ana', OPEN);
    clock.now += BUMP_PAIR_MS - 1;
    walk('ana', { x: OPEN.x + 1, y: OPEN.y });
    expect(bump).toHaveBeenCalledOnce();
    clock.now += 1;
    walk('ana', OPEN);
    expect(bump).toHaveBeenCalledTimes(2);
  });

  it('hits another rider as it hits anybody', () => {
    const { bump, walk, mount } = ride(PURPLE.id);
    mount('luis', RED.id);
    walk('luis', OPEN);
    bump.mockClear();
    walk('ana', OPEN);
    expect(bump.mock.calls.map(([who]) => who).sort()).toEqual(['eva', 'luis']);
  });
});

describe('a parked chair', () => {
  it('is in the way on a vote zone or at the spot of an object, and not at a home', () => {
    expect(parkedBadly({ x: 400, y: 480 })).toBe(true);
    expect(parkedBadly(PLACES.gong.spot)).toBe(true);
    expect(parkedBadly(OPEN)).toBe(false);
  });

  it.each(CHAIRS)('rolls to the home of the $id a minute after being left in the way', ({ id, home }) => {
    const { park, later, at } = office();
    park('ana', id, PLACES.gong.spot);
    later(CHAIR_IDLE_HOME_MS - 1);
    expect(at(id)).toEqual(PLACES.gong.spot);
    later(1);
    expect(at(id)).toEqual(home);
  });

  it('stays anywhere else, also on the same point as another', () => {
    const { park, later, at, mount } = office();
    park('ana', PURPLE.id, OPEN);
    park('luis', RED.id, OPEN);
    later(CHAIR_IDLE_HOME_MS * 2);
    expect([at(PURPLE.id), at(RED.id)]).toEqual([OPEN, OPEN]);
    expect([mount('ana', PURPLE.id), mount('luis', RED.id)]).toEqual([true, true]);
  });

  it('rolls to another home while a chair takes its own', () => {
    const { park, later, at } = office();
    park('ana', PURPLE.id, PLACES.gong.spot);
    park('luis', RED.id, PURPLE.home);
    later(CHAIR_IDLE_HOME_MS);
    expect([at(PURPLE.id), at(RED.id)]).toEqual([RED.home, PURPLE.home]);
  });

  it('finds the one home left while the other chairs are ridden by the other two', () => {
    const { enter, park, mount, walk, later, at } = office();
    enter('eva', HOME);
    park('ana', PURPLE.id, PLACES.gong.spot);
    mount('luis', RED.id);
    walk('luis', { x: PURPLE.home.x + HOME_CLEARANCE - 1, y: PURPLE.home.y });
    mount('eva', GREEN.id);
    walk('eva', { x: RED.home.x, y: RED.home.y - HOME_CLEARANCE + 1 });
    later(CHAIR_IDLE_HOME_MS);
    expect(at(PURPLE.id)).toEqual(GREEN.home);
  });

  it('always has a home to go to, since no chair can take two of them', () => {
    const gaps = CHAIRS.flatMap(({ id, home }) => CHAIRS.filter((other) => other.id !== id).map((other) => distance(home, other.home)));
    expect(Math.min(...gaps)).toBeGreaterThan(2 * HOME_CLEARANCE);
  });
});

describe('the ride message', () => {
  const handlers = () => {
    const test = office();
    const throttles = new Throttles(() => test.clock.now);
    throttles.join('ana');
    const { ride } = chaosHandlers({ chairs: test.chairs, throttles } as unknown as RoomContext);
    const client = { sessionId: 'ana', send: vi.fn() };
    const send = (message: { on: boolean; chair?: ChairId }) => ride(client as never, message);
    return { ...test, client, send };
  };

  it('lets a connection get on only so often, whichever the chair, and always get off', () => {
    const { send, riders, client, clock } = handlers();
    send({ on: true, chair: PURPLE.id });
    send({ on: false });
    send({ on: true, chair: RED.id });
    expect(riders()).toEqual(['', '', '']);
    expect(client.send).toHaveBeenCalledExactlyOnceWith('rideStarted', {});
    clock.now += 5000;
    send({ on: true, chair: PURPLE.id });
    expect(riders()).toEqual(['ana', '', '']);
  });

  it('is for the chair of an old page when it names none, and gets off whatever chair is ridden', () => {
    const { send, riders } = handlers();
    send({ on: true });
    expect(riders()).toEqual(['ana', '', '']);
    send({ on: false, chair: GREEN.id });
    expect(riders()).toEqual(['', '', '']);
  });

  it('is refused by its shape when it names a chair that there is not', () => {
    expect(clientMessages.ride.safeParse({ on: true, chair: 'blueChair' }).success).toBe(false);
    expect(clientMessages.ride.safeParse({ on: true, chair: RED.id }).success).toBe(true);
    expect(clientMessages.ride.safeParse({ on: true }).success).toBe(true);
  });

  it('comes from a page that may ask for the list of chairs when it enters', () => {
    const entry = { key: 'k', character: { name: 'Ana', look: {} } };
    const flag = (extra: object) => entrySchema.pick({ knowsLaterState: true }).parse({ ...entry, ...extra }).knowsLaterState;
    expect([flag({ knowsLaterState: true }), flag({})]).toEqual([true, undefined]);
  });
});
