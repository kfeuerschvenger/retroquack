import type { NoteView } from '@retroquack/shared';
import { REFUSAL, textDocument } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { asSession, fakeSession, startTestOffice, type TestOffice } from '../src/testSetup.ts';
import { claimFacilitator, explainJoin, httpBase, NOTE_ID_BYTES, pause, pick, randomHex, readKeys, sequentially, Session, sleep, ToolError, until, writtenNotes } from './lib/office.ts';

const TEAM_KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
const SHORT_WAIT_MS = 40;
const POLL_MS = 5;
const THROTTLE_RETRY_MS = 400;
const KEY_ATTEMPTS = 10;

let office: TestOffice;

beforeAll(async () => {
  office = await startTestOffice(TEAM_KEY, FACILITATOR_KEY);
});
afterAll(async () => {
  await office.close();
});
afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe('the address of the server', () => {
  it('turns a websocket address into the http one, and drops the path', () => {
    expect(httpBase('ws://localhost:2567/colyseus')).toBe('http://localhost:2567');
    expect(httpBase('wss://retroquack.example.com/office?x=1')).toBe('https://retroquack.example.com');
    expect(httpBase('https://retroquack.example.com')).toBe('https://retroquack.example.com');
  });

  it('refuses text that is not an address, and a protocol that is not served', () => {
    expect(() => httpBase('not an address')).toThrow(/is not an address/);
    expect(() => httpBase('ftp://localhost')).toThrow(/must start with http, https, ws or wss/);
    expect(() => httpBase('ftp://localhost')).toThrow(ToolError);
  });

  it('reads the keys of a server on this machine from their fallbacks, and the environment first', () => {
    expect(readKeys('http://127.0.0.1:2567', {})).toEqual({ teamKey: 'cuac', facilitatorKey: 'pato' });
    expect(readKeys('http://[::1]:2567', {})).toEqual({ teamKey: 'cuac', facilitatorKey: 'pato' });
    expect(readKeys('http://localhost:2567', { TEAM_KEY: 'mine' })).toEqual({ teamKey: 'mine', facilitatorKey: 'pato' });
  });

  it('says which key is missing for a server that is not on this machine', () => {
    expect(() => readKeys('https://retroquack.example.com', {})).toThrow(/TEAM_KEY/);
    expect(() => readKeys('https://retroquack.example.com', { TEAM_KEY: 'a' })).toThrow(/FACILITATOR_KEY/);
    expect(readKeys('https://retroquack.example.com', { TEAM_KEY: 'a' }, false)).toEqual({ teamKey: 'a', facilitatorKey: undefined });
  });
});

