import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { Avatar } from './Avatar.ts';

vi.mock('phaser', () => ({ default: { Animations: { Events: { ANIMATION_COMPLETE: 'animationcomplete' } } } }));
vi.mock('./looks.ts', () => ({ looksOf: () => ({}) }));
vi.mock('./textures.ts', () => ({ shadowTexture: () => 'shadow' }));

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
  };
  return made;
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
