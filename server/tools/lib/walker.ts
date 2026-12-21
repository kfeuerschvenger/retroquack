import { EMOTES, Floor, FLOOR_BOUNDS, MOVE_INTERVAL_MS, OBSTACLES, WALK_SPEED, type Point, type ServerMessages } from '@retroquack/shared';
import { pick, type Session } from './office.ts';

const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);

/** Chance of a reaction in each step, which is about one every ten seconds. */
export const EMOTE_CHANCE = MOVE_INTERVAL_MS / 10_000;

export interface WalkerOptions {
  /** Whether the person reacts now and then while they walk. */
  emotes?: boolean;
  /** Called with each position that is sent, at the moment it is sent. */
  onSend?: (position: Point) => void;
  /** Called when the room says that a step was not accepted. */
  onCorrect?: () => void;
}

/** A person who walks the way the client does: along a path, at the speed that the server allows, one step every `MOVE_INTERVAL_MS`. */
export class Walker {
  readonly session: Session;
  private position: Point;
  private path: Point[] = [];
  private readonly options: WalkerOptions;

  constructor(session: Session, options: WalkerOptions = {}) {
    this.session = session;
    this.options = options;
    const { x, y } = session.room.state.people.get(session.id)!;
    this.position = { x, y };
    session.room.onMessage('correct', (point: ServerMessages['correct']) => {
      options.onCorrect?.();
      this.position = point;
      this.path = [];
    });
  }

  get where(): Point {
    return this.position;
  }

  /** Whether the person has nowhere left to walk to. */
  get arrived(): boolean {
    return this.path.length === 0;
  }

  /** Sets the place that the person walks to next, around the furniture. */
  goTo(target: Point): void {
    this.path = floor.findPath(this.position, target);
  }

  /** Advances one step and reports it. With `wander`, a person without a place to go picks a new one anywhere on the floor. */
  step(wander = true): void {
    if (this.options.emotes && Math.random() < EMOTE_CHANCE) this.session.send('emote', { emote: pick(EMOTES) });
    if (this.path.length === 0) {
      if (!wander) return;
      const { left, right, top, bottom } = FLOOR_BOUNDS;
      this.path = floor.findPath(this.position, { x: left + Math.random() * (right - left), y: top + Math.random() * (bottom - top) });
    }
    let left = (WALK_SPEED * MOVE_INTERVAL_MS) / 1000;
    while (left > 0 && this.path.length > 0) {
      const target = this.path[0]!;
      const distance = Math.hypot(target.x - this.position.x, target.y - this.position.y);
      if (distance <= left) {
        this.position = target;
        this.path.shift();
      } else {
        const part = left / distance;
        this.position = { x: this.position.x + (target.x - this.position.x) * part, y: this.position.y + (target.y - this.position.y) * part };
      }
      left -= distance;
    }
    this.options.onSend?.(this.position);
    this.session.send('move', this.position);
  }
}
