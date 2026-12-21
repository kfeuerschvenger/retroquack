/**
 * Fills the office with simulated people who walk, change direction and react, and measures what each of them receives. With `board`, some of them also write on the board while the others walk, and the facilitator turns the notes over at the end.
 */
import { DEFAULT_LOOK, DEFAULT_TITLE, FIELD, MOVE_INTERVAL_MS, NOTE_SIZE, PHASE, PHASES, randomLook, REFUSAL, REGIONS, textDocument, type NoteAnswer, type NotesUpdate, type Phase, type Point } from '@retroquack/shared';
import { claimFacilitator, httpBase, pause, pick, randomHex, readBoard, Session, sleep, ToolError, until, writtenNotes, type Office } from './office.ts';
import { Walker } from './walker.ts';

export interface LoadOptions {
  url: string;
  teamKey: string;
  /** The key of the facilitator role, which only a board run uses. */
  facilitatorKey?: string | undefined;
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
const WRITER_PAUSE_MS = [1200, 2600] as const;
const NOTES_PER_WRITER = 9;
const OPS_WEIGHTS: Record<Op, number> = { create: 0.4, move: 0.35, edit: 0.25 };
const PHRASES = ['Mejorar las alertas', 'Más demos cortas', 'Menos reuniones largas', 'Tests más estables', 'Una guía de onboarding', 'Revisar el tablero cada día', 'Cerrar el backlog viejo', 'Agenda en cada reunión'];

const between = ([low, high]: readonly [number, number]) => low + Math.random() * (high - low);

function percentile(list: number[], share: number): string {
  const sorted = list.toSorted((a, b) => a - b);
  return sorted.length ? `${Math.round(sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * share))]!)} ms` : 'no data';
}

/** The type of a room message from its first bytes, which is a short string. The type decides which part of the traffic the message belongs to. */
function messageType(bytes: Uint8Array): string {
  const head = bytes[1] ?? 0;
  if (head >= 0xa0 && head <= 0xbf) return new TextDecoder().decode(bytes.subarray(2, 2 + (head & 0x1f)));
  if (head === 0xd9) return new TextDecoder().decode(bytes.subarray(3, 3 + (bytes[2] ?? 0)));
  return '';
}

const stamp = (id: string, { x, y }: Point) => `${id}:${Math.fround(x)}:${Math.fround(y)}`;

/** Everything that the people of one run add to. */
class Run {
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
  readonly board: BoardReport = { echo: { create: [], move: [], edit: [] }, fanOut: [], requests: { create: 0, move: 0, edit: 0 }, refused: 0, refusals: {}, reveal: [], notes: 0, cleanup: 'not needed' };

  count(frame: Uint8Array): void {
    if (this.stage === 'off') return;
    const board = ((frame[0] ?? 0) & 0x1f) === ROOM_DATA && BOARD_TYPES.has(messageType(frame));
    if (this.stage === 'window') this.bytes[board ? 'board' : 'walking'] += frame.byteLength;
    else if (board) this.bytes.reveal += frame.byteLength;
  }
}

/** Watches what one person receives: how late the steps of the others arrive, how regular the updates are, and how late the board's changes arrive. */
class Observer {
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
      if (type === 'notes') this.measureBoard(payload as NotesUpdate);
    });
  }

  private measure(): void {
    const { run, session } = this;
    const now = performance.now();
    const measuring = run.stage === 'window';
    if (measuring && this.lastUpdate) run.gaps.push(now - this.lastUpdate);
    this.lastUpdate = now;
    session.room.state.people.forEach((person, id) => {
      const current = stamp(id, person);
      if (id === session.id || this.seen.get(id) === current) return;
      this.seen.set(id, current);
      const sent = run.sentAt.get(current);
      if (measuring && sent) run.delays.push(now - sent);
    });
  }

  private measureBoard(update: NotesUpdate): void {
    const { run, session } = this;
    const now = performance.now();
    if (run.stage === 'window') {
      for (const note of update.notes) {
        const operation = run.operations.get(note.id);
        if (!operation || operation.sender === session.id || (this.seenOperation.get(note.id) ?? 0) >= operation.seq) continue;
        this.seenOperation.set(note.id, operation.seq);
        run.board.fanOut.push(now - operation.at);
      }
    }
    if (run.stage === 'reveal' && update.replace && !this.revealed && run.revealAt > 0) {
      this.revealed = true;
      run.board.reveal.push(now - run.revealAt);
    }
  }
}

