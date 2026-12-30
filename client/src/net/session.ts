import { Client, type Room } from '@colyseus/sdk';
import {
  CHAIR_RIDE_INTERVAL_MS, COFFEE_INTERVAL_MS, DUCK_RELEASE_INTERVAL_MS, OfficeRoomState, REFUSAL, ROOM_NAME,
  type ChairId, type Character, type ClientMessageType, type Emote, type FacilitatorAnswer, type FeedbackAnswer, type FeedbackPage, type FeedbackRequest, type MarksUpdate, type Payload, type Phase, type Point, type ReadyMark, type Region, type RetroAction, type RetroAnswer, type RichDocument, type ServerMessages, type ThrowKind, type VoteAnswer, type VoteStart,
} from '@retroquack/shared';
import { ArchiveBook } from './ArchiveBook.ts';
import { recallVoted, rememberVoted } from './ballot.ts';
import { NoteBook } from './NoteBook.ts';
import { request } from './request.ts';
import type { Send } from './send.ts';
import { Wait } from './Wait.ts';

/** Why someone could not enter, or had to leave. */
export type Problem = 'wrongKey' | 'tooManyAttempts' | 'invalid' | 'full' | 'unreachable' | 'lost';

export class EntryError extends Error {
  readonly problem: Problem;

  constructor(problem: Problem) {
    super(problem);
    this.problem = problem;
  }
}

export interface Connection {
  online: boolean;
  /** Set when the connection is over and will not come back by itself. */
  ended: boolean;
}

type OfficeRoom = Room<unknown, OfficeRoomState>;

/** An answer that came from silence has a code and no reason, and the interface reads reasons. It is told that the server is not available. */
function withReason<A extends { ok: boolean }>(answer: A): A {
  return answer.ok || (answer as { reason?: string }).reason ? answer : { ...answer, reason: 'unavailable' };
}

/** How often the clock of the server is measured again. */
const CLOCK_INTERVAL_MS = 60_000;

/** How much slower than the best measure so far a round trip may be, on top of doubling, before its measure is ignored. */
const ROUND_TRIP_SLACK_MS = 20;

/** The messages of the room that answer a request of the facilitator, a vote or the suggestion box. */
type AnswerType = 'facilitatorAnswer' | 'retroAnswer' | 'voteAnswer' | 'feedbackAnswer';

/** The place of this browser in the shared office. */
export class OfficeSession {
  readonly id: string;
  private readonly room: OfficeRoom;
  private connection: Connection = { online: true, ended: false };
  private readonly listeners = new Set<() => void>();
  /** Server time minus local time, in milliseconds, from the measure with the shortest round trip. */
  private clockOffset = 0;
  private bestRoundTrip = Infinity;
  private clockSentAt = 0;
  private readonly markListeners = new Set<() => void>();
  /** What the server last said about the marks: the own one, and the names behind the counts when this person facilitates. */
  marks: MarksUpdate = { mine: null };
  /** Every message to the room goes through here, so that its type and payload are checked against the protocol. */
  private readonly send: Send = (type, payload) => this.room.send(type, payload);
  /** The notes of the open retro, with the keys that this browser holds for its own. */
  readonly notes = new NoteBook(this.send);
  /** The closed retros of the filing cabinet. */
  readonly archive = new ArchiveBook(this.send);
  /** The id of the last anonymous vote that this browser answered. It says that the answer counted and nothing about which one it was. */
  private votedIn: string | null = recallVoted();
  private readonly votedListeners = new Set<() => void>();
  /** The wait before this connection may release a duck again. */
  readonly duckWait = new Wait(() => this.serverNow(), DUCK_RELEASE_INTERVAL_MS);
  /** The wait before this connection may drink another cup. */
  readonly coffeeWait = new Wait(() => this.serverNow(), COFFEE_INTERVAL_MS);

  /** The wait before this connection may get on a chair again. */
  readonly rideWait = new Wait(() => this.serverNow(), CHAIR_RIDE_INTERVAL_MS);

