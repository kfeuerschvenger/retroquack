import { DEFAULT_TITLE, REFUSAL, type NoteAnswer, type NotesUpdate } from '@retroquack/shared';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { asSession, fakeSession } from '../src/testSetup.ts';
import { backToWaiting, buildReport, cleanUp, messageType, Observer, percentile, requireFreshBoard, Run, runLoad, stamp, Writer } from './lib/loadRun.ts';
import type { Office } from './lib/office.ts';

const ROOM_DATA = 13;
const FIXSTR = 0xa0;
const STR8 = 0xd9;
const CREATE_START_MS = 10;
const WRITER_STEP_MS = 1200;
const SETTLE_MS = 3000;
const CONFLICT_PAUSE_MS = 100;
const ARRIVED_AT = 1042;

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** The first bytes of a room message: its code, then its type as a short string, then whatever else. */
function frame(type: string, filler = 0): Uint8Array {
  const text = new TextEncoder().encode(type);
  return Uint8Array.from([ROOM_DATA, FIXSTR | text.length, ...text, ...new Array<number>(filler).fill(1)]);
}

describe('the type of a room message', () => {
  it('reads a short string that follows the code of the room data', () => {
    expect(messageType(frame('notes'))).toBe('notes');
  });

  it('reads a string that has its length in a byte of its own', () => {
    const text = new TextEncoder().encode('facilitatorAnswerWithAVeryLongName');
    expect(messageType(Uint8Array.from([ROOM_DATA, STR8, text.length, ...text]))).toBe('facilitatorAnswerWithAVeryLongName');
  });

  it('has no type for anything else', () => {
    expect(messageType(Uint8Array.from([ROOM_DATA, 0x01]))).toBe('');
    expect(messageType(Uint8Array.from([ROOM_DATA]))).toBe('');
  });
});

describe('what a run counts', () => {
  it('counts nothing while it is off', () => {
    const run = new Run();
    run.count(frame('notes', 10));
    expect(run.bytes).toEqual({ walking: 0, board: 0, reveal: 0 });
  });

  it('tells the board from the office while the window is measured', () => {
    const run = new Run();
    run.stage = 'window';
    const notes = frame('notes', 10);
    const patch = Uint8Array.from([1, 2, 3, 4]);
    run.count(notes);
    run.count(frame('somethingElse', 4));
    run.count(patch);
    expect(run.bytes.board).toBe(notes.byteLength);
    expect(run.bytes.walking).toBe(frame('somethingElse', 4).byteLength + patch.byteLength);
    expect(run.bytes.reveal).toBe(0);
  });

  it('counts only the board once the reveal has begun, and by itself', () => {
    const run = new Run();
    run.stage = 'reveal';
    run.count(frame('notes', 6));
    run.count(frame('walking'));
    expect(run.bytes).toEqual({ walking: 0, board: 0, reveal: frame('notes', 6).byteLength });
  });

  it('gives the percentile of a list as milliseconds, and says so when it has no data', () => {
    expect(percentile([], 0.5)).toBe('no data');
    expect(percentile([30, 10, 20], 0.5)).toBe('20 ms');
    expect(percentile([30, 10, 20], 1)).toBe('30 ms');
    expect(percentile([10.6], 0.99)).toBe('11 ms');
  });

  it('writes a position as the text that a person sends and the others receive', () => {
    expect(stamp('a', { x: 1.5, y: 2 })).toBe('a:1.5:2');
  });
});

/** A person that the observer can watch: it hears drops, changes of state and the raw messages of the connection. */
function observable(id = 'me') {
  const fake = fakeSession(id);
  const callbacks: { drop?: () => void; state?: () => void } = {};
  const original = vi.fn();
  const connection = { events: { onmessage: original as ((event: MessageEvent) => void) | null } };
  Object.assign(fake.room, {
    onDrop: (callback: () => void) => void (callbacks.drop = callback),
    onStateChange: (callback: () => void) => void (callbacks.state = callback),
    connection,
  });
  return { fake, callbacks, original, connection };
}