/** A person who writes on the board: now and then they put down a note, move one of theirs, or change its text. */
class Writer {
  readonly session: Session;
  private readonly index: number;
  private readonly run: Run;
  private readonly cap: number;
  /** The notes that were made, with the key that proves they are this person's. */
  readonly mine: { id: string; key: string; region: (typeof REGIONS)[number] }[] = [];
  private readonly creating = new Map<string, { key: string; region: (typeof REGIONS)[number] }>();
  private readonly pending = new Map<string, { op: Op; at: number }>();
  private running = false;
  private created = 0;

  constructor(session: Session, index: number, run: Run, cap: number) {
    this.session = session;
    this.index = index;
    this.run = run;
    this.cap = cap;
    session.listen((type, payload) => {
      if (type === 'noteAnswer') this.answered(payload as NoteAnswer);
      if (type === 'notes') this.echoed(payload as NotesUpdate);
    });
  }

  start(): void {
    this.running = true;
    void this.loop();
  }

  stop(): void {
    this.running = false;
  }

  private async loop(): Promise<void> {
    // Everybody starts at a different moment, so that the writers do not move in step.
    await sleep(Math.random() * WRITER_PAUSE_MS[0]);
    while (this.running) {
      this.act();
      await sleep(between(WRITER_PAUSE_MS));
    }
  }

  private choose(): Op {
    if (this.mine.length === 0 && this.created < this.cap) return 'create';
    // Once the cap is reached, only the operations on the notes that exist are left, in the same proportion.
    const weights = (Object.entries(OPS_WEIGHTS) as [Op, number][]).filter(([op]) => op !== 'create' || this.created < this.cap);
    let roll = Math.random() * weights.reduce((total, [, weight]) => total + weight, 0);
    for (const [op, weight] of weights) {
      roll -= weight;
      if (roll <= 0) return this.mine.length === 0 ? 'create' : op;
    }
    return 'move';
  }

  private act(): void {
    const { run, session } = this;
    const op = this.choose();
    const at = performance.now();
    const where = { x: Math.floor(Math.random() * (FIELD.width - NOTE_SIZE.width)), y: Math.floor(Math.random() * 900) };
    run.board.requests[op] += 1;
    if (op === 'create') {
      const id = randomHex(12);
      const key = randomHex(24);
      const region = REGIONS[(this.index + this.created) % 3]!;
      this.created += 1;
      this.creating.set(id, { key, region });
      this.track(op, id, at);
      session.send('createNote', { id, key, region, content: textDocument(`${pick(PHRASES)} ${this.created}`), ...where });
      return;
    }
    const note = pick(this.mine);
    this.track(op, note.id, at);
    if (op === 'move') session.send('moveNote', { id: note.id, key: note.key, ...where });
    else session.send('editNote', { id: note.id, key: note.key, content: textDocument(`${pick(PHRASES)} (editada)`) });
  }

  private track(op: Op, id: string, at: number): void {
    this.pending.set(`${op}:${id}`, { op, at });
    if (op !== 'edit') this.run.operations.set(id, { at, seq: (this.run.operationSeq += 1), sender: this.session.id });
  }

