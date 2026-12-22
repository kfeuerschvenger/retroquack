/**
 * What the tools that talk to a running office have in common: a connection that records what the room tells it, the keys that a run needs, and the waits that a script makes between steps.
 */
import { randomBytes, randomInt } from 'node:crypto';
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_LOOK, OfficeRoomState, REFUSAL, ROOM_NAME, type Look, type NoteAnswer, type NotesUpdate, type NoteView } from '@retroquack/shared';

export type Office = Room<unknown, OfficeRoomState>;

/** A failure that a person running a tool can act on. The message says what happened and what to do. */
export class ToolError extends Error {}

/** How long a request or a wait lasts before it gives up, and how often a wait looks again. */
const DEFAULT_WAIT_MS = 8000;
const POLL_MS = 25;
/** The pause before a request that the room turned down for coming too soon, or for finding the role taken, is sent again. */
const RETRY_PAUSE_MS = 400;
const NOTE_ATTEMPTS = 4;

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => setTimeout(resolve, ms));

/** How many bytes the id and the key of a note are made of. */
export const NOTE_ID_BYTES = 12;
export const NOTE_KEY_BYTES = 24;

/** Runs `work` for each item in turn, and starts the next only when the one before has finished. */
export function sequentially<T>(items: readonly T[], work: (item: T) => Promise<unknown>): Promise<void> {
  return items.reduce<Promise<void>>(
    (previous, item) =>
      previous.then(async () => {
        await work(item);
      }),
    Promise.resolve(),
  );
}

/** One of the options, at random. Every caller passes a list that is not empty, so an empty one is a mistake that is named and not a silent undefined. */
export function pick<T>(options: readonly T[]): T {
  if (options.length === 0) {throw new RangeError('pick needs at least one option');}
  return options[randomInt(options.length)];
}

/** Random hexadecimal text of `bytes` bytes, which is what the ids and keys of notes are made of. */
export const randomHex = (bytes: number): string => randomBytes(bytes).toString('hex');

/** The http address of a server given as http, https, ws or wss, without a closing slash. */
export function httpBase(url: string): string {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new ToolError(`"${url}" is not an address. Use something like http://localhost:2567 or https://retroquack.example.com`);
  }
  if (parsed.protocol === 'ws:') {parsed.protocol = 'http:';}
  if (parsed.protocol === 'wss:') {parsed.protocol = 'https:';}
  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {throw new ToolError(`"${url}" must start with http, https, ws or wss`);}
  return parsed.origin;
}

/** The keys of the office, read from the environment and never from the command line. A development server on this machine has known keys, so they are the fallback there and nowhere else. */
export function readKeys(url: string, environment: NodeJS.ProcessEnv = process.env, needFacilitator = true): { teamKey: string; facilitatorKey: string | undefined } {
  const { hostname } = new URL(httpBase(url));
  const local = hostname === 'localhost' || hostname === '127.0.0.1' || hostname === '[::1]';
  const teamKey = environment.TEAM_KEY ?? (local ? 'cuac' : undefined);
  const facilitatorKey = environment.FACILITATOR_KEY ?? (local ? 'pato' : undefined);
  if (!teamKey) {throw new ToolError('Set TEAM_KEY in the environment: the key of the office at this address.');}
  // A run that never takes the role has no use for its key, so it does not ask for it.
  if (needFacilitator && !facilitatorKey) {throw new ToolError('Set FACILITATOR_KEY in the environment: the key of the facilitator role at this address.');}
  return { teamKey, facilitatorKey };
}

/** Waits `ms`, or less when the signal is aborted. */
export function pause(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    if (signal?.aborted) {
      resolve();
      return;
    }
    const done = () => {
      clearTimeout(timer);
      signal?.removeEventListener('abort', done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal?.addEventListener('abort', done);
  });
}

