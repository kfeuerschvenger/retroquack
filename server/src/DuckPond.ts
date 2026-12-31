import { CHAOS_EVENT_MS, DUCK_CAP, DUCK_LIFETIME_MS, DUCK_RAIN_COUNT, DUCK_RAIN_SETTLE_MS, DUCK_START, DuckState, FLOOR_BOUNDS, GOOSE_VISIT_MS, GooseState, inSight, PLACES, RESIDENT_DUCK_ID, type DuckEvent, type Floor, type OfficeRoomState, type Point } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';
import { DuckBrain } from './DuckBrain.ts';
import { GooseBrain } from './GooseBrain.ts';

/** How close the goose has to get to chase a duck off the floor. */
const CATCH_REACH = 24;

/** How near somebody has to come to wake a sleeping duck, and how near a throw has to land. */
export const DUCK_WAKE_REACH = 80;
export const DUCK_STARTLE_REACH = 70;

/** How many places are tried for a rain duck before it lands where the resident one started. */
const SPOT_ATTEMPTS = 20;

/** Only a released duck counts toward the cap, is chased by the goose and leaves after its lifetime. A rain duck lasts as long as its event, and ignores pokes, so that a click among them still walks. */
type DuckKind = 'resident' | 'released' | 'rain';

interface Member {
  brain: DuckBrain;
  kind: DuckKind;
  /** When it leaves, in milliseconds of the clock of the server. */
  leavesAt: number;
  /** When it starts to wander, which a rain duck does only after its fall. */
  wakesAt: number;
}

interface Visit {
  brain: GooseBrain;
  endsAt: number;
  /** The id of the duck that it is after, or an empty text while it has none. */
  prey: string;
}

const within = (from: Point, to: Point, reach: number): boolean => Math.hypot(to.x - from.x, to.y - from.y) <= reach;

export interface PondOptions {
  state: OfficeRoomState;
  floor: Floor;
  chaos: ChaosDesk;
  now: () => number;
  emit: (event: DuckEvent) => void;
  random?: () => number;
}

/** Every duck of the office and the goose: who is on the floor, how long they stay and where they are. It writes their positions into the shared state, which is all that a browser needs to draw them. */
export class DuckPond {
  private readonly options: PondOptions;
  private readonly members = new Map<string, Member>();
  private visit: Visit | null = null;
  /** How many ducks ever left the crate, which names the next one. */
  private hatched = 0;
  private raining = false;

  constructor(options: PondOptions) {
    this.options = options;
    options.state.goose = new GooseState({ present: false, x: 0, y: 0 });
    this.add(RESIDENT_DUCK_ID, 'resident', DUCK_START, Infinity);
    options.chaos.onQuiet(() => this.quiet());
  }

  /** Lets one duck out of the crate, or calls the goose when the office is full. It answers whether either happened: never in a quiet room, nor while the goose is in. */
  release(): boolean {
    const { chaos, floor, now, state } = this.options;
    if (!chaos.allowed('duckRelease') || this.visit) {return false;}
    // The resident duck takes one of the places of the cap.
    if (this.released() >= DUCK_CAP - 1) {
      const brain = new GooseBrain(floor);
      this.visit = { brain, endsAt: now() + GOOSE_VISIT_MS, prey: '' };
      state.goose.present = true;
      this.placeGoose(brain.position);
    } else {
      this.hatched += 1;
      this.add(`duck-${this.hatched}`, 'released', PLACES.duckCrate.spot, now() + DUCK_LIFETIME_MS);
    }
    return true;
  }

  /** Scares a duck. An id that is no longer on the floor scares nothing. */
  poke(id: string): void {
    const member = this.members.get(id);
    if (member && member.kind !== 'rain' && this.options.chaos.allowed('duckPoke')) {member.brain.poke();}
  }

  /** Something landed on the floor. A resident duck near it wakes with a quack. */
  disturb(at: Point): void {
    const brain = this.members.get(RESIDENT_DUCK_ID)?.brain;
    if (brain && within(brain.position, at, DUCK_STARTLE_REACH)) {this.rouse(brain);}
  }

  /** Moves everything by one tick. In focus mode the only duck left sits still. */
  tick(seconds: number): void {
    if (!this.options.chaos.allowed('duckPoke')) {return;}
    this.weather();
    this.expire();
    this.hunt(seconds);
    this.watch();
    const now = this.options.now();
    for (const [id, { brain, wakesAt }] of this.members) {
      if (now >= wakesAt) {brain.update(seconds);}
      const duck = this.options.state.ducks.get(id);
      if (duck) {
        duck.x = Math.round(brain.position.x);
        duck.y = Math.round(brain.position.y);
      }
    }
    this.publishNap();
  }

  /** The resident duck stays awake through an event and a visit of the goose, and while somebody is near, who also wakes it. */
  private watch(): void {
    const brain = this.members.get(RESIDENT_DUCK_ID)?.brain;
    if (!brain) {return;}
    const { chaos, people } = this.options.state;
    if (chaos.event !== '' || this.visit) {brain.stir();}
    else if ([...people.values()].some((person) => within(brain.position, person, DUCK_WAKE_REACH))) {this.rouse(brain);}
  }

