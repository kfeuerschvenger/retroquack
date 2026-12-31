import { cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { buttonState, redButtonRefusal, type ButtonState } from '../objects/redButton.ts';
import { es } from './es.ts';
import { EventNotice } from './EventNotice.tsx';
import { OfficeContext, RoomContext, type OfficeContextValue, type RoomContextValue } from './OfficeContext.tsx';
import { RedButtonLabel } from './RedButtonLabel.tsx';

afterEach(cleanup);

const READY: ButtonState = { focus: false, event: '', restEndsAt: 0, phase: '' };

describe('why the red button is refused', () => {
  it('is nothing while it is ready, also before the room sends its chaos', () => {
    expect(redButtonRefusal(READY, 1000)).toBeNull();
    expect(redButtonRefusal(buttonState({} as never), 1000)).toBeNull();
  });

  it.each([
    [{ focus: true }, es.chaos.refused.focus],
    [{ phase: 'writing' }, es.chaos.refused.writing],
    [{ event: 'disco' }, es.chaos.refused.running],
    [{ restEndsAt: 91_000 }, es.chaos.refused.resting('01:30')],
  ])('says it for %o', (change, words) => {
    expect(redButtonRefusal({ ...READY, ...change }, 1000)).toBe(words);
  });
});

function label(restEndsAt: number) {
  const bridge = new OfficeBridge();
  const used = vi.fn();
  bridge.on('use', used);
  bridge.update({ objects: { redButton: { x: 10, y: 10, width: 24, height: 40 } } });
  const session = { onState: () => () => {}, serverNow: () => 1000, state: { chaos: { event: '', restEndsAt } } };
  render(
    <OfficeContext.Provider value={{ session } as unknown as OfficeContextValue}>
      <RoomContext.Provider value={{ focus: false, retro: { phase: null } } as unknown as RoomContextValue}>
        <RedButtonLabel bridge={bridge} />
      </RoomContext.Provider>
    </OfficeContext.Provider>,
  );
  return { button: screen.getByRole('button'), used };
}

describe('the label of the red button', () => {
  it('presses it while it is ready', async () => {
    const { button, used } = label(0);
    expect(button.textContent).toContain(es.objects.redButton.action);
    await userEvent.click(button);
    expect(used).toHaveBeenCalledWith('redButton');
  });

  it('counts down its rest and can still be pressed, so that the button answers', async () => {
    const { button, used } = label(91_000);
    expect(button.textContent).toContain(es.chaos.refused.resting('01:30'));
    expect(button.getAttribute('aria-disabled')).toBe('true');
    await userEvent.click(button);
    expect(used).toHaveBeenCalledWith('redButton');
  });
});

describe('the announcement of an event', () => {
  it('enters the page empty and then says the event that already runs', () => {
    expect(renderToStaticMarkup(<EventNotice event="disco" />)).toBe('<output class="sr-only"></output>');
    render(<EventNotice event="disco" />);
    expect(screen.getByRole('status').textContent).toBe(es.chaos.started(es.chaos.names.disco));
  });

  it('says when one starts and when it ends, in a region that is there before it', () => {
    const { rerender } = render(<EventNotice event="" />);
    const region = screen.getByRole('status');
    expect(region.textContent).toBe('');
    rerender(<EventNotice event="blackout" />);
    expect(region.textContent).toBe(es.chaos.started(es.chaos.names.blackout));
    rerender(<EventNotice event="" />);
    expect(region.textContent).toBe(es.chaos.over(es.chaos.names.blackout));
    rerender(<EventNotice event="lowGravity" />);
    expect(region.textContent).toBe(es.chaos.started(es.chaos.names.lowGravity));
  });
});
