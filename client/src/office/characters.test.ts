import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { drawOrder, facing, frameIndex, OUTFITS, type LayerManifest } from './characters.ts';

const manifest = JSON.parse(readFileSync('public/assets/lpc/manifest.json', 'utf8')) as LayerManifest;

describe('drawOrder', () => {
  it('puts back hair behind the body and the hat on top', () => {
    const order = drawOrder(OUTFITS.player, manifest);
    expect(order[0]).toBe('ponytail-back-redhead');
    expect(order.at(-1)).toBe('ponytail-front-redhead');
    expect(drawOrder(OUTFITS.wizard, manifest).at(-1)).toBe('wizard-hat-purple');
  });

  it('knows every layer of every outfit', () => {
    for (const outfit of Object.values(OUTFITS)) expect(drawOrder(outfit, manifest)).toHaveLength(outfit.length);
  });

  it('rejects an unknown layer', () => {
    expect(() => drawOrder(['invisible-cloak'], manifest)).toThrow('invisible-cloak');
  });
});

describe('frameIndex', () => {
  it('finds a frame by animation, direction and step', () => {
    expect(frameIndex(manifest, 'idle', 'up', 0)).toBe(0);
    expect(frameIndex(manifest, 'walk', 'down', 3)).toBe((4 + 2) * 9 + 3);
  });

  it('rejects a step the animation does not have', () => {
    expect(() => frameIndex(manifest, 'sit', 'up', 3)).toThrow('sit');
  });
});

describe('facing', () => {
  it('follows the longest axis', () => {
    expect(facing(5, 1, 'up')).toBe('right');
    expect(facing(-1, 4, 'up')).toBe('down');
  });

  it('keeps the current direction on a diagonal and when still', () => {
    expect(facing(1, 1, 'down')).toBe('down');
    expect(facing(1, 1, 'right')).toBe('right');
    expect(facing(0, 0, 'left')).toBe('left');
  });
});