  private rouse(brain: DuckBrain): void {
    if (brain.stir()) {this.send({ id: RESIDENT_DUCK_ID, action: 'quack' });}
  }

  /** Sends what a duck does, after writing whether the resident one sleeps: a page that heard it quack must not be told afterwards that it still does. */
  private send(event: DuckEvent): void {
    this.publishNap();
    this.options.emit(event);
  }

  private publishNap(): void {
    const duck = this.options.state.ducks.get(RESIDENT_DUCK_ID);
    const asleep = this.members.get(RESIDENT_DUCK_ID)?.brain.asleep ?? false;
    if (duck && duck.asleep !== asleep) {duck.asleep = asleep;}
  }

  /** How many ducks out of the crate are on the floor. */
  private released(): number {
    return [...this.members.values()].filter(({ kind }) => kind === 'released').length;
  }

  private add(id: string, kind: DuckKind, at: Point, leavesAt: number): void {
    const { floor, now, random, state } = this.options;
    const rain = kind === 'rain';
    // Rain ducks only walk in straight lines, so that ten more of them never search for a path.
    const ground = rain ? { findPath: (from: Point, to: Point) => (floor.isClear(from, to) ? [to] : []) } : floor;
    const brain = new DuckBrain(ground, at, (act) => this.send({ id, ...act }), random, kind === 'resident' ? inSight : undefined);
    this.members.set(id, { brain, kind, leavesAt, wakesAt: rain ? now() + DUCK_RAIN_SETTLE_MS : 0 });
    state.ducks.set(id, new DuckState({ x: at.x, y: at.y, rain, asleep: false }));
  }

  /** Lets the rain ducks fall once the beacon of their event is over, and takes them away when the event ends. */
  private weather(): void {
    const { event, eventEndsAt } = this.options.state.chaos;
    const pouring = event === 'duckRain' && this.options.now() >= eventEndsAt - CHAOS_EVENT_MS;
    if (pouring === this.raining) {return;}
    if (!pouring) {
      this.dry();
      return;
    }
    this.raining = true;
    for (let drop = 0; drop < DUCK_RAIN_COUNT; drop += 1) {
      this.hatched += 1;
      this.add(`rain-${this.hatched}`, 'rain', this.freeSpot(), Infinity);
    }
  }

  private dry(): void {
    this.raining = false;
    this.removeAll('rain');
  }

  /** A place of the floor clear of all furniture, picked at random. */
  private freeSpot(): Point {
    const { floor, random = Math.random } = this.options;
    const { left, top, right, bottom } = FLOOR_BOUNDS;
    for (let attempt = 0; attempt < SPOT_ATTEMPTS; attempt += 1) {
      const x = Math.round(left + random() * (right - left));
      const y = Math.round(top + random() * (bottom - top));
      if (floor.isFree(x, y)) {return { x, y };}
    }
    return DUCK_START;
  }

  private removeAll(leaving: DuckKind): void {
    for (const [id, { kind }] of this.members) {
      if (kind === leaving) {this.remove(id);}
    }
  }

  private remove(id: string): void {
    this.members.delete(id);
    this.options.state.ducks.delete(id);
  }

  private expire(): void {
    const now = this.options.now();
    for (const [id, { leavesAt }] of this.members) {
      if (now >= leavesAt) {this.remove(id);}
    }
  }

  /** The visit of the goose: it goes after one released duck at a time, then walks out. When its time is up, what is left goes at once. */
  private hunt(seconds: number): void {
    const { visit } = this;
    if (!visit) {return;}
    if (this.options.now() >= visit.endsAt) {
      this.sendAway();
      return;
    }
    const prey = this.preyOf(visit);
    const { brain } = visit;
    brain.update(seconds, prey?.brain.position ?? null);
    this.placeGoose(brain.position);
    if (!prey) {
      if (brain.atDoor) {this.sendAway();}
    } else if (Math.hypot(prey.brain.position.x - brain.position.x, prey.brain.position.y - brain.position.y) < CATCH_REACH) {
      this.remove(visit.prey);
    }
  }

  /** The duck that the goose is after. Without one it picks the nearest released duck, which takes off at the sight of it. */
  private preyOf(visit: Visit): Member | undefined {
    const current = this.members.get(visit.prey);
    if (current) {return current;}
    const { x, y } = visit.brain.position;
    const distance = ({ brain }: Member) => Math.hypot(brain.position.x - x, brain.position.y - y);
    const [nearest] = [...this.members].filter(([, member]) => member.kind === 'released').sort(([, a], [, b]) => distance(a) - distance(b));
    if (!nearest) {return undefined;}
    const [id, chosen] = nearest;
    visit.prey = id;
    chosen.brain.flee(visit.brain.position);
    return chosen;
  }

  private placeGoose({ x, y }: Point): void {
    const { goose } = this.options.state;
    goose.x = Math.round(x);
    goose.y = Math.round(y);
  }

  /** Every released duck leaves, and the goose with them. */
  private sendAway(): void {
    this.removeAll('released');
    this.visit = null;
    this.options.state.goose.present = false;
  }

  private quiet(): void {
    this.sendAway();
    this.dry();
    for (const { brain } of this.members.values()) {brain.halt();}
    // Nothing ticks in focus mode, so the state is told here.
    this.publishNap();
  }
}
