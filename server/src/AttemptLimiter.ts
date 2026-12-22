import { MAX_PEOPLE } from '@retroquack/shared';

const MS_PER_MINUTE = 60_000;
/** How long the failures of an address are counted before they start again from zero. */
const DEFAULT_WINDOW_MS = 10 * MS_PER_MINUTE;

interface Attempts {
  failures: number;
  /** Keys of this address that are being checked right now. */
  checking: number;
  /** When the failures start again from zero. */
  until: number;
}

/**
 * Counts failed entries by address. Only failures count, because a whole team can enter at once from the same office network. Checks in progress have their own limit, so that many guesses at the same time cannot slip past the count.
 */
export class AttemptLimiter {
  private readonly attempts = new Map<string, Attempts>();
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly now: () => number;

  constructor(limit = 10, windowMs = DEFAULT_WINDOW_MS, now: () => number = Date.now) {
    this.limit = limit;
    this.windowMs = windowMs;
    this.now = now;
  }

  /** Asks to check a key. When the answer is yes, `finish` must follow. */
  start(address: string): boolean {
    const now = this.now();
    for (const [key, { until, checking }] of this.attempts) {if (until <= now && checking === 0) {this.attempts.delete(key);}}
    const entry = this.attempts.get(address) ?? { failures: 0, checking: 0, until: now + this.windowMs };
    if (entry.failures >= this.limit || entry.checking >= MAX_PEOPLE) {return false;}
    entry.checking += 1;
    this.attempts.set(address, entry);
    return true;
  }

  finish(address: string, success: boolean): void {
    const entry = this.attempts.get(address);
    if (!entry) {return;}
    entry.checking -= 1;
    if (!success) {entry.failures += 1;}
    else if (entry.failures === 0 && entry.checking === 0) {this.attempts.delete(address);}
  }
}
