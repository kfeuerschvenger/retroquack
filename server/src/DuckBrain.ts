import { FLOOR_BOUNDS, type DuckEvent, type Floor, type Point } from '@retroquack/shared';

/** What a duck does, without saying which one: whoever holds the brain knows that. */
export type DuckAct = Pick<DuckEvent, 'action'>;

const STROLL_SPEED = 62;
const DASH_SPEED = 170;
/** How far a dash and a stroll go, from the nearest to the furthest. */
const DASH_REACH = { nearest: 140, furthest: 320 };
const STROLL_REACH = { nearest: 50, furthest: 170 };
/** The mood is a roll between 0 and 1: below the first limit the duck dashes, below the second it strolls, below the third it quacks, and above it spins. */
const MOOD_LIMITS = { dash: 0.35, stroll: 0.75, quack: 0.88 };
/** The pause at the end of a walk: a fixed part and a random part. */
const PAUSE_AFTER_WALK = { base: 0.15, spread: 0.9 };
const QUACK_SECONDS = 0.9;
const SPIN_SECONDS = 1;
/** Time frozen in surprise after a poke, before it runs away. */
const STARTLED_SECONDS = 0.7;

/** Decides what one duck does, so that every browser shows the same duck. It strolls, dashes, quacks and spins, and it runs away when poked. */
export class DuckBrain {
  position: Point;
  private readonly floor: Pick<Floor, 'findPath'>;
  private readonly emit: (event: DuckAct) => void;
  private readonly random: () => number;
  private path: Point[] = [];
  private rest = 0.5;
  private speed = STROLL_SPEED;
  private startled = false;

  constructor(floor: Pick<Floor, 'findPath'>, at: Point, emit: (event: DuckAct) => void, random: () => number = Math.random) {
    this.floor = floor;
    this.position = at;
    this.emit = emit;
    this.random = random;
  }

  update(seconds: number): void {
    if (this.path.length > 0) {this.walk(this.speed * seconds);}
    else if ((this.rest -= seconds) <= 0) {this.decide();}
  }

  /** Scares the duck. A duck that is already scared does not react again, so a burst of clicks gives one quack. */
  poke(): void {
    if (this.startled) {return;}
    this.startled = true;
    this.path = [];
    this.rest = STARTLED_SECONDS;
    this.emit({ action: 'quack' });
  }

  /** Stops where it is. It decides again after a short pause. */
  halt(): void {
    this.path = [];
    this.startled = false;
    this.rest = PAUSE_AFTER_WALK.base;
  }

  /** Quacks and dashes away from whatever is at a point. */
  flee(from: Point): void {
    this.startled = false;
    const away = Math.atan2(this.position.y - from.y, this.position.x - from.x);
    this.go(DASH_SPEED, DASH_REACH.nearest, DASH_REACH.furthest, away);
    this.emit({ action: 'quack' });
  }

  private decide(): void {
    const mood = this.random();
    if (this.startled || mood < MOOD_LIMITS.dash) {this.go(DASH_SPEED, DASH_REACH.nearest, DASH_REACH.furthest);}
    else if (mood < MOOD_LIMITS.stroll) {this.go(STROLL_SPEED, STROLL_REACH.nearest, STROLL_REACH.furthest);}
    else if (mood < MOOD_LIMITS.quack) {this.perform('quack', QUACK_SECONDS);}
    else {this.perform('spin', SPIN_SECONDS);}
    this.startled = false;
  }

  private perform(action: DuckAct['action'], seconds: number): void {
    this.rest = seconds;
    this.emit({ action });
  }

  private go(speed: number, nearest: number, furthest: number, angle = this.random() * Math.PI * 2): void {
    const { left, top, right, bottom } = FLOOR_BOUNDS;
    const distance = nearest + this.random() * (furthest - nearest);
    this.speed = speed;
    this.rest = 0.2;
    this.path = this.floor.findPath(this.position, {
      x: Math.min(right, Math.max(left, this.position.x + Math.cos(angle) * distance)),
      y: Math.min(bottom, Math.max(top, this.position.y + Math.sin(angle) * distance)),
    });
  }

  private walk(step: number): void {
    const target = this.path[0];
    const dx = target.x - this.position.x;
    const dy = target.y - this.position.y;
    const distance = Math.hypot(dx, dy);
    if (distance > step) {
      this.position = { x: this.position.x + (dx / distance) * step, y: this.position.y + (dy / distance) * step };
      return;
    }
    this.position = target;
    this.path.shift();
    if (this.path.length === 0) {this.rest = PAUSE_AFTER_WALK.base + this.random() * PAUSE_AFTER_WALK.spread;}
  }
}
