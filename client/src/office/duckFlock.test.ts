import type { OfficeRoomState } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { es } from '../ui/es.ts';
import { LEAVE_MS } from './duckRain.ts';
import { DuckFlock } from './DuckFlock.ts';
import { Shadow } from './shadows.ts';

vi.mock('./textures.ts', () => ({ createGlow: vi.fn(), shadowTexture: () => 'shadow' }));
vi.mock('phaser', () => ({ default: {} }));
const { explode } = vi.hoisted(() => ({ explode: vi.fn() }));
vi.mock('./Effects.ts', () => ({ effectsOf: () => ({ explode }) }));

/** A picture of the scene that remembers what was done to it. Every method answers it, so that calls chain. */
function picture() {
  const listeners = new Map<string, (...args: unknown[]) => void>();
  const made = {
    x: 0,
    y: 0,
    active: true,
    frame: { name: 0 },
    depth: 0,
    anims: { timeScale: 1, stop: vi.fn() },
    setTexture: vi.fn(() => made),
    setFlipX: vi.fn(() => made),
    setVisible: vi.fn(() => made),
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
    setDepth: vi.fn((depth: number) => {
      made.depth = depth;
      return made;
    }),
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
  const images: ReturnType<typeof picture>[] = [];
  const scene = {
    anims: { exists: (key: string) => animations.has(key), create: vi.fn(({ key }: { key: string }) => animations.add(key)) },
    textures: { exists: () => false },
    add: {
      image: () => {
        const made = picture();
        images.push(made);
        return made;
      },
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
    cameras: { main: { worldView: { y: 0 } } },
    time: { delayedCall: (_delay: number, run: () => void) => run() },
    tweens: { add: vi.fn() },
  };
  const spritesOf = (key: string) => sprites.filter((sprite) => sprite.key === key).map((sprite) => sprite.made);
  return { scene: scene as unknown as Phaser.Scene, create: scene.anims.create, time: scene.time, spritesOf, images, texts, bubbles };
}

const SETTLED = { falling: false, reducedMotion: false };
const FALLING = { falling: true, reducedMotion: false };
const FADING = { falling: true, reducedMotion: true };

const rainOf = (count: number, focus = false) =>
  ({
    ducks: new Map(Array.from({ length: count }, (_, index) => [`rain-${index}`, { x: 100 + index, y: 300, rain: true }])),
    goose: { present: false, x: 0, y: 0 },
    chaos: { focus },
  }) as unknown as OfficeRoomState;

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
    flock.sync(stateWith(['resident', 'duck-1']), 0, SETTLED);
    flock.sync(stateWith(['resident', 'duck-1']), 66, SETTLED);
    expect(spritesOf('duck')).toHaveLength(2);
    // The animations are made once for all the ducks: three kinds in four directions.
    expect(create).toHaveBeenCalledTimes(12);
    flock.sync(stateWith(['resident']), 132, SETTLED);
    expect(spritesOf('duck').map((sprite) => sprite.destroy.mock.calls.length)).toEqual([0, 1]);
  });

  it('pokes the duck that was clicked', () => {
    const { scene, spritesOf } = fakeScene();
    const poked = vi.fn();
    new DuckFlock(scene, poked).sync(stateWith(['resident', 'duck-1']), 0, SETTLED);
    spritesOf('duck')[1]?.fire('pointerdown');
    expect(poked).toHaveBeenCalledExactlyOnceWith('duck-1');
  });

  it('acts on the duck that the event names, and ignores one that is gone', () => {
    const { scene, texts } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident']), 0, SETTLED);
    flock.act({ id: 'duck-9', action: 'quack' });
    expect(texts).toEqual([]);
    flock.act({ id: 'resident', action: 'quack' });
    flock.act({ id: 'resident', action: 'spin' });
    expect(texts).toEqual([es.duck.quack]);
  });

  it('brings the goose in with a honk, charges while it moves and takes it away', () => {
    const { scene, spritesOf, texts } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident'], true), 1000, SETTLED);
    expect(texts).toEqual([es.goose.honk]);
    const [goose] = spritesOf('goose');
    flock.update(1000, 0.016, 0);
    expect(goose?.play).toHaveBeenLastCalledWith('goose:honk:up', true);
    const moved = stateWith(['resident'], true);
    moved.goose.y = 532;
    flock.sync(moved, 1066, SETTLED);
    flock.update(1200, 0.016, 10);
    expect(goose?.play).toHaveBeenLastCalledWith('goose:chase:up', true);
    expect(goose?.setPosition).toHaveBeenLastCalledWith(480, 522);
    flock.sync(stateWith(['resident']), 1300, SETTLED);
    expect(goose?.destroy).toHaveBeenCalledOnce();
  });

  it('takes the honk away with the goose, before its time is up', () => {
    const { scene, time, bubbles } = fakeScene();
    time.delayedCall = () => {};
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident'], true), 0, SETTLED);
    flock.sync(stateWith(['resident']), 100, SETTLED);
    expect(bubbles[0]?.destroy).toHaveBeenCalledOnce();
  });

  it('says where a duck stands only while it is there and can be poked', () => {
    const { scene } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident']), 0, SETTLED);
    expect(flock.pokeableAt('resident')).toEqual(expect.objectContaining({ x: expect.any(Number), y: expect.any(Number) }));
    flock.sync(stateWith(['resident'], false, true), 66, SETTLED);
    expect(flock.pokeableAt('resident')).toBeNull();
    flock.sync(stateWith([]), 132, SETTLED);
    expect(flock.pokeableAt('resident')).toBeNull();
  });

  it('lets clicks through the ducks while they ignore pokes, and takes them again afterwards', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident']), 0, SETTLED);
    const [duck] = spritesOf('duck');
    flock.sync(stateWith(['resident'], false, true), 66, SETTLED);
    expect(duck?.disableInteractive).toHaveBeenCalledOnce();
    flock.sync(stateWith(['resident']), 132, SETTLED);
    expect(duck?.setInteractive).toHaveBeenCalledTimes(2);
  });

  it('writes the depth of a bird and its glow only when it changes, so that a still floor is not sorted again', () => {
    const { scene, spritesOf, images } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident'], true), 0, SETTLED);
    flock.update(0, 0.016, 0);
    const glow = images.filter((image) => image.setFrame.mock.calls.length > 0);
    const sprites = [...spritesOf('duck'), ...spritesOf('goose'), ...glow];
    const writes = () => sprites.map((sprite) => sprite.setDepth.mock.calls.length);
    const first = writes();
    flock.update(16, 0.016, 0);
    expect(writes()).toEqual(first);
    expect(sprites.map((sprite) => sprite.depth)).toEqual([200, 632, 199.5]);
  });

  it('gives each bird a glow, the goose included', () => {
    const { scene } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(stateWith(['resident', 'duck-1'], true), 0, SETTLED);
    const glows: { x: number; y: number }[] = [];
    flock.addGlows(glows);
    expect(glows).toHaveLength(3);
  });

  it('drops rain ducks from over their spots, one after another, and lets clicks through them', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(rainOf(2), 0, FALLING);
    const [first, second] = spritesOf('duck');
    flock.update(0, 0.016, 0);
    expect(first?.setPosition).toHaveBeenLastCalledWith(100, 300 - 340);
    expect(second?.setAlpha).toHaveBeenLastCalledWith(0);
    flock.update(2000, 0.016, 0);
    expect(first?.setPosition).toHaveBeenLastCalledWith(100, 300);
    expect(second?.setAlpha).toHaveBeenLastCalledWith(1);
    expect(first?.disableInteractive).toHaveBeenCalledOnce();
  });

  it('fades rain ducks in where they land with reduced motion', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(rainOf(1), 0, FADING);
    flock.update(300, 0.016, 0);
    const [duck] = spritesOf('duck');
    expect(duck?.setPosition).toHaveBeenLastCalledWith(100, 300);
    expect(duck?.setAlpha).toHaveBeenLastCalledWith(0.5);
  });

  it('shows the rain ducks already on the floor to who joins late', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(rainOf(1), 0, SETTLED);
    flock.update(0, 0.016, 0);
    const [duck] = spritesOf('duck');
    expect(duck?.setPosition).toHaveBeenLastCalledWith(100, 300);
    expect(duck?.setAlpha).not.toHaveBeenCalledWith(0);
  });

  it('fades the rain ducks out when they leave, and destroys them once', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    flock.sync(rainOf(2), 0, SETTLED);
    flock.sync(rainOf(0), 100, SETTLED);
    const ducks = spritesOf('duck');
    flock.update(100 + LEAVE_MS / 2, 0.016, 0);
    expect(ducks[0]?.setAlpha).toHaveBeenLastCalledWith(0.5);
    expect(ducks[0]?.destroy).not.toHaveBeenCalled();
    flock.update(100 + LEAVE_MS, 0.016, 0);
    flock.update(100 + LEAVE_MS * 2, 0.016, 0);
    expect(ducks.map((duck) => duck.destroy.mock.calls.length)).toEqual([1, 1]);
    const glows: { x: number; y: number }[] = [];
    flock.addGlows(glows);
    expect(glows).toEqual([]);
  });
});

