import { canThrowAt, THROW_FLIGHT_MS, THROW_HIT_DISTANCE, THROW_IN_FLIGHT_MAX, type OfficeRoomState, type Point, type ServerMessages, type ThrowKind } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';

export interface ThrowablesDeps {
  state: OfficeRoomState;
  chaos: ChaosDesk;
  now: () => number;
  /** The last position that the server accepted from a person. */
  positionOf: (session: string) => Point | undefined;
}

const rounded = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });

/**
 * The paper balls and rubber tomatoes. A throw is decided the moment it leaves the hand, from the positions that the server accepted, and nothing of it stays in the room state. All that is kept is until when each one is in the air, for the cap of the room.
 */
export class Throwables {
  private readonly deps: ThrowablesDeps;
  /** When each throw in the air lands. */
  private inFlight: number[] = [];

  constructor(deps: ThrowablesDeps) {
    this.deps = deps;
    deps.chaos.onQuiet(() => {
      this.inFlight = [];
    });
  }

  /** Throws from where a person stands to a point of the floor. It answers what the room is to be told, or null when the throw is refused. */
  launch(session: string, kind: ThrowKind, target: Point): ServerMessages['thrown'] | null {
    const at = this.deps.positionOf(session);
    if (!at || !this.deps.state.people.has(session) || !this.deps.chaos.allowed('throwable') || !canThrowAt(at, target)) {return null;}
    const now = this.deps.now();
    this.inFlight = this.inFlight.filter((landsAt) => landsAt > now);
    if (this.inFlight.length >= THROW_IN_FLIGHT_MAX) {return null;}
    this.inFlight.push(now + THROW_FLIGHT_MS);
    const to = rounded(target);
    return { thrower: session, kind, from: rounded(at), to, hit: this.hitAt(session, to) };
  }

  /** The nearest online person within the hit distance of a landing point, never the thrower. Of two at the same distance, the one who entered first is hit. */
  private hitAt(thrower: string, point: Point): string | null {
    let hit: string | null = null;
    let best = Number.POSITIVE_INFINITY;
    for (const [session, person] of this.deps.state.people) {
      const at = session === thrower || !person.online ? undefined : this.deps.positionOf(session);
      if (!at) {continue;}
      const distance = Math.hypot(at.x - point.x, at.y - point.y);
      if (distance <= THROW_HIT_DISTANCE && distance < best) {
        hit = session;
        best = distance;
      }
    }
    return hit;
  }
}
