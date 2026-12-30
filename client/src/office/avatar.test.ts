import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar.ts';
import { officeFrameIndex } from './officeSheet.ts';

vi.mock('phaser', () => ({ default: { Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } } } }));
vi.mock('./looks.ts', () => ({ looksOf: () => ({ acquire: async () => 'look', release: () => {} }) }));
vi.mock('./textures.ts', () => ({ shadowTexture: () => 'shadow' }));
const { explode } = vi.hoisted(() => ({ explode: vi.fn() }));
vi.mock('./Effects.ts', () => ({ effectsOf: () => ({ explode }) }));

/** A picture of the scene that keeps its depth. Every method answers it, so that calls chain. */
function picture() {
  const made = {
    depth: 0,
    setDepth: vi.fn((depth: number) => {
      made.depth = depth;
      return made;
    }),
    on: () => made,
    setOrigin: () => made,
    setVisible: () => made,
    setPosition: () => made,
    setTexture: () => made,
    setAlpha: () => made,
    setText: () => made,
    play: vi.fn<(key: string, keepGoing?: boolean) => void>(),
    frame: { name: 0 },
  };
  return made;
}

/** A person whose look is drawn, facing down, with what plays on them. */
async function dressed() {
  const sprite = picture();
  const scene = { add: { image: picture, text: picture, sprite: () => sprite } };
  const avatar = new Avatar(scene as unknown as Phaser.Scene, { x: 100, y: 200 }, true);
  avatar.describe('Ana', 'a look', true, false);
  await vi.waitFor(() => expect(sprite.play).toHaveBeenCalled());
  /** The animation that shows after a frame in which the person moved or stood. */
  const frame = (moving: boolean) => {
    avatar.animate(moving, 0.016);
    return sprite.play.mock.lastCall?.[0].split(':')[1];
  };
  return { avatar, frame };
}

describe('an avatar', () => {
  it('writes its depth only when it walks up or down, so that the office is not sorted on every frame', () => {
    const sprite = picture();
    const scene = { add: { image: picture, text: picture, sprite: () => sprite } };
    const avatar = new Avatar(scene as unknown as Phaser.Scene, { x: 100, y: 200 }, true);
    sprite.setDepth.mockClear();
    avatar.place({ x: 100, y: 200 });
    avatar.place({ x: 140, y: 200 });
    expect(sprite.setDepth).not.toHaveBeenCalled();
    avatar.place({ x: 140, y: 210 });
    expect(sprite.setDepth).toHaveBeenCalledExactlyOnceWith(210);
  });
});

describe('the pose of an avatar', () => {
  it('runs from the second cup, also when it is drunk on the way, and walks again when it wears off', async () => {
    const { avatar, frame } = await dressed();
    avatar.cups = 1;
    expect(frame(true)).toBe('walk');
    avatar.cups = 2;
    expect(frame(true)).toBe('run');
    expect(frame(false)).toBe('idle');
    avatar.cups = 1;
    expect(frame(true)).toBe('walk');
  });

  it('runs while moving in low gravity and lands walking, and stands still when not moving', async () => {
    const { avatar, frame } = await dressed();
    expect(frame(true)).toBe('walk');
    avatar.float(10);
    expect(frame(true)).toBe('run');
    expect(frame(false)).toBe('idle');
    avatar.float(0);
    expect(frame(true)).toBe('walk');
  });

  it('sits at once when it gets on the chair while running, and runs again when it gets off', async () => {
    const { avatar, frame } = await dressed();
    avatar.cups = 3;
    expect(frame(true)).toBe('run');
    avatar.riding = true;
    expect(frame(true)).toBe('sit');
    avatar.riding = false;
    expect(frame(true)).toBe('run');
  });

  it('keeps a wave while it stands, and drops it to run', async () => {
    const { avatar, frame } = await dressed();
    avatar.cups = 2;
    avatar.emote('wave');
    expect(frame(false)).toBe('emote');
    expect(frame(true)).toBe('run');
    expect(frame(false)).toBe('idle');
  });
});

describe('the dust of an avatar', () => {
  it('is raised by the foot that lands as it runs', async () => {
    const { avatar } = await dressed();
    avatar.cups = 3;
    explode.mockClear();
    const landing = officeFrameIndex('run', 'right', 1);
    const sprite = avatar.sprite as unknown as { frame: { name: number } };
    avatar.animate(true, 0.016);
    avatar.place({ x: 103, y: 200 });
    sprite.frame.name = landing;
    avatar.animate(true, 0.016);
    expect(explode).toHaveBeenCalledExactlyOnceWith('step', 94, 200);
  });

  it('is a cloud when the chair runs into them, and none while they float', async () => {
    const { avatar } = await dressed();
    explode.mockClear();
    avatar.stagger(1000);
    expect(explode).toHaveBeenCalledExactlyOnceWith('crash', 100, 200);
    avatar.float(10);
    avatar.stagger(5000);
    expect(explode).toHaveBeenCalledOnce();
  });
});
