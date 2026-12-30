/**
 * What somebody who moves raises behind them, decided from how far they went, how long it took and how they are. Without Phaser: each trail is told where its owner is on every frame, and calls `emit` for what that frame raises. Nothing here allocates on a frame.
 */
import type { Burst } from './particleKinds.ts';
import type { OfficeFrame } from './officeSheet.ts';
import { RUNNING_CUPS } from './stance.ts';

export type Emit = (burst: Burst, x: number, y: number) => void;

/** A frame that took longer comes after a pause, such as a hidden tab. */
const PAUSE_SECONDS = 0.2;
/** Nothing in the office goes this fast, in pixels per second, so a longer move is a jump: a correction or updates that arrive late. */
const JUMP_SPEED = 600;

/** How far behind the feet a puff is born, along the way and up or down, and how far to the side of a walk towards or away from the view, so that the body does not cover it. */
const BEHIND = { x: 9, y: 5 };
/** A duck is half as long as a person, so what it raises is born closer to its feet. */
const DUCK_BEHIND = 7;
const FOOT_APART = 9;
/** The distance between two puffs of the wheels of the chair, of a dashing duck and of the goose, and between two feathers of the goose. */
const WHEEL_SPACING = 10;
const DUCK_SPACING = 9;
const GOOSE_SPACING = 24;
const MOULT_SPACING = 280;

/** A duck strolls at 62 and dashes at 170 pixels per second, so anything over this is a dash. */
const DASH_SPEED = 110;
/** How long a duck has to be fast to count as dashing, and slow to count as done, which holds off the jitter of the updates. */
const DASH_AFTER_SECONDS = 0.06;
const CALM_AFTER_SECONDS = 0.15;
/**
 * A poked duck quacks, stays startled for 0.7 s and then dashes, while a duck that quacks on its own rests 0.9 s before it may dash (`DuckBrain` on the server). A dash is seen 0.1 to 0.2 s after that rest, for the tick that moves it, the next update and the delay of `Track`. So a poked dash shows 0.8 to 0.93 s after the quack and a spontaneous one from 1.02 s on. A duck that the goose scares dashes at once.
 */
const POKE_DELAY_SECONDS = { least: 0.7, most: 0.97 };
/** On one coffee a step is about 51 pixels, so this lets every second landing through, also when a turn starts the walk again on a landing. */
const SCUFF_SPACING = 76;
/** The goose charges at 330 pixels per second. */
const CHARGE_SPEED = 150;

/** The step of each animation on which each foot lands, by whether it is seen from a side or from the front or the back. */
const LANDINGS = {
  walk: { side: { one: 1, other: 5 }, front: { one: 3, other: 7 } },
  run: { side: { one: 1, other: 5 }, front: { one: 1, other: 5 } },
} as const;

/** How far something went since the last frame, and which way. */
class Odometer {
  private x = Number.NaN;
  private y = Number.NaN;
  headingX = 0;
  headingY = 0;

  /** The distance covered, or -1 for the first frame and after a jump or a pause, which raise nothing. */
  travel(x: number, y: number, seconds: number): number {
    const dx = x - this.x;
    const dy = y - this.y;
    this.x = x;
    this.y = y;
    const distance = Math.hypot(dx, dy);
    if (Number.isNaN(distance) || seconds >= PAUSE_SECONDS || distance > JUMP_SPEED * seconds) {return -1;}
    if (distance > 0) {
      this.headingX = dx / distance;
      this.headingY = dy / distance;
    }
    return distance;
  }
}

/** Counts off a distance in equal stretches. */
class Spacing {
  private covered = 0;
  private readonly length: number;

  constructor(length: number) {
    this.length = length;
  }

  /** Whether another stretch is complete. */
  add(distance: number): boolean {
    this.covered += distance;
    if (this.covered < this.length) {return false;}
    this.covered %= this.length;
    return true;
  }

  reset(): void {
    this.covered = 0;
  }
}

/** A person at a moment. */
export interface PersonMotion {
  x: number;
  y: number;
  seconds: number;
  cups: number;
  seated: boolean;
  /** Whether the person is drawn over the floor, which raises no dust. */
  floating: boolean;
  /** The frame that shows, or null while the character is not drawn yet. */
  frame: OfficeFrame | null;
}

/** Which foot lands on a frame, 1 for one and -1 for the other, or 0 when none does. */
function footOf({ animation, direction, step }: OfficeFrame): number {
  if (animation !== 'walk' && animation !== 'run') {return 0;}
  const view = direction === 'left' || direction === 'right' ? 'side' : 'front';
  const { one, other } = LANDINGS[animation][view];
  if (step === one) {return 1;}
  return step === other ? -1 : 0;
}

