import { DEFAULT_LOOK, DIRECTIONS } from '@retroquack/shared';
import type Phaser from 'phaser';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { LookTextures } from './looks.ts';
import { officeAnimations, poseOf } from './officeSheet.ts';
import { inTurn } from './paint.ts';

const painted = vi.hoisted(() => ({ calls: 0, fail: false }));
vi.mock('./paint.ts', async (original) => ({
  ...(await original<typeof import('./paint.ts')>()),
  paintOfficeCharacter: async () => {
    painted.calls += 1;
    if (painted.fail) {throw new Error('a sheet did not download');}
    return {} as HTMLCanvasElement;
  },
}));
const added = vi.hoisted(() => ({ keys: new Set<string>() }));
vi.mock('./textures.ts', () => ({
  addSheet: (_scene: unknown, key: string) => added.keys.add(key),
  shadowTexture: () => 'shadow',
}));

interface Created {
  key: string;
  frames: { frame: number }[];
  frameRate: number;
  repeat: number;
}

function scene() {
  const animations = new Map<string, Created>();
  const fake = {
    anims: { create: (animation: Created) => animations.set(animation.key, animation), remove: (key: string) => animations.delete(key) },
    textures: { exists: (key: string) => added.keys.has(key), remove: (key: string) => added.keys.delete(key) },
  };
  return { fake: fake as unknown as Phaser.Scene, animations };
}

const look = (name: string) => JSON.stringify({ ...DEFAULT_LOOK, name });
const WINGED = JSON.stringify({ ...DEFAULT_LOOK, wear: { ...DEFAULT_LOOK.wear, extra: { piece: 'bat_wings', dye: 'light' } } });

beforeEach(() => {
  painted.calls = 0;
  painted.fail = false;
  added.keys.clear();
});

describe('inTurn', () => {
  it('runs the pieces one after the other, in the order they came, whatever they wait for', async () => {
    const order: string[] = [];
    const slow = inTurn(async () => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      order.push('first');
    });
    const quick = inTurn(() => void order.push('second'));
    await Promise.all([slow, quick]);
    expect(order).toEqual(['first', 'second']);
  });

  it('lets a frame pass when the pieces of one frame used up their share, and not before', async () => {
    const frames = vi.spyOn(globalThis, 'requestAnimationFrame').mockImplementation((callback) => {
      setTimeout(() => callback(0), 0);
      return 1;
    });
    await inTurn(() => undefined);
    frames.mockClear();
    const now = vi.spyOn(performance, 'now');
    const start = performance.now() + 10_000;
    now.mockReturnValue(start);
    await inTurn(() => undefined);
    const yielded = frames.mock.calls.length;
    expect(yielded).toBe(1);
    now.mockReturnValue(start + 2);
    await inTurn(() => undefined);
    expect(frames.mock.calls).toHaveLength(yielded);
    now.mockReturnValue(start + 100);
    await inTurn(() => undefined);
    expect(frames.mock.calls).toHaveLength(yielded + 1);
    now.mockRestore();
    frames.mockRestore();
  });

  it('keeps going after a piece that failed', async () => {
    await expect(inTurn(() => Promise.reject(new Error('no')))).rejects.toThrow('no');
    await expect(inTurn(() => 7)).resolves.toBe(7);
  });
});

describe('the textures of the looks', () => {
  it('paints a look once for everybody who wears it, and removes it when the last one leaves', async () => {
    const { fake, animations } = scene();
    const looks = new LookTextures(fake);
    const [first, second] = await Promise.all([looks.acquire(look('a')), looks.acquire(look('a'))]);
    expect(second).toBe(first);
    expect(painted.calls).toBe(1);
    expect(added.keys).toEqual(new Set([first]));
    expect(animations.size).toBe(officeAnimations(false).length * DIRECTIONS.length);
    looks.release(look('a'));
    expect(added.keys.has(first)).toBe(true);
    looks.release(look('a'));
    expect(added.keys.size).toBe(0);
    expect(animations.size).toBe(0);
  });

  it.each([
    ['idle', [0, 0, 0, 1], 3, -1],
    ['walk', [1, 2, 3, 4, 5, 6, 7, 8], 11, -1],
    ['run', [0, 1, 2, 3, 4, 5, 6, 7], 24, -1],
    ['emote', [0, 1, 2, 2, 1, 2, 2, 2, 0], 5, 0],
    ['sit', [2], 1, -1],
    ['flap', [0, 0, 1, 2, 3, 3], 8, -1],
  ] as const)('plays %s through its steps, at its rate, in every direction', async (animation, steps, frameRate, repeat) => {
    const { fake, animations } = scene();
    const key = await new LookTextures(fake).acquire(WINGED);
    for (const direction of DIRECTIONS) {
      const created = animations.get(`${key}:${animation}:${direction}`);
      expect(created).toMatchObject({ frameRate, repeat });
      expect(created?.frames.map(({ frame }) => poseOf(frame))).toEqual(steps.map((step) => ({ animation, direction, step })));
    }
  });

  it('gives a flap only to a look with wings, and takes every animation away with the look', async () => {
    const { fake, animations } = scene();
    const looks = new LookTextures(fake);
    await looks.acquire(look('a'));
    expect([...animations.keys()].filter((key) => key.includes(':flap:'))).toHaveLength(0);
    await looks.acquire(WINGED);
    expect([...animations.keys()].filter((key) => key.includes(':flap:'))).toHaveLength(DIRECTIONS.length);
    looks.release(WINGED);
    looks.release(look('a'));
    expect(animations.size).toBe(0);
  });

  it('tells which looks have wings', () => {
    const looks = new LookTextures(scene().fake);
    expect(looks.winged(WINGED)).toBe(true);
    expect(looks.winged(JSON.stringify(DEFAULT_LOOK))).toBe(false);
  });

  it('gives another look another texture, and paints a look again once nobody has it', async () => {
    const { fake } = scene();
    const looks = new LookTextures(fake);
    const a = await looks.acquire(look('a'));
    const b = await looks.acquire(look('b'));
    expect(b).not.toBe(a);
    looks.release(look('a'));
    await looks.acquire(look('a'));
    expect(painted.calls).toBe(3);
  });

  it('holds nothing when a sheet did not download, so that the next try paints again', async () => {
    const { fake } = scene();
    const looks = new LookTextures(fake);
    painted.fail = true;
    await expect(looks.acquire(look('a'))).rejects.toThrow();
    painted.fail = false;
    await looks.acquire(look('a'));
    expect(painted.calls).toBe(2);
    expect(added.keys.size).toBe(1);
  });
});
