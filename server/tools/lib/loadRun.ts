/**
 * Fills the office with simulated people who walk, change direction and react, and measures what each of them receives. With `board`, some of them also write on the board while the others walk, and the facilitator turns the notes over at the end.
 */
import { DEFAULT_LOOK, DEFAULT_TITLE, FIELD, MAX_PEOPLE, MOVE_INTERVAL_MS, NOTE_SIZE, PHASE, PHASES, randomLook, REFUSAL, REGIONS, textDocument, type NoteAnswer, type NotesUpdate, type Phase, type Point } from '@retroquack/shared';
import { claimFacilitator, httpBase, NOTE_ID_BYTES, NOTE_KEY_BYTES, pause, pick, randomHex, readBoard, sequentially, Session, sleep, ToolError, until, writtenNotes, type Office } from './office.ts';
import { Walker } from './walker.ts';

export interface LoadOptions {
  url: string;
  teamKey: string;
  /** The key of the facilitator role, which only a board run uses. */
  facilitatorKey?: string;
  people: number;
  seconds: number;
  /** Adds writing on the board: notes created, moved and edited during private writing, and the reveal. The first person is the facilitator. */
  board?: boolean;
  /** How many people write in a board run. */
  writers?: number;
  /** Leaves the notes and the retro as they are at the end of a board run, instead of deleting the notes and discarding the retro. */
  keep?: boolean;
  /** Stops the run early. The notes that it wrote are taken away before it ends. */
  signal?: AbortSignal;
  /** How long everybody walks before the measure starts, which hides the entry of the people. */
  warmupMs?: number;
  log?: (line: string) => void;
}

type Op = 'create' | 'move' | 'edit';

export interface BoardReport {
  /** Milliseconds from sending an operation to its echo to the sender, by operation. */
  echo: Record<Op, number[]>;
  /** Milliseconds from a create or a move to the moment that each of the others sees the note at its new place. */
  fanOut: number[];
  requests: Record<Op, number>;
  refused: number;
  refusals: Record<string, number>;
  /** Steps of the writers that failed on this side, so that the room never refused them. */
  writerFailures: number;
  /** The message of the first of those steps. */
  writerFailure?: string;
  /** Milliseconds from the facilitator's move to the reveal until each person holds the whole board. */
  reveal: number[];
  notes: number;
  /** How the board was left: cleaned up, or why it was not. */
  cleanup: string;
}

export interface LoadReport {
  people: number;
  seconds: number;
  delays: number[];
  gaps: number[];
  corrections: number;
  drops: number;
  /** What every person received during the measured window, in bytes: the office (state and its messages) and the board (notes, answers and phases). The reveal burst is counted by itself. */
  bytes: { walking: number; board: number; reveal: number };
  board?: BoardReport;
  rows: Record<string, string | number>;
}

/** The messages that belong to the board. Everything else that a client receives is the office. */
const BOARD_TYPES = new Set(['notes', 'noteAnswer', 'spotlight', 'marks', 'retroAnswer', 'facilitatorAnswer', 'voteAnswer']);
const ROOM_DATA = 13;

/** The messages that a writer sends are spread so that no throttle of the room is ever met by honest use: a note takes seconds to write, and the room asks for 300 ms between two of them. */
const WRITER_PAUSE = { minMs: 1200, maxMs: 2600 };
const NOTES_PER_WRITER = 9;
/** The writers put notes in the first three regions, the ones that people write in. The actions come later, from the facilitator. */
const WRITING_REGION_COUNT = 3;
/** How far down the board a writer may put a note. */
const BOARD_DEPTH = 900;
/** The notes that the board holds at most, which the writers share between them. */
const BOARD_NOTE_BUDGET = 84;
/** The pause between two deletes of one writer, which is what the room asks between two requests of one kind. */
const DELETE_PAUSE_MS = 300;
const DEFAULT_WARMUP_MS = 2000;
/** The notes of the others in flight finish within this time of the end of the window. */
const REVEAL_SETTLE_MS = 500;
const CONFLICT_RETRY_MS = 100;
const MAX_CONFLICT_RETRIES = 5;
const MIN_BOARD_PEOPLE = 4;
const MEDIAN = 0.5;
const P95 = 0.95;
const P99 = 0.99;

