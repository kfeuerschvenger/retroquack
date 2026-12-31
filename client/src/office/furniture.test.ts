import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { ChairView } from './ChairView.ts';
import { Furniture } from './Furniture.ts';
import { Shadow } from './shadows.ts';

vi.mock('phaser', () => ({ default: { Math: { Linear: (from: number, to: number, share: number) => from + (to - from) * share } } }));
vi.mock('./textures.ts', () => ({ createGlow: vi.fn(), shadowTexture: () => 'shadow' }));

/** A picture of the scene that keeps its depth and what it was told. Every method answers it, so that calls chain. */
function picture() {
  const made = {
    depth: 0,
    height: 32,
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
    setPosition: vi.fn<(...at: number[]) => unknown>((): unknown => made),
    setTexture: vi.fn<(...texture: unknown[]) => void>(),
    setFrame: () => made,
    setX: vi.fn<(x: number) => unknown>((): unknown => made),
    setY: vi.fn<(y: number) => unknown>((): unknown => made),
  };
  // A frame of a response can be taller than the picture at rest.
  made.setTexture.mockImplementation(() => {
    made.height = 50;
  });
  return made;
}

function fakeScene() {
  const images: { key: string; frame: number | undefined; made: ReturnType<typeof picture> }[] = [];
  const scene = {
    add: {
      image: (_x: number, _y: number, key: string, frame?: number) => {
        const made = picture();
        images.push({ key, frame, made });
        return made;
      },
    },
    textures: { exists: () => true },
  };
  /** The first picture that was made of a texture, or of one of its frames. */
  const imageOf = (key: string, frame?: number) => {
    const found = images.find((image) => image.key === key && (frame === undefined || image.frame === frame));
    return found?.made ?? picture();
  };
  return { scene: scene as unknown as Phaser.Scene, imageOf };
}

const PARKED = { x: 100, y: 200 };

function chairOn(scene: Phaser.Scene): Furniture {
  return new Furniture(scene, { id: 'redChair', at: PARKED, spot: PARKED, sprites: { closed: 'chairs', frame: 5 }, onUse: vi.fn() });
}

describe('an object that moves', () => {
  it('writes its depth and that of its glow only when it moves up or down, so that the office is not sorted on every frame', () => {
    const { scene, imageOf } = fakeScene();
    const chair = chairOn(scene);
    const parts = [imageOf('chairs'), imageOf('glow-chairs')];
    // A chair that has moved sorts half a pixel behind where it was made.
    chair.moveTo({ x: 120, y: 200 }, 5, 0, 0);
    for (const part of parts) {part.setDepth.mockClear();}
    chair.moveTo({ x: 140, y: 200 }, 5, 0, 0);
    for (const part of parts) {expect(part.setDepth).not.toHaveBeenCalled();}
    chair.moveTo({ x: 140, y: 210 }, 5, 0, 0);
    expect(parts.map((part) => part.setDepth.mock.calls)).toEqual([[[209.5]], [[209]]]);
  });
});

describe('an object during a response', () => {
  it('shows the picture of the response off its place, takes its glow and arrow along, and leaves its shadow', () => {
    const { scene, imageOf } = fakeScene();
    const chair = chairOn(scene);
    const [image, glow, shadow, arrow] = [imageOf('chairs'), imageOf('glow-chairs'), imageOf('shadow'), imageOf('arrow')];
    shadow.setPosition.mockClear();
    chair.pose({ ms: 1, frame: 2, dx: -1, dy: 3 }, 'some-sheet');
    chair.update(false, 0, true);
    expect(image.setTexture).toHaveBeenLastCalledWith('some-sheet', 2);
    expect(image.setPosition).toHaveBeenLastCalledWith(99, 203);
    expect(glow.setTexture).toHaveBeenLastCalledWith('glow-some-sheet', 2);
    expect(glow.setPosition).toHaveBeenLastCalledWith(99, 178);
    expect(arrow.setX).toHaveBeenLastCalledWith(99);
    // The arrow stays over the height at rest, 32, however tall the frame of the response is.
    expect(arrow.setY).toHaveBeenLastCalledWith(200 - 32 - 8 + 3);
    expect(shadow.setPosition).not.toHaveBeenCalled();
    chair.rest();
    expect(image.setTexture).toHaveBeenLastCalledWith('chairs', 5);
    expect(image.setPosition).toHaveBeenLastCalledWith(100, 200);
    expect(glow.setTexture).toHaveBeenLastCalledWith('glow-chairs', 5);
    expect(chair.sink).toBe(0);
  });

  it('keeps the picture that it has when the response only moves it', () => {
    const { scene, imageOf } = fakeScene();
    const chair = chairOn(scene);
    chair.pose({ ms: 1, dy: -3 });
    chair.rest();
    expect(imageOf('chairs').setTexture).not.toHaveBeenCalled();
  });

  it('dips the backrest and the chair together wherever the chair has gone, however high it floats', () => {
    const { scene, imageOf } = fakeScene();
    const chair = chairOn(scene);
    const view = new ChairView(scene, chair, 1);
    chair.pose({ ms: 1, dy: 3 });
    view.draw({ x: 140, y: 210 }, 'up', 6);
    expect(imageOf('chairs').setPosition).toHaveBeenLastCalledWith(140, 207);
    expect(imageOf('chairs', 9).setPosition).toHaveBeenLastCalledWith(140, 207);
    expect(view.sink).toBe(3);
  });
});

describe('the shadow of a chair', () => {
  it('is upright while somebody sits on it, also where it was parked, and leans again once it is left', () => {
    const moved = vi.spyOn(Shadow.prototype, 'moveTo');
    const { scene } = fakeScene();
    const view = new ChairView(scene, chairOn(scene), 1);
    for (const rider of [null, 'down', null] as const) {view.draw(PARKED, rider, 0);}
    expect(moved.mock.calls.map(([, , lifted]) => lifted)).toEqual([true, false]);
    moved.mockRestore();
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
  it('is the last picture of the row of its chair, and writes its depth only when the chair moves up or down', () => {
    const { scene, imageOf } = fakeScene();
    const view = new ChairView(scene, chairOn(scene), 1);
    const back = imageOf('chairs', 9);
    view.draw(PARKED, 'up', 0);
    view.draw({ x: 140, y: 200 }, 'up', 0);
    expect(back.setDepth).toHaveBeenCalledExactlyOnceWith(200.5);
    view.draw({ x: 140, y: 210 }, 'up', 0);
    expect(back.setDepth).toHaveBeenLastCalledWith(210.5);
  });
});
