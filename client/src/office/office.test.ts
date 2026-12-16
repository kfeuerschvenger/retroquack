import { describe, expect, it } from 'vitest';
import { animationArea, frameArea, frameIndex, recolour, SHEET } from './paint.ts';
import { Track } from './Track.ts';

describe('Track', () => {
  it('draws a walk as a steady movement', () => {
    const track = new Track({ x: 0, y: 0 });
    for (let update = 1; update <= 10; update += 1) track.push({ x: update * 7, y: 0 }, 10_000 + update * 66);
    const positions = Array.from({ length: 30 }, (_, frame) => track.at(10_300 + frame * 10).x);
    const steps = positions.slice(1).map((x, index) => x - positions[index]);
    for (const step of steps) expect(step).toBeCloseTo((7 / 66) * 10, 5);
  });

  it('does not jump when someone starts walking after a rest', () => {
    const track = new Track({ x: 0, y: 0 });
    track.push({ x: 7, y: 0 }, 1000);
    track.push({ x: 14, y: 0 }, 60_000);
    expect(track.at(60_000).x).toBe(7);
    expect(track.at(60_099).x).toBeCloseTo(10.5);
    expect(track.at(61_000).x).toBe(14);
  });

  it('stays in place until the first update', () => {
    expect(new Track({ x: 5, y: 6 }).at(0)).toMatchObject({ x: 5, y: 6 });
  });
});

describe('sheets', () => {
  it('finds a frame by animation, direction and step', () => {
    expect(frameIndex('idle', 'up', 0)).toBe(0);
    expect(frameIndex('walk', 'down', 3)).toBe((4 + 2) * 9 + 3);
    expect(frameArea('walk', 'down', 3)).toEqual({ x: 192, y: 384, width: 64, height: 64 });
  });

  it('rejects a step the animation does not have', () => {
    expect(() => frameIndex('sit', 'up', 3)).toThrow('sit');
  });

  it('keeps every animation inside the sheet', () => {
    const { y, height } = animationArea('emote');
    expect(y + height).toBe(SHEET.height);
  });
});

describe('recolour', () => {
  it('maps by position, tolerates one unit, and never replaces twice', () => {
    const data = new Uint8ClampedArray([16, 17, 16, 255, 32, 32, 32, 255, 200, 0, 0, 255, 16, 16, 16, 0]);
    recolour(data, [{ from: ['#101010', '#202020'], to: ['#202020', '#303030'] }]);
    expect([...data]).toEqual([32, 32, 32, 255, 48, 48, 48, 255, 200, 0, 0, 255, 16, 16, 16, 0]);
  });
});