describe('waiting and picking', () => {
  it('runs the work of a list one item after the other', async () => {
    const order: string[] = [];
    await sequentially(['a', 'b', 'c'], async (item) => {
      order.push(`start ${item}`);
      await sleep(POLL_MS);
      order.push(`end ${item}`);
    });
    expect(order).toEqual(['start a', 'end a', 'start b', 'end b', 'start c', 'end c']);
  });

  it('waits the whole time without a signal, and no time at all when the signal is already aborted', async () => {
    vi.useFakeTimers();
    let finished = false;
    const waiting = pause(SHORT_WAIT_MS).then(() => (finished = true));
    await vi.advanceTimersByTimeAsync(SHORT_WAIT_MS - 1);
    expect(finished).toBe(false);
    await vi.advanceTimersByTimeAsync(1);
    await waiting;
    expect(finished).toBe(true);

    const aborted = new AbortController();
    aborted.abort();
    await pause(SHORT_WAIT_MS * 1000, aborted.signal);
  });

  it('stops waiting when the signal is aborted in the middle of the wait', async () => {
    const interruption = new AbortController();
    const started = performance.now();
    const waiting = pause(SHORT_WAIT_MS * 1000, interruption.signal);
    setTimeout(() => interruption.abort(), POLL_MS);
    await waiting;
    expect(performance.now() - started).toBeLessThan(SHORT_WAIT_MS * 1000);
  });

  it('polls until a condition holds, and names what it waited for when it never does', async () => {
    let ready = false;
    setTimeout(() => (ready = true), SHORT_WAIT_MS);
    await until(() => ready, 'the flag', SHORT_WAIT_MS * 10, POLL_MS);
    expect(ready).toBe(true);
    await expect(until(() => false, 'the impossible', SHORT_WAIT_MS, POLL_MS)).rejects.toThrow('Timed out waiting for the impossible');
  });

  it('makes hexadecimal text of the length that was asked for, and picks only from the options', () => {
    expect(randomHex(NOTE_ID_BYTES)).toMatch(/^[0-9a-f]{24}$/);
    expect(randomHex(NOTE_ID_BYTES)).not.toBe(randomHex(NOTE_ID_BYTES));
    expect(['x', 'y', 'z']).toContain(pick(['x', 'y', 'z']));
  });

  it('refuses to pick from nothing, with a message that says so', () => {
    expect(() => pick([])).toThrow('pick needs at least one option');
  });

  it('keeps the notes that people wrote and the hidden ones, and leaves out the actions that were handed on', () => {
    const written = { id: 'a', hidden: false, carried: 0 };
    const hidden = { id: 'b', hidden: true };
    const handedOn = { id: 'c', hidden: false, carried: 2 };
    expect(writtenNotes([written, hidden, handedOn] as unknown as NoteView[]).map(({ id }) => id)).toEqual(['a', 'b']);
  });
});