describe('what one person observes', () => {
  it('counts the connections that are lost', () => {
    const run = new Run();
    const { fake, callbacks } = observable();
    new Observer(asSession(fake), run);
    callbacks.drop?.();
    callbacks.drop?.();
    expect(run.drops).toBe(2);
  });

  it('counts the bytes of every message and still hands it on', () => {
    const run = new Run();
    run.stage = 'window';
    const { fake, original, connection } = observable();
    new Observer(asSession(fake), run);
    const bytes = frame('notes', 5);
    const event = { data: bytes.buffer } as MessageEvent;
    connection.events.onmessage?.(event);
    expect(run.bytes.board).toBe(bytes.byteLength);
    expect(original).toHaveBeenCalledWith(event);
  });

  it('measures how late the step of another person arrives, and ignores its own', () => {
    const run = new Run();
    run.stage = 'window';
    const { fake, callbacks } = observable('me');
    new Observer(asSession(fake), run);
    const step = { x: 10, y: 20 };
    fake.room.state.people.set('me', { x: 1, y: 1 });
    fake.room.state.people.set('other', step);
    run.sentAt.set(stamp('other', step), performance.now() - ARRIVED_AT);
    callbacks.state?.();
    expect(run.delays).toHaveLength(1);
    expect(run.delays[0]).toBeGreaterThanOrEqual(ARRIVED_AT - 1);
    // The same position is not a new step, and the time between two updates is the gap.
    callbacks.state?.();
    expect(run.delays).toHaveLength(1);
    expect(run.gaps).toHaveLength(1);
  });

  it('does not measure outside the window', () => {
    const run = new Run();
    const { fake, callbacks } = observable('me');
    new Observer(asSession(fake), run);
    fake.room.state.people.set('other', { x: 3, y: 4 });
    run.sentAt.set(stamp('other', { x: 3, y: 4 }), performance.now());
    callbacks.state?.();
    callbacks.state?.();
    expect(run.delays).toEqual([]);
    expect(run.gaps).toEqual([]);
  });

  it('measures how late a create or a move of somebody else reaches it, once per operation', () => {
    const run = new Run();
    run.stage = 'window';
    const { fake } = observable('me');
    new Observer(asSession(fake), run);
    run.operations.set('theirs', { at: performance.now() - ARRIVED_AT, seq: 1, sender: 'other' });
    run.operations.set('mine', { at: performance.now(), seq: 2, sender: 'me' });
    const update = { replace: false, removed: [], notes: [{ id: 'theirs' }, { id: 'mine' }, { id: 'unknown' }] } as unknown as NotesUpdate;
    fake.emit('notes', update);
    expect(run.board.fanOut).toHaveLength(1);
    expect(run.board.fanOut[0]).toBeGreaterThanOrEqual(ARRIVED_AT - 1);
    fake.emit('notes', update);
    expect(run.board.fanOut).toHaveLength(1);
    // A later operation on the same note is a new one.
    run.operations.set('theirs', { at: performance.now(), seq: 3, sender: 'other' });
    fake.emit('notes', update);
    expect(run.board.fanOut).toHaveLength(2);
  });

  it('measures the reveal once, from the update that replaces the board', () => {
    const run = new Run();
    run.stage = 'reveal';
    run.revealAt = 1;
    const { fake } = observable('me');
    new Observer(asSession(fake), run);
    fake.emit('notes', { replace: false, removed: [], notes: [] });
    expect(run.board.reveal).toEqual([]);
    fake.emit('notes', { replace: true, removed: [], notes: [] });
    fake.emit('notes', { replace: true, removed: [], notes: [] });
    expect(run.board.reveal).toHaveLength(1);
    expect(run.board.reveal[0]).toBeGreaterThan(0);
  });

  it('does not measure the reveal before it was asked for, and ignores every other message', () => {
    const run = new Run();
    run.stage = 'reveal';
    const { fake } = observable('me');
    new Observer(asSession(fake), run);
    fake.emit('notes', { replace: true, removed: [], notes: [] });
    fake.emit('marks', {});
    expect(run.board.reveal).toEqual([]);
  });
});

/** A writer with room for `cap` notes, and the room's answers played by the test. */
function writing(cap: number, index = 0) {
  const run = new Run();
  const fake = fakeSession(`writer-${index}`);
  const writer = new Writer(asSession(fake), index, run, cap);
  const created = () => fake.sent.filter(({ type }) => type === 'createNote').map(({ payload }) => payload as { id: string; key: string; region: string });
  return { run, fake, writer, created };
}