/** Walkers raise nothing, one coffee a puff every two steps, more a puff on each step, and the chair a trail from its wheels. */
export class PersonTrail {
  private readonly odometer = new Odometer();
  private readonly wheels = new Spacing(WHEEL_SPACING);
  private shown: OfficeFrame | null = null;
  /** How far the person went since the last puff of a walker. */
  private sinceScuff = SCUFF_SPACING;

  follow({ x, y, seconds, cups, seated, floating, frame }: PersonMotion, emit: Emit): void {
    const distance = this.odometer.travel(x, y, seconds);
    // A frame stays for several updates, and a foot lands on the first of them only.
    const landed = frame === this.shown ? null : frame;
    this.shown = frame;
    if (distance <= 0 || floating) {return;}
    if (seated) {
      if (this.wheels.add(distance)) {this.behind(emit, 'wheel', x, y, 0);}
      return;
    }
    this.sinceScuff += distance;
    const foot = landed ? footOf(landed) : 0;
    if (foot !== 0) {this.step(x, y, cups, foot, emit);}
  }

  /** What a foot that lands raises, by the cups of its owner. */
  private step(x: number, y: number, cups: number, foot: number, emit: Emit): void {
    if (cups >= RUNNING_CUPS) {
      this.behind(emit, 'step', x, y, foot);
    } else if (cups > 0 && this.sinceScuff >= SCUFF_SPACING) {
      this.sinceScuff = 0;
      this.behind(emit, 'scuff', x, y, foot);
    }
  }

  /** Raises something behind the feet, to the side of the foot that landed when the walk goes up or down the screen. */
  private behind(emit: Emit, burst: Burst, x: number, y: number, foot: number): void {
    const { headingX, headingY } = this.odometer;
    const aside = Math.abs(headingY) > Math.abs(headingX) ? foot * FOOT_APART : 0;
    emit(burst, Math.round(x - headingX * BEHIND.x + aside), Math.round(y - headingY * BEHIND.y));
  }
}

/** A dashing duck raises quick puffs, and sheds a feather as it takes off, or two when it was poked. */
export class DuckTrail {
  private readonly odometer = new Odometer();
  private readonly steps = new Spacing(DUCK_SPACING);
  private sinceQuack = Number.POSITIVE_INFINITY;
  private fast = 0;
  private slow = 0;
  private dashing = false;

  quacked(): void {
    this.sinceQuack = 0;
  }

  follow(x: number, y: number, seconds: number, floating: boolean, emit: Emit): void {
    this.sinceQuack += seconds;
    const distance = this.odometer.travel(x, y, seconds);
    if (distance < 0) {return;}
    this.judge(x, y, distance, seconds, emit);
    if (this.dashing && !floating && this.steps.add(distance)) {
      const { headingX, headingY } = this.odometer;
      emit('scamper', Math.round(x - headingX * DUCK_BEHIND), Math.round(y - headingY * BEHIND.y));
    }
  }

  /** Tells whether it dashes from its speed, and sheds as it starts to. */
  private judge(x: number, y: number, distance: number, seconds: number, emit: Emit): void {
    if (distance <= DASH_SPEED * seconds) {
      this.fast = 0;
      this.slow += seconds;
      if (this.slow >= CALM_AFTER_SECONDS) {this.dashing = false;}
      return;
    }
    this.slow = 0;
    this.fast += seconds;
    if (this.dashing || this.fast < DASH_AFTER_SECONDS) {return;}
    this.dashing = true;
    const started = this.sinceQuack - this.fast;
    const poked = started >= POKE_DELAY_SECONDS.least && started <= POKE_DELAY_SECONDS.most;
    emit(poked ? 'shedTwo' : 'shedOne', x, y);
  }
}

/** The charging goose raises heavy dust and now and then loses a feather. */
export class GooseTrail {
  private readonly odometer = new Odometer();
  private readonly steps = new Spacing(GOOSE_SPACING);
  private readonly moults = new Spacing(MOULT_SPACING);

  follow(x: number, y: number, seconds: number, floating: boolean, emit: Emit): void {
    const distance = this.odometer.travel(x, y, seconds);
    if (distance <= CHARGE_SPEED * seconds) {return;}
    const { headingX, headingY } = this.odometer;
    const backX = Math.round(x - headingX * BEHIND.x * 2);
    const backY = Math.round(y - headingY * BEHIND.y * 2);
    if (!floating && this.steps.add(distance)) {emit('stomp', backX, backY);}
    if (this.moults.add(distance)) {emit('moult', backX, backY);}
  }
}
