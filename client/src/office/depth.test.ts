import type Phaser from 'phaser';
import { describe, expect, it, vi } from 'vitest';
import { setDepthIfChanged } from './depth.ts';

function atDepth(depth: number) {
  const object = {
    depth,
    setDepth: vi.fn((value: number) => {
      object.depth = value;
      return object;
    }),
  };
  return { object, given: object as unknown as Phaser.GameObjects.Components.Depth };
}

describe('setDepthIfChanged', () => {
  it('writes a new depth', () => {
    const { object, given } = atDepth(10);
    setDepthIfChanged(given, 11);
    expect(object.setDepth).toHaveBeenCalledExactlyOnceWith(11);
    expect(object.depth).toBe(11);
  });

  it('writes nothing for the depth that the object already has', () => {
    const { object, given } = atDepth(10);
    setDepthIfChanged(given, 10);
    expect(object.setDepth).not.toHaveBeenCalled();
  });
});