const answer = (fake: ReturnType<typeof fakeSession>, reply: NoteAnswer) => fake.emit('noteAnswer', reply);

describe('a person who writes on the board', () => {
  it('starts by creating a note in a region of private writing, which becomes theirs once the room echoes it', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, fake, writer, created } = writing(1, 1);
    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS);
    const [note] = created();
    expect(created()).toHaveLength(1);
    expect(note?.region).toBe('badly');
    expect(run.board.requests.create).toBe(1);
    expect(writer.mine).toEqual([]);
    answer(fake, { action: 'create', id: note?.id, ok: true });
    expect(writer.mine).toEqual([{ id: note?.id, key: note?.key, region: 'badly' }]);
    expect(run.board.echo.create).toHaveLength(1);
    expect(run.operations.get(note?.id ?? '')).toMatchObject({ sender: 'writer-1' });
    writer.stop();
  });

  it('then moves and edits what is theirs, and measures the echo of each', async () => {
    vi.useFakeTimers();
    const roll = vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, fake, writer, created } = writing(1);
    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS);
    const [note] = created();
    answer(fake, { action: 'create', id: note?.id, ok: true });

    await vi.advanceTimersByTimeAsync(WRITER_STEP_MS);
    const move = fake.sent.find(({ type }) => type === 'moveNote');
    expect(move?.payload).toMatchObject({ id: note?.id, key: note?.key });
    // The move is answered by the update of the note, and an answer of its own does not end the wait.
    answer(fake, { action: 'move', id: note?.id, ok: true });
    expect(run.board.echo.move).toEqual([]);
    fake.emit('notes', { replace: false, removed: [], notes: [{ id: 'unrelated' }, { id: note?.id }] });
    expect(run.board.echo.move).toHaveLength(1);

    roll.mockReturnValue(0.9);
    await vi.advanceTimersByTimeAsync(WRITER_STEP_MS);
    expect(fake.sent.some(({ type }) => type === 'editNote')).toBe(true);
    answer(fake, { action: 'edit', id: note?.id, ok: true });
    expect(run.board.echo.edit).toHaveLength(1);
    expect(run.board.requests).toEqual({ create: 1, move: 1, edit: 1 });

    // An echo that nobody waits for is not measured twice.
    answer(fake, { action: 'edit', id: note?.id, ok: true });
    expect(run.board.echo.edit).toHaveLength(1);
    writer.stop();
    const before = fake.sent.length;
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(fake.sent).toHaveLength(before);
  });

  it('keeps creating while no note was echoed, because there is nothing of theirs to move or edit', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { fake, writer, created } = writing(3);
    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS + WRITER_STEP_MS * 2);
    expect(created()).toHaveLength(3);
    expect(fake.sent.every(({ type }) => type === 'createNote')).toBe(true);
    writer.stop();
  });

  it('counts a refusal while the window is measured, and while it waited for the answer, and not otherwise', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, fake, writer, created } = writing(1);
    answer(fake, { action: 'create', id: 'stranger', ok: false, reason: 'throttled' });
    expect(run.board.refused).toBe(0);

    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS);
    writer.stop();
    answer(fake, { action: 'create', id: created()[0]?.id, ok: false, reason: 'limitBoard' });
    expect(run.board).toMatchObject({ refused: 1, refusals: { limitBoard: 1 } });

    run.stage = 'window';
    answer(fake, { action: 'edit', id: 'stranger', ok: false, reason: 'limitBoard' });
    answer(fake, { action: 'edit', id: 'stranger', ok: false, reason: 'foreign' });
    expect(run.board).toMatchObject({ refused: 3, refusals: { limitBoard: 2, foreign: 1 } });
  });

  it('counts a step that cannot be sent apart from the refusals, keeps its first message, goes on, and leaves no timer behind once stopped', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { run, fake, writer } = writing(3);
    let sends = 0;
    fake.send = () => {
      sends += 1;
      throw new Error(sends === 1 ? 'the connection is closed' : 'a later failure');
    };
    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS + WRITER_STEP_MS);
    expect(run.board).toMatchObject({ writerFailures: 2, writerFailure: 'the connection is closed', refused: 0, refusals: {} });
    writer.stop();
    expect(vi.getTimerCount()).toBe(0);
  });

  it('ignores an echo without a note that it is waiting for', () => {
    const { run, fake } = writing(1);
    answer(fake, { action: 'create', id: 'unknown', ok: true });
    answer(fake, { action: 'create', ok: true });
    expect(run.board.echo.create).toEqual([]);
  });

  it('deletes every note that it asked for, and counts the ones that could not be deleted', async () => {
    vi.useFakeTimers();
    vi.spyOn(Math, 'random').mockReturnValue(0);
    const { fake, writer } = writing(3);
    writer.start();
    await vi.advanceTimersByTimeAsync(CREATE_START_MS + WRITER_STEP_MS * 2);
    writer.stop();
    fake.note.mockResolvedValueOnce({ action: 'delete', ok: true }).mockResolvedValueOnce({ action: 'delete', ok: false, reason: 'absent' }).mockResolvedValueOnce({ action: 'delete', ok: false, reason: 'foreign' });
    const clearing = writer.clear();
    await vi.advanceTimersByTimeAsync(SETTLE_MS);
    expect(await clearing).toBe(1);
    expect(fake.note).toHaveBeenCalledTimes(3);
    expect(fake.note).toHaveBeenCalledWith('deleteNote', expect.objectContaining({ key: expect.any(String) }), 'delete');
  });
});

