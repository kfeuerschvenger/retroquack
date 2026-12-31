import { chairRiddenBy, CHAIRS, ChairState, LEGACY_CHAIR, type ChairId, type Point } from '@retroquack/shared';
import { distance, RollingChair, type RollingChairDeps } from './RollingChair.ts';

/** How near a home another chair has to be to take it, which is the width of a chair. */
export const HOME_CLEARANCE = 32;

/**
 * The rolling chairs of the office, one for each of the shared layout. It puts them in the room state and holds what concerns them together: a person rides one at a time, focus mode frees all, and no chair rolls home onto another. Chairs pass through each other.
 */
export class OfficeChairs {
  private readonly deps: RollingChairDeps;
  private readonly chairs = new Map<ChairId, RollingChair>();

  constructor(deps: RollingChairDeps) {
    this.deps = deps;
    for (const { id, home } of CHAIRS) {
      const seat = new ChairState({ rider: '', ...home });
      deps.state.chairs.set(id, seat);
      this.chairs.set(id, new RollingChair(deps, { seat, home, freeHome: () => this.freeHome(home, id) }));
    }
    const legacy = deps.state.chairs.get(LEGACY_CHAIR);
    if (legacy) {deps.state.chair = legacy;}
    deps.chaos.onQuiet(() => {
      for (const chair of this.chairs.values()) {chair.getOff();}
    });
  }

  /** Puts a person on a chair, unless they already sit on one. It answers whether they got on. */
  getOn(session: string, id: ChairId): boolean {
    if (chairRiddenBy(this.deps.state.chairs, session)) {return false;}
    return this.chairs.get(id)?.getOn(session) ?? false;
  }

  /** The request of a person to get off the chair that they ride, if any. */
  dismount(session: string): void {
    for (const chair of this.chairs.values()) {chair.dismount(session);}
  }

  /** Gets a person off when they leave the office or lose their connection. */
  leave(session: string): void {
    for (const chair of this.chairs.values()) {chair.leave(session);}
  }

  tick(): void {
    for (const chair of this.chairs.values()) {chair.tick();}
  }

  /** Where a chair can roll to: its own home, or the first of the others while another chair takes it. One is always free, since the homes are farther apart than twice the clearance, so that each other chair takes one at most, and there is a home for every chair. */
  private freeHome(own: Point, except: ChairId): Point | undefined {
    return [own, ...CHAIRS.map(({ home }) => home)].find((home) => this.isClear(home, except));
  }

  private isClear(home: Point, except: ChairId): boolean {
    return CHAIRS.every(({ id }) => {
      const other = this.deps.state.chairs.get(id);
      return id === except || !other || distance(other, home) >= HOME_CLEARANCE;
    });
  }
}