describe('what the birds raise', () => {
  const tick = 1 / 60;
  /** Draws the flock at each frame of a time, while the state has the duck or the goose move along the floor. */
  function run(flock: DuckFlock, from: number, ms: number, state: (time: number) => OfficeRoomState, float = 0) {
    for (let time = from; time < from + ms; time += 1000 / 60) {
      flock.sync(state(time), time, SETTLED);
      flock.update(time, tick, float);
    }
  }

  const raised = () => explode.mock.calls.map(([burst]) => burst as string);
  const duckAt = (x: number) => ({ ...stateWith([]), ducks: new Map([['resident', { x, y: 200, rain: false }]]) }) as unknown as OfficeRoomState;

  it('is dust and two feathers for a poked duck that dashes off', () => {
    explode.mockClear();
    const flock = new DuckFlock(fakeScene().scene, vi.fn());
    run(flock, 0, 300, () => duckAt(100));
    flock.act({ id: 'resident', action: 'quack' });
    run(flock, 300, 700, () => duckAt(100));
    run(flock, 1000, 800, (time) => duckAt(100 + Math.round(((time - 1000) * 170) / 1000)));
    expect(raised()).toContain('shedTwo');
    expect(raised()).toContain('scamper');
  });

  it('is heavy dust for the charging goose', () => {
    explode.mockClear();
    const flock = new DuckFlock(fakeScene().scene, vi.fn());
    run(flock, 0, 800, (time) => ({ ...stateWith([]), goose: { present: true, x: 480, y: 600 - Math.round(time / 3) } }) as unknown as OfficeRoomState);
    expect(raised()).toContain('stomp');
  });

  it('is a cloud where a rain duck comes down, once, and none for a fade', () => {
    for (const [arrivals, clouds] of [[FALLING, 1], [FADING, 0]] as const) {
      explode.mockClear();
      const flock = new DuckFlock(fakeScene().scene, vi.fn());
      flock.sync(rainOf(1), 0, arrivals);
      for (let time = 0; time < 1500; time += 1000 / 60) {flock.update(time, tick, 0);}
      expect(raised().filter((burst) => burst === 'landing')).toHaveLength(clouds);
    }
  });
});

