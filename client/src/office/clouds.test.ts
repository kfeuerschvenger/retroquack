import { describe, expect, it } from 'vitest';
import { beamStrength, CLOUD_FRAME, CLOUDS, cloudLeft, GLASS } from './clouds.ts';

const ALL = [...CLOUDS.keys()];
/** A long stretch of time, looked at more often than any cloud moves. */
const times = Array.from({ length: 3000 }, (_, step) => step * 100);

describe('the clouds of the windows', () => {
  it('start where the still picture of the window has them', () => {
    expect(ALL.map((cloud) => cloudLeft(cloud, 0, 0, false))).toEqual([12, 58, 38]);
  });

  it('move by one whole pixel at the pace of each', () => {
    expect([cloudLeft(0, 0, 399, false), cloudLeft(0, 0, 400, false), cloudLeft(1, 0, 550, false), cloudLeft(2, 0, 700, false)]).toEqual([12, 13, 59, 39]);
  });

  it('come back from the left of the window after leaving on the right', () => {
    const lefts = times.map((time) => cloudLeft(0, 0, time, false));
    expect(Math.min(...lefts)).toBe(-CLOUD_FRAME.width);
    expect(Math.max(...lefts)).toBeGreaterThanOrEqual(GLASS.right);
  });

  it('are at other places in the other window, and at home with reduced motion whatever the time', () => {
    expect(ALL.map((cloud) => cloudLeft(cloud, 1, 5000, false))).not.toEqual(ALL.map((cloud) => cloudLeft(cloud, 0, 5000, false)));
    expect(ALL.map((cloud) => cloudLeft(cloud, 1, 987_654, true))).toEqual(CLOUDS.map(({ x }) => x));
  });
});

describe('the beam under a window', () => {
  it('takes four strengths, from full down to two thirds, and reaches all of them', () => {
    const strengths = new Set(times.flatMap((time) => [beamStrength(0, time, false), beamStrength(1, time, false)]));
    expect([...strengths].sort((a, b) => a - b)).toEqual([0.67, 0.8, 0.9, 1]);
  });

  it('is weaker the more of the sun a cloud covers', () => {
    const covered = times.map((time) => {
      const most = Math.max(...ALL.map((cloud) => {
        const left = cloudLeft(cloud, 0, time, false);
        return Math.min(left + CLOUDS[cloud].width, 62) - Math.max(left, 33);
      }));
      return { most: Math.max(0, most), strength: beamStrength(0, time, false) };
    });
    const byCover = covered.toSorted((a, b) => a.most - b.most).map(({ strength }) => strength);
    expect(byCover).toEqual(byCover.toSorted((a, b) => b - a));
    expect(covered.filter(({ most }) => most === 0).every(({ strength }) => strength === 1)).toBe(true);
  });

  it('changes seldom and by one level at a time, so that it never flickers', () => {
    const levels = [0.67, 0.8, 0.9, 1];
    const steps = times.slice(1).map((time) => Math.abs(levels.indexOf(beamStrength(0, time, false)) - levels.indexOf(beamStrength(0, time - 100, false))));
    expect(Math.max(...steps)).toBe(1);
    // Five minutes: under one change every five seconds.
    expect(steps.filter((step) => step > 0).length).toBeLessThan(60);
  });

  it('stays full with reduced motion', () => {
    expect(new Set(times.map((time) => beamStrength(0, time, true)))).toEqual(new Set([1]));
  });
});
