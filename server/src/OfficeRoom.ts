import { CloseCode, Room, type AuthContext, type Client } from '@colyseus/core';
import { ChaosState, entrySchema, Floor, FLOOR_BOUNDS, MAX_PEOPLE, OBSTACLES, OfficeRoomState, PATCH_INTERVAL_MS, Person, PLAYER_START, RECONNECTION_SECONDS, RetroState, type Point, type StateView } from '@retroquack/shared';
import { Archive } from './Archive.ts';
import { authenticate, SHARED_ADDRESS } from './authenticate.ts';
import { ChaosDesk } from './ChaosDesk.ts';
import { CoffeeBar } from './CoffeeBar.ts';
import { DuckPond } from './DuckPond.ts';
import { FacilitatorRole } from './FacilitatorRole.ts';
import { FeedbackDesk } from './FeedbackDesk.ts';
import { FloorMarks } from './FloorMarks.ts';
import { actionHandlers } from './handlers/actions.ts';
import { archiveHandlers } from './handlers/archive.ts';
import { chaosHandlers } from './handlers/chaos.ts';
import type { Guest, RoomContext } from './handlers/context.ts';
import { facilitatorHandlers } from './handlers/facilitator.ts';
import { feedbackHandlers } from './handlers/feedback.ts';
import { imageHandlers } from './handlers/images.ts';
import { noteHandlers } from './handlers/notes.ts';
import { correct, dress, presenceHandlers } from './handlers/presence.ts';
import { retroHandlers } from './handlers/retro.ts';
import { voteHandlers } from './handlers/votes.ts';
import { registerMessages, type RegisteredMessages } from './messageHandlers.ts';
import { MoveGuard } from './MoveGuard.ts';
import { NoteBoard } from './NoteBoard.ts';
import { laterStateView } from './laterState.ts';
import { OfficeChairs } from './OfficeChairs.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { RetroDesk } from './RetroDesk.ts';
import { RetroDirector } from './RetroDirector.ts';
import { Throttles } from './Throttles.ts';
import { Throwables } from './Throwables.ts';
import { VoteBooth } from './VoteBooth.ts';

const TICK_MS = 50;
/** People appear in a circle of this size, so that they do not stand on top of each other. */
const SPAWN_RADIUS = 70;
/** Enough for a walking client with its emotes, and far from what a flood would need. */
const MESSAGES_PER_SECOND = 40;
/** What the server sees when the network fails. A closed or reloaded page says goodbye with another code, and so does someone that the server expels. */
const LOST_CODES: ReadonlySet<number> = new Set([CloseCode.NO_STATUS_RECEIVED, CloseCode.ABNORMAL_CLOSURE, CloseCode.MAY_TRY_RECONNECT]);

/**
 * The shared office: who is in it, where they are, and the ducks. The room keeps the lifecycle of Colyseus and the wiring of its services, and every feature lives outside it: each one has a service, and a module of handlers for its messages. It is built from the dependencies of one office, which `officeRoom` binds.
 */
export class OfficeRoom extends Room<{ state: OfficeRoomState }> {
  override maxClients = MAX_PEOPLE;
  override patchRate = PATCH_INTERVAL_MS;
  override maxMessagesPerSecond = MESSAGES_PER_SECOND;
  // The office stays open while nobody is in it, because clients can join a room and cannot create one.
  override autoDispose = false;
  override state = new OfficeRoomState();

  override messages: RegisteredMessages;

  private readonly deps: OfficeDeps;
  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly guests = new Map<string, Guest>();
  private readonly throttles: Throttles;
  private readonly ducks: DuckPond;
  private readonly director: RetroDirector;
  private readonly notes: NoteBoard;
  private readonly votes: VoteBooth;
  private readonly role: FacilitatorRole;
  private readonly chaos: ChaosDesk;
  private readonly coffee: CoffeeBar;
  private readonly chairs: OfficeChairs;
  /** One view for every page that knows the later state, made when the first one enters, since a view can only be given what the room already encodes. */
  private laterState?: StateView;
  private readonly throwables: Throwables;

