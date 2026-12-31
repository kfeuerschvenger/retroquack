import { act, cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { Dialog } from 'radix-ui';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { setMotionSetting } from '../net/motionSetting.ts';
import type { RetroView } from '../net/useRetro.ts';
import { countdownRect } from './countdownRect.ts';
import { es } from './es.ts';
import { MotionOptions } from './MotionOptions.tsx';
import { OfficeWindow } from './OfficeWindow.tsx';
import { RetroBar } from './RetroBar.tsx';
import { RetroControls } from './RetroControls.tsx';
import { TimeAdded } from './TimeAdded.tsx';
import { landingOn } from './windowMotion.ts';

const NOW = 1_000_000;
const MINUTE = 60_000;

afterEach(() => {
  cleanup();
  setMotionSetting('system');
  localStorage.clear();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const retro = (phase: RetroView['phase'], timerEndsAt = 0): RetroView =>
  ({ id: 'r', title: 't', subtitle: '', titleDoc: null, subtitleDoc: null, sprint: 1, nextSprint: 2, phase, timerEndsAt, readyCount: 0, moreCount: 0, mine: 'none', names: null, vote: null }) as unknown as RetroView;

const controlProps = () => ({
  onBusy: vi.fn(), focus: false, onSetFocus: vi.fn(), onCreate: vi.fn(), onEdit: vi.fn(), onDiscard: vi.fn(), onMove: vi.fn(), onClose: vi.fn(),
  onStartTimer: vi.fn(async () => ({ action: 'timer', ok: true }) as const), onAddTime: vi.fn(), onStopTimer: vi.fn(), onStartVote: vi.fn(),
});

describe('the choice of the animations', () => {
  const option = (name: keyof typeof es.motion.options) => screen.getByRole<HTMLInputElement>('radio', { name: es.motion.options[name] });

  it('shows the three options as one group, chooses the one that is picked and remembers it', async () => {
    const view = render(<MotionOptions />);
    expect(screen.getByRole('group', { name: es.motion.label })).toBeTruthy();
    expect(screen.getAllByRole('radio').map((radio) => radio.getAttribute('name'))).toEqual(['motion', 'motion', 'motion']);
    for (const name of ['full', 'reduced', 'system'] as const) {
      await userEvent.click(option(name));
      expect(localStorage.getItem('retroquack.motion')).toBe(name);
      expect(option(name).checked).toBe(true);
    }
    await userEvent.click(option('reduced'));
    view.unmount();
    render(<MotionOptions />);
    expect(option('reduced').checked).toBe(true);
  });
});

describe('a window of the office', () => {
  const open = () => {
    vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: true })));
    render(
      <OfficeWindow open cover from={undefined} maxWidth={600} topSpace={0} description="d" onClose={vi.fn()} onFiled={vi.fn()}>
        <Dialog.Title>Ventana</Dialog.Title>
      </OfficeWindow>,
    );
    return document.querySelector('.folder-cover');
  };

  it('flies when animations are always on, even if the system reduces them', () => {
    setMotionSetting('full');
    expect(open()).not.toBeNull();
    expect(screen.getByRole('dialog').style.transform).toContain('scale');
  });

  it('only fades when animations are reduced', () => {
    setMotionSetting('reduced');
    expect(open()).toBeNull();
    expect(screen.getByRole('dialog').style.transform).not.toContain('scale');
  });
});

describe('the panel of the facilitator', () => {
  it('groups the phase buttons and the timer buttons, and names the arrows by what they do', () => {
    render(<RetroControls retro={retro('writing', NOW + MINUTE)} {...controlProps()} />);
    const phases = screen.getByRole('group', { name: es.retro.controls.phaseGroup });
    const timer = screen.getByRole('group', { name: es.retro.controls.timerGroup });
    for (const name of ['Volver a En espera', 'Siguiente: Revelar y leer']) {
      expect(phases.contains(screen.getByRole('button', { name }))).toBe(true);
    }
    for (const name of ['+2 min', '+5 min', 'Detener']) {
      expect(timer.contains(screen.getByRole('button', { name }))).toBe(true);
    }
  });
});

