import { CHAIR_RIDE_INTERVAL_MS } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { FakeRoom } from '../net/fakeRoom.ts';
import { OfficeSession } from '../net/session.ts';
import { chairRefusal } from '../objects/chair.ts';
import { runAction } from '../objects/registry.ts';
import { showsDaze, STAGGER_MS, staggerOffset } from '../office/chairLook.ts';
import { nearestYielding } from '../office/reach.ts';
import { ChairLabel } from './ChairLabel.tsx';
import { es } from './es.ts';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './OfficeContext.tsx';

afterEach(cleanup);

describe('what the chair refuses', () => {
  const use = { focus: false, rider: '', me: 'me', waitEndsAt: 0 };

  it('says focus, another rider and the wait, and never stops its rider from getting off', () => {
    expect(chairRefusal({ ...use, focus: true }, 0)).toBe(es.chaos.refused.focus);
    expect(chairRefusal({ ...use, rider: 'other' }, 0)).toBe(es.chair.taken);
    expect(chairRefusal({ ...use, waitEndsAt: 99_000 }, 1000)).toBe(es.chair.waiting('00:05'));
    expect(chairRefusal({ ...use, rider: 'me', waitEndsAt: 1000 + CHAIR_RIDE_INTERVAL_MS }, 1000)).toBeNull();
    expect(chairRefusal(use, 0)).toBeNull();
  });
});

describe('the stagger of a bump', () => {
  it('wobbles from side to side for a moment', () => {
    expect([0, 100, STAGGER_MS].map((time) => staggerOffset(0, time, false))).toEqual([3, -3, 0]);
    expect(staggerOffset(Number.NEGATIVE_INFINITY, 0, false)).toBe(0);
  });

  it('is a still icon with reduced motion', () => {
    expect(staggerOffset(0, 0, true)).toBe(0);
    expect(showsDaze(0, 0, true)).toBe(true);
    expect(showsDaze(0, STAGGER_MS, true)).toBe(false);
    expect(showsDaze(0, 0, false)).toBe(false);
  });
});

describe('a ridden chair within reach', () => {
  it('gives way to any object, and is offered when it is alone', () => {
    const chair = { name: 'chair', spot: { x: 0, y: 0 } };
    const gong = { name: 'gong', spot: { x: 30, y: 0 } };
    const yields = (item: typeof chair) => item === chair;
    expect(nearestYielding([chair, gong], { x: 0, y: 0 }, yields)).toBe(gong);
    expect(nearestYielding([chair], { x: 0, y: 0 }, yields)).toBe(chair);
  });
});

describe('the label of the chair', () => {
  it('tells whether it is free, ridden by somebody or by this person, without a live region', async () => {
    const room = new FakeRoom();
    const session = new OfficeSession(room as never);
    const bridge = new OfficeBridge();
    bridge.on('use', (id) => runAction(id, { session, bridge }));
    bridge.update({ objects: { chair: { x: 10, y: 10, width: 32, height: 32 } } });
    render(
      <OfficeContext.Provider value={{ session } as unknown as OfficeContextValue}>
        <RoomContext.Provider value={{ focus: false } as unknown as RoomContextValue}>
          <ChairLabel bridge={bridge} />
        </RoomContext.Provider>
      </OfficeContext.Provider>,
    );
    const button = screen.getByRole('button');
    const ridden = (rider: string) => {
      room.state.chair.rider = rider;
      act(() => room.changeState());
    };
    expect(button.textContent).toContain(es.objects.chair.action);
    await userEvent.click(button);
    ridden(session.id);
    expect(button.textContent).toContain(es.chair.mine);
    await userEvent.click(button);
    expect(room.sentOf('ride')).toEqual([{ on: true }, { on: false }]);
    ridden('other');
    expect(button.textContent).toContain(es.chair.taken);
    expect(button.getAttribute('aria-disabled')).toBe('true');
    ridden('');
    act(() => room.emit('rideStarted', {}));
    expect(button.textContent).toContain(es.chair.waiting('00:05'));
    expect(screen.queryByRole('status')).toBeNull();
    room.leave();
  });
});
