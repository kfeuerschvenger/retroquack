import { Client, type Room } from '@colyseus/sdk';
import {
  OfficeRoomState, REFUSAL, ROOM_NAME,
  type Character, type Emote, type FacilitatorAnswer, type FeedbackAnswer, type FeedbackPage, type FeedbackRequest, type MarksUpdate, type Phase, type Point, type ReadyMark, type Region, type RetroAction, type RetroAnswer, type RichDocument, type ServerMessages, type VoteAnswer, type VoteStart,
} from '@retroquack/shared';
import { ArchiveBook } from './ArchiveBook.ts';
import { recallVoted, rememberVoted } from './ballot.ts';
import { NoteBook } from './NoteBook.ts';
import type { Send } from './send.ts';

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

const ANSWER_TIMEOUT_MS = 10_000;
/** How often the clock of the server is measured again. */
const CLOCK_INTERVAL_MS = 60_000;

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

  constructor(room: OfficeRoom) {
    this.room = room;
    this.id = room.sessionId;
    // The library reconnects only after a few seconds of good connection, which would expel someone who loses the network right after entering.
    room.reconnection.minUptime = 0;
    // Messages can arrive while the office is still loading, and they mean nothing until it is there.
    for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'feedbackAnswer', 'feedbackList'] satisfies (keyof ServerMessages)[]) room.onMessage(type, () => {});
    room.onMessage('voteAnswer', (answer: ServerMessages['voteAnswer']) => {
      // An answer that counted, and one that was refused because this connection had already answered, both mean that the vote has this person's answer.
      if (answer.id !== undefined && (answer.ok || answer.reason === 'already')) this.markVoted(answer.id);
    });
    room.onMessage('clock', ({ now }: ServerMessages['clock']) => this.measureClock(now));
    room.onMessage('notes', (update: ServerMessages['notes']) => this.notes.applyNotes(update));
    room.onMessage('imageTicket', ({ ticket }: ServerMessages['imageTicket']) => this.notes.applyTicket(ticket));
    room.onMessage('spotlight', (spotlight: ServerMessages['spotlight']) => this.notes.applySpotlight(spotlight));
    room.onMessage('noteAnswer', (answer: ServerMessages['noteAnswer']) => this.notes.applyAnswer(answer));
    room.onMessage('archive', (list: ServerMessages['archive']) => this.archive.applyList(list));
    room.onMessage('archivedBoard', (answer: ServerMessages['archivedBoard']) => this.archive.applyBoard(answer));
    room.onMessage('marks', (update: MarksUpdate) => {
      this.marks = update;
      this.markListeners.forEach((listener) => listener());
    });
    this.askForClock();
    const clock = setInterval(() => this.askForClock(), CLOCK_INTERVAL_MS);
    room.onDrop(() => this.change({ online: false }));
    room.onReconnect(() => {
      this.change({ online: true });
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

  private askForClock(): void {
    this.clockSentAt = Date.now();
    this.send('clock', {});
  }

  /** The server answered at some moment between the request and the answer, and the middle is the best guess. A slower measure than the best one is likely to be skewed, so it is ignored. */
  private measureClock(serverTime: number): void {
    const received = Date.now();
    const roundTrip = received - this.clockSentAt;
    if (roundTrip > this.bestRoundTrip * 2 + 20) return;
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

  pokeDuck(): void {
    this.send('pokeDuck', {});
  }

  /** The session id of whoever holds the role of facilitator, or an empty text while it is vacant. */
  get facilitator(): string {
    return this.state.facilitator ?? '';
  }

  claimFacilitator(key: string): Promise<FacilitatorAnswer> {
    return this.askAboutRole('claim', () => this.send('claimFacilitator', { key }));
  }

  handOverFacilitator(to: string): Promise<FacilitatorAnswer> {
    return this.askAboutRole('handOver', () => this.send('handOverFacilitator', { to }));
  }

  dropFacilitator(): Promise<FacilitatorAnswer> {
    return this.askAboutRole('drop', () => this.send('dropFacilitator', {}));
  }

  createRetro(): Promise<RetroAnswer> {
    return this.askAboutRetro('create', () => this.send('createRetro', {}));
  }

  editRetro(title: RichDocument, subtitle: RichDocument | null, sprint: number): Promise<RetroAnswer> {
    return this.askAboutRetro('edit', () => this.send('editRetro', { title, subtitle, sprint }));
  }

  discardRetro(): Promise<RetroAnswer> {
    return this.askAboutRetro('discard', () => this.send('discardRetro', {}));
  }

  moveRetro(from: Phase, direction: 'next' | 'back'): Promise<RetroAnswer> {
    return this.askAboutRetro('move', () => this.send('moveRetro', { from, direction }));
  }

  closeRetro(): Promise<RetroAnswer> {
    return this.askAboutRetro('close', () => this.send('closeRetro', {}));
  }

  startTimer(minutes: number): Promise<RetroAnswer> {
    return this.askAboutRetro('timer', () => this.send('startTimer', { minutes }));
  }

  addTime(minutes: number): Promise<RetroAnswer> {
    return this.askAboutRetro('timer', () => this.send('addTime', { minutes }));
  }

  stopTimer(): Promise<RetroAnswer> {
    return this.askAboutRetro('timer', () => this.send('stopTimer', {}));
  }

  /** The facilitator expands a region to full screen for everybody, or collapses it. */
  expandRegion(region: Region | null): Promise<RetroAnswer> {
    return this.askAboutRetro('expand', () => this.send('expandRegion', { region }));
  }

  /** The facilitator opens a vote, ends the one that runs, or takes its results off the screen. */
  startVote(request: VoteStart): Promise<RetroAnswer> {
    return this.askAboutRetro('vote', () => this.send('startVote', request));
  }

  endVote(): Promise<RetroAnswer> {
    return this.askAboutRetro('vote', () => this.send('endVote', {}));
  }

  dismissVote(): Promise<RetroAnswer> {
    return this.askAboutRetro('vote', () => this.send('dismissVote', {}));
  }

  /** Answers an anonymous vote. The server counts it once and keeps no record of who sent it, and neither does this browser beyond the id of the vote. */
  castVote(id: string, option: number): Promise<VoteAnswer> {
    return this.ask<VoteAnswer>('voteAnswer', 'cast', () => this.send('castVote', { id, option })).then((answer) => (answer.ok || answer.reason ? answer : { ...answer, reason: 'unavailable' }));
  }

  /** Sends an opinion to the suggestion box, where everybody in the office and the developer read it. Without an answer in time, the answer is that the server is not available. */
  sendFeedback(request: FeedbackRequest): Promise<FeedbackAnswer> {
    return this.ask<FeedbackAnswer>('feedbackAnswer', 'send', () => this.send('sendFeedback', request)).then((answer) => (answer.ok || answer.reason ? answer : { ...answer, reason: 'unavailable' }));
  }

  /** Asks for one page of the opinions of the office, the newest first: the first page for `null`, or the ones older than the opinion with that id. Without an answer in time, the answer is that the server is not available. */
  loadFeedback(before: number | null): Promise<FeedbackPage> {
    return new Promise((resolve) => {
      const finish = (page: FeedbackPage) => {
        clearTimeout(timer);
        stop();
        resolve(page);
      };
      // The answer repeats what was asked, so that a page that arrives late is never taken for the one that was asked after it.
      const stop = this.room.onMessage('feedbackList', (page: FeedbackPage) => {
        if (page.before === before) finish(page);
      });
      const timer = setTimeout(() => finish({ ok: false, before, reason: 'unavailable' }), ANSWER_TIMEOUT_MS);
      this.send('requestFeedback', { before });
    });
  }

  /** The id of the last anonymous vote that this person answered. */
  getVoted = (): string | null => this.votedIn;

  subscribeVoted = (listener: () => void): (() => void) => {
    this.votedListeners.add(listener);
    return () => this.votedListeners.delete(listener);
  };

  private markVoted(id: string): void {
    if (this.votedIn === id) return;
    this.votedIn = id;
    rememberVoted(id);
    this.votedListeners.forEach((listener) => listener());
  }

  /** Tells the room whether this person is done with their private writing. */
  markReady(mark: ReadyMark | 'none'): void {
    this.send('markReady', { mark });
  }

  leave(): void {
    void this.room.leave();
  }

  /** Sends a request about the role and waits for its answer. Without one in time, the answer is that the server is not available. */
  private askAboutRole(action: FacilitatorAnswer['action'], send: () => void): Promise<FacilitatorAnswer> {
    return this.ask<FacilitatorAnswer>('facilitatorAnswer', action, send);
  }

  private askAboutRetro(action: RetroAction, send: () => void): Promise<RetroAnswer> {
    return this.ask<RetroAnswer>('retroAnswer', action, send);
  }

  private ask<A extends { action: string; ok: boolean }>(type: 'facilitatorAnswer' | 'retroAnswer' | 'voteAnswer' | 'feedbackAnswer', action: A['action'], send: () => void): Promise<A> {
    return new Promise((resolve) => {
      const finish = (answer: A) => {
        clearTimeout(timer);
        stop();
        resolve(answer);
      };
      const stop = this.room.onMessage(type, (answer: A) => {
        if (answer.action === action) finish(answer);
      });
      const timer = setTimeout(() => finish({ action, ok: false, code: REFUSAL.unavailable } as unknown as A), ANSWER_TIMEOUT_MS);
      send();
    });
  }

  private change(next: Partial<Connection>): void {
    this.connection = { ...this.connection, ...next };
    this.listeners.forEach((listener) => listener());
  }
}

/** In development the page comes from Vite and the server has its own port. Everywhere else one address serves both. */
export const ENDPOINT = import.meta.env.DEV ? `http://${location.hostname}:2567` : location.origin;

/** Enters the office, and returns once the first state has arrived. */
export async function enterOffice(key: string, character: Character): Promise<OfficeSession> {
  const joining = new Client(ENDPOINT).join(ROOM_NAME, { key, character }, OfficeRoomState) as unknown as Promise<OfficeRoom>;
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
  if (room.state.people?.has(room.sessionId)) return session;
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
const NO_ROOM_CODES = [521, 522];

export function problemOf(error: unknown): Problem {
  const code = (error as { code?: unknown } | null)?.code;
  if (code === REFUSAL.wrongKey) return 'wrongKey';
  if (code === REFUSAL.tooManyAttempts) return 'tooManyAttempts';
  if (code === REFUSAL.invalid) return 'invalid';
  if (NO_ROOM_CODES.includes(code as number)) return 'full';
  return 'unreachable';
}
