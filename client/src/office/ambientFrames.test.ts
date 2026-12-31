import { describe, expect, it } from 'vitest';
import { coolerFrame, dozeAt, handFrame, plantFrame, PROGRAMS, screenFrame, showingAt, steamFrame, type ProgramName } from './ambientFrames.ts';
import { noise } from './noise.ts';

const SCREENS = [0, 1, 2];
const RARE: readonly ProgramName[] = ['duckLogo', 'blueScreen'];
/** A little under three hours, a moment every quarter of a second. */
const START = 1_700_000_000_000;
const MOMENTS = Array.from({ length: 40_000 }, (_, index) => START + index * 250);

/** When a screen put a new program on, over those moments. */
function changes(screen: number): number[] {
  const starts = MOMENTS.map((time) => time - showingAt(screen, time).age);
  return [...new Set(starts)];
}

describe('the screens', () => {
  it('show the same at the same moment, on whatever page asks', () => {
    expect(SCREENS.map((screen) => screenFrame(screen, 'monitor', START, false))).toEqual(SCREENS.map((screen) => screenFrame(screen, 'monitor', START, false)));
  });

  it.each(SCREENS)('changes screen %i to another program every 8 to 15 seconds', (screen) => {
    const times = changes(screen).slice(1);
    const gaps = times.slice(1).map((time, index) => time - (times[index] ?? 0));
    expect(Math.min(...gaps)).toBeGreaterThanOrEqual(8000);
    expect(Math.max(...gaps)).toBeLessThanOrEqual(15_000);
  });

  it('never repeats a program on the next change', () => {
    const repeated = SCREENS.flatMap((screen) => {
      const names = changes(screen).slice(1).map((time) => showingAt(screen, time).program);
      return names.filter((name, index) => name === names[index - 1]);
    });
    expect(repeated).toEqual([]);
  });

  it('change out of phase', () => {
    const [first, second] = [changes(0), changes(1)];
    expect(first.filter((time) => second.includes(time)).length).toBeLessThan(first.length / 10);
  });

  it('never show a duck or a blue screen on all of them at once', () => {
    const together = MOMENTS.filter((time) => SCREENS.every((screen) => RARE.includes(showingAt(screen, time).program)));
    expect(together).toEqual([]);
  });

  it('show each program some time, the rare ones less than the work', () => {
    const shown = MOMENTS.map((time) => showingAt(0, time).program);
    const share = (name: ProgramName) => shown.filter((program) => program === name).length / shown.length;
    expect(Object.keys(PROGRAMS).filter((name) => share(name as ProgramName) === 0)).toEqual([]);
    expect(share('blueScreen')).toBeLessThan(share('code'));
  });

  it('scrolls its code line by line and starts over, on the row of the program', () => {
    const time = MOMENTS.find((moment) => showingAt(0, moment).program === 'code' && showingAt(0, moment).age === 0) ?? 0;
    const frames = [0, 500, 1000, 6000].map((passed) => screenFrame(0, 'monitor', time + passed, false));
    expect(frames).toEqual([0, 1, 2, 0]);
  });

  it('holds the last step of a run of tests', () => {
    const time = MOMENTS.find((moment) => showingAt(0, moment).program === 'tests' && showingAt(0, moment).age === 0) ?? 0;
    const row = 24;
    expect([600, 3000, 7000].map((passed) => screenFrame(0, 'monitor', time + passed, false))).toEqual([row + 1, row + 5, row + 5]);
  });

  it('change their program and stay still with reduced motion', () => {
    const still = MOMENTS.filter((time) => showingAt(0, time).program === 'code').map((time) => screenFrame(0, 'monitor', time, true));
    expect(new Set(still)).toEqual(new Set([0]));
    const finished = MOMENTS.find((time) => showingAt(1, time).program === 'chart') ?? 0;
    expect(screenFrame(1, 'laptop', finished, true)).toBe(2 * 12 + 4);
  });
});

describe('the wall clock', () => {
  const at = (hours: number, minutes: number, seconds: number) => new Date(2026, 11, 30, hours, minutes, seconds).getTime();

  it('points its hands at the local time, the hour one a step on every twelve minutes', () => {
    expect(['hour', 'minute', 'second'].map((hand) => handFrame(hand as 'hour', at(15, 25, 40)))).toEqual([17, 60 + 25, 120 + 40]);
  });

  it('starts the dial again at noon', () => {
    expect(handFrame('hour', at(12, 0, 0))).toBe(0);
  });
});

describe('the small things that move', () => {
  it('glug the cooler once in four seconds', () => {
    expect([0, 200, 400, 600, 3999, 4000].map(coolerFrame)).toEqual([1, 2, 3, 0, 0, 1]);
  });

  it('move the leaves of each plant for a moment, not all together', () => {
    expect([plantFrame(0, 0), plantFrame(0, 900), plantFrame(1, 0)]).toEqual([4, 0, 5]);
    expect(MOMENTS.filter((time) => [0, 1, 2, 3].every((rest) => plantFrame(rest, time) === rest + 4)).length).toBeLessThan(MOMENTS.length / 20);
  });

  it('wave the steam of the mug round its four frames', () => {
    expect([0, 300, 600, 900, 1200].map(steamFrame)).toEqual([0, 1, 2, 3, 0]);
  });

  it('let a sleeping duck breathe and dream, with one still "z" under reduced motion', () => {
    expect([0, 600, 1200, 1800, 1300].map((time) => dozeAt(time, false).z)).toEqual([0, 1, 2, null, 2]);
    expect([0, 1300].map((time) => dozeAt(time, false).breath)).toEqual([0, 1]);
    expect(dozeAt(1300, true)).toEqual({ breath: 0, z: 1 });
  });
});

describe('the numbers that pass for chance', () => {
  it('are the same on every page and in every version', () => {
    const given = [[0, 0], [1, 2], [2, 148_720_000], [999_999, 97_142]].map(([first = 0, second = 0]) => noise(first, second));
    expect(given).toEqual([0.0482882943470031, 0.3831810597330332, 0.7901170514523983, 0.25964547554031014]);
  });
});
