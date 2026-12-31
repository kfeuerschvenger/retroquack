import { canThrowAt, restPoint, THROW_FLIGHT_MS, THROW_HIT_DISTANCE, THROW_IN_FLIGHT_MAX, type OfficeRoomState, type Point, type ServerMessages, type ThrowKind } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';
import type { FloorMarks, Landing } from './FloorMarks.ts';

export interface ThrowablesDeps {
  state: OfficeRoomState;
  chaos: ChaosDesk;
  marks: FloorMarks;
  now: () => number;
  /** The last position that the server accepted from a person. */
  positionOf: (session: string) => Point | undefined;
  /** Told where each throw comes down. */
  landed: (at: Point) => void;
}

const rounded = ({ x, y }: Point): Point => ({ x: Math.round(x), y: Math.round(y) });

/** A throw in the air: when it lands, and the mark that it then leaves, if any. */
interface Flight {
  landsAt: number;
  at: Point;
  mark: Landing | null;
}

/**
 * The paper balls and rubber tomatoes. A throw is decided the moment it leaves the hand, from the positions that the server accepted. It reaches the room state only when it lands, as a mark on the floor, so what is cut in the air leaves none.
 */
export class Throwables {
  private readonly deps: ThrowablesDeps;
  private inFlight: Flight[] = [];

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
    this.tick();
    if (this.inFlight.length >= THROW_IN_FLIGHT_MAX) {return null;}
    const from = rounded(at);
    const to = rounded(target);
    const mark = this.deps.marks.reserve(kind, restPoint(kind, from, to));
    this.inFlight.push({ landsAt: this.deps.now() + THROW_FLIGHT_MS, at: to, mark });
    return { thrower: session, kind, from, to, hit: this.hitAt(session, to), mark: mark?.id ?? null };
  }

  /** Lands the throws whose time is up, each leaving its mark unless the room turned quiet for throws while it flew. */
  tick(): void {
    const now = this.deps.now();
    while (this.inFlight.length > 0 && this.inFlight[0].landsAt <= now) {
      const { at: place, mark } = this.inFlight.shift() as Flight;
      if (!this.deps.chaos.allowed('throwable')) {continue;}
      this.deps.landed(place);
      if (mark) {this.deps.marks.add(mark);}
    }
  }

  /** Takes every mark off the floor, together with the throws that would still leave one. */
  clear(): void {
    this.inFlight = [];
    this.deps.marks.clear();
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