  constructor(room: OfficeRoom) {
    this.room = room;
    this.id = room.sessionId;
    // The library reconnects only after a few seconds of good connection, which would expel someone who loses the network right after entering.
    room.reconnection.minUptime = 0;
    // Messages can arrive while the office is still loading, and they mean nothing until it is there.
    for (const type of ['correct', 'emote', 'duck', 'gong', 'bump', 'thrown', 'facilitatorAnswer', 'retroAnswer', 'feedbackAnswer', 'feedbackList'] satisfies (keyof ServerMessages)[]) {room.onMessage(type, () => {});}
    room.onMessage('voteAnswer', (answer: ServerMessages['voteAnswer']) => {
      // An answer that counted, and one that was refused because this connection had already answered, both mean that the vote has this person's answer.
      if (answer.id !== undefined && (answer.ok || answer.reason === 'already')) {this.markVoted(answer.id);}
    });
    room.onMessage('duckReleased', () => this.duckWait.start());
    room.onMessage('coffeeServed', () => this.coffeeWait.start());
    room.onMessage('rideStarted', () => this.rideWait.start());
    room.onMessage('clock', ({ now }: ServerMessages['clock']) => this.measureClock(now));
    room.onMessage('notes', (update: ServerMessages['notes']) => this.notes.applyNotes(update));
    room.onMessage('imageTicket', ({ ticket }: ServerMessages['imageTicket']) => this.notes.applyTicket(ticket));
    room.onMessage('spotlight', (spotlight: ServerMessages['spotlight']) => this.notes.applySpotlight(spotlight));
    room.onMessage('noteAnswer', (answer: ServerMessages['noteAnswer']) => this.notes.applyAnswer(answer));
    room.onMessage('archive', (list: ServerMessages['archive']) => this.archive.applyList(list));
    room.onMessage('archivedBoard', (answer: ServerMessages['archivedBoard']) => this.archive.applyBoard(answer));
    room.onMessage('marks', (update: MarksUpdate) => {
      this.marks = update;
      for (const listener of this.markListeners) {
        listener();
      }
    });
    this.askForClock();
    const clock = setInterval(() => this.askForClock(), CLOCK_INTERVAL_MS);
    room.onDrop(() => this.change({ online: false }));
    room.onReconnect(() => {
      // The server sends the whole state once the connection is back. It is online only with that state, so that nothing compares against what was there before the loss.
      room.onStateChange.once(() => this.change({ online: true }));
      // Changes to the notes that arrived while the connection was down are lost, so they are asked for again.
      this.notes.request();
    });
    room.onLeave(() => {
      clearInterval(clock);
      this.change({ online: false, ended: true });
    });
  }

  /** The time of the server now, in milliseconds since the epoch, which every countdown is drawn from. */
  serverNow = (): number => Date.now() + this.clockOffset;

  /** Whether the server has answered the clock at least once. Before that, `serverNow` is only the clock of this browser. */
  get clockSynced(): boolean {
    return Number.isFinite(this.bestRoundTrip);
  }

  private askForClock(): void {
    this.clockSentAt = Date.now();
    this.send('clock', {});
  }

  /** The server answered at some moment between the request and the answer, and the middle is the best guess. A slower measure than the best one is likely to be skewed, so it is ignored. */
  private measureClock(serverTime: number): void {
    const received = Date.now();
    const roundTrip = received - this.clockSentAt;
    if (roundTrip > this.bestRoundTrip * 2 + ROUND_TRIP_SLACK_MS) {return;}
    this.bestRoundTrip = Math.min(this.bestRoundTrip, roundTrip);
    this.clockOffset = serverTime - (this.clockSentAt + roundTrip / 2);
  }

  get state(): OfficeRoomState {
    return this.room.state;
  }

  getConnection = (): Connection => this.connection;

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  /** Runs after every change of the shared state. */
  onState(listener: () => void): () => void {
    this.room.onStateChange(listener);
    return () => this.room.onStateChange.remove(listener);
  }

  /** Runs after the server sends the marks again. */
  onMarks(listener: () => void): () => void {
    this.markListeners.add(listener);
    return () => this.markListeners.delete(listener);
  }

  on<K extends keyof ServerMessages>(type: K, listener: (payload: ServerMessages[K]) => void): () => void {
    return this.room.onMessage(type, listener);
  }

  move({ x, y }: Point): void {
    this.send('move', { x, y });
  }

  emote(emote: Emote): void {
    this.send('emote', { emote });
  }

  changeCharacter(character: Character): void {
    this.send('character', character);
  }

  pokeDuck(id: string): void {
    this.send('pokeDuck', { id });
  }

