import { DAYLIGHT, type ChaosEvent } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { beamStrength } from './clouds.ts';
import { Daylight } from './Daylight.ts';
import { lightShadows } from './shadows.ts';

vi.mock('phaser', () => ({ default: { BlendModes: { ADD: 1 }, Scenes: { Events: { POST_UPDATE: 'postupdate' } }, Renderer: { Events: { RESTORE_WEBGL: 'restorewebgl' } } } }));
vi.mock('./textures.ts', () => ({ createTexture: () => ({ context: { fillRect: vi.fn() }, refresh: vi.fn() }), daylightTexture: () => 'daylight' }));
vi.mock('./shadows.ts', () => ({ lightShadows: vi.fn() }));

/** A picture of the scene that keeps what it shows. Every method answers it, so that calls chain. */
function picture(key: string, x: number, y: number, frame: number) {
  const made = {
    key,
    x,
    y,
    alpha: 1,
    visible: true,
    frame: { name: frame },
    crop: [] as number[],
    depth: 0,
    width: 0,
    height: 0,
    displayOriginX: 0,
    displayOriginY: 0,
    texture: { key },
    setOrigin: () => made,
    setBlendMode: () => made,
    setDepth: (depth: number) => {
      made.depth = depth;
      return made;
    },
    setFrame: vi.fn((next: number) => {
      made.frame.name = next;
      return made;
    }),
    setVisible: vi.fn((visible: boolean) => {
      made.visible = visible;
      return made;
    }),
    setAlpha: vi.fn((alpha: number) => {
      made.alpha = alpha;
      return made;
    }),
    setX: vi.fn((next: number) => {
      made.x = next;
      return made;
    }),
    setCrop: (...crop: number[]) => {
      made.crop = crop;
      return made;
    },
  };
  return made;
}

/** A picture to draw into that records what was stamped and cut out of it. */
function canvas(x: number, y: number) {
  const made = Object.assign(picture('lights', x, y, 0), {
    stamps: [] as number[],
    cut: [] as unknown[][],
    renders: 0,
    clear: () => made,
    stamp: (_key: string, frame: number) => {
      made.stamps.push(frame);
      return made;
    },
    erase: (entries: unknown[], dx: number, dy: number) => {
      made.cut.push([[...entries], dx, dy]);
      return made;
    },
    render: () => {
      made.renders += 1;
      return made;
    },
  });
  return made;
}

function fakeScene() {
  const images: ReturnType<typeof picture>[] = [];
  const canvases: ReturnType<typeof canvas>[] = [];
  const emitters: ReturnType<typeof picture>[] = [];
  const list: object[] = [];
  const listeners = new Map<string, (this: unknown) => void>();
  let context: unknown;
  let restore = () => {};
  const scene = {
    add: {
      image: (x: number, y: number, key: string, frame = 0) => {
        const made = picture(key, x, y, frame);
        images.push(made);
        return made;
      },
      renderTexture: (x: number, y: number) => {
        const made = canvas(x, y);
        canvases.push(made);
        return made;
      },
      particles: (x: number) => {
        const made = picture('dust', x, 0, 0);
        emitters.push(made);
        return made;
      },
    },
    children: { list },
    events: {
      on: (event: string, listener: (this: unknown) => void, self: unknown) => {
        listeners.set(event, listener);
        context = self;
      },
    },
    renderer: {
      on: (_event: string, listener: () => void) => {
        const before = restore;
        restore = () => {
          before();
          listener();
        };
      },
    },
  };
  const daylight = new Daylight(scene as unknown as Phaser.Scene, false);
  const of = (key: string) => images.filter((image) => image.key === key);
  const layers = of('window-layers');
  /** The sky of each window, which is the first of its two pictures of the layers. */
  const skies = [layers[0], layers[2]];
  const beams = of('daylight');
  const clouds = of('clouds');
  const frameEnds = () => listeners.get('postupdate')?.call(context);
  return { daylight, list, canvases, emitters, skies, beams, clouds, frameEnds, restore: () => restore() };
}

/** Somebody or something that stands at a place, 20 by 40, anchored at its bottom middle. */
function standing(x: number, y: number) {
  const made = picture('person', x, y, 3);
  Object.assign(made, { width: 20, height: 40, displayOriginX: 10, displayOriginY: 40, depth: y });
  return made;
}

const shownBy = (scene: ReturnType<typeof fakeScene>) => ({
  skies: scene.skies.map((sky) => sky?.frame.name),
  clouds: scene.clouds.some((cloud) => cloud.visible),
  beams: scene.beams.map((beam) => beam.visible),
  dust: scene.emitters.map((emitter) => emitter.visible),
  lights: scene.canvases.map((lights) => lights.visible),
});

const DAY = { skies: [1, 1], clouds: true, beams: [true, true], dust: [true, true], lights: [false, false] };
const EVENTS: [ChaosEvent, object, boolean][] = [
  ['blackout', { skies: [2, 3], clouds: false, beams: [false, false], dust: [false, false], lights: [true, true] }, false],
  ['disco', { ...DAY, beams: [false, false], dust: [false, false] }, false],
  ['lowGravity', DAY, true],
  ['duckRain', DAY, true],
];

