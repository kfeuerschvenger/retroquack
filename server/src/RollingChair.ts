import { BUMP_DISTANCE, BUMP_PAIR_MS, CHAIR_IDLE_HOME_MS, CHAIR_REACH, CHAIR_RIDE_MS, isChairId, PLACES, VOTE_OPTIONS_MAX, voteZones, type ChairState, type OfficeRoomState, type Point } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';

/** How near the spot of an object a parked chair is in its way. */
const SPOT_CLEARANCE = 40;

/** Where people stand to use the other objects. The chairs are not among them, since one chair is never in the way of itself. */
const SPOTS: readonly Point[] = Object.entries(PLACES).flatMap(([id, { spot }]) => (isChairId(id) ? [] : [spot]));

export const distance = (a: Point, b: Point): number => Math.hypot(a.x - b.x, a.y - b.y);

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
  /** Tells the room that a chair ran into somebody. */
  bump: (session: string) => void;
}

/** What one chair needs of its own. */
export interface RollingChairSetup {
  /** Its part of the room state, which says who rides it and where it is. */
  seat: ChairState;
  home: Point;
  /** The home that it can roll to, its own unless another chair takes it. */
  freeHome: () => Point | undefined;
}

/**
 * One rolling chair. Who rides it and where it is are in the room state, and the rest is kept here: when the ride ends, whom the rider bumped lately and since when the chair is free. It has one rider at most. That a person rides one chair at a time is up to whoever owns the chairs.
 */
export class RollingChair {
  private readonly deps: RollingChairDeps;
  private readonly seat: ChairState;
  private readonly freeHome: () => Point | undefined;
  private rideEndsAt = 0;
  private freeSince = 0;
  /** Where the rider was at the last tick, so that only a chair that moves bumps. */
  private last: Point;
  /** Until when each pair of rider and person cannot bump again, by both session ids. */
  private readonly waits = new Map<string, number>();

  constructor(deps: RollingChairDeps, { seat, home, freeHome }: RollingChairSetup) {
    this.deps = deps;
    this.seat = seat;
    this.freeHome = freeHome;
    this.last = home;
  }

  /** Puts a person on the chair, when it is free and within their reach. It answers whether they got on. */
  getOn(session: string): boolean {
    const at = this.deps.positionOf(session);
    const taken = this.seat.rider !== '' || !this.deps.chaos.allowed('chair');
    if (taken || !at || !this.deps.state.people.has(session) || distance(at, this.seat) > CHAIR_REACH) {return false;}
    this.seat.rider = session;
    this.rideEndsAt = this.deps.now() + CHAIR_RIDE_MS;
    this.last = at;
    this.follow(at);
    return true;
  }

  /** The request of a person to get off, which only the rider can make. */
  dismount(session: string): void {
    if (this.seat.rider === session) {this.getOff();}
  }

  /** Gets the rider off when they leave the office, and forgets their bumps. */
  leave(session: string): void {
    this.dismount(session);
    for (const pair of this.waits.keys()) {
      if (pair.split(':').includes(session)) {this.waits.delete(pair);}
    }
  }

  /** The chair stays where it was left. */
  getOff(): void {
    if (this.seat.rider === '') {return;}
    const at = this.deps.positionOf(this.seat.rider);
    if (at) {this.follow(at);}
    this.seat.rider = '';
    this.freeSince = this.deps.now();
  }

  /** Moves a ridden chair with its rider and bumps whom it runs into, or ends a ride whose time is up. A free chair only goes home when it was left in the way. */
  tick(): void {
    const { rider } = this.seat;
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

  /** One distance to each other person, which is cheap for the few riders that there can be. Another rider is a person like any other. */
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
    this.seat.x = Math.round(x);
    this.seat.y = Math.round(y);
  }

  /** A chair that was left in the way rolls after a while to its home, or to another one while a chair takes its own. */
  private goHome(): void {
    const home = this.deps.now() >= this.freeSince + CHAIR_IDLE_HOME_MS && parkedBadly(this.seat) ? this.freeHome() : undefined;
    if (home) {this.follow(home);}
  }
}
