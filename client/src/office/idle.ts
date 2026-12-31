/**
 * What a person who stands still does on their own: they breathe, and now and then they look aside or stretch. It depends on the time and on a rhythm drawn at random, and on nothing that the person does or stops doing, so nobody can read anything from it.
 */
import type { Direction } from '@retroquack/shared';
import { noise } from './noise.ts';

export type Gesture = 'none' | 'lookLeft' | 'lookRight' | 'stretch';

export interface Rhythm {
  /** Where in its breath and in its gestures this person is at time 0. */
  offset: number;
  breathMs: number;
  seed: number;
}

const OFFSET_RANGE_MS = 1_000_000;
const SHORTEST_BREATH_MS = 2600;
const BREATH_SPREAD_MS = 1000;
/** How long the chest stays up in each breath. */
const BREATH_IN_MS = 900;
const SEEDS = 1_000_000;
/** One gesture starts in each cycle, within its first part, which leaves from 10 to 25 seconds between two. */
const CYCLE_MS = 17_500;
const JITTER_MS = 7_500;
const GESTURE_MS = 1200;
const GESTURES: readonly Gesture[] = ['lookLeft', 'lookRight', 'stretch'];

export function rhythmOf(random: () => number): Rhythm {
  return {
    offset: Math.floor(random() * OFFSET_RANGE_MS),
    breathMs: SHORTEST_BREATH_MS + Math.floor(random() * BREATH_SPREAD_MS),
    seed: Math.floor(random() * SEEDS),
  };
}

/** The frame of the standing pose: 1 while the breath is in. */
export function breathAt(time: number, { offset, breathMs }: Rhythm): 0 | 1 {
  return (time + offset) % breathMs < BREATH_IN_MS ? 1 : 0;
}

export function gestureAt(time: number, { offset, seed }: Rhythm): Gesture {
  const shifted = time + offset;
  const cycle = Math.floor(shifted / CYCLE_MS);
  const since = shifted - cycle * CYCLE_MS - Math.floor(noise(seed, cycle) * JITTER_MS);
  if (since < 0 || since >= GESTURE_MS) {return 'none';}
  return GESTURES[Math.floor(noise(cycle, seed) * GESTURES.length)] ?? 'none';
}

/** Where somebody who faces a way turns to when they look aside. From the side they look out of the office, since the back of the head would read as turning away. From behind they keep still: long hair hangs over the back, and a turned head would take it away. */
const ASIDE: Record<Direction, { lookLeft: Direction; lookRight: Direction }> = {
  down: { lookLeft: 'left', lookRight: 'right' },
  up: { lookLeft: 'up', lookRight: 'up' },
  left: { lookLeft: 'down', lookRight: 'down' },
  right: { lookLeft: 'down', lookRight: 'down' },
};

/** The way the standing pose faces during a gesture. */
export function glanceOf(facing: Direction, gesture: Gesture): Direction {
  return gesture === 'lookLeft' || gesture === 'lookRight' ? ASIDE[facing][gesture] : facing;
}