/** Polls until `condition` holds, and fails with a message that names what was awaited. */
export function until(condition: () => boolean, label: string, timeoutMs = DEFAULT_WAIT_MS, everyMs = POLL_MS): Promise<void> {
  const deadline = Date.now() + timeoutMs;
  return new Promise((resolve, reject) => {
    const check = (): void => {
      try {
        if (condition()) {
          resolve();
        } else if (Date.now() > deadline) {
          reject(new ToolError(`Timed out waiting for ${label}`));
        } else {
          setTimeout(check, everyMs);
        }
      } catch (error) {
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    };
    check();
  });
}

/** The messages that the room sends to a client. Each one is listened to, so that the client never warns about a type nobody handles. */
const MESSAGE_TYPES = [
  'correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock', 'imageTicket', 'marks', 'notes', 'spotlight', 'noteAnswer', 'voteAnswer', 'archive', 'archivedBoard', 'feedbackAnswer', 'feedbackList',
] as const;

type Listener = (type: string, payload: unknown) => void;

/** The answer to a request about the retro carries the action that it answers. */
const RETRO_ACTION: Record<string, string> = { createRetro: 'create', editRetro: 'edit', discardRetro: 'discard', moveRetro: 'move', closeRetro: 'close', startVote: 'vote', endVote: 'vote', dismissVote: 'vote', expandRegion: 'expand' };

/** One person in the office, driven by a script. It keeps the notes that the room told it about, and lets the script wait for an answer. */
export class Session {
  readonly room: Office;
  readonly name: string;
  /** What the room last said about every note, as this person may read it. */
  readonly notes = new Map<string, NoteView>();
  /** The refusals of requests about notes, which a step that waits for a change checks so that it fails instead of timing out. */
  readonly refusals: Extract<NoteAnswer, { ok: false }>[] = [];
  private readonly listeners = new Set<Listener>();

  private constructor(room: Office, name: string) {
    this.room = room;
    this.name = name;
    for (const type of MESSAGE_TYPES) {room.onMessage(type, (payload: unknown) => this.receive(type, payload));}
  }

  /** Enters the office with the team key. */
  static async join(base: string, key: string, name: string, look: Look = DEFAULT_LOOK): Promise<Session> {
    let room: Office;
    try {
      room = await new Client(base).join(ROOM_NAME, { key, character: { name, look } }, OfficeRoomState);
    } catch (error) {
      throw new ToolError(explainJoin(error, base));
    }
    const session = new Session(room, name);
    if (!room.state.people?.has(room.sessionId)) {await new Promise<void>((resolve) => room.onStateChange.once(() => resolve()));}
    return session;
  }

  get id(): string {
    return this.room.sessionId;
  }

  send(type: string, payload: object): void {
    this.room.send(type, payload);
  }

  /** Calls `listener` for every message that arrives, and returns the function that stops it. */
  listen(listener: Listener): () => void {
    this.listeners.add(listener);
    return () => void this.listeners.delete(listener);
  }

  /** Sends a request and waits for the answer that `match` accepts. The wait starts before the request leaves, so that a fast answer is never missed. */
  request<T>(type: string, payload: object, answer: string, match: (payload: T) => boolean, timeoutMs = DEFAULT_WAIT_MS): Promise<T> {
    return new Promise<T>((resolve, reject) => {
      const stop = this.listen((kind, body) => {
        if (kind !== answer || !match(body as T)) {return;}
        clearTimeout(timer);
        stop();
        resolve(body as T);
      });
      const timer = setTimeout(() => {
        stop();
        reject(new ToolError(`${this.name} got no answer to ${type}`));
      }, timeoutMs);
      this.room.send(type, payload);
    });
  }

  /** A request about the retro, answered with its code, or `undefined` when it worked. */
  async retro(type: string, payload: object = {}): Promise<number | undefined> {
    const action = RETRO_ACTION[type];
    const answer = await this.request<{ action: string; ok: boolean; code?: number }>(type, payload, 'retroAnswer', (body) => body.action === action);
    return answer.ok ? undefined : (answer.code ?? REFUSAL.unavailable);
  }

  /**
   * A request about a note, answered once for the action and note that it names. A request that the room turns down only because it came too soon is sent again after a pause, which is what a person who clicks twice would see.
   */
  async note(type: string, payload: { id: string; [field: string]: unknown }, action: NoteAnswer['action']): Promise<NoteAnswer> {
    return this.attemptNote(type, payload, action, NOTE_ATTEMPTS);
  }

  private async attemptNote(type: string, payload: { id: string; [field: string]: unknown }, action: NoteAnswer['action'], attempts: number): Promise<NoteAnswer> {
    const answer = await this.request<NoteAnswer>(type, payload, 'noteAnswer', (body) => body.action === action && body.id === payload.id);
    if (answer.ok || answer.reason !== 'throttled') {return answer;}
    await sleep(RETRY_PAUSE_MS);
    return attempts > 1 ? this.attemptNote(type, payload, action, attempts - 1) : answer;
  }

  leave(): Promise<unknown> {
    return this.room.leave().catch(() => undefined);
  }

  private receive(type: string, payload: unknown): void {
    if (type === 'notes') {
      const update = payload as NotesUpdate;
      if (update.replace) {this.notes.clear();}
      for (const id of update.removed) {this.notes.delete(id);}
      for (const note of update.notes) {this.notes.set(note.id, note);}
    }
    if (type === 'noteAnswer' && !(payload as NoteAnswer).ok) {this.refusals.push(payload as Extract<NoteAnswer, { ok: false }>);}
    for (const listener of this.listeners) {listener(type, payload);}
  }
}

/** What a failed entry means for the person who runs the tool. */
export function explainJoin(error: unknown, base: string): string {
  const { code, message } = error as { code?: number; message?: string };
  if (code === REFUSAL.wrongKey) {return 'The office refused the team key. Check TEAM_KEY.';}
  if (code === REFUSAL.tooManyAttempts) {return 'The office has refused too many keys from this address. Wait a few minutes and try again.';}
  if (message?.toLowerCase().includes('full') || message?.includes('locked')) {return 'The office is full (25 people). Try again when somebody leaves.';}
  return `Could not enter the office at ${base}: ${message ?? 'unknown error'}`;
}

/** Takes the role of facilitator, and waits until the room shows who holds it. The key is checked by the server, which refuses a wrong one and counts the attempt. */
export async function claimFacilitator(session: Session, key: string): Promise<void> {
  type Answer = { action: string; ok: boolean; code?: number; retroFailed?: true };
  const claim = () => session.request<Answer>('claimFacilitator', { key }, 'facilitatorAnswer', (body) => body.action === 'claim');
  // The person who held the role a moment ago may still be closing their connection, and the room frees the role when it sees it closed.
  const deadline = Date.now() + DEFAULT_WAIT_MS;
  const retryWhileTaken = async (current: Answer): Promise<Answer> => {
    if (current.ok || current.code !== REFUSAL.taken || Date.now() >= deadline) {return current;}
    await sleep(RETRY_PAUSE_MS);
    return retryWhileTaken(await claim());
  };
  const answer = await retryWhileTaken(await claim());
  if (!answer.ok) {
    if (answer.code === REFUSAL.wrongKey) {throw new ToolError('The office refused the facilitator key. Check FACILITATOR_KEY.');}
    if (answer.code === REFUSAL.taken) {throw new ToolError('Somebody already holds the facilitator role in this office. Ask them to drop it, or wait.');}
    if (answer.code === REFUSAL.tooManyAttempts) {throw new ToolError('Too many wrong facilitator keys were sent from this address. Wait a few minutes and try again.');}
    throw new ToolError(`The facilitator role was refused (code ${answer.code ?? 'unknown'})`);
  }
  if (answer.retroFailed) {throw new ToolError('The facilitator role was taken, but the office could not open a retro.');}
  await until(() => session.room.state.facilitator === session.id && session.room.state.retro.id !== '', 'the retro of the new facilitator');
}

/** Asks for the notes that this person may read, which is how the board is looked at without touching it. */
export async function readBoard(session: Session): Promise<NoteView[]> {
  await session.request('requestNotes', { keys: [] }, 'notes', (update: NotesUpdate) => update.replace);
  return [...session.notes.values()];
}

/** The notes that people wrote in this retro, as opposed to the actions that an earlier retro handed on. */
export const writtenNotes = (notes: readonly NoteView[]): NoteView[] => notes.filter((note) => note.hidden || note.carried === 0);