describe('a person in a running office', () => {
  it('enters with the key, and is seen in the state of the room', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Cuaqui');
    try {
      expect(session.name).toBe('Cuaqui');
      expect(session.room.state.people.get(session.id)?.name).toBe('Cuaqui');
    } finally {
      await session.leave();
    }
  });

  it('explains a team key that the office refuses', async () => {
    await expect(Session.join(office.url, 'incorrecta', 'Intruso')).rejects.toThrow('The office refused the team key. Check TEAM_KEY.');
  });

  it('explains an address where nobody answers', async () => {
    await expect(Session.join('http://127.0.0.1:1', TEAM_KEY, 'Perdido')).rejects.toThrow(/Could not enter the office at http:\/\/127.0.0.1:1/);
  });

  it('explains an office that is full or locked, and any other failure by its message', () => {
    expect(explainJoin({ message: 'The room is Full' }, office.url)).toBe('The office is full (25 people). Try again when somebody leaves.');
    expect(explainJoin({ message: 'seat reservation locked' }, office.url)).toContain('The office is full');
    expect(explainJoin({ code: REFUSAL.wrongKey }, office.url)).toContain('TEAM_KEY');
    expect(explainJoin({ code: REFUSAL.tooManyAttempts }, office.url)).toContain('too many keys');
    expect(explainJoin({ message: 'boom' }, office.url)).toBe(`Could not enter the office at ${office.url}: boom`);
    expect(explainJoin({}, office.url)).toBe(`Could not enter the office at ${office.url}: unknown error`);
  });

  it('answers a request, and gives up with the name of the person when nobody answers', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Pregunta');
    try {
      const update = await session.request<{ replace: boolean }>('requestNotes', { keys: [] }, 'notes', (body) => body.replace);
      expect(update.replace).toBe(true);
      await expect(session.request('requestNotes', { keys: [] }, 'neverAnswered', () => true, SHORT_WAIT_MS)).rejects.toThrow('Pregunta got no answer to requestNotes');
    } finally {
      await session.leave();
    }
  });

  it('turns a refused retro request into its code, and a refused note into a recorded refusal', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Sin rol');
    try {
      expect(await session.retro('moveRetro', { from: 'waiting', direction: 'next' })).toBe(REFUSAL.notFacilitator);
      const answer = await session.note('deleteNote', { id: randomHex(NOTE_ID_BYTES) }, 'delete');
      expect(answer.ok).toBe(false);
      await vi.waitFor(() => expect(session.refusals).toHaveLength(1));
      expect(session.refusals[0]).toMatchObject({ action: 'delete', ok: false });
    } finally {
      await session.leave();
    }
  });

  it('sends a note request again after a pause when the room found it too soon, and reports the refusal once the attempts are spent', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Apurado');
    try {
      const throttled = { action: 'create', id: 'n', ok: false, reason: 'throttled' } as const;
      const accepted = { action: 'create', id: 'n', ok: true } as const;
      const request = vi.spyOn(session, 'request');
      request.mockResolvedValueOnce(throttled as never).mockResolvedValueOnce(accepted as never);
      const started = performance.now();
      expect(await session.note('createNote', { id: 'n' }, 'create')).toEqual(accepted);
      expect(performance.now() - started).toBeGreaterThanOrEqual(THROTTLE_RETRY_MS - POLL_MS);
      expect(request).toHaveBeenCalledTimes(2);

      request.mockReset().mockResolvedValue(throttled as never);
      vi.useFakeTimers();
      const giving = session.note('createNote', { id: 'n' }, 'create');
      await vi.advanceTimersByTimeAsync(THROTTLE_RETRY_MS * 4);
      expect(await giving).toEqual(throttled);
      expect(request).toHaveBeenCalledTimes(4);
    } finally {
      vi.useRealTimers();
      await session.leave();
    }
  });

  it('keeps the notes that the room tells about, and forgets them when the room replaces or removes them', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Lector');
    try {
      const facilitator = await Session.join(office.url, TEAM_KEY, 'Anfitrion');
      try {
        await claimFacilitator(facilitator, FACILITATOR_KEY);
        expect(await facilitator.retro('moveRetro', { from: 'waiting', direction: 'next' })).toBeUndefined();
        await until(() => facilitator.room.state.retro.phase === 'writing', 'writing');
        const id = randomHex(NOTE_ID_BYTES);
        const created = await facilitator.note('createNote', { id, key: randomHex(NOTE_ID_BYTES * 2), region: 'well', content: textDocument('Una nota'), x: 10, y: 10 }, 'create');
        expect(created.ok).toBe(true);
        await session.request('requestNotes', { keys: [] }, 'notes', (update: { replace: boolean }) => update.replace);
        expect(session.notes.get(id)).toMatchObject({ region: 'well', hidden: true });

        expect((await facilitator.note('deleteNote', { id }, 'delete')).ok).toBe(true);
        await until(() => !session.notes.has(id), 'the note to be forgotten');
        expect(await facilitator.retro('moveRetro', { from: 'writing', direction: 'back' })).toBeUndefined();
        await until(() => facilitator.room.state.retro.phase === 'waiting', 'waiting');
        expect(await facilitator.retro('discardRetro')).toBeUndefined();
      } finally {
        await facilitator.leave();
      }
    } finally {
      await session.leave();
    }
  });

  it('stops hearing the room once the listener is removed', async () => {
    const session = await Session.join(office.url, TEAM_KEY, 'Oyente');
    try {
      const heard: string[] = [];
      const stop = session.listen((type) => void heard.push(type));
      await session.request('requestNotes', { keys: [] }, 'notes', () => true);
      expect(heard).toContain('notes');
      stop();
      heard.length = 0;
      await session.request('requestNotes', { keys: [] }, 'notes', () => true);
      expect(heard).toEqual([]);
    } finally {
      await session.leave();
    }
  });

  it('refuses the facilitator role for a wrong key, and says that it is taken when somebody else holds it', async () => {
    const holder = await Session.join(office.url, TEAM_KEY, 'Titular');
    const other = await Session.join(office.url, TEAM_KEY, 'Otra');
    try {
      await expect(claimFacilitator(other, 'incorrecta')).rejects.toThrow('The office refused the facilitator key. Check FACILITATOR_KEY.');
      await claimFacilitator(holder, FACILITATOR_KEY);
      expect(holder.room.state.facilitator).toBe(holder.id);
      expect(await holder.retro('discardRetro')).toBeUndefined();
    } finally {
      await holder.leave();
      await other.leave();
    }
  });

  it('refuses the team key after too many wrong ones from the same address', async () => {
    const attempts = Array.from({ length: KEY_ATTEMPTS + 1 }, (_, index) => index);
    let last = '';
    await sequentially(attempts, async () => {
      await Session.join(office.url, 'incorrecta', 'Adivino').catch((error: Error) => (last = error.message));
    });
    expect(last).toBe('The office has refused too many keys from this address. Wait a few minutes and try again.');
  });
});

