import { THROW_FLIGHT_MS, THROW_INTERVAL_MS, THROW_REACH, THROW_SPLAT_MS } from '@retroquack/shared';
import { act, cleanup, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { FakeRoom } from '../net/fakeRoom.ts';
import { OfficeSession } from '../net/session.ts';
import { throwRefusal, toggleAim } from '../objects/throwables.ts';
import { arcPoint, throwPose } from '../office/throwArc.ts';
import { ThrowView } from '../office/ThrowView.ts';
import { snapAim, ThrowAim } from '../office/throwAim.ts';
import { EmoteBar } from './EmoteBar.tsx';
import { es } from './es.ts';

afterEach(cleanup);

const FROM = { x: 0, y: 200 };
const TO = { x: 200, y: 200 };

describe('the arc of a throw', () => {
  it('leaves the hand, rises and lands on the point', () => {
    expect(arcPoint(FROM, TO, 0)).toEqual({ x: 0, y: 170 });
    expect(arcPoint(FROM, TO, 1)).toEqual({ x: 200, y: 200 });
    expect(arcPoint(FROM, TO, 0.5)).toEqual({ x: 100, y: 135 });
  });

  it('flies, then splats on who was hit for a while', () => {
    const throwing = { from: FROM, to: TO, hit: 'luis' };
    expect(throwPose(throwing, 0, false)).toEqual({ stage: 'flight', x: 0, y: 170 });
    expect(throwPose(throwing, THROW_FLIGHT_MS, false)).toEqual({ stage: 'splat', scale: 0.5 });
    expect(throwPose(throwing, THROW_FLIGHT_MS + THROW_SPLAT_MS - 1, false)).toEqual({ stage: 'splat', scale: 1 });
    expect(throwPose(throwing, THROW_FLIGHT_MS + THROW_SPLAT_MS, false)).toEqual({ stage: 'done' });
    expect(throwPose({ ...throwing, hit: null }, THROW_FLIGHT_MS, false)).toEqual({ stage: 'done' });
  });

  it('with reduced motion shows the projectile where it lands and a still splat', () => {
    const throwing = { from: FROM, to: TO, hit: 'luis' };
    expect(throwPose(throwing, 0, true)).toEqual({ stage: 'flight', ...TO });
    expect(throwPose(throwing, THROW_FLIGHT_MS, true)).toEqual({ stage: 'splat', scale: 1 });
  });
});

describe('the throws on screen', () => {
  const view = () => {
    const images: { destroy: ReturnType<typeof vi.fn>; setTexture: ReturnType<typeof vi.fn> }[] = [];
    const chained = () => {
      const made: Record<string, unknown> = {};
      for (const name of ['setDepth', 'setVisible', 'setPosition', 'setTexture', 'setScale', 'clear', 'lineStyle', 'strokeCircle']) {made[name] = vi.fn(() => made);}
      made.destroy = vi.fn();
      return made as never;
    };
    const image = () => {
      const made = chained();
      images.push(made);
      return made;
    };
    return { throws: new ThrowView({ add: { image, graphics: chained } } as never), images };
  };
  const thrown = { thrower: 'ana', kind: 'tomato', from: FROM, to: TO, hit: 'luis' } as const;

  it('turns into the splat on who was hit and goes away', () => {
    const { throws, images } = view();
    const chestOf = () => TO;
    throws.launch(thrown, 0);
    throws.update(THROW_FLIGHT_MS, false, chestOf);
    expect(images[0]?.setTexture).toHaveBeenCalledWith('splat-tomato');
    throws.update(THROW_FLIGHT_MS + THROW_SPLAT_MS, false, chestOf);
    expect(images[0]?.destroy).toHaveBeenCalledOnce();
  });

  it('vanishes in focus mode and during private writing, and stays otherwise', () => {
    const { throws, images } = view();
    throws.launch(thrown, 0);
    throws.quiet(false, 'discussion');
    expect(images[0]?.destroy).not.toHaveBeenCalled();
    throws.quiet(true, 'discussion');
    throws.launch(thrown, 0);
    throws.quiet(false, 'writing');
    expect(images.map((image) => image.destroy.mock.calls.length)).toEqual([1, 1]);
  });

  it('vanishes at once when cleared', () => {
    const { throws, images } = view();
    throws.launch(thrown, 0);
    throws.clear();
    throws.update(THROW_FLIGHT_MS, false, () => TO);
    expect(images[0]?.destroy).toHaveBeenCalledOnce();
    expect(images[0]?.setTexture).not.toHaveBeenCalled();
  });
});

describe('the aim', () => {
  it('toggles with the button of its kind and moves to the other one', () => {
    expect(toggleAim(null, 'paper')).toBe('paper');
    expect(toggleAim('paper', 'paper')).toBeNull();
    expect(toggleAim('paper', 'tomato')).toBe('tomato');
  });

  it('is refused in focus mode and during private writing', () => {
    expect(throwRefusal(true, 'discussion')).toBe(es.chaos.refused.focus);
    expect(throwRefusal(false, 'writing')).toBe(es.chaos.refused.writing);
    expect(throwRefusal(false, 'discussion')).toBeNull();
    expect(throwRefusal(false, '')).toBeNull();
  });
});

describe('what the pointer aims at', () => {
  const body = (x: number, y: number, lift = 0) => ({ x, feet: y - lift, floor: { x, y } });

  it('is the pointer itself away from everybody', () => {
    const luis = body(100, 200);
    for (const pointer of [{ x: 117, y: 180 }, { x: 100, y: 201 }, { x: 100, y: 143 }]) {expect(snapAim(pointer, [luis])).toEqual(pointer);}
  });

  it('is the place on the floor of who is under it, from the head to the drawn feet', () => {
    expect(snapAim({ x: 116, y: 144 }, [body(100, 200)])).toEqual({ x: 100, y: 200 });
    expect(snapAim({ x: 84, y: 200 }, [body(100, 200)])).toEqual({ x: 100, y: 200 });
    expect(snapAim({ x: 100, y: 130 }, [body(100, 200, 20)])).toEqual({ x: 100, y: 200 });
  });

  it('is the one in front of two that overlap', () => {
    const bodies = [body(100, 210), body(104, 200)];
    expect(snapAim({ x: 102, y: 180 }, bodies)).toEqual({ x: 100, y: 210 });
    expect(snapAim({ x: 102, y: 180 }, [...bodies].reverse())).toEqual({ x: 100, y: 210 });
  });
});

describe('a click in aim mode', () => {
  const office = () => {
    const bridge = new OfficeBridge();
    const world = { now: 10_000, online: true, target: TO };
    const throwAt = vi.fn();
    const aim = new ThrowAim({ bridge, canAct: () => world.online && !bridge.inputLocked, from: () => FROM, target: () => world.target, now: () => world.now, throwAt });
    bridge.update({ aim: 'tomato' });
    return { bridge, world, throwAt, aim };
  };

  it('is not taken outside aim mode', () => {
    const { bridge, aim, throwAt } = office();
    bridge.update({ aim: null });
    expect(aim.takeClick()).toBe(false);
    expect(throwAt).not.toHaveBeenCalled();
  });

  it('throws and leaves aim mode, and keeps it when out of reach', () => {
    const { bridge, world, aim, throwAt } = office();
    world.target = { x: THROW_REACH + 1, y: FROM.y };
    expect(aim.takeClick()).toBe(true);
    expect(bridge.getState().aim).toBe('tomato');
    expect(throwAt).not.toHaveBeenCalled();
    world.target = TO;
    expect(aim.takeClick()).toBe(true);
    expect(throwAt).toHaveBeenCalledExactlyOnceWith('tomato', TO);
    expect(bridge.getState().aim).toBeNull();
  });

  it('keeps the aim when it comes before the wait is over', () => {
    const { bridge, world, aim, throwAt } = office();
    aim.takeClick();
    bridge.update({ aim: 'paper' });
    world.now += THROW_INTERVAL_MS - 1;
    expect(aim.cooling).toBe(true);
    expect(aim.takeClick()).toBe(true);
    expect(bridge.getState().aim).toBe('paper');
    world.now += 1;
    aim.takeClick();
    expect(throwAt).toHaveBeenCalledTimes(2);
  });

  it('sends nothing offline or behind a window', () => {
    const { bridge, world, aim, throwAt } = office();
    world.online = false;
    expect(aim.takeClick()).toBe(true);
    world.online = true;
    bridge.lockInput(true);
    expect(aim.takeClick()).toBe(true);
    expect(throwAt).not.toHaveBeenCalled();
    expect(bridge.getState().aim).toBe('tomato');
  });

  it('on an object or a duck throws instead of using it, and does neither behind a window', () => {
    const { bridge, aim, throwAt } = office();
    const usual = vi.fn();
    bridge.lockInput(true);
    aim.clickTarget(usual);
    expect(throwAt).not.toHaveBeenCalled();
    bridge.lockInput(false);
    aim.clickTarget(usual);
    expect(throwAt).toHaveBeenCalledOnce();
    expect(usual).not.toHaveBeenCalled();
    aim.clickTarget(usual);
    expect(usual).toHaveBeenCalledOnce();
  });
});

describe('the throwables of the emote bar', () => {
  const bar = (bridge: OfficeBridge, refusal: string | null) => <EmoteBar bridge={bridge} onEmote={() => {}} refusal={refusal} />;
  const button = (name: string) => screen.getByRole('button', { name });

  it('aims with a button, and stops with the same button or Escape', async () => {
    const bridge = new OfficeBridge();
    render(bar(bridge, null));
    await userEvent.click(button(es.throwables.tomato));
    expect(bridge.getState().aim).toBe('tomato');
    expect(button(es.throwables.tomato).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('status').textContent).toBe(es.throwables.aim);
    await userEvent.click(button(es.throwables.tomato));
    expect(bridge.getState().aim).toBeNull();
    await userEvent.click(button(es.throwables.paper));
    await userEvent.keyboard('{Escape}');
    expect(bridge.getState().aim).toBeNull();
  });

  it('ends the aim and does nothing while refused', async () => {
    const bridge = new OfficeBridge();
    const { rerender } = render(bar(bridge, null));
    await userEvent.click(button(es.throwables.paper));
    act(() => rerender(bar(bridge, es.chaos.refused.focus)));
    expect(bridge.getState().aim).toBeNull();
    await userEvent.click(button(es.throwables.paper));
    expect(bridge.getState().aim).toBeNull();
    expect(button(es.throwables.paper).getAttribute('aria-disabled')).toBe('true');
  });
});

describe('the session', () => {
  it('asks to throw with the kind and the point only', () => {
    const room = new FakeRoom();
    new OfficeSession(room as never).throwAt('paper', TO);
    expect(room.sentOf('throw')).toEqual([{ kind: 'paper', ...TO }]);
    room.leave();
  });
});
