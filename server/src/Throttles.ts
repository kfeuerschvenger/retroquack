/** One kind of action that a connection may repeat only so often, such as editing a note. */
export class Throttle {
  private readonly turns: Throttles;
  private readonly key: string;
  private readonly intervalMs: number;

  constructor(turns: Throttles, key: string, intervalMs: number) {
    this.turns = turns;
    this.key = key;
    this.intervalMs = intervalMs;
  }

  /** Whether enough time has passed since the last action of this kind. Nothing is spent, so a request that is refused for another reason costs the person nothing. */
  ready(session: string): boolean {
    return this.turns.readyAt(session, this.key);
  }

  /** Starts the wait for this connection, from now. */
  spend(session: string): void {
    this.turns.startWait(session, this.key, this.intervalMs);
  }

  /** Whether the action may go ahead now, and when it may, starts the wait. A connection that is not in the room never may. */
  take(session: string): boolean {
    if (!this.ready(session)) {return false;}
    this.spend(session);
    return true;
  }
}

/**
 * The waits between the actions of each connection. A kind of action is a key with its interval, and two features that name the same key share one wait. The waits of a connection go with it when it leaves, and nothing here outlives it.
 */
export class Throttles {
  private readonly now: () => number;
  private readonly waits = new Map<string, Map<string, number>>();
  private readonly intervals = new Map<string, number>();

  constructor(now: () => number = Date.now) {
    this.now = now;
  }

  /** The throttle of one kind of action. Asking again for the same key gives the same wait, and the same key with another interval is a mistake. */
  limit(key: string, intervalMs: number): Throttle {
    const known = this.intervals.get(key);
    if (known !== undefined && known !== intervalMs) {throw new Error(`The throttle ${key} already has an interval of ${known} ms`);}
    this.intervals.set(key, intervalMs);
    return new Throttle(this, key, intervalMs);
  }

  /** A connection that entered starts with nothing to wait for. */
  join(session: string): void {
    this.waits.set(session, new Map());
  }

  /** A connection that left forgets its waits. */
  leave(session: string): void {
    this.waits.delete(session);
  }

  /** @internal Used by `Throttle`. */
  readyAt(session: string, key: string): boolean {
    const waits = this.waits.get(session);
    return !!waits && this.now() >= (waits.get(key) ?? 0);
  }

  /** @internal Used by `Throttle`. */
  startWait(session: string, key: string, intervalMs: number): void {
    this.waits.get(session)?.set(key, this.now() + intervalMs);
  }
}