  /** The answer to a create or an edit is its echo. A refusal ends the wait and is counted, whatever the operation was. */
  private answered(answer: NoteAnswer): void {
    const { run } = this;
    const key = `${answer.action}:${answer.id}`;
    const pending = this.pending.get(key);
    if (answer.ok) {
      if (!pending || answer.action === 'move') return;
      this.pending.delete(key);
      if (pending.op === 'create' || pending.op === 'edit') run.board.echo[pending.op].push(performance.now() - pending.at);
      if (pending.op === 'create') {
        const made = this.creating.get(answer.id!);
        if (made) this.mine.push({ id: answer.id!, ...made });
      }
      return;
    }
    if (run.stage === 'window' || pending) {
      run.board.refused += 1;
      run.board.refusals[answer.reason] = (run.board.refusals[answer.reason] ?? 0) + 1;
    }
    // A refused or late create stays in `creating`: the room may still make the note after the writer gave up on it.
    this.pending.delete(key);
  }

  /** A move is echoed as the update of the note that it moved, which comes to the person who moved it with the place that the room chose. */
  private echoed(update: NotesUpdate): void {
    for (const note of update.notes) {
      const key = `move:${note.id}`;
      const pending = this.pending.get(key);
      if (!pending) continue;
      this.pending.delete(key);
      this.run.board.echo.move.push(performance.now() - pending.at);
    }
  }

  /**
   * Deletes every note that this person asked for, with the pause that the room asks between two requests of one kind, and counts the ones that could not be deleted. A note that the room never made, or whose late creation has not landed yet, answers that it is absent, which is what a person who is done wants. The room handles the requests of one connection in order, so a delete sent now comes after any create that is still on its way.
   */
  async clear(): Promise<number> {
    let failed = 0;
    for (const [id, { key }] of [...this.creating]) {
      const answer = await this.session.note('deleteNote', { id, key }, 'delete');
      if (!answer.ok && answer.reason !== 'absent') failed += 1;
      await sleep(300);
    }
    return failed;
  }
}