  constructor(deps: OfficeDeps) {
    super();
    this.deps = deps;
    this.throttles = new Throttles(() => deps.now());
    const { state } = this;
    const context = { retroId: () => state.retro.id, phase: () => this.director.phase };
    const addressOf = (session: string) => this.guests.get(session)?.address;
    const storage = () => deps.storage;
    this.director = new RetroDirector(state, storage, () => deps.now(), () => this.role.publishMarks(), (change) => {
      // The marks belong to the meeting that ends here. Discarding a retro that never met leaves them.
      if (change.reason === 'closed') {this.throwables.clear();}
      retro.phaseChanged(change);
    });
    this.votes = new VoteBooth(storage, context, {
      show: (view) => {
        state.retro.vote = view ? JSON.stringify(view) : '';
      },
      people: () => [...state.people.values()].filter((person) => person.online).map(({ x, y }) => ({ x, y })),
      send: (session, type, payload) => this.clients.get(session)?.send(type, payload),
    });
    this.notes = new NoteBoard(
      storage,
      context,
      {
        sessions: () => this.clients.map((client) => client.sessionId),
        send: (session, type, payload) => this.clients.get(session)?.send(type, payload),
        isFacilitator: (session) => this.role.holds(session),
        inOpenVote: (id) => this.votes.holdsNote(id),
      },
      // Without images nothing is there, which the board answers as a missing image.
      { has: (hash) => deps.images?.store.has(hash) ?? false },
    );
    this.chaos = new ChaosDesk(state, () => this.director.phase, () => deps.now());
    this.ducks = new DuckPond({ state, floor: this.floor, chaos: this.chaos, now: () => deps.now(), emit: (event) => this.broadcast('duck', event) });
    this.coffee = new CoffeeBar({ state, chaos: this.chaos, now: () => deps.now() });
    this.chairs = new OfficeChairs({ state, chaos: this.chaos, now: () => deps.now(), positionOf: (session) => this.guests.get(session)?.guard.position, bump: (id) => this.broadcast('bump', { id }) });
    const marks = new FloorMarks(state, (mark) => this.laterState?.add(mark));
    this.throwables = new Throwables({ state, chaos: this.chaos, marks, now: () => deps.now(), positionOf: (session) => this.guests.get(session)?.guard.position, landed: (at) => this.ducks.disturb(at) });
    this.role = new FacilitatorRole(state, deps, this.director, this.votes, { peers: () => this.clients, addressOf, vacated: () => this.chaos.endFocus() });
    const retro = new RetroDesk(deps, this.role, this.director, this.notes, this.votes);
    const features: RoomContext = {
      deps,
      state,
      guests: this.guests,
      throttles: this.throttles,
      chaos: this.chaos,
      ducks: this.ducks,
      coffee: this.coffee,
      chairs: this.chairs,
      throwables: this.throwables,
      director: this.director,
      retro,
      notes: this.notes,
      votes: this.votes,
      archive: new Archive(storage),
      role: this.role,
      feedback: new FeedbackDesk(deps, this.throttles, { addressOf }),
      announce: (type, payload) => this.broadcast(type, payload),
    };
    this.messages = registerMessages({
      ...presenceHandlers(features),
      ...facilitatorHandlers(features),
      ...chaosHandlers(features),
      ...retroHandlers(features),
      ...noteHandlers(features),
      ...actionHandlers(features),
      ...voteHandlers(features),
      ...archiveHandlers(features),
      ...feedbackHandlers(features),
      ...imageHandlers(features),
    });
  }

  override onCreate(): void {
    this.state.facilitator = '';
    this.state.chaos = new ChaosState({ focus: false, event: '', eventEndsAt: 0, restEndsAt: 0 });
    this.state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
    // A retro left open by a previous run resumes in the phase and with the timer that it had.
    this.director.load();
    this.setTimestep((elapsed) => this.tick(elapsed / 1000), TICK_MS);
  }

  override onJoin(client: Client, options: unknown, auth?: { address?: string }): void {
    const { character, knowsLaterState } = entrySchema.parse(options);
    if (knowsLaterState) {
      this.laterState ??= laterStateView(this.state);
      client.view = this.laterState;
    }
    const start = this.spawnPoint();
    const person = new Person({ name: '', look: '', ...start, online: true });
    dress(person, character);
    this.guests.set(client.sessionId, { guard: new MoveGuard(this.floor, start, this.deps.now()), address: auth?.address ?? SHARED_ADDRESS, written: { retro: '', count: 0 } });
    this.throttles.join(client.sessionId);
    this.state.people.set(client.sessionId, person);
  }

  /** Without a reconnection, `onLeave` follows at once. */
  override onDrop(client: Client, code?: number): void {
    if (!LOST_CODES.has(code ?? CloseCode.NO_STATUS_RECEIVED)) {return;}
    const person = this.state.people.get(client.sessionId);
    if (person) {person.online = false;}
    // Nobody steers the chair of a lost connection, so it is free for the others at once.
    this.chairs.leave(client.sessionId);
    this.director.recount();
    this.allowReconnection(client, RECONNECTION_SECONDS);
  }

  override onReconnect(client: Client): void {
    const person = this.state.people.get(client.sessionId);
    const guest = this.guests.get(client.sessionId);
    if (!person || !guest) {return;}
    person.online = true;
    this.director.recount();
    // The last steps before the loss may not have arrived, so the client starts again from where everyone sees it.
    correct(client, guest);
    // The connection is new and holds nothing, so it is told again that its answer to a running vote counted.
    this.votes.resend(client.sessionId);
  }

  override onLeave(client: Client): void {
    // This runs once the reconnection window is over too, so a lost connection keeps the role for as long as it keeps its place.
    this.coffee.wearOff(client.sessionId);
    this.chairs.leave(client.sessionId);
    this.state.people.delete(client.sessionId);
    this.guests.delete(client.sessionId);
    this.throttles.leave(client.sessionId);
    this.role.release(client.sessionId);
    this.deps.images?.tickets.revoke(client.sessionId);
    this.director.forget(client.sessionId);
    this.director.recount();
    if (this.state.people.size === 0) {this.throwables.clear();}
  }

  private tick(seconds: number): void {
    this.chaos.tick();
    this.ducks.tick(seconds);
    this.coffee.tick();
    this.chairs.tick();
    this.throwables.tick();
  }

  private spawnPoint(): Point {
    const angle = Math.random() * Math.PI * 2;
    const distance = Math.sqrt(Math.random()) * SPAWN_RADIUS;
    const { x, y } = this.floor.nearestFree({ x: PLAYER_START.x + Math.cos(angle) * distance, y: PLAYER_START.y + Math.sin(angle) * distance });
    return { x: Math.round(x), y: Math.round(y) };
  }
}

/** The room of one office. Colyseus builds a room without arguments and authenticates before it picks one, so the dependencies are bound to a class of their own, and two offices, or two tests, never share them. */
export function officeRoom(deps: OfficeDeps) {
  return class extends OfficeRoom {
    constructor() {
      super(deps);
    }

    static override async onAuth(_token: string, options: unknown, context: AuthContext): Promise<{ address: string }> {
      return authenticate(deps, options, context);
    }
  };
}
