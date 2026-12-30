import { DIRECTIONS } from '@retroquack/shared';
import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { Darkness, type LampCarrier } from './Darkness.ts';
import { lampAt } from './headlamp.ts';
import { officeFrameIndex } from './officeSheet.ts';

vi.mock('phaser', () => ({ default: { BlendModes: { NORMAL: 0, ERASE: 17 }, Renderer: { Events: { RESTORE_WEBGL: 'restorewebgl' } } } }));

const NORMAL = 0;
const ERASE = 17;

interface Brush {
  originX: number;
  originY: number;
  scale: number;
  alpha: number;
  blendMode: number;
}

/** A picture to draw into that records, in order, what was queued and drawn. */
function fakePicture() {
  const commands: unknown[][] = [];
  const picture = {
    visible: true,
    setOrigin: vi.fn(() => picture),
    setScale: vi.fn(() => picture),
    setDepth: vi.fn(() => picture),
    setVisible: vi.fn((visible: boolean) => {
      picture.visible = visible;
      return picture;
    }),
    clear: () => {
      commands.push(['clear']);
      return picture;
    },
    fill: (colour: number, alpha: number) => {
      commands.push(['fill', colour, alpha]);
      return picture;
    },
    // The brush is copied, as Phaser reads it when the stamp is queued.
    stamp: (key: string, _frame: undefined, x: number, y: number, brush: Brush) => {
      commands.push(['stamp', key, x, y, { ...brush }]);
      return picture;
    },
    render: () => {
      commands.push(['render']);
      return picture;
    },
  };
  return { picture, commands };
}

function fakeScene() {
  const { picture, commands } = fakePicture();
  const lights: { key: string; width: number; height: number; refresh: ReturnType<typeof vi.fn> }[] = [];
  const restored: (() => void)[] = [];
  const renderTexture = vi.fn<(x: number, y: number, width: number, height: number) => unknown>(() => picture);
  const scene = {
    add: { renderTexture },
    textures: {
      createCanvas: (key: string, width: number, height: number) => {
        const made = { key, width, height, refresh: vi.fn() };
        lights.push(made);
        return { ...made, context: { putImageData: vi.fn(), createImageData: () => ({ data: new Uint8ClampedArray(width * height * 4) }) } };
      },
    },
    renderer: { on: (event: string, listener: () => void) => event === 'restorewebgl' && restored.push(listener) },
  };
  const darkness = new Darkness(scene as unknown as Phaser.Scene);
  const renders = () => commands.filter(([name]) => name === 'render').length;
  const stamps = () => commands.filter(([name]) => name === 'stamp').map(([, key, x, y, brush]) => ({ key, x, y, ...(brush as Brush) }));
  const restore = () => {
    for (const listener of restored) {listener();}
  };
  return { darkness, picture, commands, lights, renderTexture, renders, stamps, restore };
}

const ANA: LampCarrier = { x: 100, y: 200, frame: officeFrameIndex('idle', 'right', 0) };
const DUCK = { x: 300, y: 300 };

