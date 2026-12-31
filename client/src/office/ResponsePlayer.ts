import type { ObjectId } from '../bridge/officeBridge.ts';
import { RESPONSES, type ExtraName, type ResponseName, type ResponseRow, type Step, type Track } from './responses.ts';

/** What the player moves and changes of an object. */
export interface Posed {
  pose: (step: Step, sheet?: string) => void;
  rest: () => void;
}

/** A picture next to an object, which shows while it has a step. */
export interface Prop {
  show: (step: Step) => void;
  hide: () => void;
}

export interface Stage {
  object: (id: ObjectId) => Posed;
  extra: (id: ObjectId, name: ExtraName) => Prop;
}

interface Run {
  tracks: readonly Track[];
  since: number;
  reduced: boolean;
}

const lengthOf = ({ delay = 0, steps }: Track): number => steps.reduce((total, { ms }) => total + ms, delay);

/** The step of a track at a time from its start, or null before it and after it. */
function stepAt({ delay = 0, steps }: Track, elapsed: number): Step | null {
  let end = delay;
  if (elapsed < end) {return null;}
  for (const step of steps) {
    end += step.ms;
    if (elapsed < end) {return step;}
  }
  return null;
}

/** Plays the responses of the objects, one at a time for each object. */
export class ResponsePlayer {
  private readonly running = new Map<ObjectId, Run>();
  private readonly stage: Stage;

  constructor(stage: Stage) {
    this.stage = stage;
  }

  /** Starts a response at once, in place of the one that the object was playing. A hidden tab plays nothing, or it would show on the way back. */
  play(id: ObjectId, name: ResponseName, now: number, reduced: boolean): void {
    if (document.hidden) {return;}
    this.end(id);
    const row: ResponseRow = RESPONSES[name];
    const run = { tracks: reduced ? row.still : row.tracks, since: now, reduced };
    this.running.set(id, run);
    this.draw(id, run, now);
  }

  /** Brings every response to this moment. One that is over, or that was started under the other setting of the animations, is put away. */
  update(now: number, reduced: boolean): void {
    for (const [id, run] of this.running) {
      const over = run.tracks.every((track) => now - run.since >= lengthOf(track));
      if (over || run.reduced !== reduced) {this.end(id);}
      else {this.draw(id, run, now);}
    }
  }

  private draw(id: ObjectId, { tracks, since }: Run, now: number): void {
    for (const track of tracks) {
      const step = stepAt(track, now - since);
      if (track.extra) {this.drawExtra(id, track.extra, step);}
      else if (step) {this.stage.object(id).pose(step, track.sheet);}
    }
  }

  private drawExtra(id: ObjectId, name: ExtraName, step: Step | null): void {
    const prop = this.stage.extra(id, name);
    if (step) {prop.show(step);}
    else {prop.hide();}
  }

  private end(id: ObjectId): void {
    for (const { extra } of this.running.get(id)?.tracks ?? []) {
      if (extra) {this.stage.extra(id, extra).hide();}
      else {this.stage.object(id).rest();}
    }
    this.running.delete(id);
  }
}