describe('a sleeping duck', () => {
  const napping = (asleep: boolean) =>
    ({
      ducks: new Map([['resident', { x: 100, y: 200, asleep }]]),
      goose: { present: false, x: 0, y: 0 },
      chaos: { focus: false },
    }) as unknown as OfficeRoomState;

  /** A flock with its duck asleep, its sprite and its "z", which is the last picture added. */
  function asleep() {
    const made = fakeScene();
    const flock = new DuckFlock(made.scene, vi.fn());
    flock.sync(napping(false), 0, SETTLED);
    flock.sync(napping(true), 66, SETTLED);
    const [sprite] = made.spritesOf('duck');
    return { ...made, flock, sprite, z: made.images.at(-1) };
  }

  it('settles down with a "z" over it, and stops playing the walk and the idle of a duck', () => {
    const { flock, sprite, z } = asleep();
    expect(sprite?.setTexture).toHaveBeenCalledWith('duck-sleep', 0);
    sprite?.play.mockClear();
    flock.update(100, 0.016, 0);
    expect(sprite?.play).not.toHaveBeenCalled();
    expect(z?.setPosition).toHaveBeenLastCalledWith(104, 158);
  });

  it.each([[100, false], [800, true]])('faces the middle of the office from where it lies, whatever it looked at last (x %i)', (x, turned) => {
    const { scene, spritesOf } = fakeScene();
    const lying = { ...napping(true), ducks: new Map([['resident', { x, y: 200, asleep: true }]]) } as unknown as OfficeRoomState;
    new DuckFlock(scene, vi.fn()).sync(lying, 0, SETTLED);
    expect(spritesOf('duck')[0]?.setFlipX).toHaveBeenLastCalledWith(turned);
  });

  it('breathes and shows its "z" as it is told', () => {
    const { flock, sprite, z } = asleep();
    flock.doze({ breath: 1, z: 2 });
    expect(sprite?.setFrame).toHaveBeenLastCalledWith(1);
    expect(z?.setFrame).toHaveBeenLastCalledWith(2);
    flock.doze({ breath: 0, z: null });
    expect(z?.setVisible).toHaveBeenLastCalledWith(false);
  });

  it('gets up when the state says that it woke', () => {
    const { flock, sprite, z } = asleep();
    flock.sync(napping(false), 132, SETTLED);
    expect(sprite?.setTexture).toHaveBeenLastCalledWith('duck', 0);
    expect(z?.destroy).toHaveBeenCalledOnce();
  });

  it('gets up to quack, which is heard before the state arrives', () => {
    const { flock, sprite, z } = asleep();
    flock.act({ id: 'resident', action: 'quack' });
    expect(z?.destroy).toHaveBeenCalledOnce();
    expect(sprite?.play).toHaveBeenLastCalledWith('duck:quack:down');
  });
});


