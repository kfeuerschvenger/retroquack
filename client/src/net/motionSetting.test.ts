import { afterEach, describe, expect, it, vi } from 'vitest';
import { motionSetting, reducedMotion, setMotionSetting, subscribeMotion, watchMotion } from './motionSetting.ts';

function system(reduces: boolean) {
  const listeners = new Set<() => void>();
  const query = {
    matches: reduces,
    addEventListener: (_: string, listener: () => void) => listeners.add(listener),
    removeEventListener: (_: string, listener: () => void) => listeners.delete(listener),
  };
  vi.stubGlobal('matchMedia', vi.fn(() => query));
  return {
    change: (next: boolean) => {
      query.matches = next;
      for (const listener of listeners) {listener();}
    },
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  setMotionSetting('system');
  localStorage.clear();
});

describe('the motion setting', () => {
  it('follows the system until somebody chooses, and ignores a value it did not write', () => {
    system(true);
    expect(motionSetting()).toBe('system');
    expect(reducedMotion()).toBe(true);
    localStorage.setItem('retroquack.motion', 'sometimes');
    expect(motionSetting()).toBe('system');
  });

  it.each([
    ['system', true, true],
    ['system', false, false],
    ['full', true, false],
    ['reduced', false, true],
  ] as const)('with %s and a system that reduces: %s, reduces: %s', (setting, reduces, expected) => {
    system(reduces);
    setMotionSetting(setting);
    expect(reducedMotion()).toBe(expected);
    expect(localStorage.getItem('retroquack.motion')).toBe(setting);
  });

  it('keeps the choice of the visit when the browser refuses storage', () => {
    system(false);
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('refused');
    });
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('refused');
    });
    setMotionSetting('reduced');
    expect(motionSetting()).toBe('reduced');
  });

  it('holds a choice that could not be saved over the older one that storage still has', () => {
    system(false);
    setMotionSetting('full');
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('full');
    });
    setMotionSetting('reduced');
    expect(motionSetting()).toBe('reduced');
  });

  it('writes what it resolves on the element, for the style sheet, and follows both the setting and the system', () => {
    const preference = system(false);
    const root = document.createElement('div');
    const stop = watchMotion(root);
    expect(root.dataset.motion).toBe('full');
    preference.change(true);
    expect(root.dataset.motion).toBe('reduce');
    setMotionSetting('full');
    expect(root.dataset.motion).toBe('full');
    stop();
    setMotionSetting('reduced');
    expect(root.dataset.motion).toBe('full');
  });

  it('works where there is no media query', () => {
    vi.stubGlobal('matchMedia', undefined);
    const listener = vi.fn();
    const stop = subscribeMotion(listener);
    setMotionSetting('system');
    expect(reducedMotion()).toBe(false);
    expect(listener).toHaveBeenCalledOnce();
    stop();
  });
});
