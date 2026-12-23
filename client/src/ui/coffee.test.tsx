import { COFFEE_INTERVAL_MS } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { FakeRoom } from '../net/fakeRoom.ts';
import { OfficeSession } from '../net/session.ts';
import { Wait } from '../net/Wait.ts';
import { shakeOffset, showsCup } from '../office/coffeeLook.ts';
import { coffeeRefusal, coffeeWords } from '../objects/coffee.ts';
import { runAction, usableNow } from '../objects/registry.ts';
import { CoffeeLabel } from './CoffeeLabel.tsx';
import { es } from './es.ts';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './OfficeContext.tsx';

afterEach(cleanup);

describe('what the coffee machine says', () => {
  it('refuses in focus mode and while the wait lasts, which never shows longer than it is', () => {
    expect(coffeeRefusal({ focus: true, waitEndsAt: 0 }, 1000)).toBe(es.chaos.refused.focus);
    expect(coffeeRefusal({ focus: false, waitEndsAt: 99_000 }, 1000)).toBe(es.coffee.waiting('00:05'));
    expect(coffeeRefusal({ focus: false, waitEndsAt: 1000 }, 1000)).toBeNull();
  });

  it('tells the cups that work before the action or the wait', () => {
    expect(coffeeWords(0, null)).toEqual({ action: es.objects.coffee.action, refusal: null });
    expect(coffeeWords(2, null).action).toBe(`2 de 3 tazas. ${es.objects.coffee.action}`);
    expect(coffeeWords(3, 'x').refusal).toBe('3 de 3 tazas. x');
  });
});

describe('using the coffee machine', () => {
  const sessionOf = (waitEndsAt: number) => {
    const drinkCoffee = vi.fn();
    const session = { id: 'me', facilitator: '', drinkCoffee, serverNow: () => 1000, coffeeWait: { get: () => waitEndsAt }, state: { chaos: { focus: false } } } as unknown as OfficeSession;
    return { session, drinkCoffee };
  };

  it('asks for a cup only when it would be served', () => {
    for (const [waitEndsAt, calls] of [[0, 1], [1000 + COFFEE_INTERVAL_MS, 0]] as const) {
      const { session, drinkCoffee } = sessionOf(waitEndsAt);
      expect(usableNow('coffee', session)).toBe(calls === 1);
      runAction('coffee', { session, bridge: new OfficeBridge() });
      expect(drinkCoffee).toHaveBeenCalledTimes(calls);
    }
  });

  it('starts a wait of its own length and tells who listens', () => {
    const wait = new Wait(() => 1000, COFFEE_INTERVAL_MS);
    const listener = vi.fn();
    const stop = wait.subscribe(listener);
    expect(wait.get()).toBe(0);
    wait.start();
    expect(wait.get()).toBe(1000 + COFFEE_INTERVAL_MS);
    stop();
    wait.start();
    expect(listener).toHaveBeenCalledOnce();
  });
});

describe('the look of coffee', () => {
  it('shakes from side to side at the third cup only', () => {
    expect([0, 60, 120].map((time) => shakeOffset(3, time, false))).toEqual([1, -1, 1]);
    expect(shakeOffset(2, 0, false)).toBe(0);
  });

  it('shows a still cup instead of the shake with reduced motion', () => {
    expect(shakeOffset(3, 0, true)).toBe(0);
    expect(showsCup(3, true)).toBe(true);
    expect(showsCup(2, true)).toBe(false);
    expect(showsCup(3, false)).toBe(false);
  });
});

describe('the label of the coffee machine', () => {
  it('counts the cups of this person and the wait, in its accessible name and without a live region', async () => {
    const room = new FakeRoom();
    const session = new OfficeSession(room as never);
    const bridge = new OfficeBridge();
    bridge.on('act', (id) => runAction(id, { session, bridge }));
    bridge.update({ objects: { coffee: { x: 10, y: 10, width: 40, height: 40 } } });
    render(
      <OfficeContext.Provider value={{ session } as unknown as OfficeContextValue}>
        <RoomContext.Provider value={{ focus: false } as unknown as RoomContextValue}>
          <CoffeeLabel bridge={bridge} />
        </RoomContext.Provider>
      </OfficeContext.Provider>,
    );
    const button = screen.getByRole('button');
    await userEvent.click(button);
    expect(room.sentOf('drinkCoffee')).toHaveLength(1);
    room.state.people.set(session.id, { coffee: 1 } as never);
    act(() => {
      room.changeState();
      room.emit('coffeeServed', {});
    });
    expect(screen.getByRole('button', { name: /1 de 3 tazas/ }).textContent).toContain(es.coffee.waiting('00:05'));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    expect(screen.queryByRole('status')).toBeNull();
    room.leave();
  });
});