  /** Asks to let a duck out of the crate. The wait before the next one starts when the server says that it did. */
  releaseDuck(): void {
    this.send('releaseDuck', {});
  }

  /** Asks for a cup of coffee. The wait before the next one starts when the server says that it was served. */
  drinkCoffee(): void {
    this.send('drinkCoffee', {});
  }

  /** Asks to get on a chair or off it. The shared state is the answer. */
  ride(on: boolean, chair: ChairId): void {
    this.send('ride', { on, chair });
  }

  /** Asks to throw something at a point of the floor. Everybody hears of a throw that the server lets through. */
  throwAt(kind: ThrowKind, { x, y }: Point): void {
    this.send('throw', { kind, x, y });
  }

  /** The facilitator turns focus mode on or off. The shared state is the answer. */
  setFocus(focus: boolean): void {
    this.send('setFocus', { focus });
  }

  pressRedButton(): void {
    this.send('pressRedButton', {});
  }

  /** The session id of whoever holds the role of facilitator, or an empty text while it is vacant. */
  get facilitator(): string {
    return this.state.facilitator ?? '';
  }

  claimFacilitator(key: string): Promise<FacilitatorAnswer> {
    return this.answer<FacilitatorAnswer, 'claimFacilitator'>('facilitatorAnswer', 'claim', 'claimFacilitator', { key });
  }

  handOverFacilitator(to: string): Promise<FacilitatorAnswer> {
    return this.answer<FacilitatorAnswer, 'handOverFacilitator'>('facilitatorAnswer', 'handOver', 'handOverFacilitator', { to });
  }

  dropFacilitator(): Promise<FacilitatorAnswer> {
    return this.answer<FacilitatorAnswer, 'dropFacilitator'>('facilitatorAnswer', 'drop', 'dropFacilitator', {});
  }

  createRetro(): Promise<RetroAnswer> {
    return this.retro('create', 'createRetro', {});
  }

  editRetro(title: RichDocument, subtitle: RichDocument | null, sprint: number): Promise<RetroAnswer> {
    return this.retro('edit', 'editRetro', { title, subtitle, sprint });
  }

  discardRetro(): Promise<RetroAnswer> {
    return this.retro('discard', 'discardRetro', {});
  }

  moveRetro(from: Phase, direction: 'next' | 'back'): Promise<RetroAnswer> {
    return this.retro('move', 'moveRetro', { from, direction });
  }

  closeRetro(): Promise<RetroAnswer> {
    return this.retro('close', 'closeRetro', {});
  }

  startTimer(minutes: number): Promise<RetroAnswer> {
    return this.retro('timer', 'startTimer', { minutes });
  }

  addTime(minutes: number): Promise<RetroAnswer> {
    return this.retro('timer', 'addTime', { minutes });
  }

  stopTimer(): Promise<RetroAnswer> {
    return this.retro('timer', 'stopTimer', {});
  }

  /** The facilitator expands a region to full screen for everybody, or collapses it. */
  expandRegion(region: Region | null): Promise<RetroAnswer> {
    return this.retro('expand', 'expandRegion', { region });
  }

  /** The facilitator opens a vote, ends the one that runs, or takes its results off the screen. */
  startVote(vote: VoteStart): Promise<RetroAnswer> {
    return this.retro('vote', 'startVote', vote);
  }

  endVote(): Promise<RetroAnswer> {
    return this.retro('vote', 'endVote', {});
  }

  dismissVote(): Promise<RetroAnswer> {
    return this.retro('vote', 'dismissVote', {});
  }

  /** Answers an anonymous vote. The server counts it once and keeps no record of who sent it, and neither does this browser beyond the id of the vote. */
  castVote(id: string, option: number): Promise<VoteAnswer> {
    return this.answer<VoteAnswer, 'castVote'>('voteAnswer', 'cast', 'castVote', { id, option }).then(withReason);
  }

  /** Sends an opinion to the suggestion box, where everybody in the office and the developer read it. Without an answer in time, the answer is that the server is not available. */
  sendFeedback(feedback: FeedbackRequest): Promise<FeedbackAnswer> {
    return this.answer<FeedbackAnswer, 'sendFeedback'>('feedbackAnswer', 'send', 'sendFeedback', feedback).then(withReason);
  }