/** The first bytes of a message of the room, which is a short string that comes after the code of the room data. */
const FIXSTR_FIRST = 0xa0;
const FIXSTR_LAST = 0xbf;
const FIXSTR_LENGTH_MASK = 0x1f;
const STR8_MARKER = 0xd9;
const STR8_TEXT_START = 3;
const OPS_WEIGHTS: Record<Op, number> = { create: 0.4, move: 0.35, edit: 0.25 };
const PHRASES = ['Mejorar las alertas', 'Más demos cortas', 'Menos reuniones largas', 'Tests más estables', 'Una guía de onboarding', 'Revisar el tablero cada día', 'Cerrar el backlog viejo', 'Agenda en cada reunión'];

const between = ({ minMs, maxMs }: { minMs: number; maxMs: number }) => minMs + Math.random() * (maxMs - minMs);

export function percentile(list: number[], share: number): string {
  const sorted = list.toSorted((a, b) => a - b);
  const value = sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))];
  return value === undefined ? 'no data' : `${Math.round(value)} ms`;
}

/** The type of a room message from its first bytes, which is a short string. The type decides which part of the traffic the message belongs to. */
export function messageType(bytes: Uint8Array): string {
  const head = bytes[1] ?? 0;
  if (head >= FIXSTR_FIRST && head <= FIXSTR_LAST) {return new TextDecoder().decode(bytes.subarray(2, 2 + (head & FIXSTR_LENGTH_MASK)));}
  if (head === STR8_MARKER) {return new TextDecoder().decode(bytes.subarray(STR8_TEXT_START, STR8_TEXT_START + (bytes[2] ?? 0)));}
  return '';
}

export const stamp = (id: string, { x, y }: Point) => `${id}:${Math.fround(x)}:${Math.fround(y)}`;

/** Everything that the people of one run add to. */
export class Run {
  stage: 'off' | 'window' | 'reveal' = 'off';
  readonly delays: number[] = [];
  readonly gaps: number[] = [];
  corrections = 0;
  drops = 0;
  readonly bytes = { walking: 0, board: 0, reveal: 0 };
  /** When each person sent each position, so that the others can tell how long it took to reach them. */
  readonly sentAt = new Map<string, number>();
  /** The last create or move of each note, and who sent it. */
  readonly operations = new Map<string, { at: number; seq: number; sender: string }>();
  operationSeq = 0;
  revealAt = 0;
  readonly board: BoardReport = { echo: { create: [], move: [], edit: [] }, fanOut: [], requests: { create: 0, move: 0, edit: 0 }, refused: 0, refusals: {}, writerFailures: 0, reveal: [], notes: 0, cleanup: 'not needed' };

  count(frame: Uint8Array): void {
    if (this.stage === 'off') {return;}
    const board = ((frame[0] ?? 0) & 0x1f) === ROOM_DATA && BOARD_TYPES.has(messageType(frame));
    if (this.stage === 'window') {this.bytes[board ? 'board' : 'walking'] += frame.byteLength;}
    else if (board) {this.bytes.reveal += frame.byteLength;}
  }
}

/** Watches what one person receives: how late the steps of the others arrive, how regular the updates are, and how late the board's changes arrive. */
export class Observer {
  private readonly session: Session;
  private readonly run: Run;
  private readonly seen = new Map<string, string>();
  private readonly seenOperation = new Map<string, number>();
  private lastUpdate = 0;
  private revealed = false;

  constructor(session: Session, run: Run) {
    this.session = session;
    this.run = run;
    const { room } = session;
    room.onDrop(() => (run.drops += 1));
    room.onStateChange(() => this.measure());
    const { events } = room.connection;
    const original = events.onmessage;
    events.onmessage = (event: MessageEvent) => {
      run.count(new Uint8Array(event.data as ArrayBuffer));
      original?.(event);
    };
    session.listen((type, payload) => {
      if (type === 'notes') {this.measureBoard(payload as NotesUpdate);}
    });
  }

  private measure(): void {
    const { run, session } = this;
    const now = performance.now();
    const measuring = run.stage === 'window';
    if (measuring && this.lastUpdate) {run.gaps.push(now - this.lastUpdate);}
    this.lastUpdate = now;
    for (const [id, person] of session.room.state.people) {
      const current = stamp(id, person);
      if (id !== session.id && this.seen.get(id) !== current) {
        this.seen.set(id, current);
        const sent = run.sentAt.get(current);
        if (measuring && sent) {run.delays.push(now - sent);}
      }
    }
  }

