import { COFFEE_LASTS_MS, COFFEE_MAX_CUPS, type OfficeRoomState } from '@retroquack/shared';
import type { ChaosDesk } from './ChaosDesk.ts';

export interface CoffeeBarDeps {
  state: OfficeRoomState;
  chaos: ChaosDesk;
  now: () => number;
}

/**
 * The coffee machine. The cups of each person are in the room state, and when they wear off is kept here. The room-wide limit is that each person counts three cups at most.
 */
export class CoffeeBar {
  private readonly deps: CoffeeBarDeps;
  /** When the coffee of each drinker wears off, by session id. Only who has cups is here. */
  private readonly ends = new Map<string, number>();

  constructor(deps: CoffeeBarDeps) {
    this.deps = deps;
    deps.chaos.onQuiet(() => this.wearOffAll());
  }

  /** Serves a cup, which restarts the time of all of them. It answers whether one was served. */
  drink(session: string): boolean {
    const person = this.deps.state.people.get(session);
    if (!person || !this.deps.chaos.allowed('coffee')) {return false;}
    person.coffee = Math.min(person.coffee + 1, COFFEE_MAX_CUPS);
    this.ends.set(session, this.deps.now() + COFFEE_LASTS_MS);
    return true;
  }

  tick(): void {
    const now = this.deps.now();
    for (const [session, end] of this.ends) {
      if (now >= end) {this.wearOff(session);}
    }
  }

  /** Takes away the coffee of one person, which is also how the bar forgets who left. */
  wearOff(session: string): void {
    this.ends.delete(session);
    const person = this.deps.state.people.get(session);
    if (person) {person.coffee = 0;}
  }

  private wearOffAll(): void {
    for (const session of this.ends.keys()) {this.wearOff(session);}
  }
}
