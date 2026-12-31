import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar.ts';
import { officeFrameIndex } from './officeSheet.ts';

vi.mock('phaser', () => ({ default: { Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } }, TintModes: { FILL: 1 } } }));
vi.mock('./looks.ts', () => ({ looksOf: () => ({ acquire: async (text: string) => text, release: () => {}, winged: (text: string) => text.startsWith('winged') }) }));
vi.mock('./textures.ts', () => ({ shadowTexture: () => 'shadow' }));
const { explode } = vi.hoisted(() => ({ explode: vi.fn() }));
vi.mock('./Effects.ts', () => ({ effectsOf: () => ({ explode }) }));

/** A picture of the scene that keeps its depth and what it plays. Every method answers it, so that calls chain. */
function picture() {
  const anims = {
    isPlaying: false,
    timeScale: 1,
    currentAnim: null as { key: string } | null,
    currentFrame: null as { index: number } | null,
    stop: vi.fn(() => {
      anims.isPlaying = false;
    }),
  };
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
    setTint: vi.fn(() => made),
    setTintMode: vi.fn(() => made),
    clearTint: vi.fn(() => made),
    setText: () => made,
    play: vi.fn((asked: string | { key: string; startFrame: number }, keepGoing?: boolean) => {
      const config = typeof asked === 'string' ? { key: asked, startFrame: 0 } : asked;
      if (keepGoing && anims.isPlaying && anims.currentAnim?.key === config.key) {return;}
      anims.isPlaying = true;
      anims.currentAnim = { key: config.key };
      anims.currentFrame = { index: config.startFrame + 1 };
    }),
    setFrame: vi.fn((frame: number) => {
      made.frame.name = frame;
    }),
    anims,
    frame: { name: 0 },
  };
  return made;
}

/** A person whose look is drawn, facing down, with what plays on them. */
async function dressed(look = 'a look') {
  const sprite = picture();
  const scene = { add: { image: picture, text: picture, sprite: () => sprite } };
  const avatar = new Avatar(scene as unknown as Phaser.Scene, { x: 100, y: 200 }, true);
  avatar.describe('Ana', look, true, false);
  await vi.waitFor(() => expect(sprite.play).toHaveBeenCalled());
  /** The animation that shows after a frame in which the person moved or stood. */
  const frame = (moving: boolean, reducedMotion = false) => {
    avatar.animate(moving, 0.016, reducedMotion);
    return sprite.anims.currentAnim?.key.split(':')[1];
  };
  return { avatar, frame, sprite };
}