/** The facilitator of a cleanup, whose retro is in `phase` and answers each request with `replies` in turn. */
function facilitating(phase: string, ...replies: (number | undefined)[]) {
  const fake = fakeSession('boss');
  fake.room.state.retro.phase = phase;
  for (const reply of replies) {fake.retro.mockResolvedValueOnce(reply);}
  return fake;
}

const office = (fake: ReturnType<typeof fakeSession>) => fake.room as unknown as Office;

describe('taking the retro back to waiting', () => {
  it('has nothing to do when the retro waits or there is none', async () => {
    const waiting = facilitating('waiting');
    expect(await backToWaiting(asSession(waiting), office(waiting), 0)).toBeUndefined();
    const none = facilitating('');
    expect(await backToWaiting(asSession(none), office(none), 0)).toBeUndefined();
    expect(none.retro).not.toHaveBeenCalled();
  });

  it('goes back one phase at a time, naming the phase that it leaves', async () => {
    const fake = facilitating('discussion');
    const phases = ['discussion', 'reveal', 'writing', 'waiting'];
    fake.retro.mockImplementation(async () => {
      fake.room.state.retro.phase = phases[phases.indexOf(fake.room.state.retro.phase) + 1] ?? 'waiting';
      return undefined;
    });
    expect(await backToWaiting(asSession(fake), office(fake), 0)).toBeUndefined();
    expect(fake.retro.mock.calls.map(([, payload]) => (payload as { from: string }).from)).toEqual(['discussion', 'reveal', 'writing']);
    expect(fake.retro.mock.calls[0]).toEqual(['moveRetro', { from: 'discussion', direction: 'back' }]);
  });

  it('looks again after a conflict, and gives up with the code when the conflicts do not end', async () => {
    vi.useFakeTimers();
    const fake = facilitating('writing');
    fake.retro.mockImplementationOnce(async () => REFUSAL.conflict).mockImplementationOnce(async () => {
      fake.room.state.retro.phase = 'waiting';
      return undefined;
    });
    const recovering = backToWaiting(asSession(fake), office(fake), 0);
    await vi.advanceTimersByTimeAsync(CONFLICT_PAUSE_MS * 2);
    expect(await recovering).toBeUndefined();
    expect(fake.retro).toHaveBeenCalledTimes(2);

    const stuck = facilitating('writing');
    stuck.retro.mockResolvedValue(REFUSAL.conflict);
    const giving = backToWaiting(asSession(stuck), office(stuck), 0);
    await vi.advanceTimersByTimeAsync(CONFLICT_PAUSE_MS * 10);
    expect(await giving).toBe('left in place: the retro could not go back to "waiting" (code 409)');
    expect(stuck.retro).toHaveBeenCalledTimes(6);
  });

  it('says why when the room refuses to go back', async () => {
    const fake = facilitating('reveal', REFUSAL.notFacilitator);
    expect(await backToWaiting(asSession(fake), office(fake), 0)).toBe('left in place: the retro could not go back to "writing" (code 403)');
  });
});

