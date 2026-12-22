import { describe, expect, it } from 'vitest';
import { glowPixels } from './textures.ts';

const REACH = 9;
const ALPHA = [255, 255, 200, 160, 124, 92, 62, 36, 16];
const EDGE = [255, 250, 205];
const HALO = [255, 205, 60];

/** The search that looks at every pixel within reach of every pixel. It is the definition of the glow, and it is slow. */
function searched(width: number, height: number, data: ArrayLike<number>): Uint8ClampedArray {
  const result = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      let nearest = Infinity;
      for (let dy = -REACH; dy <= REACH; dy += 1) {
        for (let dx = -REACH; dx <= REACH; dx += 1) {
          const sx = x + dx;
          const sy = y + dy;
          if (sx < 0 || sy < 0 || sx >= width || sy >= height || data[(sy * width + sx) * 4 + 3] === 0) {continue;}
          nearest = Math.min(nearest, Math.hypot(dx, dy));
        }
      }
      const step = Math.max(0, Math.ceil(nearest) - 1);
      result.set([...(step < 2 ? EDGE : HALO), ALPHA[step] ?? 0], (y * width + x) * 4);
    }
  }
  return result;
}

/** A sprite with the shapes that matter: a solid body, a ring around a hole, thin lines, single pixels and a part that touches the border. */
function sprite(width: number, height: number): Uint8ClampedArray {
  const data = new Uint8ClampedArray(width * height * 4);
  const fill = (x: number, y: number) => {
    if (x >= 0 && y >= 0 && x < width && y < height) {data[(y * width + x) * 4 + 3] = 255;}
  };
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const body = x >= 22 && x < 44 && y >= 20 && y < 38;
      const radius = Math.hypot(x - 20, y - 50);
      if (body || (radius < 11 && radius > 5)) {fill(x, y);}
    }
  }
  for (let x = 4; x < 40; x += 1) {fill(x, 8);}
  for (let y = 0; y < 14; y += 1) {fill(width - 1, y);}
  fill(60, 58);
  fill(3, 30);
  fill(0, height - 1);
  return data;
}

describe('glowPixels', () => {
  it('gives the same pixels as the search over every pixel within reach, on a sprite with every kind of edge', () => {
    const width = 82;
    const height = 70;
    const data = sprite(width, height);
    expect(Array.from(glowPixels(width, height, data))).toEqual(Array.from(searched(width, height, data)));
  });

  it('gives the same pixels on a sprite that is smaller than the reach and on one with nothing visible', () => {
    for (const [width, height, set] of [
      [5, 4, [[2, 1]]],
      [30, 9, []],
      [1, 1, [[0, 0]]],
    ] as const) {
      const data = new Uint8ClampedArray(width * height * 4);
      for (const [x, y] of set) {data[(y * width + x) * 4 + 3] = 255;}
      expect(Array.from(glowPixels(width, height, data))).toEqual(Array.from(searched(width, height, data)));
    }
  });

  it('fades from a bright edge to nothing at the reach', () => {
    const width = 41;
    const data = new Uint8ClampedArray(width * 3 * 4);
    data[(1 * width + 20) * 4 + 3] = 255;
    const pixels = glowPixels(width, 3, data);
    const alphaAt = (x: number) => pixels[(1 * width + x) * 4 + 3];
    expect(alphaAt(20)).toBe(255);
    expect(alphaAt(21)).toBe(255);
    expect(alphaAt(22)).toBe(255);
    expect(alphaAt(23)).toBe(200);
    expect(alphaAt(29)).toBe(16);
    expect(alphaAt(30)).toBe(0);
  });
});
