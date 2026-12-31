import { describe, expect, it } from 'vitest';
import { LIGHT_SLANT } from './lightSlant.ts';
import { reachOf, shadowAlpha, shadowOrigin, shadowSize } from './shadowShape.ts';

/** The pixels of a shadow that show, as their columns and rows. */
function pixels(width: number, reach: number) {
  const size = shadowSize(width, reach);
  return Array.from({ length: size.width * size.height }, (_, index) => ({ column: index % size.width, row: Math.floor(index / size.width) }))
    .map((at) => ({ ...at, alpha: shadowAlpha(at.column, at.row, width, reach) }))
    .filter(({ alpha }) => alpha > 0);
}

describe('how far a shadow leans', () => {
  it.each([
    ['a person', 48, 28, 11],
    ['the goose', 34, 30, 7],
    ['a chair', 24, 30, 5],
    ['a duck', 22, 20, 5],
    ['a tall wardrobe', 96, 46, 16],
    ['a wide and low desk', 58, 112, 3],
    ['the coffee counter', 78, 98, 3],
  ])('follows the height of %s', (_thing, height, width, reach) => {
    expect(reachOf(height, width)).toBe(reach);
  });
});

describe('the shape of a shadow', () => {
  it('keeps the oval at the foot where it is and as dense as it is, however far it leans', () => {
    const foot = pixels(28, 0);
    for (const { column, row, alpha } of foot) {expect(shadowAlpha(column, row, 28, 11)).toBe(alpha);}
    expect(new Set(foot.map(({ alpha }) => alpha))).toEqual(new Set([80, 40]));
  });

  it('adds only faint pixels, down and to the right as the beams fall', () => {
    const added = pixels(28, 11).filter(({ column, row }) => shadowAlpha(column, row, 28, 0) === 0);
    expect(new Set(added.map(({ alpha }) => alpha))).toEqual(new Set([40]));
    const last = Math.max(...added.map(({ row }) => row));
    const columns = added.filter(({ row }) => row === last).map(({ column }) => column);
    expect(Math.min(...columns)).toBeGreaterThan(Math.floor(11 * LIGHT_SLANT));
  });

  it('puts the middle of the oval at the foot on the same pixel whatever the reach', () => {
    const anchor = (reach: number) => {
      const origin = shadowOrigin(28, reach);
      const size = shadowSize(28, reach);
      return [Math.round(origin.x * size.width), Math.round(origin.y * size.height)];
    };
    expect([anchor(0), anchor(5), anchor(16)]).toEqual([[14, 5], [14, 5], [14, 5]]);
  });
});