  private measureBoard(update: NotesUpdate): void {
    const { run } = this;
    const now = performance.now();
    if (run.stage === 'window') {this.measureFanOut(update, now);}
    if (run.stage === 'reveal') {this.measureReveal(update, now);}
  }

  /** How late a create or a move of somebody else reaches this person, once per operation. */
  private measureFanOut(update: NotesUpdate, now: number): void {
    const { run, session } = this;
    for (const note of update.notes) {
      const operation = run.operations.get(note.id);
      const ownOperation = operation?.sender === session.id;
      const alreadySeen = operation !== undefined && (this.seenOperation.get(note.id) ?? 0) >= operation.seq;
      if (operation && !ownOperation && !alreadySeen) {
        this.seenOperation.set(note.id, operation.seq);
        run.board.fanOut.push(now - operation.at);
      }
    }
  }

  /** How long the whole board takes to reach this person after the reveal, once. */
  private measureReveal(update: NotesUpdate, now: number): void {
    const { run } = this;
    const waiting = update.replace && !this.revealed && run.revealAt > 0;
    if (!waiting) {return;}
    this.revealed = true;
    run.board.reveal.push(now - run.revealAt);
  }
}

/** A person who writes on the board: now and then they put down a note, move one of theirs, or change its text. */
export class Writer {
  readonly session: Session;
  private readonly index: number;
  private readonly run: Run;
  private readonly cap: number;
  /** The notes that were made, with the key that proves they are this person's. */
  readonly mine: { id: string; key: string; region: (typeof REGIONS)[number] }[] = [];
  private readonly creating = new Map<string, { key: string; region: (typeof REGIONS)[number] }>();
  private readonly pending = new Map<string, { op: Op; at: number }>();
  private running = false;
  private timer: ReturnType<typeof setTimeout> | undefined;
  private created = 0;

  constructor(session: Session, index: number, run: Run, cap: number) {
    this.session = session;
    this.index = index;
    this.run = run;
    this.cap = cap;
    session.listen((type, payload) => {
      if (type === 'noteAnswer') {this.answered(payload as NoteAnswer);}
      if (type === 'notes') {this.echoed(payload as NotesUpdate);}
    });
  }

  start(): void {
    this.running = true;
    // Everybody starts at a different moment, so that the writers do not move in step.
    this.schedule(Math.random() * WRITER_PAUSE.minMs);
  }

  stop(): void {
    this.running = false;
    clearTimeout(this.timer);
  }

  /** Acts after `ms`, then again after each pause, until the writer is stopped. A timer rather than a loop that awaits, so that no chain of promises grows over a long run. */
  private schedule(ms: number): void {
    this.timer = setTimeout(() => {
      if (!this.running) {return;}
      try {
        this.act();
      } catch (error) {
        // A step that cannot be sent does not stop the run: the report shows it.
        this.countFailure(error);
      }
      this.schedule(between(WRITER_PAUSE));
    }, ms);
  }

  private choose(): Op {
    if (this.mine.length === 0 && this.created < this.cap) {return 'create';}
    // Once the cap is reached, only the operations on the notes that exist are left, in the same proportion.
    const weights = (Object.entries(OPS_WEIGHTS) as [Op, number][]).filter(([op]) => op !== 'create' || this.created < this.cap);
    let roll = Math.random() * weights.reduce((total, [, weight]) => total + weight, 0);
    for (const [op, weight] of weights) {
      roll -= weight;
      if (roll <= 0) {return this.mine.length === 0 ? 'create' : op;}
    }
    return 'move';
  }

  private act(): void {
    const { run, session } = this;
    const op = this.choose();
    const at = performance.now();
    const where = { x: Math.floor(Math.random() * (FIELD.width - NOTE_SIZE.width)), y: Math.floor(Math.random() * BOARD_DEPTH) };
    run.board.requests[op] += 1;
    if (op === 'create') {
      const id = randomHex(NOTE_ID_BYTES);
      const key = randomHex(NOTE_KEY_BYTES);
      const region = REGIONS[(this.index + this.created) % WRITING_REGION_COUNT];
      this.created += 1;
      this.creating.set(id, { key, region });
      this.track(op, id, at);
      session.send('createNote', { id, key, region, content: textDocument(`${pick(PHRASES)} ${this.created}`), ...where });
      return;
    }
    const note = pick(this.mine);
    this.track(op, note.id, at);
    if (op === 'move') {session.send('moveNote', { id: note.id, key: note.key, ...where });}
    else {session.send('editNote', { id: note.id, key: note.key, content: textDocument(`${pick(PHRASES)} (editada)`) });}
  }