describe('time added to the timer', () => {
  const bar = (view: RetroView, online = true) => <RetroBar retro={view} now={() => NOW} onMark={vi.fn()} facilitating={false} online={online} />;
  const label = () => document.querySelector('.time-added');

  it('floats the minutes when the end moves forward, and announces them', () => {
    vi.useFakeTimers();
    const view = render(bar(retro('writing', NOW + MINUTE)));
    view.rerender(bar(retro('writing', NOW + 3 * MINUTE)));
    expect(label()?.textContent).toBe('+2 min');
    expect(label()?.getAttribute('aria-hidden')).toBe('true');
    expect(screen.getByText(es.retro.timer.added(2))).toBeTruthy();
    act(() => vi.advanceTimersByTime(1000));
    expect(label()).toBeNull();
    vi.useRealTimers();
  });

  it('announces a second addition that reads the same as a new one', () => {
    const view = render(bar(retro('writing', NOW + MINUTE)));
    view.rerender(bar(retro('writing', NOW + 3 * MINUTE)));
    const first = screen.getByText(es.retro.timer.added(2));
    view.rerender(bar(retro('writing', NOW + 5 * MINUTE)));
    expect(screen.getByText(es.retro.timer.added(2))).not.toBe(first);
  });

  it('counts from now for a timer that had run out', () => {
    const view = render(bar(retro('writing', NOW - 10 * MINUTE)));
    view.rerender(bar(retro('writing', NOW + 5 * MINUTE)));
    expect(label()?.textContent).toBe('+5 min');
  });

  it.each([
    ['time was added', NOW + 3 * MINUTE],
    ['the timer was stopped and started again with a later end', NOW + 10 * MINUTE],
  ])('says nothing on reconnecting after %s offline, and counts again from there', (_, later) => {
    const view = render(bar(retro('writing', NOW + MINUTE)));
    view.rerender(bar(retro('writing', NOW + MINUTE), false));
    view.rerender(bar(retro('writing', later)));
    expect(label()).toBeNull();
    view.rerender(bar(retro('writing', later + 2 * MINUTE)));
    expect(label()?.textContent).toBe('+2 min');
  });

  it('says nothing when another retro arrives with a later end', () => {
    const view = render(bar(retro('writing', NOW + MINUTE)));
    view.rerender(bar({ ...retro('writing', NOW + 5 * MINUTE), id: 'other' }));
    expect(label()).toBeNull();
  });

  it('stays hidden without a clock to start from', () => {
    render(<TimeAdded minutes={2} />);
    expect((label() as HTMLElement).style.visibility).toBe('hidden');
  });

  it('says nothing when the timer starts, stops or was already running on arrival', () => {
    const view = render(bar(retro('writing', NOW + MINUTE)));
    expect(label()).toBeNull();
    view.rerender(bar(retro('writing', 0)));
    view.rerender(bar(retro('writing', NOW + 5 * MINUTE)));
    expect(label()).toBeNull();
  });
});

const rect = (x: number, y: number, width: number, height: number) => ({ x, y, width, height, top: y, left: x, right: x + width, bottom: y + height }) as DOMRect;

describe('the window that starts the timer', () => {
  const start = async (props: ReturnType<typeof controlProps>) => {
    const view = render(<RetroControls retro={retro('writing')} {...props} />);
    fireEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.open }));
    fireEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.preset(10) }));
    return view;
  };

  const pass = (milliseconds: number) => act(() => new Promise<void>((resolve) => setTimeout(resolve, milliseconds)));

  it('closes after half a second when the state never says that the timer runs', async () => {
    // Real time: the animation library keeps its frame loop on the clock it first saw, so a faked one would leave later exits unfinished.
    await start(controlProps());
    await pass(200);
    expect(screen.getByRole('dialog')).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });

  it('is gone on cancel, and a late answer does not close the next one', async () => {
    const answers: (() => void)[] = [];
    const props = controlProps();
    props.onStartTimer.mockImplementation(() => new Promise((resolve) => answers.push(() => resolve({ action: 'timer', ok: true }))));
    await start(props);
    fireEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.cancel }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    await act(async () => answers[0]!());
    fireEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.open }));
    await pass(700);
    expect(screen.getByRole('dialog')).toBeTruthy();
  });

  it('heads for the centre of the countdown at its width, fades when reduced and is gone without one', () => {
    const card = rect(100, 100, 400, 200);
    const clock = rect(20, 500, 80, 40);
    expect(landingOn(card, clock, false)).toEqual({ x: -240, y: 320, scale: 0.2 });
    expect(landingOn(card, clock, true)).toBe('fade');
    expect(landingOn(card, null, false)).toBe('cut');
  });

  it('finds the clock that is not hidden', () => {
    document.body.innerHTML = '<div hidden><p data-countdown></p></div><span data-countdown></span>';
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
      return this.tagName === 'SPAN' ? rect(1, 2, 3, 4) : rect(0, 0, 9, 9);
    });
    expect(countdownRect()?.width).toBe(3);
    document.body.innerHTML = '';
  });

  it('closes once the state says that the timer runs', async () => {
    const props = controlProps();
    const view = render(<RetroControls retro={retro('writing')} {...props} />);
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.open }));
    await userEvent.click(screen.getByRole('button', { name: es.retro.timerDialog.preset(10) }));
    view.rerender(<RetroControls retro={retro('writing', NOW + MINUTE)} {...props} />);
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
  });
});