/** A writer that deletes everything, or fails in the way that the test says. */
const clearing = (failed: number) => ({ clear: vi.fn(async () => failed) }) as unknown as Writer;

/** A writer whose deleting fails with `reason`, which may be anything that can be thrown. */
const failing = (reason: unknown) => ({ clear: vi.fn(() => Promise.reject(reason)) }) as unknown as Writer;

describe('cleaning up after a board run', () => {
  it('leaves everything in place and says how many notes could not be deleted', async () => {
    const fake = facilitating('writing');
    expect(await cleanUp(asSession(fake), [clearing(1), clearing(2), clearing(0)], true)).toBe('left in place: 3 notes could not be deleted');
    expect(fake.retro).not.toHaveBeenCalled();
  });

  it('says what went wrong when the cleanup itself fails', async () => {
    const fake = facilitating('writing');
    expect(await cleanUp(asSession(fake), [failing(new Error('the room went away'))], true)).toBe('left in place: the room went away');
    expect(await cleanUp(asSession(fake), [failing('not an error')], true)).toBe('left in place: unknown error');
  });

  it('keeps a retro that was open before the run, waiting', async () => {
    const fake = facilitating('waiting');
    expect(await cleanUp(asSession(fake), [clearing(0)], false)).toBe('notes deleted, the retro that was already open is left waiting');
    expect(fake.retro).not.toHaveBeenCalled();
  });

  it('discards the retro that the run opened, and says when it cannot', async () => {
    const discarded = facilitating('waiting', undefined);
    expect(await cleanUp(asSession(discarded), [clearing(0)], true)).toBe('notes deleted and retro discarded');
    expect(discarded.retro).toHaveBeenCalledWith('discardRetro');

    const refused = facilitating('waiting', REFUSAL.unavailable);
    expect(await cleanUp(asSession(refused), [clearing(0)], true)).toBe('left in place: the retro could not be discarded (code 503)');
  });

  it('stops where the retro could not go back', async () => {
    const fake = facilitating('writing', REFUSAL.notFacilitator);
    expect(await cleanUp(asSession(fake), [clearing(0)], true)).toContain('left in place: the retro could not go back');
  });
});

describe('a retro that a board run can use', () => {
  /** A facilitator whose room already shows `notes`, and whose retro is in `phase` with the title of `title`. */
  function inspecting(phase: string, notes: unknown[] = [], title = DEFAULT_TITLE, subtitle = '') {
    const fake = fakeSession('boss');
    Object.assign(fake.room.state.retro, { phase, title, subtitle });
    fake.request.mockImplementation(async () => {
      fake.notes.clear();
      for (const note of notes as { id: string }[]) {fake.notes.set(note.id, note);}
    });
    return fake;
  }

  it('refuses a retro that is not waiting', async () => {
    await expect(requireFreshBoard(asSession(inspecting('writing')), false)).rejects.toThrow('The open retro is in "writing". A board run needs a retro that waits.');
  });

  it('refuses a board that already has notes written by people', async () => {
    const notes = [{ id: 'a', hidden: true }];
    await expect(requireFreshBoard(asSession(inspecting('waiting', notes)), false)).rejects.toThrow('The board already has 1 notes.');
  });

  it('refuses a waiting retro that somebody set up, and accepts one that nobody touched', async () => {
    await expect(requireFreshBoard(asSession(inspecting('waiting', [], 'Retro del lunes')), true)).rejects.toThrow('has a title, a subtitle or carried actions of its own');
    await expect(requireFreshBoard(asSession(inspecting('waiting', [], DEFAULT_TITLE, 'Sprint 4')), true)).rejects.toThrow('has a title');
    await expect(requireFreshBoard(asSession(inspecting('waiting', [{ id: 'c', hidden: false, carried: 1 }])), true)).rejects.toThrow('has a title');
    await expect(requireFreshBoard(asSession(inspecting('waiting', [{ id: 'c', hidden: false, carried: 1 }])), false)).resolves.toBeUndefined();
    await expect(requireFreshBoard(asSession(inspecting('waiting', [{ id: 'd', hidden: true }])), true)).rejects.toThrow('already has 1 notes');
  });
});

