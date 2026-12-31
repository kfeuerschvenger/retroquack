import { act, cleanup, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import { setMotionSetting } from '../net/motionSetting.ts';
import { GongSound } from '../sound/gongSound.ts';
import { es } from './es.ts';
import { OfficeContext, type OfficeContextValue } from './OfficeContext.tsx';
import { PrefsBar } from './PrefsBar.tsx';
import { watchPressedKeys } from './pressedKeys.ts';
import { ThrowButtons } from './ThrowButtons.tsx';

beforeEach(() => {
  vi.stubGlobal(
    'ResizeObserver',
    class {
      observe() {}
      unobserve() {}
      disconnect() {}
    },
  );
});
afterEach(() => {
  cleanup();
  setMotionSetting('system');
  localStorage.clear();
  vi.unstubAllGlobals();
});

function mount(version: string | null = '1.2.3') {
  const bridge = new OfficeBridge();
  const sound = new GongSound(() => null);
  render(
    <OfficeContext.Provider value={{ bridge } as unknown as OfficeContextValue}>
      <PrefsBar sound={sound} version={version} />
      <ThrowButtons bridge={bridge} refusal={null} />
      <button type="button">elsewhere</button>
    </OfficeContext.Provider>,
  );
  return { bridge, sound, user: userEvent.setup() };
}

const cog = () => screen.getByRole('button', { name: es.prefs.settings });
const info = () => screen.getByRole('button', { name: es.prefs.info });
const panel = (name: string) => screen.queryByRole('dialog', { name });

describe('the panels of the top left', () => {
  it('opens the settings from the keyboard, with the focus inside, and holds the input of the office meanwhile', async () => {
    const { bridge, user } = mount();
    expect(cog().getAttribute('aria-expanded')).toBe('false');
    cog().focus();
    await user.keyboard('{Enter}');
    const settings = panel(es.prefs.settings);
    expect(cog().getAttribute('aria-expanded')).toBe('true');
    expect(cog().getAttribute('aria-controls')).toBe(settings?.id);
    expect(settings?.contains(document.activeElement)).toBe(true);
    expect(bridge.inputLocked).toBe(true);
  });

  it.each([
    ['Escape', (user: ReturnType<typeof userEvent.setup>) => user.keyboard('{Escape}')],
    ['its button', (user: ReturnType<typeof userEvent.setup>) => user.click(cog())],
    ['a click on nothing', (user: ReturnType<typeof userEvent.setup>) => user.click(document.body)],
  ])('closes with %s, gives the focus back to the button and lets the office go', async (_way, close) => {
    const { bridge, user } = mount();
    await user.click(cog());
    await close(user);
    await waitFor(() => expect(panel(es.prefs.settings)).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(cog()));
    expect(cog().getAttribute('aria-expanded')).toBe('false');
    expect(bridge.inputLocked).toBe(false);
  });

  it.each(['[MouseLeft]', '[TouchA]'])('closes with a press of %s on the office, which makes no click that Radix hears, once the press is over', async (press) => {
    const { bridge, user } = mount();
    const floor = document.body.appendChild(document.createElement('canvas'));
    // By mouse the office stops its events on the way up, and by touch it cancels what would become a click.
    floor.addEventListener('mousedown', (event) => event.stopPropagation());
    floor.addEventListener('click', (event) => event.stopImmediatePropagation(), true);
    const locked: boolean[] = [];
    floor.addEventListener('pointerdown', () => locked.push(bridge.inputLocked));
    await user.click(cog());
    await user.pointer({ keys: press, target: floor });
    await waitFor(() => expect(panel(es.prefs.settings)).toBeNull());
    expect(locked).toEqual([true]);
    expect(bridge.inputLocked).toBe(false);
    floor.remove();
  });

  it('stays open when a press that began inside ends on the office', async () => {
    const { user } = mount();
    const floor = document.body.appendChild(document.createElement('canvas'));
    await user.click(cog());
    await user.pointer([{ keys: '[MouseLeft>]', target: screen.getByRole('radio', { name: es.motion.options.full }) }, { target: floor }, { keys: '[/MouseLeft]' }]);
    expect(panel(es.prefs.settings)).toBeTruthy();
    floor.remove();
  });

  it('leaves the focus on another control that was clicked to close it', async () => {
    const { user } = mount();
    await user.click(cog());
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    await waitFor(() => expect(panel(es.prefs.settings)).toBeNull());
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'elsewhere' }));
  });

  it('keeps only one open', async () => {
    const { user } = mount();
    await user.click(cog());
    await user.click(info());
    expect(panel(es.prefs.settings)).toBeNull();
    expect(panel(es.prefs.info)).toBeTruthy();
    await user.click(cog());
    expect(panel(es.prefs.info)).toBeNull();
    expect(panel(es.prefs.settings)).toBeTruthy();
  });

  it('takes its Escape alone, so that the aim of a throw goes on', async () => {
    const { bridge, user } = mount();
    act(() => bridge.update({ aim: 'tomato' }));
    await user.click(cog());
    await user.keyboard('{Escape}');
    expect(panel(es.prefs.settings)).toBeNull();
    expect(bridge.getState().aim).toBe('tomato');
    await user.keyboard('{Escape}');
    expect(bridge.getState().aim).toBeNull();
  });

  it('keeps both settings, and shows on the cog that the sound is off', async () => {
    const { sound, user } = mount();
    const plain = cog().innerHTML;
    await user.click(cog());
    await user.click(screen.getByRole('button', { name: es.sound.mute, pressed: false }));
    await user.click(screen.getByRole('radio', { name: es.motion.options.reduced }));
    await user.keyboard('{Escape}');
    expect(sound.getMuted()).toBe(true);
    expect(localStorage.getItem('retroquack.soundMuted')).toBe('true');
    expect(localStorage.getItem('retroquack.motion')).toBe('reduced');
    expect(cog().innerHTML).not.toBe(plain);
    expect(document.getElementById(cog().getAttribute('aria-describedby') ?? '')?.textContent).toBe(es.prefs.muted);
    await user.click(cog());
    expect(screen.getByRole('button', { name: es.sound.mute, pressed: true })).toBeTruthy();
    expect(screen.getByRole<HTMLInputElement>('radio', { name: es.motion.options.reduced }).checked).toBe(true);
  });

  it('gives the version and the links, each one in a new tab and saying so', async () => {
    const { user } = mount();
    await user.click(info());
    expect(screen.getByText(es.appVersion('1.2.3'))).toBeTruthy();
    const links = screen.getAllByRole('link');
    expect(links.map((link) => [link.textContent, link.getAttribute('href'), link.getAttribute('target'), link.getAttribute('rel')])).toEqual([
      [`${es.credits} ${es.prefs.newTab}`, '/creditos.html', '_blank', 'noopener noreferrer'],
      [`${es.prefs.github} ${es.prefs.newTab}`, 'https://github.com/kfeuerschvenger', '_blank', 'noopener noreferrer'],
      [`${es.prefs.portfolio} ${es.prefs.newTab}`, 'https://feuerschvenger.com/', '_blank', 'noopener noreferrer'],
    ]);
  });
});

describe('a button held down by a key', () => {
  it.each(['{Enter>}', '[Space>]'])('is marked while %s is down', async (down) => {
    const stop = watchPressedKeys(document);
    render(<button type="button">press</button>);
    const button = screen.getByRole('button');
    button.focus();
    const user = userEvent.setup();
    await user.keyboard(down);
    expect(button.hasAttribute('data-pressed')).toBe(true);
    await user.keyboard(down.replace('>', '').replace('{Enter', '{/Enter').replace('[Space', '[/Space'));
    expect(button.hasAttribute('data-pressed')).toBe(false);
    stop();
    await user.keyboard(down);
    expect(button.hasAttribute('data-pressed')).toBe(false);
  });
});