  private track(op: Op, id: string, at: number): void {
    this.pending.set(`${op}:${id}`, { op, at });
    if (op === 'edit') {return;}
    this.run.operationSeq += 1;
    this.run.operations.set(id, { at, seq: this.run.operationSeq, sender: this.session.id });
  }

  /** The answer to a create or an edit is its echo. A refusal ends the wait and is counted, whatever the operation was. */
  private answered(answer: NoteAnswer): void {
    const key = `${answer.action}:${answer.id}`;
    const pending = this.pending.get(key);
    if (answer.ok) {
      if (pending && answer.id !== undefined && answer.action !== 'move') {this.acknowledge(answer.id, key, pending);}
      return;
    }
    this.countRefusal(answer.reason, pending !== undefined);
    // A refused or late create stays in `creating`: the room may still make the note after the writer gave up on it.
    this.pending.delete(key);
  }

  /** The echo of a create or an edit: the wait ends, its delay is measured, and a created note is now this person's. */
  private acknowledge(id: string, key: string, pending: { op: Op; at: number }): void {
    this.pending.delete(key);
    if (pending.op !== 'move') {this.run.board.echo[pending.op].push(performance.now() - pending.at);}
    if (pending.op !== 'create') {return;}
    const made = this.creating.get(id);
    if (made) {this.mine.push({ id, ...made });}
  }

  private countFailure(error: unknown): void {
    const { board } = this.run;
    board.writerFailures += 1;
    board.writerFailure ??= error instanceof Error ? error.message : String(error);
  }

  /** A refusal is counted while the window is measured, and whenever the writer was waiting for that answer. */
  private countRefusal(reason: string, waiting: boolean): void {
    const { board } = this.run;
    if (this.run.stage !== 'window' && !waiting) {return;}
    board.refused += 1;
    board.refusals[reason] = (board.refusals[reason] ?? 0) + 1;
  }

  /** A move is echoed as the update of the note that it moved, which comes to the person who moved it with the place that the room chose. */
  private echoed(update: NotesUpdate): void {
    for (const note of update.notes) {
      const key = `move:${note.id}`;
      const pending = this.pending.get(key);
      if (!pending) {continue;}
      this.pending.delete(key);
      this.run.board.echo.move.push(performance.now() - pending.at);
    }
  }

  /**
   * Deletes every note that this person asked for, with the pause that the room asks between two requests of one kind, and counts the ones that could not be deleted. A note that the room never made, or whose late creation has not landed yet, answers that it is absent, which is what a person who is done wants. The room handles the requests of one connection in order, so a delete sent now comes after any create that is still on its way.
   */
  async clear(): Promise<number> {
    let failed = 0;
    await sequentially(Array.from(this.creating), async ([id, { key }]) => {
      const answer = await this.session.note('deleteNote', { id, key }, 'delete');
      if (!answer.ok && answer.reason !== 'absent') {failed += 1;}
      await sleep(DELETE_PAUSE_MS);
    });
    return failed;
  }
}

/** Refuses a retro that a board run cannot use: one that is not waiting, a board with notes, or a waiting retro that somebody set up. */
export async function requireFreshBoard(session: Session, existed: boolean): Promise<void> {
  const { retro } = session.room.state;
  if (retro.phase !== PHASE.waiting) {throw new ToolError(`The open retro is in "${retro.phase}". A board run needs a retro that waits.`);}
  const notes = await readBoard(session);
  const existing = writtenNotes(notes);
  if (existing.length > 0) {throw new ToolError(`The board already has ${existing.length} notes. A board run needs an empty board, because it deletes what it wrote.`);}
  if (existed && (retro.title !== DEFAULT_TITLE || retro.subtitle !== '' || notes.some((note) => !note.hidden && note.carried > 0))) {
    throw new ToolError('The retro that is waiting has a title, a subtitle or carried actions of its own. A board run will not use it: finish it or seed another office.');
  }
}

