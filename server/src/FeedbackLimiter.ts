const MS_PER_MINUTE = 60_000;
const DAY_MS = 24 * 60 * MS_PER_MINUTE;
/** Addresses that are remembered at most, so that a flood of different ones cannot grow the memory of the server. An address that is dropped to make room starts again from zero. */
const ADDRESSES_MAX = 2000;

interface Count {
  sent: number;
  /** When the day of this address ends and the count starts again. */
  until: number;
}

/**
 * Counts the opinions that each address sends in a day. The address lives only in the memory of this object, never in the database, and a restart forgets it.
 */
export class FeedbackLimiter {
  private readonly counts = new Map<string, Count>();
  private readonly limit: number;
  private readonly now: () => number;

  constructor(limit = 10, now: () => number = Date.now) {
    this.limit = limit;
    this.now = now;
  }

  /** Whether this address may send one more opinion today. Nothing is counted: an opinion that is then refused for another reason costs the address nothing. */
  allows(address: string): boolean {
    const now = this.now();
    const count = this.counts.get(address);
    return count === undefined || count.until <= now || count.sent < this.limit;
  }

  /** Counts one opinion that was kept. Only a yes counts. */
  take(address: string): boolean {
    const now = this.now();
    for (const [key, { until }] of this.counts) {if (until <= now) {this.counts.delete(key);}}
    const count = this.counts.get(address) ?? { sent: 0, until: now + DAY_MS };
    if (count.sent >= this.limit) {return false;}
    if (!this.counts.has(address) && this.counts.size >= ADDRESSES_MAX) {
      const oldest = this.counts.keys().next().value;
      if (oldest !== undefined) {this.counts.delete(oldest);}
    }
    count.sent += 1;
    this.counts.set(address, count);
    return true;
  }
}
