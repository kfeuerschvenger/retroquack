import { DEFAULT_LOOK, REFUSAL, type FeedbackItem, type RetroAnswer } from '@retroquack/shared';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { FakeRoom, ME } from './fakeRoom.ts';
import { enterOffice, EntryError, OfficeSession, problemOf } from './session.ts';

const sdk = vi.hoisted(() => ({ join: vi.fn() }));
vi.mock('@colyseus/sdk', () => ({
  Client: class {
    join = sdk.join;
  },
}));

function open() {
  const room = new FakeRoom();
  const session = new OfficeSession(room as never);
  return { room, session };
}

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
  sdk.join.mockReset();
});

describe('what the session sends', () => {
  it('asks the server for the clock as it opens, lets a connection that was lost come back at once, and says who it is', () => {
    const { room, session } = open();
    expect(room.sent).toEqual([{ type: 'clock', payload: {} }]);
    expect(room.reconnection.minUptime).toBe(0);
    expect(session.id).toBe('me');
  });

  const NOTE = 'a'.repeat(24);
  const SENDS: [string, (session: OfficeSession) => unknown, string, unknown][] = [
    ['move', (s) => s.move({ x: 10, y: 20 }), 'move', { x: 10, y: 20 }],
    ['emote', (s) => s.emote('idea'), 'emote', { emote: 'idea' }],
    ['character', (s) => s.changeCharacter({ name: 'Ana', look: DEFAULT_LOOK }), 'character', { name: 'Ana', look: DEFAULT_LOOK }],
    ['duck', (s) => s.pokeDuck('duck-1'), 'pokeDuck', { id: 'duck-1' }],
    ['crate', (s) => s.releaseDuck(), 'releaseDuck', {}],
    ['ready mark', (s) => s.markReady('more'), 'markReady', { mark: 'more' }],
    ['claim', (s) => void s.claimFacilitator('capitan'), 'claimFacilitator', { key: 'capitan' }],
    ['hand over', (s) => void s.handOverFacilitator('you'), 'handOverFacilitator', { to: 'you' }],
    ['drop', (s) => void s.dropFacilitator(), 'dropFacilitator', {}],
    ['create retro', (s) => void s.createRetro(), 'createRetro', {}],
    ['edit retro', (s) => void s.editRetro({ type: 'doc', content: [{ type: 'paragraph' }] }, null, 4), 'editRetro', { title: { type: 'doc', content: [{ type: 'paragraph' }] }, subtitle: null, sprint: 4 }],
    ['discard retro', (s) => void s.discardRetro(), 'discardRetro', {}],
    ['move retro', (s) => void s.moveRetro('writing', 'back'), 'moveRetro', { from: 'writing', direction: 'back' }],
    ['close retro', (s) => void s.closeRetro(), 'closeRetro', {}],
    ['start timer', (s) => void s.startTimer(5), 'startTimer', { minutes: 5 }],
    ['add time', (s) => void s.addTime(2), 'addTime', { minutes: 2 }],
    ['stop timer', (s) => void s.stopTimer(), 'stopTimer', {}],
    ['expand', (s) => void s.expandRegion('badly'), 'expandRegion', { region: 'badly' }],
    ['collapse', (s) => void s.expandRegion(null), 'expandRegion', { region: null }],
    ['start vote', (s) => void s.startVote({ question: 'Q', mode: 'anonymous', options: ['a', 'b'], noteIds: [NOTE] }), 'startVote', { question: 'Q', mode: 'anonymous', options: ['a', 'b'], noteIds: [NOTE] }],
    ['end vote', (s) => void s.endVote(), 'endVote', {}],
    ['dismiss vote', (s) => void s.dismissVote(), 'dismissVote', {}],
    ['cast vote', (s) => void s.castVote('vote-1', 1), 'castVote', { id: 'vote-1', option: 1 }],
    ['send feedback', (s) => void s.sendFeedback({ text: 'hola', name: '' }), 'sendFeedback', { text: 'hola', name: '' }],
    ['load feedback', (s) => void s.loadFeedback(7), 'requestFeedback', { before: 7 }],
  ];

  it.each(SENDS)('sends %s as the message that the server validates', (_name, call, type, payload) => {
    const { room, session } = open();
    call(session);
    expect(room.sentOf(type)).toEqual([payload]);
  });

  it('leaves the room when asked', () => {
    const { room, session } = open();
    session.leave();
    expect(room.leave).toHaveBeenCalledOnce();
  });
});

