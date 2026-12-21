import { CloseCode, Room, ServerError, validate, type AuthContext, type Client } from '@colyseus/core';
import {
  clientMessages, DUCK_START, DuckState, entrySchema, Floor, FLOOR_BOUNDS, MAX_PEOPLE, NOTES_PER_PERSON, OBSTACLES, OfficeRoomState, PATCH_INTERVAL_MS, Person, PLAYER_START, RECONNECTION_SECONDS, REFUSAL, RetroState,
  FEEDBACK_PAGE, type Character, type FacilitatorAction, type FeedbackItem, type FeedbackRefusal, type FeedbackRequest, type NoteRequest, type Point, type RetroAction, type ServerMessages,
} from '@retroquack/shared';
import { Archive } from './Archive.ts';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { DuckBrain } from './DuckBrain.ts';
import { FeedbackLimiter } from './FeedbackLimiter.ts';
import { MoveGuard } from './MoveGuard.ts';
import { NoteBoard } from './NoteBoard.ts';
import type { UploadTickets } from './images/UploadTickets.ts';
import { RetroDirector } from './RetroDirector.ts';
import type { FeedbackRecord } from './storage/FeedbackStore.ts';
import type { Storage } from './storage/Storage.ts';
import { matchesKey } from './teamKey.ts';
import { VoteBooth } from './VoteBooth.ts';
import { APP_VERSION } from './version.ts';

const TICK_MS = 50;
/** People appear in a circle of this size, so that they do not stand on top of each other. */
const SPAWN_RADIUS = 70;
/** Enough for a walking client with its emotes, and far from what a flood would need. */
const MESSAGES_PER_SECOND = 40;
const EMOTE_INTERVAL_MS = 400;
/** Shorter than the window of the wardrobe takes to open, so it never drops the change of a person. */
const CHARACTER_INTERVAL_MS = 250;
/** A person changes their mark by clicking, and a double click is the fastest honest use. */
const MARK_INTERVAL_MS = 150;
/** A client measures the clock once a minute, and a few more measures at the start cost nothing. */
const CLOCK_INTERVAL_MS = 500;
/** Writing a note takes longer than any of these, so an honest person never meets them. A drag sends one move when it ends, and a held arrow key sends one every few tenths of a second. */
const NOTE_CREATE_INTERVAL_MS = 300;
const NOTE_MOVE_INTERVAL_MS = 100;
const NOTE_EDIT_INTERVAL_MS = 250;
const TICKET_INTERVAL_MS = 1000;
/** Answering a vote takes one click, so a faster second answer is a double click or a script. */
const VOTE_INTERVAL_MS = 250;
const REVIEW_INTERVAL_MS = 100;
/** Opening a folder asks for one board, and turning its tabs asks for another. A board is read from the database and sent whole, so this is what keeps a script from asking for them all at once. */
const ARCHIVE_INTERVAL_MS = 100;
/** Writing an opinion takes minutes, so a second one within half a minute from the same connection is a script. */
const FEEDBACK_INTERVAL_MS = 30_000;
/** Opening the window asks for one page, and "Ver más" asks for the next. */
const FEEDBACK_LIST_INTERVAL_MS = 300;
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
  nextMark: number;
  nextClock: number;
  nextNoteCreate: number;
  nextNoteMove: number;
  nextNoteEdit: number;
  nextTicket: number;
  nextVote: number;
  nextReview: number;
  nextArchiveList: number;
  nextArchiveBoard: number;
  nextFeedback: number;
  nextFeedbackList: number;
  /** How many notes this connection made in a retro. It is only a number: no note is tied to it, and it goes with the connection. */
  written: { retro: string; count: number };
}