/** Refuses a run that cannot be carried out: an office of the wrong size, or a board run without enough people or without the key of the facilitator. */
function checkLoadOptions({ people, board = false, facilitatorKey }: LoadOptions): void {
  if (!isOfficeSize(people)) {throw new ToolError(`--people must be a whole number from 1 to ${MAX_PEOPLE}, the size of the office`);}
  if (board && people < MIN_BOARD_PEOPLE) {throw new ToolError(`A board run needs at least ${MIN_BOARD_PEOPLE} people: a facilitator, and some who write and some who only walk`);}
  if (board && !facilitatorKey) {throw new ToolError('A board run needs the facilitator key: set FACILITATOR_KEY.');}
}

const isOfficeSize = (people: number): boolean => Number.isInteger(people) && people >= 1 && people <= MAX_PEOPLE;

export async function runLoad(options: LoadOptions): Promise<LoadReport> {
  const base = httpBase(options.url);
  checkLoadOptions(options);
  return new LoadJob(options, base).execute();
}

/** One run: the people that it joins, the writers among them, and what has to be undone when it ends. */
class LoadJob {
  private readonly options: LoadOptions;
  private readonly base: string;
  private readonly board: boolean;
  private readonly people: number;
  private readonly seconds: number;
  private readonly writerCount: number;
  private readonly log: (line: string) => void;
  private readonly run = new Run();
  private readonly sessions: Session[] = [];
  /** Each one listens to its own session for as long as the run lasts; they are kept so that it is clear who owns them. */
  private readonly observers: Observer[] = [];
  private readonly timers: NodeJS.Timeout[] = [];
  private readonly writers: Writer[] = [];
  private facilitator: Session | undefined;
  /** Whether the run opened the retro that it writes on, which is the only retro that it may discard. */
  private ownRetro = false;
  /** Set once the retro left the waiting phase, which is when there may be notes to take away. */
  private started = false;
  private cleaned = false;

  constructor(options: LoadOptions, base: string) {
    this.options = options;
    this.base = base;
    this.board = options.board ?? false;
    this.people = options.people;
    this.seconds = options.seconds;
    this.writerCount = this.board ? Math.min(options.writers ?? 8, options.people - 2) : 0;
    this.log = options.log ?? (() => {});
  }

  async execute(): Promise<LoadReport> {
    const { run, sessions, people, seconds, board } = this;
    try {
      const walkers = await this.joinEveryone();
      const writing = board ? `, with ${this.writerCount} of them writing` : '';
      this.log(`${sessions.length} people are in. Walking for ${seconds} seconds${writing}.`);
      if (board && this.facilitator) {await this.openPrivateWriting(this.facilitator);}

      for (const walker of walkers) {this.timers.push(setInterval(() => walker.step(), MOVE_INTERVAL_MS));}
      await this.measureWindow();

      if (board && this.facilitator) {await this.reveal(this.facilitator);}
      run.stage = 'off';
      await this.finish();
      return buildReport(run, people, seconds, board);
    } finally {
      run.stage = 'off';
      // A run that failed or was interrupted takes its notes away too, before anybody leaves.
      await this.finish().catch(() => undefined);
      await Promise.all(sessions.map((session) => session.leave()));
    }
  }

  private interrupted(): void {
    if (this.options.signal?.aborted) {throw new ToolError('Interrupted: the notes of the run are being taken away.');}
  }

  /** Takes the board back to how the run found it, once, whether the run ended well or not. */
  private async finish(): Promise<void> {
    if (this.cleaned) {return;}
    this.cleaned = true;
    for (const timer of this.timers) {clearInterval(timer);}
    for (const writer of this.writers) {writer.stop();}
    const { facilitator } = this;
    if (!this.board || !facilitator || !this.started) {return;}
    this.run.board.cleanup = this.options.keep ? 'kept as asked' : await cleanUp(facilitator, this.writers, this.ownRetro);
  }

  /** Joins everybody in turn. In a board run the first one is the facilitator, and the retro is checked before the others come in, so that a run that cannot start costs nothing. */
  private async joinEveryone(): Promise<Walker[]> {
    const walkers: Walker[] = [];
    await sequentially(Array.from({ length: this.people }, (_, index) => index), async (index) => {
      this.interrupted();
      const session = await Session.join(this.base, this.options.teamKey, this.nameOf(index), randomLook(DEFAULT_LOOK));
      this.sessions.push(session);
      this.observers.push(new Observer(session, this.run));
      walkers.push(this.walkerOf(session));
      if (this.board && index === 0) {await this.takeFacilitator(session);}
    });
    return walkers;
  }

