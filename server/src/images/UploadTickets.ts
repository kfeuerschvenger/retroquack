import { randomBytes } from 'node:crypto';
import { LIMITS } from './limits.ts';

const MS_PER_MINUTE = 60_000;
const HOUR_MS = 60 * MS_PER_MINUTE;
/** Keys that the window remembers before it forgets the ones that went quiet. */
const KEYS_MAX = 2000;

/** Counts events per key in a sliding window. A key that goes quiet is forgotten. */
export class RateWindow {
  private readonly limit: number;
  private readonly windowMs: number;
  private readonly seen = new Map<string, number[]>();

  constructor(limit: number, windowMs = MS_PER_MINUTE) {
    this.limit = limit;
    this.windowMs = windowMs;
  }

  /** Counts one event for `key`, and says whether it is within the limit. */
  allow(key: string, now = Date.now()): boolean {
    if (this.seen.size > KEYS_MAX) {this.forget(now);}
    const recent = (this.seen.get(key) ?? []).filter((time) => now - time < this.windowMs);
    if (recent.length >= this.limit) {
      this.seen.set(key, recent);
      return false;
    }
    recent.push(now);
    this.seen.set(key, recent);
    return true;
  }

  private forget(now: number): void {
    for (const [key, times] of this.seen) {if (times.every((time) => now - time >= this.windowMs)) {this.seen.delete(key);}}
  }
}

/**
 * The proof that whoever sends an image is in the office. A person gets a ticket from the room, over the connection that already proved the team key, and sends it with each image. The team key itself never travels again.
 *
 * A ticket is a random value that belongs to a session and lives as long as it. The server remembers which tickets exist and how many images each one sent lately, to limit them. It never remembers which image came with which ticket: once an image is stored, nothing links it to anybody.
 */
export class UploadTickets {
  private readonly bySession = new Map<string, string>();
  private readonly valid = new Set<string>();
  private readonly perTicket = new RateWindow(LIMITS.perTicketPerMinute);
  private readonly perAddress = new RateWindow(LIMITS.perAddressPerMinute);

  /** The ticket of a session, made when it is first asked for. */
  issue(session: string): string {
    let ticket = this.bySession.get(session);
    if (!ticket) {
      ticket = randomBytes(24).toString('hex');
      this.bySession.set(session, ticket);
      this.valid.add(ticket);
    }
    return ticket;
  }

  /** The ticket stops working with the session. */
  revoke(session: string): void {
    const ticket = this.bySession.get(session);
    if (ticket) {this.valid.delete(ticket);}
    this.bySession.delete(session);
  }

  isValid(ticket: string | undefined): ticket is string {
    return ticket !== undefined && this.valid.has(ticket);
  }

  private readonly spent = new Map<string, { at: number; bytes: number }[]>();

  private recentBytes(address: string, now: number): number {
    const recent = (this.spent.get(address) ?? []).filter(({ at }) => now - at < HOUR_MS);
    if (recent.length === 0) {this.spent.delete(address);}
    else {this.spent.set(address, recent);}
    return recent.reduce((sum, { bytes }) => sum + bytes, 0);
  }

  /** Whether an address has already added as many bytes to the folder this hour as it may. */
  overBudget(address: string, now = Date.now()): boolean {
    return this.recentBytes(address, now) >= LIMITS.perAddressBytesPerHour;
  }

  /** Counts the bytes that an address added to the folder. */
  spend(address: string, bytes: number, now = Date.now()): void {
    if (bytes <= 0) {return;}
    this.recentBytes(address, now);
    this.spent.set(address, [...(this.spent.get(address) ?? []), { at: now, bytes }]);
  }

  /** Counts an image against a ticket and an address. It says whether both are within their limits. */
  take(ticket: string, address: string, now = Date.now()): boolean {
    // Both are counted even when the first is over, so that retrying does not get around either.
    const byTicket = this.perTicket.allow(ticket, now);
    const byAddress = this.perAddress.allow(address, now);
    return byTicket && byAddress;
  }
}
