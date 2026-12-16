import { CloseCode, Room, ServerError, validate, type AuthContext, type Client } from '@colyseus/core';
import {
  clientMessages, DUCK_START, DuckState, entrySchema, Floor, FLOOR_BOUNDS, MAX_PEOPLE, OBSTACLES, OfficeRoomState, PATCH_INTERVAL_MS, Person, PLAYER_START, RECONNECTION_SECONDS, REFUSAL,
  type Character, type Point, type ServerMessages,
} from '@retroquack/shared';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { DuckBrain } from './DuckBrain.ts';
import { MoveGuard } from './MoveGuard.ts';
import { matchesKey } from './teamKey.ts';

const TICK_MS = 50;
/** People appear in a circle of this size, so that they do not stand on top of each other. */
const SPAWN_RADIUS = 70;
/** Enough for a walking client with its emotes, and far from what a flood would need. */
const MESSAGES_PER_SECOND = 40;
const EMOTE_INTERVAL_MS = 400;
/** Shorter than the window of the wardrobe takes to open, so it never drops the change of a person. */
const CHARACTER_INTERVAL_MS = 250;
/** What the server sees when the network fails. A closed or reloaded page says goodbye with another code, and so does someone that the server expels. */
const LOST_CODES: readonly number[] = [CloseCode.NO_STATUS_RECEIVED, CloseCode.ABNORMAL_CLOSURE, CloseCode.MAY_TRY_RECONNECT];
/** The address of everybody when no header tells them apart. */
const SHARED_ADDRESS = 'everybody';

interface Guest {
  guard: MoveGuard;
  nextEmote: number;
  nextCharacter: number;
}

/** The shared office: who is in it, where they are, and the duck. */
export class OfficeRoom extends Room<{ state: OfficeRoomState }> {
  /** The hash of the team key. It is set once, before the server listens. */
  static keyHash = '';
  static limiter = new AttemptLimiter();
  /** The header where the proxy writes the address of the client. Any other header can be invented by the client, so it is never read. */
  static addressHeader: string | undefined;

  override maxClients = MAX_PEOPLE;
  override patchRate = PATCH_INTERVAL_MS;
  override maxMessagesPerSecond = MESSAGES_PER_SECOND;
  // The office stays open while nobody is in it, because clients can join a room and cannot create one.
  override autoDispose = false;
  override state = new OfficeRoomState();

  override messages = {
    move: validate(clientMessages.move, (client, target) => this.move(client, target)),
    emote: validate(clientMessages.emote, (client, { emote }) => {
      if (this.takeTurn(client, 'nextEmote', EMOTE_INTERVAL_MS)) this.announce('emote', { id: client.sessionId, emote });
    }),
    character: validate(clientMessages.character, (client, character) => {
      const person = this.state.people.get(client.sessionId);
      if (person && this.takeTurn(client, 'nextCharacter', CHARACTER_INTERVAL_MS)) dress(person, character);
    }),
    pokeDuck: validate(clientMessages.pokeDuck, () => this.duck.poke()),
  };

  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly duck = new DuckBrain(this.floor, DUCK_START, (event) => this.announce('duck', event));
  private readonly guests = new Map<string, Guest>();

  /** Runs before a place is reserved, so a wrong key never reaches the room. */
  static override async onAuth(_token: string, options: unknown, context: AuthContext): Promise<true> {
    const entry = entrySchema.safeParse(options);
    if (!entry.success) throw new ServerError(REFUSAL.invalid, 'invalid entry');
    const { limiter } = OfficeRoom;
    const address = addressOf(context);
    if (!limiter.start(address)) throw new ServerError(REFUSAL.tooManyAttempts, 'too many attempts');
    let success = false;
    try {
      success = await matchesKey(entry.data.key, OfficeRoom.keyHash);
    } finally {
      limiter.finish(address, success);
    }
    if (!success) throw new ServerError(REFUSAL.wrongKey, 'wrong key');
    return true;
  }

  override onCreate(): void {
    this.state.duck = new DuckState({ ...DUCK_START });
    this.setSimulationInterval((elapsed) => this.tick(elapsed / 1000), TICK_MS);
  }

  override onJoin(client: Client, options: unknown): void {
    const { character } = entrySchema.parse(options);
    const start = this.spawnPoint();
    const person = new Person({ name: '', look: '', ...start, online: true });
    dress(person, character);
    this.guests.set(client.sessionId, { guard: new MoveGuard(this.floor, start, Date.now()), nextEmote: 0, nextCharacter: 0 });
    this.state.people.set(client.sessionId, person);
  }

  /** Without a reconnection, `onLeave` follows at once. */
  override onDrop(client: Client, code?: number): void {
    if (!LOST_CODES.includes(code ?? CloseCode.NO_STATUS_RECEIVED)) return;
    const person = this.state.people.get(client.sessionId);
    if (person) person.online = false;
    this.allowReconnection(client, RECONNECTION_SECONDS);
  }

  override onReconnect(client: Client): void {
    const person = this.state.people.get(client.sessionId);
    const guest = this.guests.get(client.sessionId);
    if (!person || !guest) return;
    person.online = true;
    // The last steps before the loss may not have arrived, so the client starts again from where everyone sees it.
    this.correct(client, guest);
  }

  override onLeave(client: Client): void {
    this.state.people.delete(client.sessionId);
    this.guests.delete(client.sessionId);
  }

  private tick(seconds: number): void {
    this.duck.update(seconds);
    const { x, y } = this.duck.position;
    this.state.duck.x = Math.round(x);
    this.state.duck.y = Math.round(y);
  }

  private move(client: Client, target: Point): void {
    const person = this.state.people.get(client.sessionId);
    const guest = this.guests.get(client.sessionId);
    if (!person || !guest) return;
    if (guest.guard.accept(target, Date.now())) {
      person.x = target.x;
      person.y = target.y;
    } else {
      this.correct(client, guest);
    }
  }

  private correct(client: Client, { guard }: Guest): void {
    const payload: ServerMessages['correct'] = { ...guard.position };
    client.send('correct', payload);
  }

  private announce<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void {
    this.broadcast(type, payload);
  }

  /** Whether enough time has passed since the last action of this kind. */
  private takeTurn(client: Client, action: 'nextEmote' | 'nextCharacter', interval: number): boolean {
    const guest = this.guests.get(client.sessionId);
    const now = Date.now();
    if (!guest || now < guest[action]) return false;
    guest[action] = now + interval;
    return true;
  }

  private spawnPoint(): Point {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * SPAWN_RADIUS;
    const { x, y } = this.floor.nearestFree({ x: PLAYER_START.x + Math.cos(angle) * distance, y: PLAYER_START.y + Math.sin(angle) * distance });
    return { x: Math.round(x), y: Math.round(y) };
  }
}

/** A proxy appends what it knows at the end of the header, after anything that the client wrote. */
function addressOf({ headers }: AuthContext): string {
  const value = OfficeRoom.addressHeader && headers.get(OfficeRoom.addressHeader);
  return (value && value.split(',').at(-1)?.trim()) || SHARED_ADDRESS;
}

function dress(person: Person, { name, look }: Character): void {
  person.name = name;
  person.look = JSON.stringify(look);
}