describe('a spin that is heard late', () => {
  it('does not get a sleeping duck back on its feet', () => {
    const { scene, spritesOf } = fakeScene();
    const flock = new DuckFlock(scene, vi.fn());
    const napping = { ...stateWith(['resident']), ducks: new Map([['resident', { x: 100, y: 200, asleep: true }]]) } as unknown as OfficeRoomState;
    flock.sync(napping, 0, SETTLED);
    spritesOf('duck')[0]?.play.mockClear();
    flock.act({ id: 'resident', action: 'spin' });
    expect(spritesOf('duck')[0]?.play).not.toHaveBeenCalled();
  });
});

describe('the shadow of a bird', () => {
  it('is lifted while the birds float, and put down when they land', () => {
    const moved = vi.spyOn(Shadow.prototype, 'moveTo');
    const { scene } = fakeScene();
    const flock = new DuckFlock(scene as unknown as Phaser.Scene, vi.fn());
    const state = { ducks: new Map([['resident', { x: 100, y: 200, rain: false }]]), goose: { present: true, x: 300, y: 300 } } as unknown as OfficeRoomState;
    flock.sync(state, 0, { falling: false, reducedMotion: false });
    const lifted = (float: number) => {
      moved.mockClear();
      flock.update(100, 0.016, float);
      return moved.mock.calls.map(([, , up]) => up);
    };
    expect([lifted(10), lifted(0)]).toEqual([[true, true], [false, false]]);
    moved.mockRestore();
  });
});
