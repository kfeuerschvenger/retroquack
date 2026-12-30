import { describe, expect, it } from 'vitest';
import type { OfficeFrame } from './officeSheet.ts';
import type { Burst } from './particleKinds.ts';
import { DuckTrail, GooseTrail, PersonTrail, type Emit, type PersonMotion } from './trails.ts';

/** One frame of the screen at 60 Hz. */
const TICK = 1 / 60;

function recorder() {
  const raised: { burst: Burst; x: number; y: number }[] = [];
  const emit: Emit = (burst, x, y) => raised.push({ burst, x, y });
  const bursts = () => raised.map(({ burst }) => burst);
  const count = (wanted: Burst) => bursts().filter((burst) => burst === wanted).length;
  return { raised, emit, bursts, count };
}

interface Walk {
  cups?: number;
  seated?: boolean;
  floating?: boolean;
  direction?: OfficeFrame['direction'];
}

/** Somebody who crosses the floor for two full cycles of the animation that their cups play. */
function walk({ cups = 0, seated = false, floating = false, direction = 'right' }: Walk) {
  const trail = new PersonTrail();
  const seen = recorder();
  const running = cups >= 2;
  const animation = running ? 'run' : 'walk';
  const steps = running ? [0, 1, 2, 3, 4, 5, 6, 7] : [2, 3, 4, 5, 6, 7, 8, 1];
  const frames = steps.map((step): OfficeFrame => ({ animation, direction, step }));
  // Each frame of the animation stays for three updates, in which its owner goes as far as at their speed.
  const stride = (running ? 7 : 12.7) / 3;
  for (let update = 0; update < 2 * 3 * frames.length; update += 1) {
    const along = 100 + update * stride;
    const motion: PersonMotion = { x: direction === 'right' ? along : 100, y: direction === 'down' ? along : 300, seconds: TICK, cups, seated, floating, frame: frames[Math.floor(update / 3) % frames.length] ?? null };
    trail.follow(motion, seen.emit);
  }
  return seen;
}

describe('the trail of a person', () => {
  it('is nothing for somebody who walks', () => {
    expect(walk({ cups: 0 }).raised).toEqual([]);
  });

  it('is a small puff every two steps on one coffee', () => {
    expect(walk({ cups: 1 }).bursts()).toEqual(['scuff', 'scuff']);
  });

  it.each([2, 3])('is a puff on each step on %i coffees', (cups) => {
    expect(walk({ cups }).bursts()).toEqual(['step', 'step', 'step', 'step']);
  });

  it.each([{ cups: 1, most: 4, least: 3 }, { cups: 0, most: 0, least: 0 }])('keeps the rhythm of every two steps through turns, on $cups cups', ({ cups, most, least }) => {
    const trail = new PersonTrail();
    const seen = recorder();
    let x = 300;
    // Turns every five frames, which starts the walk again on its first step, a landing in the side views. It goes 254 pixels.
    for (let update = 0; update < 60; update += 1) {
      const heading = Math.floor(update / 15) % 2 === 0 ? 'right' : 'left';
      x += (heading === 'right' ? 1 : -1) * (12.7 / 3);
      const step = 1 + Math.floor((update % 15) / 3);
      trail.follow({ x, y: 300, seconds: TICK, cups, seated: false, floating: false, frame: { animation: 'walk', direction: heading, step } }, seen.emit);
    }
    expect(seen.count('scuff')).toBeLessThanOrEqual(most);
    expect(seen.count('scuff')).toBeGreaterThanOrEqual(least);
  });

  it.each(['right', 'down'] as const)('raises it behind the feet on the way %s', (direction) => {
    const [first] = walk({ cups: 3, direction }).raised;
    if (direction === 'right') {
      expect(first?.x).toBeLessThan(110);
      expect(first?.y).toBe(300);
    } else {
      expect(first?.y).toBeLessThan(110);
      // To the side of the foot, where the body does not cover it.
      expect(first?.x).not.toBe(100);
    }
  });

  it('is a trail from the wheels on the chair, whatever the cups', () => {
    const bursts = walk({ cups: 3, seated: true }).bursts();
    expect(bursts.length).toBeGreaterThan(4);
    expect(new Set(bursts)).toEqual(new Set(['wheel']));
  });

  it.each([{ cups: 3 }, { seated: true }])('is nothing under somebody who floats: %o', (posture) => {
    expect(walk({ ...posture, floating: true }).raised).toEqual([]);
  });

  it('is nothing while somebody stands, on a chair or not', () => {
    const trail = new PersonTrail();
    const seen = recorder();
    for (const seated of [false, true]) {
      for (let step = 0; step < 8; step += 1) {trail.follow({ x: 100, y: 300, seconds: TICK, cups: 3, seated, floating: false, frame: { animation: 'run', direction: 'left', step } }, seen.emit);}
    }
    expect(seen.raised).toEqual([]);
  });

  it.each([
    { name: 'somebody who has just come in', from: null, seconds: TICK },
    { name: 'a correction or updates that arrive late', from: { x: 100, y: 300 }, seconds: TICK },
    { name: 'a tab that comes back', from: { x: 498, y: 300 }, seconds: 0.25 },
  ])('leaves no burst and no line for $name', ({ from, seconds }) => {
    const trail = new PersonTrail();
    const seen = recorder();
    const at = (x: number, step: number, elapsed: number): PersonMotion => ({ x, y: 300, seconds: elapsed, cups: 3, seated: true, floating: false, frame: { animation: 'run', direction: 'right', step } });
    if (from) {trail.follow(at(from.x, 0, TICK), seen.emit);}
    trail.follow({ ...at(500, 1, seconds), seated: from?.x === 498 }, seen.emit);
    expect(seen.raised).toEqual([]);
  });
});