describe('the windows and the beams', () => {
  it('have one beam under each window', () => {
    const { beams } = fakeScene();
    expect(beams.map((beam) => beam.x)).toEqual(DAYLIGHT);
  });

  it.each(EVENTS)('are as %s leaves them, and as before once it ends', (event, during, sunny) => {
    const scene = fakeScene();
    scene.daylight.tick(0, false);
    scene.daylight.during(event);
    const then = shownBy(scene);
    scene.daylight.during(null);
    expect(then).toEqual(during);
    expect(shownBy(scene)).toEqual(DAY);
    if (!sunny) {expect(vi.mocked(lightShadows).mock.calls.slice(-2).map(([, daylit]) => daylit)).toEqual([false, true]);}
  });

  it('change only when the event changes, however many frames ask', () => {
    const scene = fakeScene();
    for (let frame = 0; frame < 3; frame += 1) {scene.daylight.during('blackout');}
    expect(scene.skies[0]?.setFrame).toHaveBeenCalledOnce();
  });

  it('keep the night through a change of the setting of the animations and a tick of the clock', () => {
    const scene = fakeScene();
    scene.daylight.during('blackout');
    scene.daylight.tick(60_000, false);
    scene.daylight.tick(60_000, true);
    expect(shownBy(scene).clouds).toBe(false);
    expect(shownBy(scene).dust).toEqual([false, false]);
  });

  it('dim each beam as its own cloud passes, and write it only when the strength changes', () => {
    const { daylight, beams } = fakeScene();
    for (const time of [0, 100, 200]) {daylight.tick(time, false);}
    expect(beams.map((beam) => beam.alpha)).toEqual([beamStrength(0, 0, false), beamStrength(1, 0, false)]);
    expect(beams.every((beam) => beam.setAlpha.mock.calls.length <= 1)).toBe(true);
  });

  it('draw a cloud only over the glass', () => {
    const { daylight, clouds } = fakeScene();
    for (let time = 0; time < 60_000; time += 400) {
      daylight.tick(time, false);
      const [first] = clouds;
      if (!first?.visible) {continue;}
      const [from = 0, , width = 0] = first.crop;
      // The left window starts at 82, and its glass runs from 5 to 91 of it.
      expect(first.x + from).toBeGreaterThanOrEqual(82 + 5);
      expect(first.x + from + width).toBeLessThanOrEqual(82 + 91);
    }
  });

  it('rest with reduced motion, without dust, and go on again without it', () => {
    const scene = fakeScene();
    scene.daylight.tick(0, false);
    scene.daylight.tick(90_000, true);
    expect(scene.clouds.map((cloud) => cloud.x)).toEqual([94, 140, 120, 764, 810, 790]);
    expect(scene.beams.map((beam) => beam.alpha)).toEqual([1, 1]);
    expect(shownBy(scene).dust).toEqual([false, false]);
    scene.daylight.tick(90_000, false);
    expect(shownBy(scene).dust).toEqual([true, true]);
  });
});

describe('the lights of the windows over the dark', () => {
  it('are not drawn by day', () => {
    const { frameEnds, canvases } = fakeScene();
    frameEnds();
    expect(canvases.map((lights) => lights.renders)).toEqual([0, 0]);
  });

  it('are those of each window, with a hole for what stands in front, a name included', () => {
    const { daylight, frameEnds, canvases, list } = fakeScene();
    const person = standing(130, 100);
    list.push(person);
    daylight.during('blackout');
    frameEnds();
    expect(canvases.map((lights) => lights.stamps)).toEqual([[4], [5]]);
    expect(canvases[0]?.cut).toEqual([[[person], -82, -14]]);
    expect(canvases[1]?.cut).toEqual([]);
  });

  it.each([
    ['what is on the floor or the wall', { depth: 0.5 }],
    ['what lies over the dark', { depth: 965 }],
    ['what is hidden', { visible: false }],
    ['what is wholly transparent', { alpha: 0 }],
    ['what stands below the window', { y: 300 }],
    ['what stands beside the window', { x: 400 }],
  ])('take no hole from %s', (_what, change) => {
    const { daylight, frameEnds, canvases, list } = fakeScene();
    list.push(Object.assign(standing(130, 100), change));
    daylight.during('blackout');
    frameEnds();
    expect(canvases[0]?.cut).toEqual([]);
  });

  it('are not drawn again for a move within a pixel or a small step of a pulse', () => {
    const { daylight, frameEnds, canvases, list } = fakeScene();
    const glow = standing(130, 100);
    list.push(glow);
    daylight.during('blackout');
    frameEnds();
    Object.assign(glow, { x: 130.3, alpha: 0.95 });
    frameEnds();
    glow.alpha = 0.5;
    frameEnds();
    expect(canvases[0]?.renders).toBe(2);
  });

  it.each([['width', 30], ['height', 50]])('are drawn again when something in front changes its %s in place, as a name does', (side, size) => {
    const { daylight, frameEnds, canvases, list } = fakeScene();
    const name = standing(130, 100);
    list.push(name);
    daylight.during('blackout');
    frameEnds();
    Object.assign(name, { [side]: size });
    frameEnds();
    expect(canvases[0]?.renders).toBe(2);
  });

  it('are drawn again only when something in front moves, or after a lost context', () => {
    const { daylight, frameEnds, canvases, list, restore } = fakeScene();
    const person = standing(130, 100);
    list.push(person);
    daylight.during('blackout');
    frameEnds();
    frameEnds();
    person.x += 1;
    frameEnds();
    restore();
    frameEnds();
    expect(canvases[0]?.renders).toBe(3);
  });
});
