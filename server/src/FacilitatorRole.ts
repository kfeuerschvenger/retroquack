import { REFUSAL, type FacilitatorAction, type OfficeRoomState, type ServerMessages } from '@retroquack/shared';
import { log } from './log.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import type { Peer } from './Peer.ts';
import type { RetroDirector } from './RetroDirector.ts';
import { matchesKey } from './teamKey.ts';
import type { VoteBooth } from './VoteBooth.ts';

/** What the role needs of the room: who is connected, and where each connection came from. */
export interface RoleLink {
  peers(): Iterable<Peer>;
  /** Where a connection came from, which counts its failed facilitator keys, or nothing for a connection that is not in the room. */
  addressOf(session: string): string | undefined;
  /** Runs when the role falls vacant. */
  vacated(): void;
}

/**
 * Who facilitates. A person takes the role when it is vacant and they know its key, and only one connection holds it at any time. It lives in the shared state, and a retro is there from the moment that somebody holds it.
 */
export class FacilitatorRole {
  private readonly state: OfficeRoomState;
  private readonly deps: Pick<OfficeDeps, 'facilitatorKeyHash' | 'facilitatorLimiter'>;
  private readonly director: RetroDirector;
  private readonly votes: VoteBooth;
  private readonly link: RoleLink;

  constructor(state: OfficeRoomState, deps: Pick<OfficeDeps, 'facilitatorKeyHash' | 'facilitatorLimiter'>, director: RetroDirector, votes: VoteBooth, link: RoleLink) {
    this.state = state;
    this.deps = deps;
    this.director = director;
    this.votes = votes;
    this.link = link;
  }

  /** The session that holds the role, or an empty string. */
  get holder(): string {
    return this.state.facilitator;
  }

  /** Whether a connection holds the role. */
  holds(session: string): boolean {
    return this.state.facilitator === session;
  }

  /** A person takes the role when it is vacant and they know its key. */
  async claim(client: Peer, key: string): Promise<void> {
    const address = this.link.addressOf(client.sessionId);
    if (address === undefined) {return;}
    if (this.holds(client.sessionId)) {
      this.answer(client, 'claim');
      return;
    }
    if (this.state.facilitator !== '') {
      this.answer(client, 'claim', REFUSAL.taken);
      return;
    }
    const { facilitatorLimiter } = this.deps;
    if (!facilitatorLimiter.start(address)) {
      this.answer(client, 'claim', REFUSAL.tooManyAttempts);
      return;
    }
    let success = false;
    try {
      success = await matchesKey(key, this.deps.facilitatorKeyHash);
    } catch (error) {
      log.error('The facilitator key could not be checked', error);
    } finally {
      facilitatorLimiter.finish(address, success);
    }
    if (!success) {
      this.answer(client, 'claim', REFUSAL.wrongKey);
      return;
    }
    // The check takes time, and in that time somebody else may have taken the role, or this person may have left.
    if (!this.state.people.has(client.sessionId)) {return;}
    if (this.state.facilitator !== '') {
      this.answer(client, 'claim', REFUSAL.taken);
      return;
    }
    this.state.facilitator = client.sessionId;
    // A retro is there from the moment that somebody facilitates, waiting for them to set it up. An open one is left as it is.
    let retroFailed = false;
    if (!this.director.isOpen) {
      const code = this.director.create();
      if (code !== undefined) {
        retroFailed = true;
        log.error(`The retro of a new facilitator could not be opened (code ${code})`);
      }
    }
    this.publishMarks();
    this.answer(client, 'claim', undefined, retroFailed);
  }

  /** Only the facilitator gives the role, and only to somebody who is in the room with a live connection. */
  handOver(client: Peer, to: string): void {
    if (!this.holds(client.sessionId)) {return this.answer(client, 'handOver', REFUSAL.notFacilitator);}
    const person = this.state.people.get(to);
    if (to === client.sessionId) {return this.answer(client, 'handOver', REFUSAL.invalid);}
    if (!person?.online) {return this.answer(client, 'handOver', REFUSAL.absent);}
    this.set(to);
    this.publishMarks();
    this.answer(client, 'handOver');
  }

  drop(client: Peer): void {
    if (!this.holds(client.sessionId)) {return this.answer(client, 'drop', REFUSAL.notFacilitator);}
    this.set('');
    this.publishMarks();
    this.answer(client, 'drop');
  }

  /** A connection that held the role is gone for good, so the role falls vacant. */
  release(session: string): void {
    if (this.holds(session)) {this.set('');}
  }

  /**
   * Tells each connection its own mark, and the facilitator the names behind the counts. Nobody else is ever sent the names, so the shared state holds only the counts.
   */
  publishMarks(): void {
    const who = this.director.whoMarked();
    for (const client of this.link.peers()) {
      const update: ServerMessages['marks'] = { mine: this.director.markOf(client.sessionId) };
      if (this.holds(client.sessionId)) {Object.assign(update, who);}
      client.send('marks', update);
    }
  }

  /**
   * Changes who holds the role. An expanded region is a view that only the facilitator can undo, so it ends with the role of whoever expanded it. A vote belongs to the room and not to the person who started it, so a handover leaves it running for the next facilitator, and a role that falls vacant ends it, because nobody would be left to end it. Focus mode follows the same rule as a vote.
   */
  private set(id: string): void {
    this.state.facilitator = id;
    this.director.collapse();
    if (id === '') {
      this.votes.end();
      this.link.vacated();
    }
  }

  private answer(client: Peer, action: FacilitatorAction, code?: number, retroFailed = false): void {
    client.send('facilitatorAnswer', code === undefined ? { action, ok: true, ...(retroFailed && { retroFailed: true }) } : { action, ok: false, code });
  }
}
