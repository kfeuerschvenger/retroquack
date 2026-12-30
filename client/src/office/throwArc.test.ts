import { THROW_FLIGHT_MS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { arcPoint, isFresh, POP, throwPose, type Flight, type ThrowPose } from './throwArc.ts';

const FROM = { x: 0, y: 200 };
const TO = { x: 200, y: 200 };
const CHEST = { x: 200, y: 170 };
const ON_FLOOR = { at: TO, floor: TO };
const ON_BODY = { at: CHEST, floor: TO };

const tomato: Flight = { kind: 'tomato', from: FROM, to: TO, hit: null, mark: 1 };
const paper: Flight = { ...tomato, kind: 'paper' };
const after = (since: number) => THROW_FLIGHT_MS + since;

/** The stages that a throw goes through, each with the time since it landed at which it begins. */
function stages(flight: Flight, aim = ON_FLOOR): [number, string][] {
  const seen: [number, string][] = [];
  for (let since = 0; since <= 500; since += 10) {
    const pose = throwPose(flight, aim, after(since), false);
    const name = pose.stage === 'pop' ? `pop ${pose.step}` : pose.stage;
    if (name !== seen.at(-1)?.[1]) {seen.push([since, name]);}
  }
  return seen;
}

const inAir = (pose: ThrowPose) => (pose.stage === 'air' ? pose : expect.fail(`not in the air: ${pose.stage}`));

describe('the arc of a throw', () => {
  it('leaves the hand, rises and lands on the point', () => {
    expect(arcPoint(FROM, TO, 0)).toEqual({ x: 0, y: 170 });
    expect(arcPoint(FROM, TO, 1)).toEqual({ x: 200, y: 200 });
    expect(arcPoint(FROM, TO, 0.5)).toEqual({ x: 100, y: 135 });
  });

  it('turns through four frames over a shadow that runs along the floor under it', () => {
    const poses = [0, 80, 160, 240, 320].map((age) => inAir(throwPose(tomato, ON_FLOOR, age, false)));
    expect(poses.map(({ turn }) => turn)).toEqual([0, 1, 2, 3, 0]);
    const middle = inAir(throwPose(tomato, ON_FLOOR, THROW_FLIGHT_MS / 2, false));
    expect(middle.floor).toEqual({ x: 100, y: 200 });
    expect(middle.y).toBe(135);
  });
});

describe('a tomato that lands', () => {
  it('squashes, bursts and lies wet before its mark shows', () => {
    expect(stages(tomato)).toEqual([[0, `pop ${POP.squash}`], [60, `pop ${POP.burst}`], [140, `pop ${POP.spread}`], [240, 'done']]);
  });

  it('takes the burst with who it hits, and lies wet on no floor where it leaves no mark', () => {
    const popped = [[0, 'pop 0'], [60, 'pop 1'], [140, 'done']];
    expect(stages({ ...tomato, hit: 'luis' }, ON_BODY)).toEqual(popped);
    expect(stages({ ...tomato, mark: null })).toEqual(popped);
  });
});

describe('a ball of paper that lands', () => {
  it('bounces twice on the way it was going, gives way and rests where its mark lies', () => {
    expect(stages(paper)).toEqual([[0, 'air'], [300, 'settle'], [400, 'done']]);
    const high = inAir(throwPose(paper, ON_FLOOR, after(90), false));
    expect([high.x, high.y, high.floor]).toEqual([204, 189, { x: 204, y: 200 }]);
    expect(inAir(throwPose(paper, ON_FLOOR, after(299), false)).x).toBe(212);
    expect(throwPose(paper, ON_FLOOR, after(350), false)).toEqual({ stage: 'settle', x: 212, y: 200 });
  });

  it('falls from the chest of who it hits', () => {
    expect(inAir(throwPose({ ...paper, hit: 'luis' }, ON_BODY, after(0), false))).toMatchObject({ x: 200, y: 170, floor: TO });
  });

  it('does not give way where it leaves no mark', () => {
    expect(stages({ ...paper, mark: null })).toEqual([[0, 'air'], [300, 'done']]);
  });
});

describe('with reduced motion', () => {
  it('a throw shows nothing, and is over when it would have landed', () => {
    for (const flight of [tomato, paper]) {
      expect(throwPose(flight, ON_FLOOR, 0, true)).toEqual({ stage: 'unseen' });
      expect(throwPose(flight, ON_FLOOR, after(0), true)).toEqual({ stage: 'done' });
    }
  });
});

describe('an impact', () => {
  it('shows when its landing is seen in time, and not long after', () => {
    expect([after(-1), after(0), after(149), after(150), after(60_000)].map(isFresh)).toEqual([false, true, true, false, false]);
  });
});
