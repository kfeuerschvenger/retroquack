import { randomUUID } from 'node:crypto';
import { countZones, REFUSAL, VOTE_MIN_ANONYMOUS, votingAllowed, type Phase, type Point, type ServerMessages, type VoteMode, type VoteStart, type VoteView } from '@retroquack/shared';
import { log } from './log.ts';
import { currentStorage, type Storage, type StorageSource } from './storage/Storage.ts';

/** What the booth needs of the room: where to put what everybody sees, who stands where, and how to answer one person. */
export interface VoteLink {
  /** Sets the vote that the room shows, or takes it away with `null`. */
  show(view: VoteView | null): void;
  /** The places of the people whose connection is up. */
  people(): Point[];
  send(session: string, type: 'voteAnswer', payload: ServerMessages['voteAnswer']): void;
}

/** The retro that a vote belongs to now. */
export interface VoteContext {
  retroId(): string;
  phase(): Phase | undefined;
}

/** Why an answer to a vote is refused. */
type CastRefusal = 'closed' | 'already' | 'invalid' | 'zones';

/** A vote that is open. Nothing here says which option a person chose. */
interface Running {
  id: string;
  retroId: string;
  createdAt: string;
  question: string;
  mode: VoteMode;
  options: string[];
  noteIds: string[];
  /**
   * The session ids that already answered an anonymous vote, with no answer attached: it exists only to refuse a second answer from the same connection. It lives as long as the vote runs and is dropped when the vote ends.
   * It is per connection, and a connection is not a person: whoever reloads the page or opens a second window has a new session and can answer again. The vote cannot tell one person from two without knowing who they are, which is exactly what it must not know, so "once per connection" is the most it promises.
   * It does not give away any answer. It holds who answered and the tally holds what was answered, as two separate pieces with no record of which came with which, in no order that means anything and with no time. Whoever read both would know who took part and how the totals split, which the room is told too, and could not pair a person with an option. Neither is ever stored or sent to anybody else.
   */
  answered: Set<string>;
  /** How many people chose each option of an anonymous vote. */
  tally: number[];
}

/**
 * The votes of the open retro, one at a time. A zone vote is answered by where people stand, so the booth only counts the floor when it ends. An anonymous vote is answered with buttons: the booth keeps a tally and a set of the connections that answered, and publishes only how many did until the vote ends. It stores a vote once, when it ends, as counts.
 */
export class VoteBooth {
  private readonly source: StorageSource;
  private readonly context: VoteContext;
  private readonly link: VoteLink;
  private running: Running | null = null;
  /** What the room shows now, which is the vote that runs or the results of the last one. */
  private shown: { view: VoteView; retroId: string } | null = null;

  constructor(storage: StorageSource, context: VoteContext, link: VoteLink) {
    this.source = storage;
    this.context = context;
    this.link = link;
  }

  private get storage(): Storage | undefined {
    return currentStorage(this.source);
  }

  /** Whether a vote is open. */
  get isOpen(): boolean {
    return this.running !== null;
  }

