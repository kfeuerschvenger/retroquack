import { act, cleanup, render, renderHook, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { FakeRoom } from '../net/fakeRoom.ts';
import { OfficeSession } from '../net/session.ts';
import { readFocus, useFocus } from '../net/useFocus.ts';
import type { RetroView } from '../net/useRetro.ts';
import { es } from './es.ts';
import { FocusBanner } from './FocusBanner.tsx';
import { RetroControls } from './RetroControls.tsx';

afterEach(cleanup);

describe('focus mode in the client', () => {
  it('follows the shared state', () => {
    const room = new FakeRoom();
    const session = new OfficeSession(room as never);
    const { result } = renderHook(() => useFocus(session));
    expect(result.current).toBe(false);
    act(() => {
      room.state.chaos.focus = true;
      room.changeState();
    });
    expect(result.current).toBe(true);
    room.trigger('leave');
  });

  it('is off before the room sends its chaos', () => {
    expect(readFocus({} as never)).toBe(false);
  });

  it('asks the room for the change', () => {
    const room = new FakeRoom();
    new OfficeSession(room as never).setFocus(true);
    expect(room.sentOf('setFocus')).toEqual([{ focus: true }]);
    room.trigger('leave');
  });

  it('announces the banner through a live region that is there before it', () => {
    const { rerender } = render(<FocusBanner active={false} />);
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');
    rerender(<FocusBanner active />);
    expect(region.textContent).toBe(es.focus.banner);
  });

  it('says that focus ended only after it was on', () => {
    const { rerender } = render(<FocusBanner active={false} />);
    const region = screen.getByRole('status');
    rerender(<FocusBanner active={false} />);
    expect(region.textContent).toBe('');
    rerender(<FocusBanner active />);
    rerender(<FocusBanner active={false} />);
    expect(region.textContent).toBe(es.focus.over);
    expect(screen.queryByText(es.focus.banner)).toBeNull();
    rerender(<FocusBanner active />);
    expect(region.textContent).toBe(es.focus.banner);
  });

  it('is a toggle button of the facilitator controls', async () => {
    const onSetFocus = vi.fn();
    const retro = { phase: null } as RetroView;
    const props = { retro, onBusy: vi.fn(), onSetFocus, onCreate: vi.fn(), onEdit: vi.fn(), onDiscard: vi.fn(), onMove: vi.fn(), onClose: vi.fn(), onStartTimer: vi.fn(), onAddTime: vi.fn(), onStopTimer: vi.fn(), onStartVote: vi.fn() };
    const { rerender } = render(<RetroControls {...props} focus={false} />);
    const toggle = screen.getByRole('button', { name: es.focus.toggle, pressed: false });
    expect(toggle.textContent).toContain(es.focus.off);
    await userEvent.click(toggle);
    expect(onSetFocus).toHaveBeenLastCalledWith(true);
    rerender(<RetroControls {...props} focus />);
    expect(toggle.textContent).toContain(es.focus.on);
    await userEvent.click(screen.getByRole('button', { name: es.focus.toggle, pressed: true }));
    expect(onSetFocus).toHaveBeenLastCalledWith(false);
  });
});
