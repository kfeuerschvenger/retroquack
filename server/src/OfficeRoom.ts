import { CloseCode, Room, ServerError, validate, type AuthContext, type Client } from '@colyseus/core';
import {
  clientMessages, DUCK_START, DuckState, entrySchema, Floor, FLOOR_BOUNDS, MAX_PEOPLE, OBSTACLES, OfficeRoomState, PATCH_INTERVAL_MS, Person, PLAYER_START, RECONNECTION_SECONDS, REFUSAL,
  type Character, type FacilitatorAction, type Point, type ServerMessages,
} from '@retroquack/shared';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { DuckBrain } from './DuckBrain.ts';
import { MoveGuard } from './MoveGuard.ts';
import type { Storage } from './storage/Storage.ts';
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
  /** Where the connection came from, which counts the failed facilitator keys. */
  address: string;
  nextEmote: number;
  nextCharacter: number;
}

/** The shared office: who is in it, where they are, and the duck. */
export class OfficeRoom extends Room<{ state: OfficeRoomState }> {
  /** The hash of the team key. It is set once, before the server listens. */
  static keyHash = '';
  static limiter = new AttemptLimiter();
  /** The hash of the facilitator key. It is set once, before the server listens. */
  static facilitatorKeyHash = '';
  /**
   * Counts failed facilitator keys apart from failed team keys. Whoever knows the team key can try this one, so it has its own budget, and a person who mistypes one key never loses the other. Fewer attempts fit here, because very few people ever need it.
   */
  static facilitatorLimiter = new AttemptLimiter(5);
  /** Where the retros live. It is set once, before the server listens. */
  static storage: Storage | undefined;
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
    claimFacilitator: validate(clientMessages.claimFacilitator, (client, { key }) => void this.claimFacilitator(client, key)),
    handOverFacilitator: validate(clientMessages.handOverFacilitator, (client, { to }) => this.handOverFacilitator(client, to)),
    dropFacilitator: validate(clientMessages.dropFacilitator, (client) => this.dropFacilitator(client)),
  };

  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly duck = new DuckBrain(this.floor, DUCK_START, (event) => this.announce('duck', event));
  private readonly guests = new Map<string, Guest>();

  /** Runs before a place is reserved, so a wrong key never reaches the room. */
  static override async onAuth(_token: string, options: unknown, context: AuthContext): Promise<{ address: string }> {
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
    // Whoever joins keeps this address, to count the failed facilitator keys that they send later.
    return { address };
  }

  override onCreate(): void {
    this.state.facilitator = '';
    this.state.duck = new DuckState({ ...DUCK_START });
    this.setSimulationInterval((elapsed) => this.tick(elapsed / 1000), TICK_MS);
  }

  override onJoin(client: Client, options: unknown, auth?: { address?: string }): void {
    const { character } = entrySchema.parse(options);
    const start = this.spawnPoint();
    const person = new Person({ name: '', look: '', ...start, online: true });
    dress(person, character);
    this.guests.set(client.sessionId, { guard: new MoveGuard(this.floor, start, Date.now()), address: auth?.address ?? SHARED_ADDRESS, nextEmote: 0, nextCharacter: 0 });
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
    // This runs once the reconnection window is over too, so a lost connection keeps the role for as long as it keeps its place.
    if (this.state.facilitator === client.sessionId) this.state.facilitator = '';
    this.state.people.delete(client.sessionId);
    this.guests.delete(client.sessionId);
  }

  /** A person takes the role when it is vacant and they know its key. Only one connection holds it at any time. */
  private async claimFacilitator(client: Client, key: string): Promise<void> {
    const guest = this.guests.get(client.sessionId);
    if (!guest) return;
    if (this.state.facilitator === client.sessionId) return this.answer(client, 'claim');
    if (this.state.facilitator !== '') return this.answer(client, 'claim', REFUSAL.taken);
    const { facilitatorLimiter } = OfficeRoom;
    if (!facilitatorLimiter.start(guest.address)) return this.answer(client, 'claim', REFUSAL.tooManyAttempts);
    let success = false;
    try {
      success = await matchesKey(key, OfficeRoom.facilitatorKeyHash);
    } catch (error) {
      console.error('The facilitator key could not be checked', error);
    } finally {
      facilitatorLimiter.finish(guest.address, success);
    }
    if (!success) return this.answer(client, 'claim', REFUSAL.wrongKey);
    // The check takes time, and in that time somebody else may have taken the role, or this person may have left.
    if (!this.state.people.has(client.sessionId)) return;
    if (this.state.facilitator !== '') return this.answer(client, 'claim', REFUSAL.taken);
    this.state.facilitator = client.sessionId;
    this.answer(client, 'claim');
  }

  /** Only the facilitator gives the role, and only to somebody who is in the room with a live connection. */
  private handOverFacilitator(client: Client, to: string): void {
    if (this.state.facilitator !== client.sessionId) return this.answer(client, 'handOver', REFUSAL.notFacilitator);
    const person = this.state.people.get(to);
    if (to === client.sessionId) return this.answer(client, 'handOver', REFUSAL.invalid);
    if (!person?.online) return this.answer(client, 'handOver', REFUSAL.absent);
    this.state.facilitator = to;
    this.answer(client, 'handOver');
  }

  private dropFacilitator(client: Client): void {
    if (this.state.facilitator !== client.sessionId) return this.answer(client, 'drop', REFUSAL.notFacilitator);
    this.state.facilitator = '';
    this.answer(client, 'drop');
  }

  private answer(client: Client, action: FacilitatorAction, code?: number): void {
    client.send('facilitatorAnswer', code === undefined ? { action, ok: true } : { action, ok: false, code });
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
