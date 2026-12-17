import { Client, type Room } from '@colyseus/sdk';
import { OfficeRoomState, REFUSAL, ROOM_NAME, type Character, type Emote, type FacilitatorAnswer, type Point, type ServerMessages } from '@retroquack/shared';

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

/** The place of this browser in the shared office. */
export class OfficeSession {
  readonly id: string;
  private readonly room: OfficeRoom;
  private connection: Connection = { online: true, ended: false };
  private readonly listeners = new Set<() => void>();

  constructor(room: OfficeRoom) {
    this.room = room;
    this.id = room.sessionId;
    // The library reconnects only after a few seconds of good connection, which would expel someone who loses the network right after entering.
    room.reconnection.minUptime = 0;
    // Messages can arrive while the office is still loading, and they mean nothing until it is there.
    for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer'] satisfies (keyof ServerMessages)[]) room.onMessage(type, () => {});
    room.onDrop(() => this.change({ online: false }));
    room.onReconnect(() => this.change({ online: true }));
    room.onLeave(() => this.change({ online: false, ended: true }));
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

  on<K extends keyof ServerMessages>(type: K, listener: (payload: ServerMessages[K]) => void): () => void {
    return this.room.onMessage(type, listener);
  }

  move({ x, y }: Point): void {
    this.room.send('move', { x, y });
  }

  emote(emote: Emote): void {
    this.room.send('emote', { emote });
  }

  changeCharacter(character: Character): void {
    this.room.send('character', character);
  }

  pokeDuck(): void {
    this.room.send('pokeDuck', {});
  }

  /** The session id of whoever holds the role of facilitator, or an empty text while it is vacant. */
  get facilitator(): string {
    return this.state.facilitator ?? '';
  }

  claimFacilitator(key: string): Promise<FacilitatorAnswer> {
    return this.askAboutRole('claim', () => this.room.send('claimFacilitator', { key }));
  }

  handOverFacilitator(to: string): Promise<FacilitatorAnswer> {
    return this.askAboutRole('handOver', () => this.room.send('handOverFacilitator', { to }));
  }

  dropFacilitator(): Promise<FacilitatorAnswer> {
    return this.askAboutRole('drop', () => this.room.send('dropFacilitator', {}));
  }

  leave(): void {
    void this.room.leave();
  }

  /** Sends a request about the role and waits for its answer. Without one in time, the answer is that the server is not available. */
  private askAboutRole(action: FacilitatorAnswer['action'], send: () => void): Promise<FacilitatorAnswer> {
    return new Promise((resolve) => {
      const finish = (answer: FacilitatorAnswer) => {
        clearTimeout(timer);
        stop();
        resolve(answer);
      };
      const stop = this.room.onMessage('facilitatorAnswer', (answer: FacilitatorAnswer) => {
        if (answer.action === action) finish(answer);
      });
      const timer = setTimeout(() => finish({ action, ok: false, code: REFUSAL.unavailable }), ANSWER_TIMEOUT_MS);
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
