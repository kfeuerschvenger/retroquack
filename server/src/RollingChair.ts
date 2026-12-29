import { BUMP_DISTANCE, BUMP_PAIR_MS, CHAIR_HOME, CHAIR_IDLE_HOME_MS, CHAIR_REACH, CHAIR_RIDE_MS, PLACES, VOTE_OPTIONS_MAX, voteZones, type OfficeRoomState, type Point } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';

/** How near the spot of an object a parked chair is in its way. */
const SPOT_CLEARANCE = 40;

/** Where people stand to use the other objects. */
const SPOTS: readonly Point[] = Object.entries(PLACES).flatMap(([id, { spot }]) => (id === 'chair' ? [] : [spot]));

const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

/** The floor of the vote zones with the gaps between them, at their widest, which is with the most options. */
const VOTE_FLOOR = voteZones(VOTE_OPTIONS_MAX).reduce((all, zone) => ({ ...all, width: zone.x + zone.width - all.x }));

const onVoteFloor = ({ x, y }: Point): boolean => x >= VOTE_FLOOR.x && x < VOTE_FLOOR.x + VOTE_FLOOR.width && y >= VOTE_FLOOR.y && y < VOTE_FLOOR.y + VOTE_FLOOR.height;

/** Whether a chair left at a point is in the way: on the floor where votes are held, or where people stand to use an object. */
export const parkedBadly = (point: Point): boolean => onVoteFloor(point) || SPOTS.some((spot) => distance(spot, point) < SPOT_CLEARANCE);

export interface RollingChairDeps {
  state: OfficeRoomState;
  chaos: ChaosDesk;
  now: () => number;
  /** The last position that the server accepted from a person. */
  positionOf: (session: string) => Point | undefined;
  /** Tells the room that the chair ran into somebody. */
  bump: (session: string) => void;
}

/**
 * The one rolling chair. Who rides it and where it is are in the room state, and the rest is kept here: when the ride ends, whom the rider bumped lately and since when the chair is free. The room-wide limit is that there is one rider.
 */
export class RollingChair {
  private readonly deps: RollingChairDeps;
  private rideEndsAt = 0;
  private freeSince = 0;
  /** Where the rider was at the last tick, so that only a chair that moves bumps. */
  private last: Point = CHAIR_HOME;
  /** Until when each pair of rider and person cannot bump again, by both session ids. */
  private readonly waits = new Map<string, number>();

  constructor(deps: RollingChairDeps) {
    this.deps = deps;
    deps.chaos.onQuiet(() => this.getOff());
  }

  /** Puts a person on the chair, when it is free and within their reach. It answers whether they got on. */
  getOn(session: string): boolean {
    const { chair, people } = this.deps.state;
    const at = this.deps.positionOf(session);
    const taken = chair.rider !== '' || !this.deps.chaos.allowed('chair');
    if (taken || !at || !people.has(session) || distance(at, chair) > CHAIR_REACH) {return false;}
    chair.rider = session;
    this.rideEndsAt = this.deps.now() + CHAIR_RIDE_MS;
    this.last = at;
    this.follow(at);
    return true;
  }

  /** The request of a person to get off, which only the rider can make. */
  dismount(session: string): void {
    if (this.deps.state.chair.rider === session) {this.getOff();}
  }

  /** Gets the rider off when they leave the office, and forgets their bumps. */
  leave(session: string): void {
    this.dismount(session);
    for (const pair of this.waits.keys()) {
      if (pair.split(':').includes(session)) {this.waits.delete(pair);}
    }
  }

  /** Moves a ridden chair with its rider and bumps whom it runs into, or ends a ride whose time is up. A free chair only goes home when it was left in the way. */
  tick(): void {
    const { rider } = this.deps.state.chair;
    if (rider === '') {
      this.goHome();
      return;
    }
    if (this.deps.now() >= this.rideEndsAt) {
      this.getOff();
      return;
    }
    const at = this.deps.positionOf(rider);
    if (!at) {return;}
    this.follow(at);
    if (at.x !== this.last.x || at.y !== this.last.y) {this.bumpAround(rider, at);}
    this.last = at;
  }

  /** One distance to each other person, which is cheap for the only rider there is. */
  private bumpAround(rider: string, at: Point): void {
    const now = this.deps.now();
    for (const [session, person] of this.deps.state.people) {
      const other = session === rider || !person.online ? undefined : this.deps.positionOf(session);
      const pair = `${rider}:${session}`;
      if (other && distance(at, other) < BUMP_DISTANCE && now >= (this.waits.get(pair) ?? 0)) {
        this.waits.set(pair, now + BUMP_PAIR_MS);
        this.deps.bump(session);
      }
    }
  }

  private follow({ x, y }: Point): void {
    const { chair } = this.deps.state;
    chair.x = Math.round(x);
    chair.y = Math.round(y);
  }

  /** The chair stays where it was left. */
  private getOff(): void {
    const { chair } = this.deps.state;
    if (chair.rider === '') {return;}
    const at = this.deps.positionOf(chair.rider);
    if (at) {this.follow(at);}
    chair.rider = '';
    this.freeSince = this.deps.now();
  }

  /** A chair that was left in the way rolls home after a while. */
  private goHome(): void {
    const { chair } = this.deps.state;
    if (this.deps.now() >= this.freeSince + CHAIR_IDLE_HOME_MS && parkedBadly(chair)) {this.follow(CHAIR_HOME);}
  }
}