  private nameOf(index: number): string {
    return this.board && index === 0 ? 'Facilitador' : `Walker ${index + 1}`;
  }

  private walkerOf(session: Session): Walker {
    const { run } = this;
    return new Walker(session, {
      emotes: true,
      onCorrect: () => (run.corrections += 1),
      onSend: (position) => run.sentAt.set(stamp(session.id, position), performance.now()),
    });
  }

  private async takeFacilitator(session: Session): Promise<void> {
    this.facilitator = session;
    // A retro that is open before the role is taken belongs to somebody else, and the run must not throw it away.
    const { retro } = session.room.state;
    const existed = retro.id !== '';
    const { facilitatorKey } = this.options;
    if (!facilitatorKey) {throw new ToolError('A board run needs the facilitator key: set FACILITATOR_KEY.');}
    await claimFacilitator(session, facilitatorKey);
    this.ownRetro = !existed;
    await requireFreshBoard(session, existed);
  }

  /** Creates the writers and moves the retro to private writing. */
  private async openPrivateWriting(facilitator: Session): Promise<void> {
    const { writerCount, sessions, run } = this;
    const cap = Math.max(1, Math.min(NOTES_PER_WRITER, Math.floor(BOARD_NOTE_BUDGET / Math.max(writerCount, 1))));
    for (let index = 0; index < writerCount; index += 1) {this.writers.push(new Writer(sessions[index + 1], index, run, cap));}
    const code = await facilitator.retro('moveRetro', { from: PHASE.waiting, direction: 'next' });
    if (code !== undefined) {throw new ToolError(`The retro could not move to private writing (code ${code}).`);}
    this.started = true;
    await until(() => facilitator.room.state.retro.phase === PHASE.writing, 'private writing');
  }

  /** Lets everybody walk, and the writers write, for the measured seconds. */
  private async measureWindow(): Promise<void> {
    const { run, writers } = this;
    const { signal } = this.options;
    // The first seconds include the entry of everybody, which is not how the office behaves the rest of the time.
    await pause(this.options.warmupMs ?? DEFAULT_WARMUP_MS, signal);
    this.interrupted();
    run.stage = 'window';
    for (const writer of writers) {writer.start();}
    await pause(this.seconds * 1000, signal);
    for (const writer of writers) {writer.stop();}
    this.interrupted();
  }

  /** The facilitator turns the notes over, and the run waits until everybody holds the board. */
  private async reveal(facilitator: Session): Promise<void> {
    const { run, sessions, writers } = this;
    // The notes of the others in flight finish before the reveal starts.
    await sleep(REVEAL_SETTLE_MS);
    run.stage = 'reveal';
    run.revealAt = performance.now();
    const code = await facilitator.retro('moveRetro', { from: PHASE.writing, direction: 'next' });
    if (code !== undefined) {throw new ToolError(`The facilitator could not turn the notes over (code ${code}).`);}
    // The answer can arrive before the state that it changed, and the cleanup reads that state to know where the retro is.
    await until(() => facilitator.room.state.retro.phase === PHASE.reveal, 'the reveal');
    await until(() => run.board.reveal.length >= sessions.length, 'everybody to hold the board', 10_000).catch(() => undefined);
    run.board.notes = writers.reduce((total, writer) => total + writer.mine.length, 0);
  }
}

/** Takes the retro back one phase at a time until it waits, and says why it could not, or `undefined` when it got there. */
export async function backToWaiting(facilitator: Session, room: Office, conflicts: number): Promise<string | undefined> {
  if (room.state.retro.phase === PHASE.waiting || room.state.retro.phase === '') {return undefined;}
  const from = room.state.retro.phase as Phase;
  const to = PHASES[PHASES.indexOf(from) - 1];
  const refusal = await facilitator.retro('moveRetro', { from, direction: 'back' });
  // A conflict means that the phase seen here was not the phase of the room, which only happens while the state is still on its way. Looking again is safe, because the move names the phase that it leaves.
  if (refusal === REFUSAL.conflict && conflicts < MAX_CONFLICT_RETRIES) {
    await sleep(CONFLICT_RETRY_MS);
    return backToWaiting(facilitator, room, conflicts + 1);
  }
  if (refusal !== undefined) {return `left in place: the retro could not go back to "${to}" (code ${refusal})`;}
  await until(() => room.state.retro.phase === to, `the phase "${to}"`);
  return backToWaiting(facilitator, room, conflicts);
}

