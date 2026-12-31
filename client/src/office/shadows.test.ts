import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { lightShadows, Shadow } from './shadows.ts';

vi.mock('./textures.ts', () => ({ shadowTexture: (_scene: unknown, width: number, reach: number) => `shadow:${width}:${reach}` }));

function fakeScene() {
  const images: { key: string; setTexture: ReturnType<typeof vi.fn>; setPosition: ReturnType<typeof vi.fn>; destroy: ReturnType<typeof vi.fn> }[] = [];
  const scene = {
    add: {
      image: (_x: number, _y: number, key: string) => {
        const image = {
          key,
          scene: null as unknown,
          setTexture: vi.fn((next: string) => {
            image.key = next;
          }),
          setOrigin: () => image,
          setDepth: () => image,
          setPosition: vi.fn(),
          destroy: vi.fn(),
        };
        image.scene = scene;
        images.push(image);
        return image;
      },
    },
  };
  return { scene: scene as unknown as Phaser.Scene, images };
}

const AT = { x: 100, y: 200 };

describe('a shadow', () => {
  it('leans while its thing stands, and is the oval under it while the thing is off the floor', () => {
    const { scene, images } = fakeScene();
    const shadow = new Shadow(scene, AT, 28, 48);
    const seen = [images[0]?.key];
    for (const lifted of [true, false]) {
      shadow.moveTo(130, 210, lifted);
      seen.push(images[0]?.key);
    }
    expect(seen).toEqual(['shadow:28:11', 'shadow:28:0', 'shadow:28:11']);
    expect(images[0]?.setPosition).toHaveBeenLastCalledWith(130, 209);
  });

  it('writes its picture only when it changes, so that a walk costs nothing more', () => {
    const { scene, images } = fakeScene();
    const shadow = new Shadow(scene, AT, 28, 48);
    for (const x of [101, 102, 103]) {shadow.moveTo(x, 200);}
    lightShadows(scene, true);
    expect(images[0]?.setTexture).not.toHaveBeenCalled();
  });

  it('stands up without daylight, also one that is made then, and leans again when the day is back', () => {
    const { scene, images } = fakeScene();
    new Shadow(scene, AT, 28, 48);
    lightShadows(scene, false);
    new Shadow(scene, AT, 20, 22);
    const dark = images.map((image) => image.key);
    lightShadows(scene, true);
    expect([dark, images.map((image) => image.key)]).toEqual([['shadow:28:0', 'shadow:20:0'], ['shadow:28:11', 'shadow:20:5']]);
  });

  it('stays up after the day is back while its thing is still in the air', () => {
    const { scene, images } = fakeScene();
    const shadow = new Shadow(scene, AT, 28, 48);
    lightShadows(scene, false);
    shadow.moveTo(100, 200, true);
    lightShadows(scene, true);
    expect(images[0]?.key).toBe('shadow:28:0');
  });

  it('is left alone once it is gone', () => {
    const { scene, images } = fakeScene();
    new Shadow(scene, AT, 28, 48).destroy();
    lightShadows(scene, false);
    expect(images[0]?.setTexture).not.toHaveBeenCalled();
  });
});
