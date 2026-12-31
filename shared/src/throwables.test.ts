import { describe, expect, it } from 'vitest';
import { FLOOR_BOUNDS, OBSTACLES, PLAYER_START } from './layout.ts';
import { clientMessages } from './protocol.ts';
import { canThrowAt, isCovered, restPoint, THROW_REACH } from './throwables.ts';

describe('where a throw may land', () => {
  const from = { x: 100, y: 300 };

  it('is within reach', () => {
    expect(canThrowAt(from, { x: 100 + THROW_REACH, y: 300 })).toBe(true);
    expect(canThrowAt(from, { x: 101 + THROW_REACH, y: 300 })).toBe(false);
  });

  it('is on the floor', () => {
    expect(canThrowAt(from, { x: FLOOR_BOUNDS.left, y: FLOOR_BOUNDS.top })).toBe(true);
    expect(canThrowAt(from, { x: 100, y: FLOOR_BOUNDS.top - 1 })).toBe(false);
    expect(canThrowAt(from, { x: FLOOR_BOUNDS.left - 1, y: 300 })).toBe(false);
  });
});

describe('the throw message', () => {
  it('names a known kind and a point, and nothing about whom to hit', () => {
    const throwing = { kind: 'tomato', x: 1, y: 2 };
    expect(clientMessages.throw.safeParse(throwing).success).toBe(true);
    expect(clientMessages.throw.safeParse({ ...throwing, kind: 'brick' }).success).toBe(false);
    expect(clientMessages.throw.safeParse({ ...throwing, x: Number.NaN }).success).toBe(false);
    expect(clientMessages.throw.safeParse({ ...throwing, hit: 'somebody' }).success).toBe(false);
  });
});

describe('where a throw comes to rest', () => {
  const from = { x: 100, y: 300 };

  it('is where a tomato lands, and a little further on for paper, without leaving the floor', () => {
    expect(restPoint('tomato', from, { x: 200, y: 300 })).toEqual({ x: 200, y: 300 });
    expect(restPoint('paper', from, { x: 200, y: 300 })).toEqual({ x: 212, y: 300 });
    expect(restPoint('paper', from, { x: 50, y: 300 })).toEqual({ x: 38, y: 300 });
    expect(restPoint('paper', from, { x: FLOOR_BOUNDS.right - 4, y: 300 }).x).toBe(FLOOR_BOUNDS.right);
  });

  it('is covered inside the floor that furniture takes, its edge included, and nowhere else', () => {
    const [desk] = OBSTACLES;
    expect(isCovered({ x: desk?.x ?? 0, y: desk?.y ?? 0 })).toBe(true);
    expect(isCovered({ x: (desk?.x ?? 0) - 1, y: desk?.y ?? 0 })).toBe(false);
    expect(isCovered(PLAYER_START)).toBe(false);
  });
});