/**
 * Deletes what the writers asked for, takes the retro back to waiting, and discards it only when the run opened it. A retro that was already open is left waiting, because its title, its sprint and the actions that it carries are somebody's. The retro can be thrown away only while it waits and holds no notes of its own.
 */
export async function cleanUp(facilitator: Session, writers: Writer[], ownRetro: boolean): Promise<string> {
  try {
    const failures = await Promise.all(writers.map((writer) => writer.clear()));
    const failed = failures.reduce((total, count) => total + count, 0);
    if (failed > 0) {return `left in place: ${failed} notes could not be deleted`;}
    const stuck = await backToWaiting(facilitator, facilitator.room, 0);
    if (stuck !== undefined) {return stuck;}
    if (!ownRetro) {return 'notes deleted, the retro that was already open is left waiting';}
    const code = await facilitator.retro('discardRetro');
    return code === undefined ? 'notes deleted and retro discarded' : `left in place: the retro could not be discarded (code ${code})`;
  } catch (error) {
    return `left in place: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}

export function buildReport(run: Run, people: number, seconds: number, withBoard: boolean): LoadReport {
  const perPerson = (bytes: number) => `${(bytes / people / seconds / 1024).toFixed(1)} KB/s`;
  const total = run.bytes.walking + run.bytes.board;
  const rows: Record<string, string | number> = {
    'delay until the others see a step, median': percentile(run.delays, MEDIAN),
    'delay until the others see a step, 95%': percentile(run.delays, P95),
    'delay until the others see a step, 99%': percentile(run.delays, P99),
    'time between updates, median': percentile(run.gaps, MEDIAN),
    'time between updates, 99%': percentile(run.gaps, P99),
    'received by each person': perPerson(total),
    'sent by the server': `${((total * 8) / seconds / 1e6).toFixed(2)} Mbit/s`,
    'corrected steps': run.corrections,
    'lost connections': run.drops,
  };
  if (withBoard) {
    const { board } = run;
    const requests = board.requests.create + board.requests.move + board.requests.edit;
    const spread = (list: number[]) => `${percentile(list, MEDIAN)} / ${percentile(list, P95)} / ${percentile(list, P99)} (${list.length})`;
    const refusals = Object.entries(board.refusals).map(([reason, count]) => `${reason} ${count}`).join(', ');
    const refusedDetail = board.refused > 0 ? ` (${refusals})` : '';
    const failureDetail = board.writerFailures > 0 ? ` (first: ${board.writerFailure})` : '';
    Object.assign(rows, {
      'received by each person, walking': perPerson(run.bytes.walking),
      'received by each person, board': perPerson(run.bytes.board),
      'note requests, create / move / edit': `${board.requests.create} / ${board.requests.move} / ${board.requests.edit} (${(requests / seconds).toFixed(1)} per second)`,
      'refused by the room': `${board.refused}${refusedDetail}`,
      'failed in the writers': `${board.writerFailures}${failureDetail}`,
      'create, until the sender gets the echo, median / 95% / 99%': spread(board.echo.create),
      'move, until the sender gets the echo, median / 95% / 99%': spread(board.echo.move),
      'edit, until the sender gets the echo, median / 95% / 99%': spread(board.echo.edit),
      'create or move, until the others see it, median / 95% / 99%': spread(board.fanOut),
      'reveal, until each person holds the board, median / max': `${percentile(board.reveal, MEDIAN)} / ${percentile(board.reveal, 1)} (${board.reveal.length} of ${people} people, ${board.notes} notes)`,
      'reveal, received by each person': `${(run.bytes.reveal / people / 1024).toFixed(1)} KB`,
      'board afterwards': board.cleanup,
    });
  }
  return { people, seconds, delays: run.delays, gaps: run.gaps, corrections: run.corrections, drops: run.drops, bytes: run.bytes, ...(withBoard && { board: run.board }), rows };
}
