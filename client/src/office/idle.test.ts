import { describe, expect, it } from 'vitest';
import { breathAt, gestureAt, glanceOf, rhythmOf, type Rhythm } from './idle.ts';

/** Numbers from 0 to 1 that are the same on every run. */
function rolls(seed: number) {
  let value = seed;
  return () => (value = (value + 0.3819) % 1);
}

const rhythm = rhythmOf(rolls(0.1));
const STEP_MS = 100;
const MOMENTS = Array.from({ length: 6000 }, (_, index) => index * STEP_MS);

/** When each gesture of ten minutes starts. */
const gestureStarts = (from: Rhythm) => MOMENTS.filter((time) => gestureAt(time, from) !== 'none' && gestureAt(time - STEP_MS, from) === 'none');

describe('the rhythm of somebody who stands', () => {
  it('breathes in for a moment of each breath', () => {
    const inhaling = MOMENTS.filter((time) => breathAt(time, rhythm) === 1).length / MOMENTS.length;
    expect(inhaling).toBeGreaterThan(0.2);
    expect(inhaling).toBeLessThan(0.4);
  });

  it('is out of phase with the rhythm of another', () => {
    const other = rhythmOf(rolls(0.6));
    expect(MOMENTS.filter((time) => breathAt(time, rhythm) !== breathAt(time, other)).length).toBeGreaterThan(MOMENTS.length / 5);
    expect(gestureStarts(other)).not.toEqual(gestureStarts(rhythm));
  });

  it('makes a gesture every 10 to 25 seconds', () => {
    const starts = gestureStarts(rhythm).slice(1);
    const gaps = starts.slice(1).map((time, index) => time - (starts[index] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(10_000 - STEP_MS);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(25_000 + STEP_MS);
  });

  it('looks to a side and stretches, each some time', () => {
    expect(new Set(gestureStarts(rhythm).map((time) => gestureAt(time, rhythm)))).toEqual(new Set(['lookLeft', 'lookRight', 'stretch']));
  });

  it('turns the head to a side from the front and towards the viewer from a side, and keeps it still from behind', () => {
    expect([glanceOf('down', 'lookLeft'), glanceOf('down', 'lookRight'), glanceOf('left', 'lookLeft'), glanceOf('right', 'lookRight')]).toEqual(['left', 'right', 'down', 'down']);
    expect([glanceOf('up', 'lookLeft'), glanceOf('up', 'lookRight'), glanceOf('up', 'stretch')]).toEqual(['up', 'up', 'up']);
  });
});
