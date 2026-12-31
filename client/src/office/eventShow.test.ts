import { TILE } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { officeFrameIndex } from './officeSheet.ts';
import { EventShow, type ShowFrame, type LampWearer } from './EventShow.ts';

vi.mock('phaser', () => ({ default: { BlendModes: { NORMAL: 0, ERASE: 17 }, Renderer: { Events: { RESTORE_WEBGL: 'restorewebgl' } } } }));

const METHODS = ['setOrigin', 'setDepth', 'setVisible', 'setScale', 'setTexture', 'setPosition', 'setAlpha', 'setScrollFactor', 'clear', 'fillStyle', 'fillRect', 'fillCircle', 'fillTriangle'] as const;
type Fake = Record<(typeof METHODS)[number], ReturnType<typeof vi.fn>> & { tilePositionX: number; depth: number };

/** A picture or a drawing of the scene. Every method answers it, so that calls chain. */
function fake(): Fake {
  const object = { tilePositionX: 0, depth: 0 } as Fake;
  for (const name of METHODS) {object[name] = vi.fn(() => object);}
  object.setDepth.mockImplementation((depth: number) => {
    object.depth = depth;
    return object;
  });
  return object;
}

/** The parts of a scene that the show draws with. */
function fakeScene() {
  const drawings: Fake[] = [];
  const images: { key: string; image: Fake }[] = [];
  const dark = { setOrigin: vi.fn(), setScale: vi.fn(), setDepth: vi.fn(), setVisible: vi.fn(), clear: vi.fn(), fill: vi.fn(), stamp: vi.fn(), render: vi.fn() };
  for (const method of Object.values(dark)) {method.mockReturnValue(dark);}
  const floors = { tiles: fake(), still: fake() };
  const scene = {
    add: {
      tileSprite: () => floors.tiles,
      rectangle: () => floors.still,
      renderTexture: () => dark,
      graphics: () => {
        const drawing = fake();
        drawings.push(drawing);
        return drawing;
      },
      image: (_x: number, _y: number, key: string) => {
        const image = fake();
        images.push({ key, image });
        return image;
      },
    },
    textures: {
      createCanvas: (_key: string, width: number, height: number) => ({
        context: { fillRect: vi.fn(), putImageData: vi.fn(), createImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }) },
        refresh: vi.fn(),
      }),
    },
    renderer: { on: vi.fn() },
  };
  const daylight = { during: vi.fn() };
  const show = new EventShow(scene as unknown as Phaser.Scene, daylight);
  const imagesOf = (key: string) => images.filter((made) => made.key === key).map((made) => made.image);
  const visible = (key: string) => imagesOf(key)[0]?.setVisible.mock.lastCall?.[0] as boolean;
  const [rays] = drawings as [Fake];
  return { show, daylight, floors, rays, dark, imagesOf, visible };
}

const ANA: LampWearer = { x: 100, y: 200, frame: officeFrameIndex('idle', 'right', 0), depth: 200, alpha: 1, dressed: true };
const frame = (change: Partial<ShowFrame>): ShowFrame => ({ view: null, beacon: null, reducedMotion: false, wearers: [ANA], glows: [{ x: 300, y: 300 }], top: { x: 480, y: 0 }, ...change });
const disco = (elapsedMs: number) => ({ event: 'disco' as const, elapsedMs });
const blackout = (elapsedMs: number) => ({ event: 'blackout' as const, elapsedMs });