export async function runLoad(options: LoadOptions): Promise<LoadReport> {
  const { people, seconds, board = false, teamKey, facilitatorKey, signal } = options;
  const log = options.log ?? (() => {});
  const base = httpBase(options.url);
  if (!Number.isInteger(people) || people < 1 || people > 25) throw new ToolError('--people must be a whole number from 1 to 25, the size of the office');
  if (board && people < 4) throw new ToolError('A board run needs at least 4 people: a facilitator, and some who write and some who only walk');
  if (board && !facilitatorKey) throw new ToolError('A board run needs the facilitator key: set FACILITATOR_KEY.');
  const writerCount = board ? Math.min(options.writers ?? 8, people - 2) : 0;
  const run = new Run();
  const sessions: Session[] = [];
  const timers: NodeJS.Timeout[] = [];
  const writers: Writer[] = [];
  let facilitator: Session | undefined;
  /** Whether the run opened the retro that it writes on, which is the only retro that it may discard. */
  let ownRetro = false;
  /** Set once the retro left the waiting phase, which is when there may be notes to take away. */
  let started = false;
  let cleaned = false;
  const interrupted = () => {
    if (signal?.aborted) throw new ToolError('Interrupted: the notes of the run are being taken away.');
  };
  /** Takes the board back to how the run found it, once, whether the run ended well or not. */
  const finish = async () => {
    if (cleaned) return;
    cleaned = true;
    timers.forEach((timer) => clearInterval(timer));
    writers.forEach((writer) => writer.stop());
    if (!board || !facilitator || !started) return;
    run.board.cleanup = options.keep ? 'kept as asked' : await cleanUp(facilitator, writers, ownRetro);
  };

  try {
    const walkers: Walker[] = [];
    for (let index = 0; index < people; index += 1) {
      interrupted();
      const session = await Session.join(base, teamKey, board && index === 0 ? 'Facilitador' : `Walker ${index + 1}`, randomLook(DEFAULT_LOOK));
      sessions.push(session);
      new Observer(session, run);
      walkers.push(
        new Walker(session, {
          emotes: true,
          onCorrect: () => (run.corrections += 1),
          onSend: (position) => run.sentAt.set(stamp(session.id, position), performance.now()),
        }),
      );
      if (board && index === 0) {
        // The retro is checked before the others come in, so that a run that cannot start costs nothing.
        facilitator = session;
        // A retro that is open before the role is taken belongs to somebody else, and the run must not throw it away.
        const { retro } = session.room.state;
        const existed = retro.id !== '';
        await claimFacilitator(session, facilitatorKey!);
        ownRetro = !existed;
        if (retro.phase !== PHASE.waiting) throw new ToolError(`The open retro is in "${retro.phase}". A board run needs a retro that waits.`);
        const notes = await readBoard(session);
        const existing = writtenNotes(notes);
        if (existing.length > 0) throw new ToolError(`The board already has ${existing.length} notes. A board run needs an empty board, because it deletes what it wrote.`);
        if (existed && (retro.title !== DEFAULT_TITLE || retro.subtitle !== '' || notes.some((note) => !note.hidden && note.carried > 0))) {
          throw new ToolError('The retro that is waiting has a title, a subtitle or carried actions of its own. A board run will not use it: finish it or seed another office.');
        }
      }
    }
    log(`${sessions.length} people are in. Walking for ${seconds} seconds${board ? `, with ${writerCount} of them writing` : ''}.`);

    if (board && facilitator) {
      const cap = Math.max(1, Math.min(NOTES_PER_WRITER, Math.floor(84 / Math.max(writerCount, 1))));
      for (let index = 0; index < writerCount; index += 1) writers.push(new Writer(sessions[index + 1]!, index, run, cap));
      const code = await facilitator.retro('moveRetro', { from: PHASE.waiting, direction: 'next' });
      if (code !== undefined) throw new ToolError(`The retro could not move to private writing (code ${code}).`);
      started = true;
      await until(() => facilitator!.room.state.retro.phase === PHASE.writing, 'private writing');
    }

    walkers.forEach((walker) => timers.push(setInterval(() => walker.step(), MOVE_INTERVAL_MS)));
    // The first seconds include the entry of everybody, which is not how the office behaves the rest of the time.
    await pause(options.warmupMs ?? 2000, signal);
    interrupted();
    run.stage = 'window';
    writers.forEach((writer) => writer.start());
    await pause(seconds * 1000, signal);
    writers.forEach((writer) => writer.stop());
    interrupted();

    if (board && facilitator) {
      // The notes of the others in flight finish before the reveal starts.
      await sleep(500);
      run.stage = 'reveal';
      run.revealAt = performance.now();
      const code = await facilitator.retro('moveRetro', { from: PHASE.writing, direction: 'next' });
      if (code !== undefined) throw new ToolError(`The facilitator could not turn the notes over (code ${code}).`);
      // The answer can arrive before the state that it changed, and the cleanup reads that state to know where the retro is.
      await until(() => facilitator!.room.state.retro.phase === PHASE.reveal, 'the reveal');
      await until(() => run.board.reveal.length >= sessions.length, 'everybody to hold the board', 10_000).catch(() => undefined);
      run.board.notes = writers.reduce((total, writer) => total + writer.mine.length, 0);
    }
    run.stage = 'off';
    await finish();
    return buildReport(run, people, seconds, board);
  } finally {
    run.stage = 'off';
    // A run that failed or was interrupted takes its notes away too, before anybody leaves.
    await finish().catch(() => undefined);
    await Promise.all(sessions.map((session) => session.leave()));
  }
}

/**
 * Deletes what the writers asked for, takes the retro back to waiting, and discards it only when the run opened it. A retro that was already open is left waiting, because its title, its sprint and the actions that it carries are somebody's. The retro can be thrown away only while it waits and holds no notes of its own.
 */
