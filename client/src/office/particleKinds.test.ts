import { describe, expect, it } from 'vitest';
import { BURSTS, FEATHER, FEATHER_REST_MS, PUFF, PUFF_STEPS, TILT, type Pose, type Speck } from './particleKinds.ts';

const specks: readonly Speck[] = Object.values(BURSTS).flat();

function poseAt(speck: Speck, share: number): Pose {
  const pose = { frame: -1, dx: 0, dy: 0, alpha: 0 };
  speck.pose(share, pose);
  return pose;
}

const SHARES = Array.from({ length: 101 }, (_, index) => index / 100);

describe('the specks', () => {
  it('lie and move on whole pixels, so that nothing is drawn between two', () => {
    for (const speck of specks) {
      for (const share of SHARES) {
        const { dx, dy } = poseAt(speck, share);
        expect(Number.isInteger(dx) && Number.isInteger(dy)).toBe(true);
      }
    }
  });

  it('go through the frames of their size as a puff ages', () => {
    const [speck] = BURSTS.step;
    const shown = new Set(SHARES.map((share) => poseAt(speck, share).frame));
    expect([...shown]).toEqual(Array.from({ length: PUFF_STEPS }, (_, step) => PUFF.large * PUFF_STEPS + step));
  });

  it('are larger under a runner than under a walker', () => {
    const size = ([speck]: readonly Speck[]) => Math.floor(poseAt(speck, 0).frame / PUFF_STEPS);
    expect(size(BURSTS.scuff)).toBe(PUFF.small);
    expect(size(BURSTS.step)).toBe(PUFF.large);
  });

  it.each(['crash', 'landing'] as const)('are a cloud of the largest puffs that spreads to both sides on a %s', (burst) => {
    const ends = BURSTS[burst].map((speck) => poseAt(speck, 1));
    expect(ends.length).toBeGreaterThanOrEqual(5);
    const sizes = ends.map(({ frame }) => Math.floor(frame / PUFF_STEPS));
    expect(sizes).toContain(PUFF.cloud);
    expect(Math.min(...sizes)).toBe(PUFF.large);
    expect(Math.min(...ends.map(({ dx }) => dx))).toBeLessThan(-20);
    expect(Math.max(...ends.map(({ dx }) => dx))).toBeGreaterThan(20);
  });
});

describe('a feather', () => {
  const [falling] = BURSTS.shedOne;
  const { next: resting } = falling;

  it('starts over the point, comes down swaying both ways and ends on the floor', () => {
    const poses = SHARES.map((share) => poseAt(falling, share));
    expect(poses[0]?.dy).toBeLessThan(-10);
    expect(Math.abs(poses.at(-1)?.dy ?? 1)).toBe(0);
    for (const [index, pose] of poses.entries()) {expect(pose.dy).toBeGreaterThanOrEqual(poses[index - 1]?.dy ?? pose.dy);}
    expect(Math.min(...poses.map(({ dx }) => dx))).toBeLessThan(0);
    expect(Math.max(...poses.map(({ dx }) => dx))).toBeGreaterThan(0);
    expect(new Set(poses.map(({ frame }) => frame - FEATHER.yellow * 3))).toEqual(new Set(Object.values(TILT)));
  });

  it('then rests still for 5 seconds and fades', () => {
    if (!resting) {throw new Error('A falling feather comes to rest');}
    const at = (ms: number) => poseAt(resting, ms / resting.lifespan);
    expect(at(0)).toEqual({ frame: TILT.level, dx: 0, dy: 0, alpha: 1 });
    expect(at(FEATHER_REST_MS).alpha).toBe(1);
    expect(at((FEATHER_REST_MS + resting.lifespan) / 2).alpha).toBeCloseTo(0.5);
    expect(resting.lifespan).toBeGreaterThan(FEATHER_REST_MS);
  });

  it('is white from the goose and yellow from a duck, two of them for a poked one', () => {
    const colours = (burst: readonly Speck[]) => burst.map((speck) => Math.floor(poseAt(speck, 0).frame / 3));
    expect(colours(BURSTS.moult)).toEqual([FEATHER.white]);
    expect(colours(BURSTS.shedOne)).toEqual([FEATHER.yellow]);
    expect(colours(BURSTS.shedTwo)).toEqual([FEATHER.yellow, FEATHER.yellow]);
  });
});