describe('the report of a run', () => {
  function measured() {
    const run = new Run();
    run.delays.push(10, 20, 30);
    run.gaps.push(60, 70);
    run.corrections = 2;
    run.drops = 1;
    run.bytes.walking = 2048;
    run.bytes.board = 2048;
    run.bytes.reveal = 4096;
    return run;
  }

  it('summarises what the people received, without the rows of the board for a plain run', () => {
    const report = buildReport(measured(), 2, 2, false);
    expect(report).toMatchObject({ people: 2, seconds: 2, corrections: 2, drops: 1, delays: [10, 20, 30] });
    expect(report.board).toBeUndefined();
    expect(report.rows).toMatchObject({
      'delay until the others see a step, median': '20 ms',
      'delay until the others see a step, 99%': '30 ms',
      'time between updates, median': '70 ms',
      'received by each person': '1.0 KB/s',
      'sent by the server': '0.02 Mbit/s',
      'corrected steps': 2,
      'lost connections': 1,
    });
    expect(Object.keys(report.rows)).not.toContain('refused by the room');
  });

  it('adds the traffic of the board, the refusals of the room and how the board was left', () => {
    const run = measured();
    run.board.requests = { create: 4, move: 3, edit: 1 };
    run.board.refused = 2;
    run.board.refusals = { throttled: 1, foreign: 1 };
    run.board.echo.create.push(5, 7);
    run.board.reveal.push(40, 50);
    run.board.notes = 4;
    run.board.cleanup = 'notes deleted and retro discarded';
    const report = buildReport(run, 2, 2, true);
    expect(report.board).toBe(run.board);
    expect(report.rows).toMatchObject({
      'note requests, create / move / edit': '4 / 3 / 1 (4.0 per second)',
      'refused by the room': '2 (throttled 1, foreign 1)',
      'create, until the sender gets the echo, median / 95% / 99%': '7 ms / 7 ms / 7 ms (2)',
      'move, until the sender gets the echo, median / 95% / 99%': 'no data / no data / no data (0)',
      'reveal, until each person holds the board, median / max': '50 ms / 50 ms (2 of 2 people, 4 notes)',
      'reveal, received by each person': '2.0 KB',
      'board afterwards': 'notes deleted and retro discarded',
    });
  });

  it('shows a plain count when the room refused nothing and no writer failed', () => {
    const { rows } = buildReport(measured(), 2, 2, true);
    expect(rows['refused by the room']).toBe('0');
    expect(rows['failed in the writers']).toBe('0');
  });

  it('reports the failures of the writers on their own row, with the first message', () => {
    const run = measured();
    run.board.writerFailures = 3;
    run.board.writerFailure = 'the connection is closed';
    const { rows } = buildReport(run, 2, 2, true);
    expect(rows['failed in the writers']).toBe('3 (first: the connection is closed)');
    expect(rows['refused by the room']).toBe('0');
  });
});

describe('the options of a run', () => {
  it('refuses an office of a size that cannot exist, before it enters anything', async () => {
    const keys = { url: 'http://localhost:1', teamKey: 'x', seconds: 1 };
    await expect(runLoad({ ...keys, people: 0 })).rejects.toThrow(/--people must be a whole number from 1 to 25/);
    await expect(runLoad({ ...keys, people: 2.5 })).rejects.toThrow(/--people/);
    await expect(runLoad({ ...keys, people: Number.NaN })).rejects.toThrow(/--people/);
    await expect(runLoad({ ...keys, people: 26 })).rejects.toThrow(/--people/);
    await expect(runLoad({ ...keys, people: 3, board: true, facilitatorKey: 'k' })).rejects.toThrow(/at least 4 people/);
    await expect(runLoad({ ...keys, people: 4, board: true })).rejects.toThrow(/FACILITATOR_KEY/);
    await expect(runLoad({ ...keys, url: 'nowhere', people: 4 })).rejects.toThrow(/is not an address/);
  });
});
