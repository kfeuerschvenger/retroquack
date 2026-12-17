import { Client, type Room } from '@colyseus/sdk';
import { OfficeRoomState, REFUSAL, ROOM_NAME, type Character, type Emote, type Point, type ServerMessages } from '@retroquack/shared';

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
    for (const type of ['correct', 'emote', 'duck'] satisfies (keyof ServerMessages)[]) room.onMessage(type, () => {});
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

  leave(): void {
    void this.room.leave();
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