describe('the dark of a blackout', () => {
  it('covers the office at half its size, hidden at first', () => {
    const { picture, renderTexture, renders } = fakeScene();
    expect(renderTexture).toHaveBeenCalledWith(0, 0, 480, 320);
    expect(picture.setOrigin).toHaveBeenCalledWith(0);
    expect(picture.setScale).toHaveBeenCalledWith(2);
    expect(picture.setDepth).toHaveBeenCalledWith(960);
    expect(picture.visible).toBe(false);
    expect(renders()).toBe(0);
  });

  it('uploads each picture of light once, before any blackout', () => {
    const { lights } = fakeScene();
    expect(lights.map(({ key }) => key)).toEqual([...DIRECTIONS.map((direction) => `beam-${direction}`), 'duck-light']);
    expect(lights.map(({ width, height }) => [width, height])).toEqual([[140, 140], [140, 140], [140, 140], [140, 140], [24, 24]]);
    for (const { refresh } of lights) {
      expect(refresh).toHaveBeenCalledOnce();
    }
  });

  it('fills the dark, takes it away under every light, then tints them all', () => {
    const { darkness, picture, commands, stamps } = fakeScene();
    darkness.show([ANA], [DUCK], 1);
    expect(commands.map(([name]) => name)).toEqual(['clear', 'fill', 'stamp', 'stamp', 'stamp', 'stamp', 'render']);
    expect(commands[1]).toEqual(['fill', 0x0c0812, 0.93]);
    // The lamp of somebody who faces right is at 112, 160: half of that, less half of the beam.
    const beam = { key: 'beam-right', x: -14, y: 10, originX: 0, originY: 0, scale: 1 };
    const glow = { key: 'duck-light', x: 138, y: 138, originX: 0, originY: 0, scale: 1 };
    expect(stamps()).toEqual([
      { ...beam, alpha: 1, blendMode: ERASE },
      { ...glow, alpha: 1, blendMode: ERASE },
      { ...beam, alpha: 0.14, blendMode: NORMAL },
      { ...glow, alpha: 0.14, blendMode: NORMAL },
    ]);
    expect(picture.visible).toBe(true);
  });

  it('stretches each light around its place when it flickers', () => {
    const { darkness, stamps } = fakeScene();
    darkness.show([ANA], [], 1.03);
    expect(stamps()[0]).toMatchObject({ x: -16, y: 8, scale: 144 / 140 });
  });

  it.each([
    ['moves along', [{ ...ANA, x: 102 }], [DUCK], 1],
    ['moves down', [{ ...ANA, y: 202 }], [DUCK], 1],
    ['turns', [{ ...ANA, frame: officeFrameIndex('idle', 'up', 0) }], [DUCK], 1],
    ['flickers', [ANA], [DUCK], 0.97],
    ['comes', [ANA, { ...ANA, x: 400 }], [DUCK], 1],
    ['goes', [ANA], [], 1],
    ['goes with all the others', [], [], 1],
  ])('draws again when a light %s, and only then', (_change, lamps, glows, flicker) => {
    const { darkness, renders } = fakeScene();
    darkness.show([ANA], [DUCK], 1);
    darkness.show([{ ...ANA }], [{ ...DUCK }], 1);
    expect(renders()).toBe(1);
    darkness.show(lamps, glows, flicker);
    darkness.show(lamps, glows, flicker);
    expect(renders()).toBe(2);
  });

  it('draws the dark of an office with no light in it', () => {
    const { darkness, commands } = fakeScene();
    darkness.show([], [], 1);
    expect(commands.map(([name]) => name)).toEqual(['clear', 'fill', 'render']);
  });

  it('draws again when a lamp turns and its light stays centred on the same place', () => {
    const { darkness, renders, stamps } = fakeScene();
    const frame = officeFrameIndex('idle', 'left', 0);
    const [before, after] = [lampAt(ANA, ANA.frame), lampAt(ANA, frame)];
    darkness.show([ANA], [], 1);
    darkness.show([{ x: ANA.x + before.x - after.x, y: ANA.y + before.y - after.y, frame }], [], 1);
    expect(renders()).toBe(2);
    expect(stamps().at(-1)?.key).toBe('beam-left');
  });

  it('keeps what is drawn while hidden', () => {
    const { darkness, picture, renders } = fakeScene();
    darkness.show([ANA], [], 1);
    darkness.hide();
    expect(picture.visible).toBe(false);
    darkness.show([ANA], [], 1);
    expect(picture.visible).toBe(true);
    expect(renders()).toBe(1);
  });

  it('draws again after the graphics card loses what it held', () => {
    const { darkness, renders, restore } = fakeScene();
    darkness.show([ANA], [], 1);
    restore();
    darkness.show([ANA], [], 1);
    darkness.show([ANA], [], 1);
    expect(renders()).toBe(2);
  });
});