async function cleanUp(facilitator: Session, writers: Writer[], ownRetro: boolean): Promise<string> {
  try {
    const failed = (await Promise.all(writers.map((writer) => writer.clear()))).reduce((total, count) => total + count, 0);
    if (failed > 0) return `left in place: ${failed} notes could not be deleted`;
    const room: Office = facilitator.room;
    let conflicts = 0;
    while (room.state.retro.phase !== PHASE.waiting && room.state.retro.phase !== '') {
      const from = room.state.retro.phase as Phase;
      const to = PHASES[PHASES.indexOf(from) - 1]!;
      const code = await facilitator.retro('moveRetro', { from, direction: 'back' });
      // A conflict means that the phase seen here was not the phase of the room, which only happens while the state is still on its way. Looking again is safe, because the move names the phase that it leaves.
      if (code === REFUSAL.conflict && ++conflicts <= 5) {
        await sleep(100);
        continue;
      }
      if (code !== undefined) return `left in place: the retro could not go back to "${to}" (code ${code})`;
      await until(() => room.state.retro.phase === to, `the phase "${to}"`);
    }
    if (!ownRetro) return 'notes deleted, the retro that was already open is left waiting';
    const code = await facilitator.retro('discardRetro');
    return code === undefined ? 'notes deleted and retro discarded' : `left in place: the retro could not be discarded (code ${code})`;
  } catch (error) {
    return `left in place: ${error instanceof Error ? error.message : 'unknown error'}`;
  }
}

function buildReport(run: Run, people: number, seconds: number, withBoard: boolean): LoadReport {
  const perPerson = (bytes: number) => `${(bytes / people / seconds / 1024).toFixed(1)} KB/s`;
  const total = run.bytes.walking + run.bytes.board;
  const rows: Record<string, string | number> = {
    'delay until the others see a step, median': percentile(run.delays, 0.5),
    'delay until the others see a step, 95%': percentile(run.delays, 0.95),
    'delay until the others see a step, 99%': percentile(run.delays, 0.99),
    'time between updates, median': percentile(run.gaps, 0.5),
    'time between updates, 99%': percentile(run.gaps, 0.99),
    'received by each person': perPerson(total),
    'sent by the server': `${((total * 8) / seconds / 1e6).toFixed(2)} Mbit/s`,
    'corrected steps': run.corrections,
    'lost connections': run.drops,
  };
  if (withBoard) {
    const { board } = run;
    const requests = board.requests.create + board.requests.move + board.requests.edit;
    const spread = (list: number[]) => `${percentile(list, 0.5)} / ${percentile(list, 0.95)} / ${percentile(list, 0.99)} (${list.length})`;
    Object.assign(rows, {
      'received by each person, walking': perPerson(run.bytes.walking),
      'received by each person, board': perPerson(run.bytes.board),
      'note requests, create / move / edit': `${board.requests.create} / ${board.requests.move} / ${board.requests.edit} (${(requests / seconds).toFixed(1)} per second)`,
      'refused by the room': `${board.refused}${board.refused > 0 ? ` (${Object.entries(board.refusals).map(([reason, count]) => `${reason} ${count}`).join(', ')})` : ''}`,
      'create, until the sender gets the echo, median / 95% / 99%': spread(board.echo.create),
      'move, until the sender gets the echo, median / 95% / 99%': spread(board.echo.move),
      'edit, until the sender gets the echo, median / 95% / 99%': spread(board.echo.edit),
      'create or move, until the others see it, median / 95% / 99%': spread(board.fanOut),
      'reveal, until each person holds the board, median / max': `${percentile(board.reveal, 0.5)} / ${percentile(board.reveal, 1)} (${board.reveal.length} of ${people} people, ${board.notes} notes)`,
      'reveal, received by each person': `${(run.bytes.reveal / people / 1024).toFixed(1)} KB`,
      'board afterwards': board.cleanup,
    });
  }
  return { people, seconds, delays: run.delays, gaps: run.gaps, corrections: run.corrections, drops: run.drops, bytes: run.bytes, ...(withBoard && { board: run.board }), rows };
}