describe('an avatar', () => {
  it('goes down with the seat under them, over the float of low gravity, and only while they sit', () => {
    const sprite = picture();
    const drawn = vi.spyOn(sprite, 'setPosition');
    const scene = { add: { image: picture, text: picture, sprite: () => sprite } };
    const avatar = new Avatar(scene as unknown as Phaser.Scene, { x: 100, y: 200 }, true);
    avatar.riding = true;
    avatar.float(10);
    const seated = avatar.feet;
    avatar.sink(3);
    expect(avatar.feet).toBe(seated + 3);
    expect(drawn).toHaveBeenLastCalledWith(100, seated + 3);
    avatar.riding = false;
    expect(avatar.feet).toBe(190);
  });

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

describe('an avatar that a throw hits', () => {
  it('is white for a moment and then as it was, however often it is asked', async () => {
    const { avatar, sprite } = await dressed();
    avatar.hit(1000);
    for (const time of [1000, 1040, 1080, 1100]) {avatar.jolt(time, false);}
    expect(sprite.setTint).toHaveBeenCalledExactlyOnceWith(0xffffff);
    expect(sprite.setTintMode).toHaveBeenCalledExactlyOnceWith(1);
    expect(sprite.clearTint).toHaveBeenCalledOnce();
  });

  it('gets its colours back at once when reduced motion is turned on meanwhile', async () => {
    const { avatar, sprite } = await dressed();
    avatar.hit(1000);
    avatar.jolt(1000, false);
    avatar.jolt(1016, true);
    expect(sprite.clearTint).toHaveBeenCalledOnce();
    expect(avatar.chest.x).toBe(100);
  });

  it('shakes one way at a time, with a stagger before the blow and the blow before the coffee', async () => {
    const { avatar } = await dressed();
    avatar.cups = 3;
    const offset = (time: number) => {
      avatar.jolt(time, false);
      return Math.abs(avatar.chest.x - 100);
    };
    avatar.stagger(1000);
    avatar.hit(1000);
    expect([0, 20, 40, 60, 80, 100].map((passed) => offset(1000 + passed))).toEqual([3, 3, 3, 3, 3, 3]);
    avatar.hit(5000);
    expect([0, 20, 40, 60, 80, 100].map((passed) => offset(5000 + passed))).toEqual([1, 1, 1, 1, 1, 1]);
  });
});

describe('an avatar with wings', () => {
  it('flies in low gravity, hovering or moving, and walks and stands again when it ends', async () => {
    const { avatar, frame } = await dressed('winged');
    expect(frame(true)).toBe('walk');
    avatar.float(10);
    expect(frame(true)).toBe('flap');
    expect(frame(false)).toBe('flap');
    avatar.float(0);
    expect(frame(false)).toBe('idle');
    expect(frame(true)).toBe('walk');
  });

  it('beats faster while it moves and goes on from the same step, without starting again', async () => {
    const { avatar, frame, sprite } = await dressed('winged');
    avatar.float(10);
    frame(false);
    sprite.anims.currentFrame = { index: 4 };
    sprite.play.mockClear();
    frame(true);
    expect(sprite.anims.timeScale).toBe(14 / 8);
    expect(sprite.anims.currentFrame).toEqual({ index: 4 });
    frame(false);
    expect(sprite.anims.timeScale).toBe(1);
    expect(sprite.anims.currentFrame).toEqual({ index: 4 });
  });

  it('asks for a plain key, except to flap', async () => {
    const { avatar, frame, sprite } = await dressed('winged');
    frame(true);
    expect(sprite.play).toHaveBeenLastCalledWith('winged:walk:down', true);
    avatar.float(10);
    frame(true);
    expect(sprite.play).toHaveBeenLastCalledWith({ key: 'winged:flap:down', startFrame: 0 }, true);
  });

  it('keeps its step when it turns round', async () => {
    const { avatar, frame, sprite } = await dressed('winged');
    avatar.float(10);
    frame(true);
    sprite.anims.currentFrame = { index: 5 };
    avatar.direction = 'left';
    frame(true);
    expect(sprite.anims.currentAnim?.key).toBe('winged:flap:left');
    expect(sprite.anims.currentFrame).toEqual({ index: 5 });
  });

  it('keeps its step when it changes clothes, and runs once the new ones have no wings', async () => {
    const { avatar, frame, sprite } = await dressed('winged');
    avatar.float(10);
    frame(false);
    sprite.anims.currentFrame = { index: 3 };
    avatar.describe('Ana', 'winged too', true, false);
    await vi.waitFor(() => expect(sprite.anims.currentAnim?.key).toBe('winged too:flap:down'));
    expect(sprite.anims.currentFrame).toEqual({ index: 3 });
    avatar.describe('Ana', 'plain', true, false);
    await vi.waitFor(() => expect(sprite.anims.currentAnim?.key).toBe('plain:idle:down'));
    expect(frame(true)).toBe('run');
    expect(sprite.anims.timeScale).toBe(1);
  });

  it('takes off with a new look that has wings, put on while floating', async () => {
    const { avatar, frame, sprite } = await dressed();
    avatar.float(10);
    expect(frame(true)).toBe('run');
    avatar.describe('Ana', 'winged', true, false);
    await vi.waitFor(() => expect(sprite.anims.currentAnim?.key).toBe('winged:flap:down'));
    expect(frame(true)).toBe('flap');
  });

  it('holds its wings open and still with reduced motion, and follows a change of the setting', async () => {
    const { avatar, frame, sprite } = await dressed('winged');
    avatar.float(10);
    frame(true);
    frame(true, true);
    expect(sprite.anims.isPlaying).toBe(false);
    expect(sprite.frame.name).toBe(officeFrameIndex('flap', 'down', 1));
    avatar.direction = 'left';
    frame(false, true);
    expect(sprite.frame.name).toBe(officeFrameIndex('flap', 'left', 1));
    frame(false);
    expect(sprite.anims.isPlaying).toBe(true);
    avatar.float(0);
    expect(frame(false, true)).toBe('idle');
  });

  it('stays seated on the chair while floating', async () => {
    const { avatar, frame } = await dressed('winged');
    avatar.float(10);
    avatar.riding = true;
    expect(frame(true)).toBe('sit');
    avatar.riding = false;
    expect(frame(true)).toBe('flap');
  });

  it('shows only the bubble of a wave while it flies, and drops a wave when it takes off', async () => {
    const { avatar, frame } = await dressed('winged');
    avatar.emote('wave');
    expect(frame(false)).toBe('emote');
    avatar.float(10);
    expect(frame(false)).toBe('flap');
    avatar.emote('wave');
    expect(frame(false)).toBe('flap');
  });
});

describe('the dust of an avatar', () => {
  it('is raised by the foot that lands as it runs', async () => {
    const { avatar } = await dressed();
    avatar.cups = 3;
    explode.mockClear();
    const landing = officeFrameIndex('run', 'right', 1);
    const sprite = avatar.sprite as unknown as { frame: { name: number } };
    avatar.animate(true, 0.016, false);
    avatar.place({ x: 103, y: 200 });
    sprite.frame.name = landing;
    avatar.animate(true, 0.016, false);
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
