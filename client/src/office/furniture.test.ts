import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ChairView } from './ChairView.ts';
import { Furniture } from './Furniture.ts';

vi.mock('phaser', () => ({ default: {} }));
vi.mock('./textures.ts', () => ({ createGlow: vi.fn(), shadowTexture: () => 'shadow' }));

/** A picture of the scene that keeps its depth. Every method answers it, so that calls chain. */
function picture() {
  const made = {
    depth: 0,
    height: 32,
    texture: { key: 'chair-down' },
    setDepth: vi.fn((depth: number) => {
      made.depth = depth;
      return made;
    }),
    on: () => made,
    setOrigin: () => made,
    setInteractive: () => made,
    setAlpha: () => made,
    setFlipY: () => made,
    setVisible: () => made,
    setPosition: () => made,
    setTexture: () => made,
    setX: () => made,
  };
  return made;
}

function fakeScene() {
  const images: { key: string; made: ReturnType<typeof picture> }[] = [];
  const scene = {
    add: {
      image: (_x: number, _y: number, key: string) => {
        const made = picture();
        images.push({ key, made });
        return made;
      },
    },
    textures: { exists: () => true },
  };
  const imageOf = (key: string) => images.find((image) => image.key === key)!.made;
  return { scene: scene as unknown as Phaser.Scene, imageOf };
}

const PARKED = { x: 100, y: 200 };

function chairOn(scene: Phaser.Scene): Furniture {
  return new Furniture(scene, { id: 'chair', at: PARKED, spot: PARKED, sprites: { closed: 'chair-down' }, onUse: vi.fn() });
}

describe('an object that moves', () => {
  it('writes its depth and that of its glow only when it moves up or down, so that the office is not sorted on every frame', () => {
    const { scene, imageOf } = fakeScene();
    const chair = chairOn(scene);
    const parts = [imageOf('chair-down'), imageOf('chair-glow-chair-down')];
    // A chair that has moved sorts half a pixel behind where it was made.
    chair.moveTo({ x: 120, y: 200 }, 'chair-down', 0, 0);
    for (const part of parts) {part.setDepth.mockClear();}
    chair.moveTo({ x: 140, y: 200 }, 'chair-down', 0, 0);
    for (const part of parts) {expect(part.setDepth).not.toHaveBeenCalled();}
    chair.moveTo({ x: 140, y: 210 }, 'chair-down', 0, 0);
    expect(parts.map((part) => part.setDepth.mock.calls)).toEqual([[[209.5]], [[209]]]);
  });
});

describe('what somebody turns to at an object', () => {
  it('is straight ahead from anywhere in front of it, and the object itself from behind', () => {
    const chair = chairOn(fakeScene().scene);
    expect(chair.facingPoint({ x: PARKED.x + 40, y: PARKED.y + 1 })).toEqual({ x: PARKED.x + 40, y: PARKED.y });
    expect(chair.facingPoint({ x: PARKED.x + 40, y: PARKED.y - 1 })).toEqual(PARKED);
  });
});

describe('the back of the chair', () => {
  it('writes its depth only when the chair moves up or down', () => {
    const { scene, imageOf } = fakeScene();
    const view = new ChairView(scene, chairOn(scene));
    const back = imageOf('chair-back');
    view.draw(PARKED, 'up', 0);
    view.draw({ x: 140, y: 200 }, 'up', 0);
    expect(back.setDepth).toHaveBeenCalledExactlyOnceWith(200.5);
    view.draw({ x: 140, y: 210 }, 'up', 0);
    expect(back.setDepth).toHaveBeenLastCalledWith(210.5);
  });
});