  /** Asks for one page of the opinions of the office, the newest first: the first page for `null`, or the ones older than the opinion with that id. Without an answer in time, the answer is that the server is not available. */
  loadFeedback(before: number | null): Promise<FeedbackPage> {
    return request<FeedbackPage>({
      // The answer repeats what was asked, so that a page that arrives late is never taken for the one that was asked after it.
      listen: (settle) => this.room.onMessage('feedbackList', (page: FeedbackPage) => page.before === before && settle(page)),
      send: () => this.send('requestFeedback', { before }),
      silence: () => ({ ok: false, before, reason: 'unavailable' }),
    });
  }

  /** The id of the last anonymous vote that this person answered. */
  getVoted = (): string | null => this.votedIn;

  subscribeVoted = (listener: () => void): (() => void) => {
    this.votedListeners.add(listener);
    return () => this.votedListeners.delete(listener);
  };

  private markVoted(id: string): void {
    if (this.votedIn === id) {return;}
    this.votedIn = id;
    rememberVoted(id);
    for (const listener of this.votedListeners) {
      listener();
    }
  }

  /** Tells the room whether this person is done with their private writing. */
  markReady(mark: ReadyMark | 'none'): void {
    this.send('markReady', { mark });
  }

  leave(): void {
    void this.room.leave();
  }

  private retro<K extends ClientMessageType>(action: RetroAction, type: K, payload: Payload<K>): Promise<RetroAnswer> {
    return this.answer<RetroAnswer, K>('retroAnswer', action, type, payload);
  }

  /** Sends a message and waits for the answer to its action. Without one in time, the answer is that the server is not available. */
  private answer<A extends { action: string; ok: boolean }, K extends ClientMessageType>(
    type: AnswerType,
    action: A['action'],
    message: K,
    payload: Payload<K>,
  ): Promise<A> {
    return request<A>({
      listen: (settle) => this.room.onMessage(type, (answer: A) => answer.action === action && settle(answer)),
      send: () => this.send(message, payload),
      silence: () => ({ action, ok: false, code: REFUSAL.unavailable }) as unknown as A,
    });
  }

  private change(next: Partial<Connection>): void {
    this.connection = { ...this.connection, ...next };
    for (const listener of this.listeners) {
      listener();
    }
  }
}

/** In development the page comes from Vite and the server has its own port. Everywhere else one address serves both. */
export const ENDPOINT = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;

/** Enters the office, and returns once the first state has arrived. */
export async function enterOffice(key: string, character: Character): Promise<OfficeSession> {
  const joining = new Client(ENDPOINT).join(ROOM_NAME, { key, character, knowsLaterState: true }, OfficeRoomState) as unknown as Promise<OfficeRoom>;
  try {
    return await inTime(joining.then(firstState));
  } catch (error) {
    // An entry that succeeds after its time would leave a person in the office that nobody moves.
    joining.then((room) => room.leave()).catch(() => {});
    throw new EntryError(problemOf(error));
  }
}

async function firstState(room: OfficeRoom): Promise<OfficeSession> {
  const session = new OfficeSession(room);
  if (room.state.people?.has(room.sessionId)) {return session;}
  return new Promise((resolve, reject) => {
    room.onStateChange.once(() => resolve(session));
    room.onLeave(() => reject(new Error('The room closed before its first state')));
  });
}

const ENTRY_TIMEOUT_MS = 15_000;

async function inTime<T>(work: Promise<T>): Promise<T> {
  let timer: ReturnType<typeof setTimeout>;
  const late = new Promise<never>((_resolve, reject) => {
    timer = setTimeout(() => reject(new Error('The server took too long')), ENTRY_TIMEOUT_MS);
  });
  return Promise.race([work, late]).finally(() => clearTimeout(timer));
}

/** Codes of the library for a room that takes nobody else. */
const ROOM_UNAVAILABLE_CODE = 521;
const ROOM_REFUSED_CODE = 522;
const NO_ROOM_CODES: ReadonlySet<number> = new Set([ROOM_UNAVAILABLE_CODE, ROOM_REFUSED_CODE]);

export function problemOf(error: unknown): Problem {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === REFUSAL.wrongKey) {return 'wrongKey';}
  if (code === REFUSAL.tooManyAttempts) {return 'tooManyAttempts';}
  if (code === REFUSAL.invalid) {return 'invalid';}
  if (NO_ROOM_CODES.has(code as number)) {return 'full';}
  return 'unreachable';
}
