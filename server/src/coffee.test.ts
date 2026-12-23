import { ChaosState, coffeeShakes, coffeeSpeed, COFFEE_INTERVAL_MS, COFFEE_LASTS_MS, Floor, MOVE_INTERVAL_MS, OfficeRoomState, Person, WALK_SPEED, type Phase } from '@retroquack/shared';
import { describe, expect, it, vi } from 'vitest';
import { ChaosDesk } from './ChaosDesk.ts';
import { CoffeeBar } from './CoffeeBar.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { RoomContext } from './handlers/context.ts';
import { presenceHandlers } from './handlers/presence.ts';
import { MoveGuard } from './MoveGuard.ts';
import { Throttles } from './Throttles.ts';

const open = new Floor({ left: 0, top: 0, right: 5000, bottom: 100 }, []);

function office() {
  const state = new OfficeRoomState();
  state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
  const person = new Person({ name: 'ana', look: '', x: 0, y: 50, online: true });
  state.people.set('ana', person);
  const clock = { now: 1000, phase: undefined as Phase | undefined };
  const chaos = new ChaosDesk(state, () => clock.phase, () => clock.now);
  const coffee = new CoffeeBar({ state, chaos, now: () => clock.now });
  const throttles = new Throttles(() => clock.now);
  throttles.join('ana');
  const handlers = chaosHandlers({ chaos, coffee, throttles } as unknown as RoomContext);
  const client = { sessionId: 'ana', send: vi.fn() };
  const drink = () => handlers.drinkCoffee(client as never, {});
  const cups = (count: number) => {
    for (let had = 0; had < count; had += 1) {
      drink();
      clock.now += COFFEE_INTERVAL_MS;
    }
  };
  const later = (milliseconds: number) => {
    clock.now += milliseconds;
    coffee.tick();
  };
  return { state, person, clock, chaos, coffee, throttles, client, drink, cups, later };
}

/** Walks for some seconds at a factor of the usual speed, and says whether the server accepted every step. */
function walks(guard: MoveGuard, clock: { now: number }, factor: () => number, pace: number): boolean {
  const step = (WALK_SPEED * pace * MOVE_INTERVAL_MS) / 1000;
  return Array.from({ length: 150 }).every(() => {
    clock.now += MOVE_INTERVAL_MS;
    return guard.accept({ x: guard.position.x + step, y: 50 }, clock.now, factor());
  });
}

describe('the coffee machine', () => {
  it('counts up to three cups, each faster, and the third shakes', () => {
    const { person, cups } = office();
    const seen = [1, 2, 3, 4].map(() => {
      cups(1);
      return [person.coffee, coffeeSpeed(person.coffee), coffeeShakes(person.coffee)];
    });
    expect(seen).toEqual([[1, 1.25, false], [2, 1.5, false], [3, 1.5, true], [3, 1.5, true]]);
  });

  it('serves one cup every five seconds, and answers only when it serves', () => {
    const { person, clock, client, drink } = office();
    drink();
    drink();
    clock.now += COFFEE_INTERVAL_MS - 1;
    drink();
    expect(person.coffee).toBe(1);
    expect(client.send).toHaveBeenCalledOnce();
    expect(client.send).toHaveBeenCalledWith('coffeeServed', {});
    clock.now += 1;
    drink();
    expect(person.coffee).toBe(2);
  });

  it('wears off a while after the last cup, and the count starts again', () => {
    const { person, drink, later } = office();
    drink();
    later(COFFEE_INTERVAL_MS);
    drink();
    later(COFFEE_LASTS_MS - 1);
    expect(person.coffee).toBe(2);
    later(1);
    expect(person.coffee).toBe(0);
    drink();
    expect(person.coffee).toBe(1);
  });

  it('is open during private writing, and wears off in focus mode, which serves nothing and costs no wait', () => {
    const { person, clock, chaos, client, drink, cups } = office();
    clock.phase = 'writing';
    cups(2);
    expect(person.coffee).toBe(2);
    chaos.setFocus(true);
    expect(person.coffee).toBe(0);
    client.send.mockClear();
    drink();
    expect(person.coffee).toBe(0);
    expect(client.send).not.toHaveBeenCalled();
    clock.now += 1000;
    chaos.setFocus(false);
    drink();
    expect(person.coffee).toBe(1);
  });

  it('serves nobody who is not in the office', () => {
    expect(office().coffee.drink('nobody')).toBe(false);
  });
});

describe('the guard of somebody with coffee', () => {
  const guardOf = (clock: { now: number }) => new MoveGuard(open, { x: 0, y: 50 }, clock.now);

  it('accepts the faster walk while the coffee works, and refuses it once it wore off', () => {
    const { person, clock, cups, coffee } = office();
    cups(2);
    const guard = guardOf(clock);
    const factor = () => coffeeSpeed(person.coffee);
    expect(walks(guard, clock, factor, 1.5)).toBe(true);
    clock.now += COFFEE_LASTS_MS;
    coffee.tick();
    expect(walks(guard, clock, factor, 1.5)).toBe(false);
  });

  it('refuses the faster walk after focus mode', () => {
    const { person, clock, chaos, cups } = office();
    cups(2);
    const guard = guardOf(clock);
    chaos.setFocus(true);
    expect(walks(guard, clock, () => coffeeSpeed(person.coffee), 1.5)).toBe(false);
  });

  it('keeps no more than the usual reserve once the factor drops', () => {
    const fast = 1.5;
    const reserve = WALK_SPEED * 1.5;
    const clock = { now: 0 };
    const guard = guardOf(clock);
    expect(guard.accept({ x: 1, y: 50 }, 60_000, fast)).toBe(true);
    expect(guard.accept({ x: 2 + reserve, y: 50 }, 60_000, 1)).toBe(false);
    expect(guard.accept({ x: 1 + reserve, y: 50 }, 60_000, 1)).toBe(true);
  });
});

describe('a move of somebody with coffee', () => {
  it('is not corrected while the coffee works, and is once it wore off', () => {
    const { state, person, clock, coffee, throttles, client, cups } = office();
    const guard = new MoveGuard(open, { x: 0, y: 50 }, clock.now);
    const guests = new Map([['ana', { guard }]]);
    const { move } = presenceHandlers({ state, guests, throttles, deps: { now: () => clock.now } } as unknown as RoomContext);
    const step = (WALK_SPEED * 1.5 * MOVE_INTERVAL_MS) / 1000;
    const walk = (distance: number) => {
      clock.now += MOVE_INTERVAL_MS;
      move(client as never, { x: guard.position.x + distance, y: 50 });
    };
    cups(2);
    client.send.mockClear();
    for (let taken = 0; taken < 150; taken += 1) {walk(step);}
    expect(client.send).not.toHaveBeenCalled();
    clock.now += COFFEE_LASTS_MS;
    coffee.tick();
    // A step that was on its way when the coffee wore off fits in the usual reserve.
    walk(step);
    expect(client.send).not.toHaveBeenCalled();
    expect(person.x).toBeCloseTo(151 * step, 0);
    // More than the usual reserve, and less than the one that coffee gave.
    walk(200);
    expect(client.send).toHaveBeenCalledWith('correct', guard.position);
  });
});
