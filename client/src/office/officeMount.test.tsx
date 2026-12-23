import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import { setMotionSetting } from '../net/motionSetting.ts';
import type { OfficeSession } from '../net/session.ts';
import { Office } from './Office.tsx';

const WIDTH = 800;
const HEIGHT = 600;
const RATIO = 2;

/** The game that the component starts, with what a test needs to see of it. */
interface FakeGame {
  config: { parent: HTMLElement; scale: { width: number; height: number; zoom: number }; scene: unknown };
  isBooted: boolean;
  scale: { setZoom: ReturnType<typeof vi.fn>; resize: ReturnType<typeof vi.fn> };
  destroy: ReturnType<typeof vi.fn>;
}

const created = vi.hoisted(() => ({ games: [] as unknown[], scenes: [] as unknown[][], setReducedMotion: vi.fn() }));

vi.mock('phaser', () => {
  class Game {
    config: unknown;
    isBooted = true;
    scale = { setZoom: vi.fn(), resize: vi.fn() };
    destroy = vi.fn();
    constructor(config: unknown) {
      this.config = config;
      created.games.push(this);
    }
  }
  return { default: { Game, AUTO: 'auto', Scale: { NONE: 'none' } } };
});
vi.mock('./OfficeScene.ts', () => ({
  OfficeScene: class {
    constructor(...args: unknown[]) {
      created.scenes.push(args);
    }
    setReducedMotion = created.setReducedMotion;
  },
}));

/** A ResizeObserver that a test fires by hand. */
class FakeObserver {
  static instances: FakeObserver[] = [];
  observed: Element[] = [];
  disconnected = false;
  constructor(readonly callback: () => void) {
    FakeObserver.instances.push(this);
  }
  observe(element: Element) {
    this.observed.push(element);
  }
  disconnect() {
    this.disconnected = true;
  }
}

const bridge = {} as OfficeBridge;
const session = {} as OfficeSession;

function mount(reduced = false) {
  vi.stubGlobal('matchMedia', vi.fn(() => ({ matches: reduced })));
  const view = render(<Office bridge={bridge} session={session} label="Oficina" />);
  const host = screen.getByLabelText('Oficina');
  Object.defineProperty(host, 'clientWidth', { value: WIDTH, configurable: true });
  Object.defineProperty(host, 'clientHeight', { value: HEIGHT, configurable: true });
  return { view, host, game: created.games.at(-1) as FakeGame, observer: FakeObserver.instances.at(-1)! };
}

beforeEach(() => {
  created.games.length = 0;
  created.scenes.length = 0;
  FakeObserver.instances.length = 0;
  vi.stubGlobal('ResizeObserver', FakeObserver);
  vi.stubGlobal('devicePixelRatio', RATIO);
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe('the office canvas', () => {
  it('tells the scene when the setting of the animations changes, until it is gone', () => {
    const { view } = mount();
    act(() => setMotionSetting('reduced'));
    expect(created.setReducedMotion).toHaveBeenLastCalledWith(true);
    view.unmount();
    created.setReducedMotion.mockClear();
    act(() => setMotionSetting('system'));
    expect(created.setReducedMotion).not.toHaveBeenCalled();
    localStorage.clear();
  });

  it('is a labelled image that fills its container and holds the game', () => {
    const { host, game, observer } = mount();
    expect(host.getAttribute('role')).toBe('img');
    expect(host.className).toContain('absolute inset-0');
    expect(game.config.parent).toBe(host);
    expect(observer.observed).toEqual([host]);
  });

  it('starts the scene with the bridge, the session and the preference for less motion', () => {
    mount(true);
    expect(created.scenes[0]).toEqual([bridge, session, true]);
    cleanup();
    mount(false);
    expect(created.scenes[1]?.[2]).toBe(false);
  });

  it('sizes the game in device pixels and scales it back with the zoom', () => {
    // The container has no size yet when the game is made, so the size is the one that the browser reports then: nothing.
    const { game } = mount();
    expect(game.config.scale).toMatchObject({ width: 0, height: 0, zoom: 1 / RATIO });
  });

  it('resizes with the container, in device pixels, once the game is running', () => {
    const { game, observer } = mount();
    observer.callback();
    expect(game.scale.setZoom).toHaveBeenCalledWith(1 / RATIO);
    expect(game.scale.resize).toHaveBeenCalledWith(WIDTH * RATIO, HEIGHT * RATIO);
  });

  it('leaves the game alone while it is not running or the container has no size', () => {
    const { game, host, observer } = mount();
    game.isBooted = false;
    observer.callback();
    expect(game.scale.resize).not.toHaveBeenCalled();
    game.isBooted = true;
    Object.defineProperty(host, 'clientWidth', { value: 0, configurable: true });
    observer.callback();
    expect(game.scale.resize).not.toHaveBeenCalled();
  });

  it('treats a display with no pixel ratio as one pixel per pixel', () => {
    vi.stubGlobal('devicePixelRatio', 0);
    const { game, observer } = mount();
    observer.callback();
    expect(game.scale.resize).toHaveBeenCalledWith(WIDTH, HEIGHT);
    expect(game.config.scale.zoom).toBe(1);
  });

  it('stops watching and destroys the game, canvas included, when it goes away', () => {
    const { view, game, observer } = mount();
    view.unmount();
    expect(observer.disconnected).toBe(true);
    expect(game.destroy).toHaveBeenCalledWith(true);
  });

  it('starts a new game when the session changes', () => {
    const { view } = mount();
    view.rerender(<Office bridge={bridge} session={{} as OfficeSession} label="Oficina" />);
    expect(created.games).toHaveLength(2);
    expect((created.games[0] as FakeGame).destroy).toHaveBeenCalledOnce();
  });
});