describe('the show of an event', () => {
  it('tells the daylight which event runs, and that none does once it ends, also while the beacon still announces', () => {
    const { show, daylight } = fakeScene();
    for (const change of [{ beacon: 100 }, { view: blackout(0) }, {}, { view: disco(0) }, {}]) {show.draw(frame(change));}
    expect(daylight.during.mock.calls.map(([event]) => event)).toEqual([null, 'blackout', null, 'disco', null]);
  });

  it('lights the tiles of a disco, moves them on with each change of colour, and hides them at the end', () => {
    const { show, floors, visible } = fakeScene();
    show.draw(frame({ view: disco(0) }));
    expect(floors.tiles.setVisible).toHaveBeenLastCalledWith(true);
    expect(floors.tiles.tilePositionX).toBe(0);
    expect(visible('mirror-ball-1')).toBe(true);
    show.draw(frame({ view: disco(500) }));
    expect(floors.tiles.tilePositionX).toBe(TILE);
    show.draw(frame({}));
    expect(floors.tiles.setVisible).toHaveBeenLastCalledWith(false);
    expect(visible('mirror-ball-1')).toBe(false);
  });

  it('hangs the mirror ball from the top of the screen, over the dark, wherever the camera looks', () => {
    const { show, imagesOf } = fakeScene();
    show.draw(frame({ view: disco(0) }));
    const ball = imagesOf('mirror-ball-1')[0];
    expect(ball?.setScrollFactor).toHaveBeenCalledWith(0);
    expect(ball?.setDepth).toHaveBeenCalledWith(965);
    expect(ball?.setPosition).toHaveBeenLastCalledWith(480, 0);
    show.draw(frame({ view: disco(100), top: { x: 600, y: 150 } }));
    expect(ball?.setPosition).toHaveBeenLastCalledWith(600, 150);
  });

  it('tints the floor as a whole, without tiles, with reduced motion', () => {
    const { show, floors } = fakeScene();
    show.draw(frame({ view: disco(5000), reducedMotion: true }));
    expect(floors.still.setVisible).toHaveBeenLastCalledWith(true);
    expect(floors.tiles.setVisible).not.toHaveBeenCalledWith(true);
    show.draw(frame({}));
    expect(floors.still.setVisible).toHaveBeenLastCalledWith(false);
  });

  it('darkens the office around the beams and the ducks only in a blackout', () => {
    const { show, dark, imagesOf } = fakeScene();
    show.draw(frame({ view: disco(0) }));
    expect(dark.render).not.toHaveBeenCalled();
    show.draw(frame({ view: blackout(0) }));
    expect(dark.stamp.mock.calls.map(([key]) => key)).toEqual(['beam-right', 'duck-light', 'beam-right', 'duck-light']);
    expect(dark.setVisible).toHaveBeenLastCalledWith(true);
    expect(imagesOf('helmet-down')).toHaveLength(1);
    show.draw(frame({}));
    expect(dark.setVisible).toHaveBeenLastCalledWith(false);
    expect(imagesOf('helmet-down')[0]?.setVisible).toHaveBeenLastCalledWith(false);
  });

  it('flickers the beams, and holds them still with reduced motion', () => {
    const drawings = (reducedMotion: boolean) => {
      const { show, dark } = fakeScene();
      for (const elapsedMs of [0, 170, 500]) {show.draw(frame({ view: blackout(elapsedMs), reducedMotion }));}
      return dark.render.mock.calls.length;
    };
    expect(drawings(false)).toBe(3);
    expect(drawings(true)).toBe(1);
  });

  it('puts a helmet over the head of each wearer only in a blackout, turned as they face', () => {
    const { show, imagesOf } = fakeScene();
    show.draw(frame({ view: disco(0) }));
    expect(imagesOf('helmet-down')).toHaveLength(0);
    show.draw(frame({ view: blackout(0) }));
    const helmet = imagesOf('helmet-down')[0];
    expect(helmet?.setTexture).toHaveBeenLastCalledWith('helmet-right');
    expect(helmet?.setDepth).toHaveBeenLastCalledWith(200.5);
    expect(helmet?.setVisible).toHaveBeenLastCalledWith(true);
    show.draw(frame({ view: blackout(0), wearers: [{ ...ANA, dressed: false }] }));
    expect(helmet?.setVisible).toHaveBeenLastCalledWith(false);
  });

  it('writes the depth of a helmet only when its wearer moves up or down, so that the dark does not sort the office on every frame', () => {
    const { show, imagesOf } = fakeScene();
    show.draw(frame({ view: blackout(0) }));
    const helmet = imagesOf('helmet-down')[0];
    show.draw(frame({ view: blackout(16), wearers: [{ ...ANA, x: 140 }] }));
    expect(helmet?.setDepth).toHaveBeenCalledOnce();
    show.draw(frame({ view: blackout(32), wearers: [{ ...ANA, depth: 210 }] }));
    expect(helmet?.setDepth).toHaveBeenCalledTimes(2);
    expect(helmet?.setDepth).toHaveBeenLastCalledWith(210.5);
  });

  it('lowers the beacon with two sweeping beams', () => {
    const { show, rays, visible } = fakeScene();
    show.draw(frame({ beacon: 1000 }));
    expect(visible('beacon-1')).toBe(true);
    expect(rays.fillTriangle).toHaveBeenCalledTimes(4);
    show.draw(frame({}));
    expect(visible('beacon-1')).toBe(false);
  });

  it('keeps the beacon down with only a still glow with reduced motion', () => {
    const { show, rays, imagesOf } = fakeScene();
    show.draw(frame({ beacon: 0, reducedMotion: true }));
    expect(rays.fillTriangle).not.toHaveBeenCalled();
    expect(rays.fillCircle).toHaveBeenCalled();
    expect(imagesOf('beacon-1')[0]?.setPosition).toHaveBeenLastCalledWith(480, 40);
  });

  it('fails loudly when its textures exist already', () => {
    // Only the pattern of the disco floor, which is made first, gets a texture.
    const createCanvas = (key: string) => (key === 'disco-floor' ? { context: { fillRect: vi.fn() }, refresh: vi.fn() } : null);
    const scene = { add: { graphics: fake, image: fake, tileSprite: fake, rectangle: fake, renderTexture: fake }, textures: { createCanvas } };
    expect(() => new EventShow(scene as unknown as Phaser.Scene, { during: vi.fn() })).toThrow('beam-up');
  });
});