describe('the answer to a request', () => {
  it('resolves with the answer of the server, and stops listening for it', async () => {
    const { room, session } = open();
    const before = room.listening('retroAnswer');
    const answer = session.moveRetro('waiting', 'next');
    expect(room.listening('retroAnswer')).toBe(before + 1);
    room.emit('retroAnswer', { action: 'move', ok: true } satisfies RetroAnswer);
    await expect(answer).resolves.toEqual({ action: 'move', ok: true });
    expect(room.listening('retroAnswer')).toBe(before);
  });

  it('resolves with the code of a refusal as the server sent it', async () => {
    const { room, session } = open();
    const answer = session.closeRetro();
    room.emit('retroAnswer', { action: 'close', ok: false, code: REFUSAL.conflict });
    await expect(answer).resolves.toEqual({ action: 'close', ok: false, code: REFUSAL.conflict });
  });

  it('waits past an answer to another action, and past the answer to the same action of a role request', async () => {
    const { room, session } = open();
    let settled = false;
    const answer = session.moveRetro('waiting', 'next').then((value) => {
      settled = true;
      return value;
    });
    room.emit('retroAnswer', { action: 'create', ok: true });
    room.emit('facilitatorAnswer', { action: 'move', ok: true });
    await vi.advanceTimersByTimeAsync(1000);
    expect(settled).toBe(false);
    room.emit('retroAnswer', { action: 'move', ok: true });
    await expect(answer).resolves.toMatchObject({ action: 'move', ok: true });
  });

  it('answers that the server is not available when nothing comes in time, and ignores an answer that comes after', async () => {
    const { room, session } = open();
    const before = room.listening('retroAnswer');
    const answer = session.createRetro();
    await vi.advanceTimersByTimeAsync(9999);
    room.emit('retroAnswer', { action: 'create', ok: true });
    await expect(answer).resolves.toEqual({ action: 'create', ok: true });

    const late = session.discardRetro();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(late).resolves.toEqual({ action: 'discard', ok: false, code: REFUSAL.unavailable });
    expect(room.listening('retroAnswer')).toBe(before);
    room.emit('retroAnswer', { action: 'discard', ok: true });
  });

  it('answers about the role through its own message', async () => {
    const { room, session } = open();
    const claim = session.claimFacilitator('capitan');
    room.emit('facilitatorAnswer', { action: 'claim', ok: false, code: REFUSAL.wrongKey });
    await expect(claim).resolves.toEqual({ action: 'claim', ok: false, code: REFUSAL.wrongKey });
    const drop = session.dropFacilitator();
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(drop).resolves.toMatchObject({ action: 'drop', ok: false, code: REFUSAL.unavailable });
  });

  it('gives a vote that was not answered in time the reason that the server is unavailable', async () => {
    const { room, session } = open();
    const refused = session.castVote('vote-1', 0);
    room.emit('voteAnswer', { action: 'cast', id: 'vote-1', ok: false, reason: 'already' });
    await expect(refused).resolves.toEqual({ action: 'cast', id: 'vote-1', ok: false, reason: 'already' });
    const silent = session.castVote('vote-1', 0);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(silent).resolves.toMatchObject({ action: 'cast', ok: false, reason: 'unavailable' });
  });

  it('gives an opinion that was not answered in time the reason that the server is unavailable, and keeps the one that was kept', async () => {
    const { room, session } = open();
    const opinion: FeedbackItem = { id: 1, text: 'hola', name: null, version: '0.14.0', createdAt: '2026-01-01T00:00:00.000Z' };
    const kept = session.sendFeedback({ text: 'hola', name: '' });
    room.emit('feedbackAnswer', { action: 'send', ok: true, opinion });
    await expect(kept).resolves.toEqual({ action: 'send', ok: true, opinion });
    const silent = session.sendFeedback({ text: 'hola', name: '' });
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(silent).resolves.toMatchObject({ ok: false, reason: 'unavailable' });
  });

  it('matches a page of opinions with the question that it answers, and gives up after the timeout', async () => {
    const { room, session } = open();
    const page = session.loadFeedback(5);
    room.emit('feedbackList', { ok: true, before: null, opinions: [], more: false });
    room.emit('feedbackList', { ok: true, before: 5, opinions: [], more: true });
    await expect(page).resolves.toEqual({ ok: true, before: 5, opinions: [], more: true });
    const silent = session.loadFeedback(null);
    await vi.advanceTimersByTimeAsync(10_000);
    await expect(silent).resolves.toEqual({ ok: false, before: null, reason: 'unavailable' });
  });
});

