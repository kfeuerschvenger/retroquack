/** The wait of this connection before it may do one thing again, by the clock of the server. */
export class Wait {
  private endsAt = 0;
  private readonly listeners = new Set<() => void>();
  private readonly now: () => number;
  private readonly lengthMs: number;

  constructor(now: () => number, lengthMs: number) {
    this.now = now;
    this.lengthMs = lengthMs;
  }

  start(): void {
    this.endsAt = this.now() + this.lengthMs;
    for (const listener of this.listeners) {
      listener();
    }
  }

  /** When the wait ends, or 0 before the first one. */
  get = (): number => this.endsAt;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };
}