describe('claiming the facilitator role, as the room answers', () => {
  type Answer = { action: string; ok: boolean; code?: number; retroFailed?: true };

  /** A person whose requests are answered with `answers` in turn. */
  function answering(...answers: Answer[]) {
    const fake = fakeSession('boss');
    for (const answer of answers) {fake.request.mockResolvedValueOnce(answer);}
    return fake;
  }

  it('says that somebody holds the role when it stays taken for the whole wait', async () => {
    vi.useFakeTimers();
    const fake = fakeSession('boss');
    fake.request.mockResolvedValue({ action: 'claim', ok: false, code: REFUSAL.taken });
    const claim = expect(claimFacilitator(asSession(fake), 'key')).rejects.toThrow('Somebody already holds the facilitator role in this office.');
    await vi.advanceTimersByTimeAsync(20_000);
    await claim;
    expect(fake.request.mock.calls.length).toBeGreaterThan(1);
  });

  it('asks again while the role is taken, and takes it once the old holder is gone', async () => {
    vi.useFakeTimers();
    const fake = answering({ action: 'claim', ok: false, code: REFUSAL.taken }, { action: 'claim', ok: true });
    fake.room.state.facilitator = 'boss';
    fake.room.state.retro.id = 'retro-1';
    const claim = claimFacilitator(asSession(fake), 'key');
    await vi.advanceTimersByTimeAsync(THROTTLE_RETRY_MS * 2);
    await claim;
    expect(fake.request).toHaveBeenCalledTimes(2);
    expect(fake.request).toHaveBeenCalledWith('claimFacilitator', { key: 'key' }, 'facilitatorAnswer', expect.any(Function));
  });

  it('explains too many wrong keys, an unknown refusal and a retro that could not be opened', async () => {
    await expect(claimFacilitator(asSession(answering({ action: 'claim', ok: false, code: REFUSAL.tooManyAttempts })), 'k')).rejects.toThrow('Too many wrong facilitator keys were sent from this address.');
    await expect(claimFacilitator(asSession(answering({ action: 'claim', ok: false, code: REFUSAL.unavailable })), 'k')).rejects.toThrow('The facilitator role was refused (code 503)');
    await expect(claimFacilitator(asSession(answering({ action: 'claim', ok: false })), 'k')).rejects.toThrow('(code unknown)');
    await expect(claimFacilitator(asSession(answering({ action: 'claim', ok: true, retroFailed: true })), 'k')).rejects.toThrow('could not open a retro');
  });

  it('accepts an answer that only the claim matcher recognises', async () => {
    const fake = answering({ action: 'claim', ok: true });
    fake.room.state.facilitator = 'boss';
    fake.room.state.retro.id = 'retro-1';
    await claimFacilitator(asSession(fake), 'k');
    const matches = fake.request.mock.calls[0]?.[3] as (body: Answer) => boolean;
    expect(matches({ action: 'claim', ok: true })).toBe(true);
    expect(matches({ action: 'release', ok: true })).toBe(false);
  });
});