/** A duck that moves along the floor at a speed for a time. */
function mover(follow: (x: number, seconds: number) => void) {
  let x = 100;
  return (speed: number, seconds: number) => {
    for (let elapsed = 0; elapsed < seconds - TICK / 2; elapsed += TICK) {
      x += speed * TICK;
      follow(x, TICK);
    }
  };
}

function duck() {
  const trail = new DuckTrail();
  const seen = recorder();
  let floating = false;
  const move = mover((x, seconds) => trail.follow(x, 300, seconds, floating, seen.emit));
  return { trail, seen, move, float: () => (floating = true) };
}

describe('the trail of a duck', () => {
  it('is nothing for a stroll', () => {
    const { seen, move } = duck();
    move(62, 2);
    expect(seen.raised).toEqual([]);
  });

  it('is one feather as it takes off and quick puffs while it dashes', () => {
    const { seen, move } = duck();
    move(0, 0.5);
    move(170, 1);
    expect(seen.count('shedOne')).toBe(1);
    expect(seen.count('shedTwo')).toBe(0);
    expect(seen.count('scamper')).toBeGreaterThanOrEqual(10);
    expect(seen.bursts()[0]).toBe('shedOne');
  });

  it('sheds two feathers when it was poked, which is a quack and a moment of surprise before the dash', () => {
    const { trail, seen, move } = duck();
    move(0, 0.2);
    trail.quacked();
    move(0, 0.85);
    move(170, 0.5);
    expect(seen.count('shedTwo')).toBe(1);
    expect(seen.count('shedOne')).toBe(0);
  });

  it.each([{ name: 'that the goose scares', wait: 0.1 }, { name: 'that quacked on its own and dashes as soon as it may', wait: 1.016 }, { name: 'that quacked long ago', wait: 3 }])('sheds one feather for a duck $name', ({ wait }) => {
    const { trail, seen, move } = duck();
    move(0, 0.2);
    trail.quacked();
    move(0, wait);
    move(170, 0.5);
    expect(seen.count('shedOne')).toBe(1);
    expect(seen.count('shedTwo')).toBe(0);
  });

  it.each([0.8, 0.93])('takes a dash %s s after a quack for a poke', (wait) => {
    const { trail, seen, move } = duck();
    move(0, 0.2);
    trail.quacked();
    move(0, wait);
    move(170, 0.5);
    expect(seen.count('shedTwo')).toBe(1);
  });

  it('holds a dash through a short hitch of the updates, and ignores a single fast one', () => {
    const { seen, move } = duck();
    move(62, 0.5);
    move(200, TICK);
    move(62, 0.5);
    expect(seen.raised).toEqual([]);
    move(170, 0.4);
    move(0, 0.05);
    move(170, 0.4);
    expect(seen.count('shedOne')).toBe(1);
  });

  it('sheds again on the next dash', () => {
    const { seen, move } = duck();
    move(0, 0.1);
    move(170, 0.4);
    move(0, 0.5);
    move(170, 0.4);
    expect(seen.count('shedOne')).toBe(2);
  });

  it('raises no dust while it floats, and still sheds', () => {
    const { seen, move, float } = duck();
    float();
    move(0, 0.1);
    move(170, 1);
    expect(seen.bursts()).toEqual(['shedOne']);
  });
});

function goose(floating = false) {
  const trail = new GooseTrail();
  const seen = recorder();
  const move = mover((x, seconds) => trail.follow(x, 300, seconds, floating, seen.emit));
  return { seen, move };
}

describe('the trail of the goose', () => {
  it('is heavy dust and now and then a feather while it charges', () => {
    const { seen, move } = goose();
    move(330, 2);
    expect(seen.count('stomp')).toBeGreaterThan(20);
    expect(seen.count('moult')).toBe(2);
  });

  it('is nothing while it honks where it is', () => {
    const { seen, move } = goose();
    move(0, 2);
    expect(seen.raised).toEqual([]);
  });

  it('has no dust while it floats', () => {
    const { seen, move } = goose(true);
    move(330, 2);
    expect(seen.count('stomp')).toBe(0);
  });
});
