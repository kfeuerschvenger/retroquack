import { PATCH_INTERVAL_MS, type Point } from '@retroquack/shared';

/** How far in the past other people are drawn. Two updates fit in it, so a late one does not stop anybody. */
const DELAY_MS = PATCH_INTERVAL_MS * 2;
/** A longer silence means that nobody moved, not that the updates are late. */
const PAUSE_INTERVALS = 2.5;
const PAUSE_MS = PATCH_INTERVAL_MS * PAUSE_INTERVALS;
const HISTORY = 20;

interface Sample extends Point {
  time: number;
}

/** Turns the positions that arrive a few times per second into a smooth movement. */
export class Track {
  private samples: Sample[];

  constructor({ x, y }: Point) {
    this.samples = [{ x, y, time: -Infinity }];
  }

  /** The newest sample. A track is born with one and never drops its newest. */
  private latest(): Sample {
    const last = this.samples.at(-1);
    if (!last) {
      throw new Error('A track always holds a sample');
    }
    return last;
  }

  /** Adds a position when it is new. */
  push({ x, y }: Point, time: number): void {
    const last = this.latest();
    if (last.x === x && last.y === y) {return;}
    // After a pause, the walk starts now and not when the last update came.
    if (time - last.time > PAUSE_MS) {this.samples.push({ x: last.x, y: last.y, time: time - PATCH_INTERVAL_MS });}
    this.samples.push({ x, y, time });
    this.samples = this.samples.slice(-HISTORY);
  }

  at(time: number): Point {
    const moment = time - DELAY_MS;
    const next = this.samples.findIndex((sample) => sample.time > moment);
    if (next < 0) {return this.latest();}
    if (next === 0) {return this.samples[0];}
    const from = this.samples[next - 1];
    const to = this.samples[next];
    // The very first sample has no time of its own, and whoever is in it has not moved yet.
    if (from.time === -Infinity) {return from;}
    const progress = (moment - from.time) / (to.time - from.time);
    return { x: from.x + (to.x - from.x) * progress, y: from.y + (to.y - from.y) * progress };
  }
}