describe('the clock', () => {
  it('measures the server clock when it answers, asks again every minute, and ignores a measure that took much longer than the best one', async () => {
    vi.setSystemTime(1_000_000);
    const { room, session } = open();
    expect(session.clockSynced).toBe(false);
    room.emit('clock', { now: 1_005_000 });
    expect(session.clockSynced).toBe(true);
    expect(session.serverNow()).toBe(1_005_000);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(room.sentOf('clock')).toHaveLength(2);
    await vi.advanceTimersByTimeAsync(500);
    room.emit('clock', { now: 9_999_999 });
    expect(session.serverNow()).toBe(Date.now() + 5000);
  });

  it('stops asking once the connection is over for good', async () => {
    const { room } = open();
    room.trigger('leave');
    await vi.advanceTimersByTimeAsync(180_000);
    expect(room.sentOf('clock')).toHaveLength(1);
  });
});

describe('the connection', () => {
  it('goes offline when it drops, comes back online and asks for the notes again, and ends when the room is left', () => {
    const { room, session } = open();
    const changes = vi.fn();
    session.subscribe(changes);
    expect(session.getConnection()).toEqual({ online: true, ended: false });

    room.trigger('drop');
    expect(session.getConnection()).toEqual({ online: false, ended: false });
    expect(room.sentOf('requestNotes')).toEqual([]);
    room.trigger('reconnect');
    expect(session.getConnection()).toEqual({ online: false, ended: false });
    room.changeState();
    expect(session.getConnection()).toEqual({ online: true, ended: false });
    // What changed in the notes while the connection was down is lost, so they are asked for again with the keys that this browser holds.
    expect(room.sentOf('requestNotes')).toEqual([{ keys: [] }]);

    room.trigger('leave');
    expect(session.getConnection()).toEqual({ online: false, ended: true });
    expect(changes).toHaveBeenCalledTimes(3);
  });

  it('stops telling a listener that unsubscribed', () => {
    const { room, session } = open();
    const changes = vi.fn();
    session.subscribe(changes)();
    room.trigger('drop');
    expect(changes).not.toHaveBeenCalled();
  });
});

