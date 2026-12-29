import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { FakeRoom } from '../net/fakeRoom.ts';
import { OfficeSession } from '../net/session.ts';
import { crateState, releaseRefusal, type CrateState } from '../objects/duckCrate.ts';
import { runAction, usableNow } from '../objects/registry.ts';
import { DuckCrateLabel } from './DuckCrateLabel.tsx';
import { es } from './es.ts';
import { GooseNotice } from './GooseNotice.tsx';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './OfficeContext.tsx';

afterEach(cleanup);

const READY: CrateState = { focus: false, goose: false, phase: '', waitEndsAt: 0 };

describe('why the duck crate is refused', () => {
  it('is nothing while it is ready, also before the room sends its state', () => {
    expect(releaseRefusal(READY, 1000)).toBeNull();
    expect(releaseRefusal(crateState({} as never, 0), 1000)).toBeNull();
  });

  it.each([
    [{ focus: true }, es.chaos.refused.focus],
    [{ phase: 'writing' }, es.chaos.refused.writing],
    [{ goose: true }, es.chaos.refused.goose],
    [{ waitEndsAt: 8000 }, es.chaos.refused.waiting('00:07')],
    [{ waitEndsAt: 11_900 }, es.chaos.refused.waiting('00:10')],
  ])('says it for %o', (change, words) => {
    expect(releaseRefusal({ ...READY, ...change }, 1000)).toBe(words);
  });
});

function sessionOf() {
  const room = new FakeRoom();
  const session = new OfficeSession(room as never);
  return { room, session };
}

describe('using the duck crate', () => {
  it('waits only once the server says that the duck came out', () => {
    const { room, session } = sessionOf();
    const context = { session, bridge: new OfficeBridge() };
    expect(usableNow('duckCrate', session)).toBe(true);
    runAction('duckCrate', context);
    // A release that was refused is never answered, so it can be tried again at once.
    expect(usableNow('duckCrate', session)).toBe(true);
    runAction('duckCrate', context);
    room.emit('duckReleased', {});
    runAction('duckCrate', context);
    expect(room.sentOf('releaseDuck')).toHaveLength(2);
    expect(usableNow('duckCrate', session)).toBe(false);
    room.leave();
  });

  it('says on its label that this person has to wait, and why it is refused while the goose is in', async () => {
    const { room, session } = sessionOf();
    const bridge = new OfficeBridge();
    bridge.on('act', (id) => runAction(id, { session, bridge }));
    bridge.update({ objects: { duckCrate: { x: 10, y: 10, width: 40, height: 40 } } });
    render(
      <OfficeContext.Provider value={{ session } as unknown as OfficeContextValue}>
        <RoomContext.Provider value={{ focus: false, retro: { phase: null } } as unknown as RoomContextValue}>
          <DuckCrateLabel bridge={bridge} />
        </RoomContext.Provider>
      </OfficeContext.Provider>,
    );
    const button = screen.getByRole('button');
    expect(button.textContent).toContain(es.objects.duckCrate.action);
    await userEvent.click(button);
    act(() => room.emit('duckReleased', {}));
    expect(button.textContent).toContain(es.chaos.refused.waiting('00:10'));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    room.state.goose.present = true;
    act(() => room.changeState());
    expect(button.textContent).toContain(es.chaos.refused.goose);
  });
});

describe('the announcement of the goose', () => {
  it('says when it arrives and when it leaves, in a region that is there before it', () => {
    const { rerender } = render(<GooseNotice present={false} />);
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');
    rerender(<GooseNotice present />);
    expect(region.textContent).toBe(es.chaos.goose.arrived);
    rerender(<GooseNotice present={false} />);
    expect(region.textContent).toBe(es.chaos.goose.left);
  });
});
