import { TILE } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { officeFrameIndex } from './paint.ts';
import { EventShow, type ShowFrame, type LampWearer } from './EventShow.ts';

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
  const textures = new Map<string, ReturnType<typeof texture>>();
  const floors = { tiles: fake(), still: fake() };
  function texture(key: string, width: number, height: number) {
    const context = { clearRect: vi.fn(), fillRect: vi.fn(), drawImage: vi.fn(), putImageData: vi.fn(), createImageData: (w: number, h: number) => ({ data: new Uint8ClampedArray(w * h * 4) }), fillStyle: '', globalAlpha: 1, globalCompositeOperation: '' };
    return { key, width, height, context, canvas: {}, refresh: vi.fn() };
  }
  const scene = {
    add: {
      tileSprite: () => floors.tiles,
      rectangle: () => floors.still,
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
      createCanvas: (key: string, width: number, height: number) => {
        const made = texture(key, width, height);
        textures.set(key, made);
        return made;
      },
    },
  };
  const show = new EventShow(scene as unknown as Phaser.Scene);
  const imagesOf = (key: string) => images.filter((made) => made.key === key).map((made) => made.image);
  const visible = (key: string) => imagesOf(key)[0]?.setVisible.mock.lastCall?.[0] as boolean;
  const [rays] = drawings as [Fake];
  return { show, floors, rays, textures, imagesOf, visible };
}

const ANA: LampWearer = { x: 100, y: 200, frame: officeFrameIndex('idle', 'right', 0), depth: 200, alpha: 1, dressed: true };
const frame = (change: Partial<ShowFrame>): ShowFrame => ({ view: null, beacon: null, reducedMotion: false, wearers: [ANA], glows: [{ x: 300, y: 300 }], top: { x: 480, y: 0 }, ...change });
const disco = (elapsedMs: number) => ({ event: 'disco' as const, elapsedMs });
const blackout = (elapsedMs: number) => ({ event: 'blackout' as const, elapsedMs });

describe('the show of an event', () => {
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

  it('makes each picture of light once, before any blackout', () => {
    const { textures } = fakeScene();
    for (const key of ['beam-up', 'beam-down', 'beam-left', 'beam-right', 'duck-light']) {
      expect(textures.get(key)?.context.putImageData).toHaveBeenCalledOnce();
    }
  });

  it('darkens the office around the beams, and draws again only when something moves or turns', () => {
    const { show, textures, imagesOf, visible } = fakeScene();
    const dark = textures.get('darkness')!;
    show.draw(frame({ view: blackout(0), reducedMotion: true }));
    show.draw(frame({ view: blackout(500), reducedMotion: true }));
    expect(dark.refresh).toHaveBeenCalledOnce();
    // The beam and the glow of the duck, each to take the dark away and then to tint.
    expect(dark.context.drawImage).toHaveBeenCalledTimes(4);
    expect(visible('darkness')).toBe(true);
    expect(imagesOf('helmet-down')).toHaveLength(1);
    show.draw(frame({ view: blackout(600), reducedMotion: true, wearers: [{ ...ANA, frame: officeFrameIndex('idle', 'up', 0) }] }));
    expect(dark.refresh).toHaveBeenCalledTimes(2);
    show.draw(frame({}));
    expect(visible('darkness')).toBe(false);
    expect(imagesOf('helmet-down')[0]?.setVisible).toHaveBeenLastCalledWith(false);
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
    const scene = { add: { graphics: fake, image: fake, tileSprite: fake, rectangle: fake }, textures: { createCanvas } };
    expect(() => new EventShow(scene as unknown as Phaser.Scene)).toThrow('darkness');
  });
});