describe('what the server tells the session', () => {
  it('keeps the notes it is sent, and the marks, and tells those who listen', () => {
    const { room, session } = open();
    room.emit('notes', { replace: true, notes: [{ id: 'n1', region: 'well', x: 1, y: 2, hidden: true }], removed: [] });
    expect(session.notes.getSnapshot().notes).toMatchObject([{ id: 'n1', hidden: true }]);
    const heard = vi.fn();
    const stop = session.onMarks(heard);
    room.emit('marks', { mine: 'ready' });
    expect(session.marks).toEqual({ mine: 'ready' });
    expect(heard).toHaveBeenCalledOnce();
    stop();
    room.emit('marks', { mine: null });
    expect(heard).toHaveBeenCalledOnce();
  });

  it('remembers the last vote that counted, or was refused as already answered, and nothing else about it', () => {
    const { room, session } = open();
    const heard = vi.fn();
    session.subscribeVoted(heard);
    expect(session.getVoted()).toBeNull();
    room.emit('voteAnswer', { action: 'cast', id: 'v1', ok: false, reason: 'throttled' });
    room.emit('voteAnswer', { action: 'cast', ok: false, reason: 'closed' });
    expect(session.getVoted()).toBeNull();
    room.emit('voteAnswer', { action: 'cast', id: 'v1', ok: true });
    room.emit('voteAnswer', { action: 'cast', id: 'v1', ok: false, reason: 'already' });
    expect(session.getVoted()).toBe('v1');
    expect(localStorage.getItem('retroquack.voted')).toBe('v1');
    expect(heard).toHaveBeenCalledOnce();
    room.emit('voteAnswer', { action: 'cast', id: 'v2', ok: false, reason: 'already' });
    expect(session.getVoted()).toBe('v2');
  });

  it('starts from the vote that this browser remembers', () => {
    localStorage.setItem('retroquack.voted', 'old');
    expect(open().session.getVoted()).toBe('old');
  });

  it('reads the facilitator and the state through the room', () => {
    const { room, session } = open();
    expect(session.facilitator).toBe('');
    room.state.facilitator = 'me';
    expect(session.facilitator).toBe('me');
    const heard = vi.fn();
    const stop = session.onState(heard);
    room.changeState();
    expect(heard).toHaveBeenCalledOnce();
    stop();
    room.changeState();
    expect(heard).toHaveBeenCalledOnce();
  });
});

describe('entering the office', () => {
  const character = { name: 'Ana', look: DEFAULT_LOOK };

  it('joins with the key and the character, and answers the session once the office is in the state', async () => {
    const room = new FakeRoom();
    sdk.join.mockResolvedValue(room);
    const session = await enterOffice('patito', character);
    expect(sdk.join).toHaveBeenCalledWith('office', { key: 'patito', character, knowsLaterState: true }, expect.anything());
    expect(session.id).toBe('me');
  });

  it('waits for the first state when the person is not in it yet', async () => {
    const room = new FakeRoom();
    room.state.people = new Map();
    sdk.join.mockResolvedValue(room);
    let entered = false;
    const entering = enterOffice('patito', character).then((session) => {
      entered = true;
      return session;
    });
    await vi.advanceTimersByTimeAsync(1000);
    expect(entered).toBe(false);
    room.state.people.set('me', { ...ME });
    room.changeState();
    await expect(entering).resolves.toBeInstanceOf(OfficeSession);
  });

  it('fails when the room closes before its first state', async () => {
    const room = new FakeRoom();
    room.state.people = new Map();
    sdk.join.mockResolvedValue(room);
    const entering = enterOffice('patito', character);
    const failed = expect(entering).rejects.toMatchObject({ problem: 'unreachable' });
    await vi.advanceTimersByTimeAsync(0);
    room.trigger('leave');
    await failed;
  });

  it.each([
    [REFUSAL.wrongKey, 'wrongKey'],
    [REFUSAL.tooManyAttempts, 'tooManyAttempts'],
    [REFUSAL.invalid, 'invalid'],
    [521, 'full'],
    [522, 'full'],
    [500, 'unreachable'],
    [undefined, 'unreachable'],
  ])('tells the problem of a refusal with the code %s: %s', async (code, problem) => {
    sdk.join.mockRejectedValue(Object.assign(new Error('refused'), { code }));
    const error = await enterOffice('mala', character).catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(EntryError);
    expect((error as EntryError).problem).toBe(problem);
  });

  it('gives up when the server takes too long, and leaves the office if it answers after that', async () => {
    let answer!: (room: FakeRoom) => void;
    sdk.join.mockReturnValue(new Promise<FakeRoom>((resolve) => (answer = resolve)));
    const entering = enterOffice('patito', character);
    const failed = expect(entering).rejects.toMatchObject({ problem: 'unreachable' });
    await vi.advanceTimersByTimeAsync(15_000);
    await failed;
    const late = new FakeRoom();
    answer(late);
    await vi.advanceTimersByTimeAsync(0);
    expect(late.leave).toHaveBeenCalledOnce();
  });

  it('classifies an error that has no code as unreachable', () => {
    expect(problemOf(new Error('offline'))).toBe('unreachable');
    expect(problemOf(null)).toBe('unreachable');
  });
});
