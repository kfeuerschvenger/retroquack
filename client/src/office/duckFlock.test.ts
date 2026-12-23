import type { OfficeRoomState } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { es } from '../ui/es.ts';
import { DuckFlock } from './DuckFlock.ts';

vi.mock('./textures.ts', () => ({ createGlow: vi.fn(), shadowTexture: () => 'shadow' }));

/** A picture of the scene that remembers what was done to it. Every method answers it, so that calls chain. */
function picture() {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const made = {
    x: 0,
    y: 0,
    active: true,
    frame: { name: 0 },
    anims: { timeScale: 1 },
    on: vi.fn((event: string, listener: (...args: unknown[]) => void) => {
      listeners.set(event, listener);
      return made;
    }),
    fire: (event: string) => listeners.get(event)?.(null, 0, 0, { stopPropagation: vi.fn() }),
    setPosition: vi.fn((x: number, y: number) => {
      made.x = x;
      made.y = y;
      return made;
    }),
    setOrigin: vi.fn(() => made),
    setDepth: vi.fn(() => made),
    setAlpha: vi.fn(() => made),
    setFrame: vi.fn(() => made),
    setInteractive: vi.fn(() => made),
    disableInteractive: vi.fn(() => made),
    play: vi.fn(() => made),
    destroy: vi.fn(),
  };
  return made;
}

function fakeScene() {
  const sprites: { key: string; made: ReturnType<typeof picture> }[] = [];
  const texts: string[] = [];
  const bubbles: ReturnType<typeof picture>[] = [];
  const animations = new Set<string>();
  const scene = {
    anims: { exists: (key: string) => animations.has(key), create: vi.fn(({ key }: { key: string }) => animations.add(key)) },
    textures: { exists: () => false },
    add: {
      image: () => picture(),
      sprite: (x: number, y: number, key: string) => {
        const made = picture();
        made.setPosition(x, y);
        sprites.push({ key, made });
        return made;
      },
      text: (_x: number, _y: number, text: string) => {
        texts.push(text);
        const made = picture();
        bubbles.push(made);
        return made;
      },
    },
    time: { delayedCall: (_delay: number, run: () => void) => run() },
    tweens: { add: vi.fn() },
  };
  const spritesOf = (key: string) => sprites.filter((sprite) => sprite.key === key).map((sprite) => sprite.made);
  return { scene: scene as unknown as Phaser.Scene, create: scene.anims.create, time: scene.time, spritesOf, texts, bubbles };
}

const stateWith = (ids: string[], goose = false, focus = false) =>
  ({
    ducks: new Map(ids.map((id, index) => [id, { x: 100 + index * 10, y: 200 }])),
    goose: { present: goose, x: 480, y: 632 },
    chaos: { focus },
  }) as unknown as OfficeRoomState;

describe('the flock', () => {
  it('draws one sprite for each duck, and takes away the ones that left', () => {
    const { scene, spritesOf, create } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident', 'duck-1']), 0);
    flock.sync(stateWith(['resident', 'duck-1']), 66);
    expect(spritesOf('duck')).toHaveLength(2);
    // The animations are made once for all the ducks: three kinds in four directions.
    expect(create).toHaveBeenCalledTimes(12);
    flock.sync(stateWith(['resident']), 132);
    expect(spritesOf('duck').map((sprite) => sprite.destroy.mock.calls.length)).toEqual([0, 1]);
  });

  it('pokes the duck that was clicked', () => {
    const { scene, spritesOf } = fakeScene();
    const poked = vi.fn();
    new DuckFlock(scene, poked).sync(stateWith(['resident', 'duck-1']), 0);
    spritesOf('duck')[1]?.fire('pointerdown');
    expect(poked).toHaveBeenCalledExactlyOnceWith('duck-1');
  });

  it('acts on the duck that the event names, and ignores one that is gone', () => {
    const { scene, texts } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident']), 0);
    flock.act({ id: 'duck-9', action: 'quack' });
    expect(texts).toEqual([]);
    flock.act({ id: 'resident', action: 'quack' });
    flock.act({ id: 'resident', action: 'spin' });
    expect(texts).toEqual([es.duck.quack]);
  });

  it('brings the goose in with a honk, charges while it moves and takes it away', () => {
    const { scene, spritesOf, texts } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident'], true), 1000);
    expect(texts).toEqual([es.goose.honk]);
    const [goose] = spritesOf('goose');
    flock.update(1000, 0.016, 0);
    expect(goose?.play).toHaveBeenLastCalledWith('goose:honk:up', true);
    const moved = stateWith(['resident'], true);
    moved.goose.y = 532;
    flock.sync(moved, 1066);
    flock.update(1200, 0.016, 10);
    expect(goose?.play).toHaveBeenLastCalledWith('goose:chase:up', true);
    expect(goose?.setPosition).toHaveBeenLastCalledWith(480, 522);
    flock.sync(stateWith(['resident']), 1300);
    expect(goose?.destroy).toHaveBeenCalledOnce();
  });

  it('takes the honk away with the goose, before its time is up', () => {
    const { scene, time, bubbles } = fakeScene();
    time.delayedCall = () => {};
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident'], true), 0);
    flock.sync(stateWith(['resident']), 100);
    expect(bubbles[0]?.destroy).toHaveBeenCalledOnce();
  });

  it('lets clicks through the ducks while they ignore pokes, and takes them again afterwards', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident']), 0);
    const [duck] = spritesOf('duck');
    flock.sync(stateWith(['resident'], false, true), 66);
    expect(duck?.disableInteractive).toHaveBeenCalledOnce();
    flock.sync(stateWith(['resident']), 132);
    expect(duck?.setInteractive).toHaveBeenCalledTimes(2);
  });

  it('gives each bird a glow, the goose included', () => {
    const { scene } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident', 'duck-1'], true), 0);
    const glows: { x: number; y: number }[] = [];
    flock.addGlows(glows);
    expect(glows).toHaveLength(3);
  });
});