type Turn = 'nextEmote' | 'nextCharacter' | 'nextMark' | 'nextClock' | 'nextNoteCreate' | 'nextNoteMove' | 'nextNoteEdit' | 'nextTicket' | 'nextVote' | 'nextReview' | 'nextArchiveList' | 'nextArchiveBoard' | 'nextFeedback' | 'nextFeedbackList';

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
  /** Counts the opinions of each address in a day. The address is kept in memory only. */
  static feedbackLimiter = new FeedbackLimiter();
  /** Where the retros live. It is set once, before the server listens. */
  static storage: Storage | undefined;
  /** The header where the proxy writes the address of the client. Any other header can be invented by the client, so it is never read. */
  static addressHeader: string | undefined;
  /** Where images are kept and who may send them. Without them the office has no images, and a note that names one is refused. */
  static images: { has(hash: string): boolean } | undefined;
  static tickets: UploadTickets | undefined;
  /** Runs after a retro is closed. */
  static afterClose: (() => void) | undefined;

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
    createRetro: validate(clientMessages.createRetro, (client, request) => this.facilitated(client, 'create', () => this.director.create(request))),
    editRetro: validate(clientMessages.editRetro, (client, request) => this.facilitated(client, 'edit', () => this.director.edit(request))),
    discardRetro: validate(clientMessages.discardRetro, (client) => this.facilitated(client, 'discard', () => this.director.discard())),
    moveRetro: validate(clientMessages.moveRetro, (client, { from, direction }) => this.facilitated(client, 'move', () => this.director.move(from, direction))),
    closeRetro: validate(clientMessages.closeRetro, (client) => this.facilitated(client, 'close', () => this.closeRetro())),
    startTimer: validate(clientMessages.startTimer, (client, { minutes }) => this.facilitated(client, 'timer', () => this.director.startTimer(minutes))),
    addTime: validate(clientMessages.addTime, (client, { minutes }) => this.facilitated(client, 'timer', () => this.director.addTime(minutes))),
    stopTimer: validate(clientMessages.stopTimer, (client) => this.facilitated(client, 'timer', () => this.director.stopTimer())),
    expandRegion: validate(clientMessages.expandRegion, (client, { region }) => this.facilitated(client, 'expand', () => this.director.expand(region))),
    markReady: validate(clientMessages.markReady, (client, { mark }) => {
      if (this.takeTurn(client, 'nextMark', MARK_INTERVAL_MS)) this.director.mark(client.sessionId, mark);
    }),
    clock: validate(clientMessages.clock, (client) => {
      if (this.takeTurn(client, 'nextClock', CLOCK_INTERVAL_MS)) client.send('clock', { now: Date.now() } satisfies ServerMessages['clock']);
    }),
    requestImageTicket: validate(clientMessages.requestImageTicket, (client) => {
      const { tickets } = OfficeRoom;
      if (tickets && this.takeTurn(client, 'nextTicket', TICKET_INTERVAL_MS)) client.send('imageTicket', { ticket: tickets.issue(client.sessionId) } satisfies ServerMessages['imageTicket']);
    }),
    // Never throttled: a request that is dropped leaves the author on the incognito duck after a reconnection, and nothing waits to ask again. It is cheap, it answers only the person who asked, and the limit of messages per second of the room bounds it.
    requestNotes: validate(clientMessages.requestNotes, (client, { keys }) => this.notes.request(client.sessionId, keys)),
    createNote: validate(clientMessages.createNote, (client, request) => this.createNote(client, request)),
    moveNote: validate(clientMessages.moveNote, (client, request) => {
      if (this.takeTurn(client, 'nextNoteMove', NOTE_MOVE_INTERVAL_MS)) return this.notes.move(client.sessionId, request);
      this.notes.refuse(client.sessionId, 'move', 'throttled', request.id);
      // The mover has already put the note somewhere else on its own screen.
      this.notes.restore(client.sessionId, request.id, request.key);
    }),
    editNote: validate(clientMessages.editNote, (client, request) => {
      if (this.takeTurn(client, 'nextNoteEdit', NOTE_EDIT_INTERVAL_MS)) this.notes.edit(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'edit', 'throttled', request.id);
    }),
    deleteNote: validate(clientMessages.deleteNote, (client, request) => {
      if (this.takeTurn(client, 'nextNoteEdit', NOTE_EDIT_INTERVAL_MS)) this.notes.remove(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'delete', 'throttled', request.id);
    }),
    unstackNote: validate(clientMessages.unstackNote, (client, request) => {
      if (this.takeTurn(client, 'nextNoteMove', NOTE_MOVE_INTERVAL_MS)) this.notes.unstack(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'unstack', 'throttled', request.id);
    }),
    tidyRegion: validate(clientMessages.tidyRegion, (client, { region }) => {
      if (this.takeTurn(client, 'nextNoteEdit', NOTE_EDIT_INTERVAL_MS)) this.notes.tidy(client.sessionId, region);
      else this.notes.refuse(client.sessionId, 'tidy', 'throttled');
    }),
    spotlightNote: validate(clientMessages.spotlightNote, (client, request) => {
      if (this.takeTurn(client, 'nextNoteEdit', NOTE_EDIT_INTERVAL_MS)) this.notes.spotlight(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'spotlight', 'throttled');
    }),
    setActionOwner: validate(clientMessages.setActionOwner, (client, request) => {
      if (this.takeTurn(client, 'nextNoteEdit', NOTE_EDIT_INTERVAL_MS)) this.notes.setOwner(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'owner', 'throttled', request.id);
    }),
    reviewAction: validate(clientMessages.reviewAction, (client, request) => {
      // A facilitator reviews a handful of actions by clicking, and a double click is the fastest honest use.
      if (this.takeTurn(client, 'nextReview', REVIEW_INTERVAL_MS)) this.notes.review(client.sessionId, request);
      else this.notes.refuse(client.sessionId, 'review', 'throttled', request.id);
    }),
    // Only a connection that entered with the team key is in the room to send these, and the answer goes to that connection alone.
    requestArchive: validate(clientMessages.requestArchive, (client) => {
      if (this.takeTurn(client, 'nextArchiveList', ARCHIVE_INTERVAL_MS)) client.send('archive', this.archive.list() satisfies ServerMessages['archive']);
    }),
    requestArchivedBoard: validate(clientMessages.requestArchivedBoard, (client, { id }) => {
      if (this.takeTurn(client, 'nextArchiveBoard', ARCHIVE_INTERVAL_MS)) client.send('archivedBoard', this.archive.board(id) satisfies ServerMessages['archivedBoard']);
      else client.send('archivedBoard', { ok: false, id, reason: 'throttled' } satisfies ServerMessages['archivedBoard']);
    }),
    // Open to everybody and in every phase: an opinion is about the app, so it belongs to no retro and needs no facilitator.
    sendFeedback: validate(clientMessages.sendFeedback, (client, request) => this.sendFeedback(client, request)),
    requestFeedback: validate(clientMessages.requestFeedback, (client, { before }) => this.listFeedback(client, before)),
    startVote: validate(clientMessages.startVote, (client, request) => this.facilitated(client, 'vote', () => this.votes.start(request))),
    endVote: validate(clientMessages.endVote, (client) => this.facilitated(client, 'vote', () => this.votes.end())),
    dismissVote: validate(clientMessages.dismissVote, (client) => this.facilitated(client, 'vote', () => this.votes.dismiss())),
    castVote: validate(clientMessages.castVote, (client, { id, option }) => {
      if (this.takeTurn(client, 'nextVote', VOTE_INTERVAL_MS)) this.votes.cast(client.sessionId, id, option);
      else client.send('voteAnswer', { action: 'cast', id, ok: false, reason: 'throttled' } satisfies ServerMessages['voteAnswer']);
    }),
  };

  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly duck = new DuckBrain(this.floor, DUCK_START, (event) => this.announce('duck', event));
  private readonly guests = new Map<string, Guest>();
  private director!: RetroDirector;
  private notes!: NoteBoard;
  private votes!: VoteBooth;
  private archive!: Archive;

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
    this.state.retro = new RetroState({ id: '', title: '', subtitle: '', titleDoc: '', subtitleDoc: '', sprint: 0, nextSprint: 1, phase: '', timerEndsAt: 0, readyCount: 0, moreCount: 0, expanded: '', vote: '' });
    // A retro left open by a previous run resumes in the phase and with the timer that it had.
    this.director = new RetroDirector(this.state, OfficeRoom.storage, Date.now, () => this.publishMarks());
    this.director.load();
    this.notes = new NoteBoard(
      OfficeRoom.storage,
      { retroId: () => this.state.retro.id, phase: () => this.director.phase },
      {
        sessions: () => this.clients.map((client) => client.sessionId),
        send: (session, type, payload) => this.clients.getById(session)?.send(type, payload),
        isFacilitator: (session) => this.state.facilitator === session,
        inOpenVote: (id) => this.votes.holdsNote(id),
      },
      OfficeRoom.images,
    );
    this.archive = new Archive(OfficeRoom.storage);
    this.votes = new VoteBooth(
      OfficeRoom.storage,
      { retroId: () => this.state.retro.id, phase: () => this.director.phase },
      {
        show: (view) => void (this.state.retro.vote = view ? JSON.stringify(view) : ''),
        people: () => [...this.state.people.values()].filter((person) => person.online).map(({ x, y }) => ({ x, y })),
        send: (session, type, payload) => this.clients.getById(session)?.send(type, payload),
      },
    );
    this.setSimulationInterval((elapsed) => this.tick(elapsed / 1000), TICK_MS);
  }

  override onJoin(client: Client, options: unknown, auth?: { address?: string }): void {
    const { character } = entrySchema.parse(options);
    const start = this.spawnPoint();
    const person = new Person({ name: '', look: '', ...start, online: true });
    dress(person, character);
    this.guests.set(client.sessionId, { guard: new MoveGuard(this.floor, start, Date.now()), address: auth?.address ?? SHARED_ADDRESS, nextEmote: 0, nextCharacter: 0, nextMark: 0, nextClock: 0, nextNoteCreate: 0, nextNoteMove: 0, nextNoteEdit: 0, nextTicket: 0, nextVote: 0, nextReview: 0, nextArchiveList: 0, nextArchiveBoard: 0, nextFeedback: 0, nextFeedbackList: 0, written: { retro: '', count: 0 } });
    this.state.people.set(client.sessionId, person);
  }

  /** Without a reconnection, `onLeave` follows at once. */
  override onDrop(client: Client, code?: number): void {
    if (!LOST_CODES.includes(code ?? CloseCode.NO_STATUS_RECEIVED)) return;
    const person = this.state.people.get(client.sessionId);
    if (person) person.online = false;
    this.director.recount();
    this.allowReconnection(client, RECONNECTION_SECONDS);
  }

  override onReconnect(client: Client): void {
    const person = this.state.people.get(client.sessionId);
    const guest = this.guests.get(client.sessionId);
    if (!person || !guest) return;
    person.online = true;
    this.director.recount();
    // The last steps before the loss may not have arrived, so the client starts again from where everyone sees it.
    this.correct(client, guest);
    // The connection is new and holds nothing, so it is told again that its answer to a running vote counted.
    this.votes.resend(client.sessionId);
  }

  override onLeave(client: Client): void {
    // This runs once the reconnection window is over too, so a lost connection keeps the role for as long as it keeps its place.
    const wasFacilitator = this.state.facilitator === client.sessionId;
    this.state.people.delete(client.sessionId);
    this.guests.delete(client.sessionId);
    if (wasFacilitator) this.setFacilitator('');
    OfficeRoom.tickets?.revoke(client.sessionId);
    this.director.forget(client.sessionId);
    this.director.recount();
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
    // A retro is there from the moment that somebody facilitates, waiting for them to set it up. An open one is left as it is.
    let retroFailed = false;
    if (!this.director.isOpen) {
      const code = this.director.create();
      if (code === undefined) this.notes.reset();
      else {
        retroFailed = true;
        console.error(`The retro of a new facilitator could not be opened (code ${code})`);
      }
    }
    this.publishMarks();
    this.answer(client, 'claim', undefined, retroFailed);
  }

  /** Only the facilitator gives the role, and only to somebody who is in the room with a live connection. */
  private handOverFacilitator(client: Client, to: string): void {
    if (this.state.facilitator !== client.sessionId) return this.answer(client, 'handOver', REFUSAL.notFacilitator);
    const person = this.state.people.get(to);
    if (to === client.sessionId) return this.answer(client, 'handOver', REFUSAL.invalid);
    if (!person?.online) return this.answer(client, 'handOver', REFUSAL.absent);
    this.setFacilitator(to);
    this.publishMarks();
    this.answer(client, 'handOver');
  }

  private dropFacilitator(client: Client): void {
    if (this.state.facilitator !== client.sessionId) return this.answer(client, 'drop', REFUSAL.notFacilitator);
    this.setFacilitator('');
    this.publishMarks();
    this.answer(client, 'drop');
  }

  /**
   * Changes who holds the role. An expanded region is a view that only the facilitator can undo, so it ends with the role of whoever expanded it. A vote belongs to the room and not to the person who started it, so a handover leaves it running for the next facilitator, and a role that falls vacant ends it, because nobody would be left to end it.
   */
  private setFacilitator(id: string): void {
    this.state.facilitator = id;
    this.director.collapse();
    if (id === '') this.votes.end();
  }

  /**
   * Tells each connection its own mark, and the facilitator the names behind the counts. Nobody else is ever sent the names, so the shared state holds only the counts.
   */
  private publishMarks(): void {
    const who = this.director.whoMarked();
    for (const client of this.clients) {
      const update: ServerMessages['marks'] = { mine: this.director.markOf(client.sessionId) };
      if (client.sessionId === this.state.facilitator) Object.assign(update, who);
      client.send('marks', update);
    }
  }

  /** Closes the retro. A vote that is still running ends first and is stored with the retro, because once the retro is closed it takes no more votes. */
  private closeRetro(): number | undefined {
    if (this.director.closable) this.votes.end();
    return this.director.close();
  }

  /** Runs a request about the retro for the facilitator, and refuses it for anybody else. */
  private facilitated(client: Client, action: RetroAction, run: () => number | undefined): void {
    const code = this.state.facilitator === client.sessionId ? run() : REFUSAL.notFacilitator;
    client.send('retroAnswer', code === undefined ? { action, ok: true } : { action, ok: false, code });
    // What each person may read depends on the retro and its phase, so a change of either tells everybody again.
    if (code === undefined && (action === 'create' || action === 'discard' || action === 'move' || action === 'close')) {
      this.votes.settle();
      this.notes.reset();
    }
    if (code === undefined && action === 'close') OfficeRoom.afterClose?.();
  }

  /** Makes a note, within what one connection may write in one retro. */
  private createNote(client: Client, request: NoteRequest<'createNote'>): void {
    const guest = this.guests.get(client.sessionId);
    if (!guest) return;
    if (!this.takeTurn(client, 'nextNoteCreate', NOTE_CREATE_INTERVAL_MS)) return this.notes.refuse(client.sessionId, 'create', 'throttled', request.id);
    const retro = this.state.retro.id;
    if (guest.written.retro !== retro) guest.written = { retro, count: 0 };
    if (guest.written.count >= NOTES_PER_PERSON) return this.notes.refuse(client.sessionId, 'create', 'limitPerson', request.id);
    if (this.notes.create(client.sessionId, request)) guest.written.count += 1;
  }

  /** Keeps an opinion with the version of the app, and nothing that says who sent it: not the session, not the address and not the character. The name is whatever the person typed, and it is shown with the opinion. */
  private sendFeedback(client: Client, request: FeedbackRequest): void {
    const guest = this.guests.get(client.sessionId);
    if (!guest) return;
    const refuse = (reason: FeedbackRefusal) => client.send('feedbackAnswer', { action: 'send', ok: false, reason } satisfies ServerMessages['feedbackAnswer']);
    const { storage } = OfficeRoom;
    if (!storage) return refuse('unavailable');
    // Both limits are only looked at first and spent once the opinion is kept, so that a full box or a failing disk costs the sender neither the wait nor a place in the day.
    if (Date.now() < guest.nextFeedback) return refuse('throttled');
    if (!OfficeRoom.feedbackLimiter.allows(guest.address)) return refuse('daily');
    let kept: FeedbackRecord | null;
    try {
      kept = storage.feedback.add({ text: request.text, name: request.name === '' ? null : request.name, version: APP_VERSION });
    } catch (error) {
      console.error('An opinion could not be stored', error);
      return refuse('unavailable');
    }
    if (!kept) return refuse('full');
    guest.nextFeedback = Date.now() + FEEDBACK_INTERVAL_MS;
    OfficeRoom.feedbackLimiter.take(guest.address);
    client.send('feedbackAnswer', { action: 'send', ok: true, opinion: feedbackItem(kept) } satisfies ServerMessages['feedbackAnswer']);
  }

  /** One page of the opinions for a person in the office. The room is the only way to them, and it is reached with the team key. */
  private listFeedback(client: Client, before: number | null): void {
    const answer = (page: ServerMessages['feedbackList']) => client.send('feedbackList', page);
    // A page is read from the database, so this is what keeps a script from asking for them all at once.
    if (!this.takeTurn(client, 'nextFeedbackList', FEEDBACK_LIST_INTERVAL_MS)) return answer({ ok: false, before, reason: 'throttled' });
    const { storage } = OfficeRoom;
    if (!storage) return answer({ ok: false, before, reason: 'unavailable' });
    try {
      const { opinions, more } = storage.feedback.page(before, FEEDBACK_PAGE);
      answer({ ok: true, before, opinions: opinions.map(feedbackItem), more });
    } catch (error) {
      console.error('The opinions could not be read', error);
      answer({ ok: false, before, reason: 'unavailable' });
    }
  }

  private answer(client: Client, action: FacilitatorAction, code?: number, retroFailed = false): void {
    client.send('facilitatorAnswer', code === undefined ? { action, ok: true, ...(retroFailed && { retroFailed: true }) } : { action, ok: false, code });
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
  private takeTurn(client: Client, action: Turn, interval: number): boolean {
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

/** An opinion as it leaves the server, built field by field so that nothing else of the row can travel with it. */
function feedbackItem({ id, text, name, version, createdAt }: FeedbackRecord): FeedbackItem {
  return { id, text, name, version, createdAt };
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