  /** Opens a vote in a phase where the notes are turned over. Every method answers with the code of the refusal, or `undefined` when it worked. */
  start(request: VoteStart): number | undefined {
    const { storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    const phase = this.context.phase();
    const retroId = this.context.retroId();
    if (!phase) {return REFUSAL.absent;}
    if (!votingAllowed(phase) || this.running) {return REFUSAL.conflict;}
    // A vote about several notes has one option for each, and every note must be one that everybody can read in this retro.
    if (request.noteIds.length > 1 && request.options.length !== request.noteIds.length) {return REFUSAL.invalid;}
    if (!request.noteIds.every((id) => storage.notes.find(id)?.retroId === retroId)) {return REFUSAL.invalid;}
    const now = new Date();
    this.running = {
      id: randomUUID(),
      retroId,
      createdAt: now.toISOString(),
      question: request.question,
      mode: request.mode,
      options: request.options,
      noteIds: request.noteIds,
      answered: new Set(),
      tally: request.options.map(() => 0),
    };
    this.publish(this.running);
    return undefined;
  }

  /** Counts the answer of one person to an anonymous vote, once, and tells them that it counted. */
  cast(session: string, id: string, option: number): void {
    const { running } = this;
    if (running?.id !== id) {return this.refuse(session, 'closed');}
    if (running.mode !== 'anonymous') {return this.refuse(session, 'zones', id);}
    if (option >= running.options.length) {return this.refuse(session, 'invalid', id);}
    if (running.answered.has(session)) {return this.refuse(session, 'already', id);}
    running.answered.add(session);
    running.tally[option] = (running.tally[option] ?? 0) + 1;
    this.publish(running);
    this.link.send(session, 'voteAnswer', { action: 'cast', id, ok: true });
  }

  /** Tells a person whose connection came back that their answer counted. Nobody else is told anything. */
  resend(session: string): void {
    const { running } = this;
    if (running?.mode === 'anonymous' && running.answered.has(session)) {this.link.send(session, 'voteAnswer', { action: 'cast', id: running.id, ok: true });}
  }

  /** Whether a note is an option of the vote that is open. Deleting it would change what the vote is about. */
  holdsNote(id: string): boolean {
    return this.running?.noteIds.includes(id) ?? false;
  }

  /**
   * Ends the vote that is open and shows its totals. A zone vote counts who stands in each zone at this moment, in the open, so its split is always shown. An anonymous vote shows and stores its split only when at least `VOTE_MIN_ANONYMOUS` people answered: with fewer, the totals would give the answers away (one voter is the whole split, and 2 to 0 says what both chose), so only how many answered is kept.
   * The vote is stored with its totals, and what was needed to count it is dropped. When the storage fails, the vote ends all the same, because a facilitator would otherwise be left with a vote that nobody can close: the results are shown and marked as not stored.
   */
  end(): number | undefined {
    const { running, storage } = this;
    if (!storage) {return REFUSAL.unavailable;}
    if (!running) {return REFUSAL.absent;}
    const people = this.link.people();
    const counted = running.mode === 'zones' ? countZones(running.options.length, people) : [...running.tally];
    const answered = running.mode === 'zones' ? counted.reduce((sum, count) => sum + count, 0) : running.answered.size;
    const totals = running.mode === 'anonymous' && answered < VOTE_MIN_ANONYMOUS ? null : counted;
    let saved = true;
    try {
      storage.votes.save({ id: running.id, retroId: running.retroId, question: running.question, mode: running.mode, options: running.options, noteIds: running.noteIds, totals, answered, eligible: people.length, createdAt: running.createdAt });
    } catch (error) {
      // Only the kind of failure is logged: what was being stored is nobody's business but the room's.
      log.error('A vote could not be saved:', error instanceof Error ? error.name : 'unknown error');
      saved = false;
    }
    this.running = null;
    this.show({ ...viewOf(running), status: 'ended', answered, totals, eligible: people.length, saved }, running.retroId);
    return undefined;
  }

  /** Takes the results of the last vote off everybody's screen. */
  dismiss(): number | undefined {
    if (this.running) {return REFUSAL.conflict;}
    this.show(null);
    return undefined;
  }

  /**
   * Runs after the retro moved to another phase or was closed, created or discarded. A vote that is open ends there, because the room has moved on, and its results stay on show only while they still make sense: in a phase where the notes are turned over, in the retro that held the vote.
   */
  settle(): void {
    if (this.running && this.end() !== undefined) {
      // There is no storage to keep it in, so it is dropped.
      log.error('A vote was dropped because there is no storage');
      this.running = null;
    }
    if (this.shown && (this.shown.retroId !== this.context.retroId() || !votingAllowed(this.context.phase()))) {this.show(null);}
  }

  private publish(running: Running): void {
    this.show({ ...viewOf(running), status: 'open', answered: running.answered.size, totals: null, eligible: null, saved: true }, running.retroId);
  }

  private show(view: VoteView | null, retroId = ''): void {
    this.shown = view && { view, retroId };
    this.link.show(view);
  }

  private refuse(session: string, reason: CastRefusal, id?: string): void {
    this.link.send(session, 'voteAnswer', id === undefined ? { action: 'cast', ok: false, reason } : { action: 'cast', id, ok: false, reason });
  }
}

function viewOf({ id, question, mode, options, noteIds }: Running): Pick<VoteView, 'id' | 'question' | 'mode' | 'options' | 'noteIds'> {
  return { id, question, mode, options, noteIds };
}
