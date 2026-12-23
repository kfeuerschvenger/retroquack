import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, Floor, FLOOR_BOUNDS, OBSTACLES, OfficeRoomState, readVote, ROOM_NAME, textDocument, zoneSpot, type Phase, type Point, type RetroAnswer, type VoteAnswer, type VoteStart, type VoteView } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_674;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
const open: Office[] = [];
/** Every message that each connection received, of any type. */
const log = new WeakMap<Office, { type: string; payload: unknown }[]>();
/** Every distinct vote that each connection saw in the shared state, as the text that the room wrote. */
const seen = new WeakMap<Office, Set<string>>();
const TYPES = ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock', 'marks', 'notes', 'spotlight', 'noteAnswer', 'voteAnswer'];

beforeAll(async () => {
  storage = openStorage(':memory:');
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  if (roomId) {await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));}
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  const received: { type: string; payload: unknown }[] = [];
  const votes = new Set<string>();
  log.set(room, received);
  seen.set(room, votes);
  for (const type of TYPES) {room.onMessage(type, (payload: unknown) => void received.push({ type, payload }));}
  room.onMessage('*', (type: string | number, payload: unknown) => void received.push({ type: String(type), payload }));
  room.onStateChange(() => {
    if (room.state.retro?.vote) {votes.add(room.state.retro.vote);}
  });
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const everything = (room: Office) => JSON.stringify(log.get(room)!);
const id = (n: number) => n.toString(16).padStart(24, '0');
const key = (n: number) => n.toString(16).padStart(48, '0');
const phaseOf = (room: Office) => room.state.retro.phase;
const voteOf = (room: Office): VoteView | null => readVote(room.state.retro.vote ?? '');
const answersOf = (room: Office) => log.get(room)!.filter(({ type }) => type === 'voteAnswer').map(({ payload }) => payload as VoteAnswer);

function retroAsk(room: Office, type: string, payload: object = {}): Promise<RetroAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('retroAnswer', (answer: RetroAnswer) => {
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}
async function move(facilitator: Office, from: Phase, direction: 'next' | 'back' = 'next') {
  expect(await retroAsk(facilitator, 'moveRetro', { from, direction })).toMatchObject({ ok: true });
}
async function startVote(boss: Office, request: Partial<VoteStart> = {}, expected: Partial<{ ok: boolean; code: number }> = { ok: true }) {
  const answer = await retroAsk(boss, 'startVote', { question: '¿Seguimos así?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [], ...request });
  expect(answer).toMatchObject({ action: 'vote', ...expected });
  // Everybody in the office is shown the vote that opened, so a test can read it from any connection.
  if (expected.ok) {for (const room of open) {await vi.waitFor(() => expect(voteOf(room)?.status).toBe('open'));}}
}

/** The server's own view of the room, so that a test can put a character in a zone without walking there. */
function serverOf(room: Office) {
  return matchMaker.getLocalRoomById(room.roomId) as unknown as { state: OfficeRoomState; votes: object };
}
function stand(room: Office, at: Point): void {
  const person = serverOf(room).state.people.get(room.sessionId)!;
  person.x = at.x;
  person.y = at.y;
}
const zone = (count: number, index: number) => zoneSpot(count, index);

/** A facilitator and the people who read the board, in the phase where notes are turned over. With `notes`, each of these is written by the first person and revealed. */
async function readingRetro(names: string[], notes = 0, first = 1): Promise<{ boss: Office; people: Office[] }> {
  const boss = await enter('Eva');
  const people = await Promise.all(names.map(enter));
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
  boss.send('claimFacilitator', { key: FACILITATOR_KEY });
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
  await vi.waitFor(() => expect(phaseOf(boss)).toBe('waiting'));
  await move(boss, 'waiting');
  // Note ids are unique in the whole storage, so a test that needs notes of its own starts from another number.
  for (let n = first; n < first + notes; n += 1) {
    people[0]!.send('createNote', { id: id(n), key: key(n), region: 'ideas', content: textDocument(`idea ${n}`), x: (n - first + 1) * 170, y: 20 });
    await sleep(350);
  }
  await move(boss, 'writing');
  await vi.waitFor(() => expect(phaseOf(people[0]!)).toBe('reveal'));
  return { boss, people };
}

async function finish(boss: Office): Promise<void> {
  const phases: Phase[] = ['waiting', 'writing', 'reveal', 'discussion', 'closing'];
  // The phase in the state may be a patch behind the last answer, so every move is asked and those that do not apply are refused.
  for (const from of phases) {await retroAsk(boss, 'moveRetro', { from, direction: 'next' });}
  await retroAsk(boss, 'closeRetro');
  await vi.waitFor(() => expect(boss.state.retro.id).toBe(''));
  boss.send('dropFacilitator', {});
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
}

function cast(room: Office, voteId: string, option: number): Promise<VoteAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('voteAnswer', (answer: VoteAnswer) => {
      stop();
      resolve(answer);
    });
    room.send('castVote', { id: voteId, option });
  });
}

const lastStored = () => {
  const [row] = (storage.votes.list(storage.retros.open()?.id ?? '') ?? []).slice(-1);
  return row;
};

describe('a vote in zone mode, over the wire', () => {
  it('shows the zones to everybody, counts who stands where at the moment it ends, and stores only the totals', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis', 'Max']);
    const [ana, luis, max] = people as [Office, Office, Office];
    await startVote(boss, { mode: 'zones', options: ['Ahora', 'Luego', 'Nunca'] });
    for (const room of [boss, ana, luis, max]) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ mode: 'zones', status: 'open', options: ['Ahora', 'Luego', 'Nunca'], totals: null }));}

    stand(ana, zone(3, 0));
    stand(luis, zone(3, 0));
    stand(max, zone(3, 2));
    stand(boss, { x: 20, y: 300 });
    await vi.waitFor(() => expect(boss.state.people.get(max.sessionId)?.y).toBeGreaterThan(400));
    // Nothing is counted until it ends: a person who changes zone before then is counted where they stand at the end.
    stand(luis, zone(3, 1));
    await vi.waitFor(() => expect(boss.state.people.get(luis.sessionId)?.x).toBe(zone(3, 1).x));

    expect(await retroAsk(boss, 'endVote')).toMatchObject({ action: 'vote', ok: true });
    for (const room of [boss, ana, luis, max]) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: [1, 1, 1], eligible: 4 }));}

    const row = lastStored()!;
    expect(row).toMatchObject({ mode: 'zones', question: '¿Seguimos así?', options: ['Ahora', 'Luego', 'Nunca'], totals: [1, 1, 1], eligible: 4, noteIds: [] });
    const sessions = [boss, ana, luis, max].map((room) => room.sessionId);
    for (const session of sessions) {expect(JSON.stringify(row)).not.toContain(session);}

    // Moving afterwards changes nothing that was counted.
    stand(ana, zone(3, 2));
    await sleep(150);
    expect(voteOf(boss)?.totals).toEqual([1, 1, 1]);
    await finish(boss);
  }, 20_000);

  it('counts a person who really walks into a zone, step by step, as the server checks every step', async () => {
    const { boss, people } = await readingRetro(['Ana']);
    const [ana] = people as [Office];
    await startVote(boss, { mode: 'zones' });
    const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
    const here = ana.state.people.get(ana.sessionId)!;
    const target = zone(2, 1);
    let at: Point = { x: here.x, y: here.y };
    for (const waypoint of floor.findPath(at, target)) {
      while (Math.hypot(waypoint.x - at.x, waypoint.y - at.y) > 0.5) {
        const distance = Math.hypot(waypoint.x - at.x, waypoint.y - at.y);
        const step = Math.min(distance, 22);
        at = { x: at.x + ((waypoint.x - at.x) / distance) * step, y: at.y + ((waypoint.y - at.y) / distance) * step };
        ana.send('move', { x: Math.round(at.x), y: Math.round(at.y) });
        await sleep(190);
      }
    }
    await vi.waitFor(() => expect(boss.state.people.get(ana.sessionId)?.y).toBeGreaterThan(zone(2, 1).y - 30));
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: [0, 1], eligible: 2 }));
    expect(lastStored()).toMatchObject({ mode: 'zones', totals: [0, 1] });
    await finish(boss);
  }, 30_000);

  it('refuses an anonymous answer to a zone vote', async () => {
    const { boss, people } = await readingRetro(['Ana']);
    const [ana] = people as [Office];
    await startVote(boss, { mode: 'zones' });
    const view = voteOf(ana)!;
    expect(await cast(ana, view.id, 0)).toEqual({ action: 'cast', id: view.id, ok: false, reason: 'zones' });
    await finish(boss);
  });

  it('leaves out of the totals the people who left the office, and those who stand outside every zone', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis', 'Max']);
    const [ana, luis, max] = people as [Office, Office, Office];
    await startVote(boss, { mode: 'zones' });
    stand(ana, zone(2, 0));
    stand(luis, zone(2, 0));
    stand(max, { x: 300, y: 250 });
    await vi.waitFor(() => expect(boss.state.people.get(luis.sessionId)?.y).toBeGreaterThan(400));
    open.splice(open.indexOf(luis), 1);
    await luis.leave();
    await vi.waitFor(() => expect(boss.state.people.size).toBe(3));
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: [1, 0], eligible: 3 }));
    await finish(boss);
  }, 20_000);
});

describe('an anonymous vote, over the wire', () => {
  it('counts every answer once, shows only how many answered until it ends, and persists and broadcasts no link between a person and an answer', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis', 'Max']);
    const [ana, luis, max] = people as [Office, Office, Office];
    const everyone = [boss, ana, luis, max];
    await startVote(boss, { options: ['Sí', 'No', 'Quizá'] });
    const { id: voteId } = voteOf(ana)!;

    expect(await cast(ana, voteId, 0)).toEqual({ action: 'cast', id: voteId, ok: true });
    await vi.waitFor(() => expect(voteOf(boss)?.answered).toBe(1));
    await sleep(300);
    expect(await cast(luis, voteId, 1)).toEqual({ action: 'cast', id: voteId, ok: true });
    await sleep(300);
    expect(await cast(max, voteId, 0)).toEqual({ action: 'cast', id: voteId, ok: true });
    for (const room of everyone) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'open', answered: 3, totals: null, eligible: null }));}

    // While it runs, nobody is told how the answers split, and nobody is told who answered.
    const sessions = everyone.map((room) => room.sessionId);
    for (const room of everyone) {
      for (const text of seen.get(room)!) {
        const view = JSON.parse(text) as VoteView;
        if (view.status === 'open') {expect(view.totals).toBeNull();}
        for (const session of sessions) {expect(text).not.toContain(session);}
      }
      expect(everything(room)).not.toContain('"totals"');
    }
    // Each person learns only that their own answer counted, and it does not say which one it was.
    for (const room of [ana, luis, max]) {expect(answersOf(room)).toEqual([{ action: 'cast', id: voteId, ok: true }]);}
    expect(answersOf(boss)).toEqual([]);
    expect(answersOf(ana)[0]).not.toHaveProperty('option');

    expect(await retroAsk(boss, 'endVote')).toMatchObject({ ok: true });
    for (const room of everyone) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: [2, 1, 0], eligible: 4, answered: 3, saved: true }));}

    // The row holds the question, the options, how many answered and the totals, and nothing that names a person, a session or a connection.
    const row = lastStored()!;
    expect(row).toMatchObject({ mode: 'anonymous', options: ['Sí', 'No', 'Quizá'], totals: [2, 1, 0], answered: 3, eligible: 4 });
    expect(Object.keys(row).sort()).toEqual(['answered', 'createdAt', 'eligible', 'endedAt', 'id', 'mode', 'noteIds', 'options', 'question', 'retroId', 'totals']);
    for (const session of sessions) {expect(JSON.stringify(row)).not.toContain(session);}
    const raw = (storage as unknown as { db: { prepare(sql: string): { all(): Record<string, unknown>[] } } }).db.prepare('SELECT * FROM vote WHERE id = \'' + voteId + '\'').all();
    for (const session of sessions) {expect(JSON.stringify(raw)).not.toContain(session);}
    // Every vote that anybody saw, the final results included, stays free of every session id.
    for (const room of everyone) {for (const text of seen.get(room)!) {for (const session of sessions) {expect(text).not.toContain(session);}}}

    // What the booth needed to refuse a second answer is gone with the vote.
    const booth = serverOf(boss).votes as Record<string, unknown>;
    expect(booth['running']).toBeNull();
    expect(Object.values(booth).some((value) => value instanceof Set && value.size > 0)).toBe(false);
    await finish(boss);
  }, 25_000);

  it('refuses a second answer from the same connection, and answers that are late, out of range or too fast', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis']);
    const [ana, luis] = people as [Office, Office];
    await startVote(boss);
    const { id: voteId } = voteOf(ana)!;

    expect(await cast(ana, 'not-the-vote', 0)).toEqual({ action: 'cast', ok: false, reason: 'closed' });
    await sleep(300);
    expect(await cast(ana, voteId, 3)).toEqual({ action: 'cast', id: voteId, ok: false, reason: 'invalid' });
    await sleep(300);
    expect(await cast(ana, voteId, 0)).toMatchObject({ ok: true });
    await sleep(300);
    expect(await cast(ana, voteId, 1)).toEqual({ action: 'cast', id: voteId, ok: false, reason: 'already' });
    await sleep(300);
    expect(await cast(ana, voteId, 0)).toMatchObject({ ok: false, reason: 'already' });

    // A second answer inside the pause is throttled, and it does not count either.
    expect(await cast(luis, voteId, 1)).toMatchObject({ ok: true });
    expect(await cast(luis, voteId, 0)).toMatchObject({ ok: false, reason: 'throttled' });
    await sleep(300);
    expect(await cast(luis, voteId, 0)).toMatchObject({ ok: false, reason: 'already' });

    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: null, answered: 2 }));
    // The vote is over: an answer to it is refused as closed.
    await sleep(300);
    expect(await cast(boss, voteId, 0)).toEqual({ action: 'cast', ok: false, reason: 'closed' });
    await finish(boss);
  }, 20_000);

  it('lets a person who joins during the vote see it and answer it, and counts them among the people in the room', async () => {
    const { boss, people } = await readingRetro(['Ana']);
    const [ana] = people as [Office];
    await startVote(boss);
    expect(await cast(ana, voteOf(ana)!.id, 0)).toMatchObject({ ok: true });
    const late = await enter('Max');
    await vi.waitFor(() => expect(voteOf(late)).toMatchObject({ status: 'open', answered: 1, totals: null }));
    expect(await cast(late, voteOf(late)!.id, 1)).toMatchObject({ ok: true });
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(late)).toMatchObject({ status: 'ended', totals: null, answered: 2, eligible: 3 }));
    await finish(boss);
  }, 20_000);

  it('keeps the answer of somebody who leaves, and the person who comes back after a lost connection is told that they already answered', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis']);
    const [ana, luis] = people as [Office, Office];
    await startVote(boss);
    const { id: voteId } = voteOf(ana)!;
    expect(await cast(ana, voteId, 0)).toMatchObject({ ok: true });

    // A lost connection that returns keeps its place, and is told again that its answer counted. It cannot answer a second time.
    ana.reconnection.minUptime = 0;
    const back = new Promise<void>((resolve) => ana.onReconnect(() => resolve()));
    ana.connection.close(4010);
    await back;
    await vi.waitFor(() => expect(answersOf(ana).filter(({ ok }) => ok)).toHaveLength(2));
    await sleep(300);
    expect(await cast(ana, voteId, 1)).toMatchObject({ ok: false, reason: 'already' });

    // Whoever answers and leaves still counts, and the people who are left are not asked again.
    expect(await cast(luis, voteId, 1)).toMatchObject({ ok: true });
    open.splice(open.indexOf(luis), 1);
    await luis.leave();
    await vi.waitFor(() => expect(boss.state.people.size).toBe(2));
    expect(voteOf(boss)?.answered).toBe(2);
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: null, answered: 2, eligible: 2 }));
    await finish(boss);
  }, 25_000);
});

describe('votes about notes and the rules of starting one', () => {
  it('opens a vote about one note, or one option per note, only about notes of this retro', async () => {
    const { boss } = await readingRetro(['Ana'], 2);
    await startVote(boss, { question: '¿Lo hacemos?', noteIds: [id(1)] });
    expect(voteOf(boss)).toMatchObject({ noteIds: [id(1)], options: ['Sí', 'No'] });
    await retroAsk(boss, 'endVote');
    await retroAsk(boss, 'dismissVote');
    await vi.waitFor(() => expect(voteOf(boss)).toBeNull());

    // One option for each note, in the same order.
    await startVote(boss, { question: '¿Cuál primero?', noteIds: [id(1), id(2)], options: ['idea 1', 'idea 2'] });
    expect(voteOf(boss)).toMatchObject({ noteIds: [id(1), id(2)], options: ['idea 1', 'idea 2'] });
    await retroAsk(boss, 'endVote');
    await retroAsk(boss, 'dismissVote');

    await startVote(boss, { noteIds: [id(1), id(2)], options: ['a', 'b', 'c'] }, { ok: false, code: 400 });
    await startVote(boss, { noteIds: [id(99)] }, { ok: false, code: 400 });
    await vi.waitFor(() => expect(voteOf(boss)).toBeNull());
    expect(storage.votes.list(storage.retros.open()!.id)).toHaveLength(2);
    await finish(boss);
  }, 25_000);

  it('is started and ended by the facilitator only, one at a time, and not before the notes are turned over', async () => {
    const { boss, people } = await readingRetro(['Ana']);
    const [ana] = people as [Office];
    expect(await retroAsk(ana, 'startVote', { question: '¿Sí?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [] })).toMatchObject({ ok: false, code: 403 });
    expect(voteOf(ana)).toBeNull();
    expect(await retroAsk(boss, 'endVote')).toMatchObject({ ok: false, code: 404 });

    await startVote(boss);
    await startVote(boss, {}, { ok: false, code: 409 });
    expect(await retroAsk(ana, 'endVote')).toMatchObject({ ok: false, code: 403 });
    expect(await retroAsk(ana, 'dismissVote')).toMatchObject({ ok: false, code: 403 });
    expect(await retroAsk(boss, 'dismissVote')).toMatchObject({ ok: false, code: 409 });
    expect(voteOf(ana)?.status).toBe('open');
    await retroAsk(boss, 'endVote');

    await move(boss, 'reveal', 'back');
    await vi.waitFor(() => expect(phaseOf(ana)).toBe('writing'));
    await startVote(boss, {}, { ok: false, code: 409 });
    await finish(boss);
  }, 20_000);
});

describe('what happens to a vote when the room changes', () => {
  it('survives a handover, which gives its controls to the new facilitator, and ends when the role is left vacant', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis']);
    const [ana, luis] = people as [Office, Office];
    await startVote(boss);
    const { id: voteId } = voteOf(ana)!;
    expect(await cast(luis, voteId, 0)).toMatchObject({ ok: true });

    boss.send('handOverFacilitator', { to: ana.sessionId });
    await vi.waitFor(() => expect(ana.state.facilitator).toBe(ana.sessionId));
    expect(voteOf(luis)).toMatchObject({ id: voteId, status: 'open', answered: 1 });
    expect(await retroAsk(boss, 'endVote')).toMatchObject({ ok: false, code: 403 });
    expect(voteOf(boss)?.status).toBe('open');

    // The one who has the role now ends it, and the totals include what was answered before the handover.
    expect(await cast(boss, voteId, 1)).toMatchObject({ ok: true });
    expect(await cast(ana, voteId, 0)).toMatchObject({ ok: true });
    expect(await retroAsk(ana, 'endVote')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: [2, 1] }));
    expect(await retroAsk(ana, 'dismissVote')).toMatchObject({ ok: true });

    // With a vote running, giving the role up ends it, because nobody would be left to do it.
    await startVote(ana);
    await vi.waitFor(() => expect(voteOf(luis)).toMatchObject({ status: 'open' }));
    // The same connection answered a moment ago, so it waits out the pause between answers.
    await new Promise((resolve) => setTimeout(resolve, 300));
    expect(await cast(luis, voteOf(luis)!.id, 0)).toMatchObject({ ok: true });
    ana.send('dropFacilitator', {});
    await vi.waitFor(() => expect(voteOf(luis)).toMatchObject({ status: 'ended', totals: null, answered: 1 }));
    expect(storage.votes.list(storage.retros.open()!.id).map(({ totals }) => totals)).toEqual([[2, 1], null]);

    boss.send('claimFacilitator', { key: FACILITATOR_KEY });
    await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
    expect(await retroAsk(boss, 'dismissVote')).toMatchObject({ ok: true });
    await finish(boss);
  }, 25_000);

  it('ends when the facilitator leaves the office, and keeps the results until somebody dismisses them', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis']);
    const [ana, luis] = people as [Office, Office];
    await startVote(boss);
    expect(await cast(ana, voteOf(ana)!.id, 1)).toMatchObject({ ok: true });
    open.splice(open.indexOf(boss), 1);
    await boss.leave();
    await vi.waitFor(() => expect(voteOf(luis)).toMatchObject({ status: 'ended', totals: null, answered: 1, eligible: 2 }));
    expect(luis.state.facilitator).toBe('');
    await vi.waitFor(() => expect(storage.votes.list(storage.retros.open()!.id).at(-1)).toMatchObject({ totals: null, answered: 1 }));
    // The retro stays open for the next facilitator, who closes the results.
    ana.send('claimFacilitator', { key: FACILITATOR_KEY });
    await vi.waitFor(() => expect(ana.state.facilitator).toBe(ana.sessionId));
    expect(await retroAsk(ana, 'dismissVote')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(voteOf(luis)).toBeNull());
    await finish(ana);
  }, 25_000);

  it('ends when the phase moves on, keeps its results where notes are still turned over, and clears them when the retro goes back before the reveal or closes', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis']);
    const [ana, luis] = people as [Office, Office];
    await startVote(boss);
    expect(await cast(ana, voteOf(ana)!.id, 0)).toMatchObject({ ok: true });

    await move(boss, 'reveal');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('discussion'));
    for (const room of [boss, ana, luis]) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: null, answered: 1 }));}
    expect(storage.votes.list(storage.retros.open()!.id)).toHaveLength(1);

    // A new vote replaces the results on show, and it too ends with the move.
    await startVote(boss, { mode: 'zones' });
    stand(ana, zone(2, 1));
    await vi.waitFor(() => expect(boss.state.people.get(ana.sessionId)?.y).toBeGreaterThan(400));
    await move(boss, 'discussion', 'back');
    await vi.waitFor(() => expect(voteOf(luis)).toMatchObject({ status: 'ended', mode: 'zones', totals: [0, 1] }));
    await move(boss, 'reveal', 'back');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('writing'));
    for (const room of [boss, ana, luis]) {await vi.waitFor(() => expect(voteOf(room)).toBeNull());}
    expect(storage.votes.list(storage.retros.open()!.id)).toHaveLength(2);


    await move(boss, 'writing');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('reveal'));
    await startVote(boss);
    await move(boss, 'reveal');
    await move(boss, 'discussion');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('closing'));
    expect(voteOf(luis)).toMatchObject({ status: 'ended' });
    const retroId = boss.state.retro.id;
    expect(await retroAsk(boss, 'closeRetro')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(voteOf(luis)).toBeNull());
    expect(storage.votes.list(retroId)).toHaveLength(3);
    boss.send('dropFacilitator', {});
    await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
  }, 30_000);
});

describe('what an anonymous vote does not give away', () => {
  it('shows and stores no split when fewer than three people answered, only how many did, in a group of one or two', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis', 'Max']);
    const [ana, luis, max] = people as [Office, Office, Office];
    const everyone = [boss, ana, luis, max];

    // One voter: the split would be their answer.
    await startVote(boss);
    expect(await cast(ana, voteOf(ana)!.id, 0)).toMatchObject({ ok: true });
    await retroAsk(boss, 'endVote');
    for (const room of everyone) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: null, answered: 1, saved: true }));}
    expect(lastStored()).toMatchObject({ totals: null, answered: 1 });
    await retroAsk(boss, 'dismissVote');

    // Two voters who agree: a 2 to 0 split would say what both chose.
    await startVote(boss);
    const { id: voteId } = voteOf(ana)!;
    await sleep(300);
    expect(await cast(ana, voteId, 1)).toMatchObject({ ok: true });
    expect(await cast(luis, voteId, 1)).toMatchObject({ ok: true });
    await retroAsk(boss, 'endVote');
    for (const room of everyone) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: null, answered: 2 }));}
    expect(lastStored()).toMatchObject({ totals: null, answered: 2 });
    const raw = (storage as unknown as { db: { prepare(sql: string): { all(): { totals: unknown; answered: number }[] } } }).db.prepare("SELECT totals, answered FROM vote WHERE id = '" + voteId + "'").all();
    expect(raw).toEqual([{ totals: null, answered: 2 }]);
    // No message and no state of any connection carries a split of this vote.
    for (const room of everyone) {
      for (const text of seen.get(room)!) {if (text.includes(voteId)) {expect(JSON.parse(text)).toMatchObject({ totals: null });}}
      expect(everything(room)).not.toContain('"totals"');
    }
    await retroAsk(boss, 'dismissVote');

    // Three voters who agree are enough: the split is shown, and it says that everybody answered the same.
    await startVote(boss);
    const third = voteOf(ana)!.id;
    await sleep(300);
    for (const room of [ana, luis, max]) {expect(await cast(room, third, 0)).toMatchObject({ ok: true });}
    await retroAsk(boss, 'endVote');
    for (const room of everyone) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: [3, 0], answered: 3 }));}
    expect(lastStored()).toMatchObject({ totals: [3, 0], answered: 3 });
    await finish(boss);
  }, 40_000);

  it('does not hide the split of a vote in zones, which everybody sees on the floor, however few people stand there', async () => {
    const { boss, people } = await readingRetro(['Ana']);
    const [ana] = people as [Office];
    await startVote(boss, { mode: 'zones' });
    stand(ana, zone(2, 0));
    await vi.waitFor(() => expect(boss.state.people.get(ana.sessionId)?.y).toBeGreaterThan(400));
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', totals: [1, 0], answered: 1 }));
    await finish(boss);
  }, 25_000);
});

describe('a vote that could not be stored', () => {
  it('still ends, shows its results marked as not stored, tells the room, and logs nothing that names a person', async () => {
    const { boss, people } = await readingRetro(['Ana', 'Luis', 'Max']);
    const [ana, luis, max] = people as [Office, Office, Office];
    await startVote(boss, { question: '¿Pregunta secreta?' });
    const { id: voteId } = voteOf(ana)!;
    await sleep(300);
    for (const room of [ana, luis, max]) {expect(await cast(room, voteId, 0)).toMatchObject({ ok: true });}

    const save = vi.spyOn(storage.votes, 'save').mockImplementationOnce(() => {
      throw new Error('disk is full: ¿Pregunta secreta?');
    });
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    expect(await retroAsk(boss, 'endVote')).toMatchObject({ ok: true });
    for (const room of [boss, ana, luis, max]) {await vi.waitFor(() => expect(voteOf(room)).toMatchObject({ status: 'ended', totals: [3, 0], saved: false }));}
    expect(save).toHaveBeenCalledOnce();
    expect(storage.votes.list(boss.state.retro.id).map(({ id: stored }) => stored)).not.toContain(voteId);
    const text = JSON.stringify(logged.mock.calls);
    expect(text).toContain('could not be saved');
    for (const forbidden of [ana.sessionId, luis.sessionId, max.sessionId, '¿Pregunta secreta?']) {expect(text).not.toContain(forbidden);}
    logged.mockRestore();
    save.mockRestore();

    // The facilitator is not left with a vote that cannot be closed, and the next vote opens and is stored as usual.
    expect(await retroAsk(boss, 'dismissVote')).toMatchObject({ ok: true });
    await startVote(boss);
    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)).toMatchObject({ status: 'ended', saved: true }));
    await finish(boss);
  }, 30_000);
});

describe('the notes that a vote is about', () => {
  const noteAnswer = (room: Office) =>
    new Promise<{ ok: boolean; reason?: string }>((resolve) => {
      const stop = room.onMessage('noteAnswer', (answer: { ok: boolean; reason?: string }) => {
        stop();
        resolve(answer);
      });
    });

  it('cannot be deleted while the vote is open, by the facilitator or by its author, and can once it ended', async () => {
    const { boss, people } = await readingRetro(['Ana'], 2, 21);
    const [ana] = people as [Office];
    await startVote(boss, { question: '¿Cuál primero?', noteIds: [id(21), id(22)], options: ['idea 21', 'idea 22'] });

    const byBoss = noteAnswer(boss);
    boss.send('deleteNote', { id: id(21), key: key(21) });
    expect(await byBoss).toMatchObject({ ok: false, reason: 'inVote' });
    await sleep(350);
    const byAuthor = noteAnswer(ana);
    ana.send('deleteNote', { id: id(22), key: key(22) });
    expect(await byAuthor).toMatchObject({ ok: false, reason: 'inVote' });
    expect(storage.notes.find(id(21))).toBeDefined();
    expect(storage.notes.find(id(22))).toBeDefined();

    await retroAsk(boss, 'endVote');
    await vi.waitFor(() => expect(voteOf(boss)?.status).toBe('ended'));
    await sleep(350);
    const afterwards = noteAnswer(boss);
    boss.send('deleteNote', { id: id(21), key: key(21) });
    expect(await afterwards).toMatchObject({ ok: true });
    expect(storage.notes.find(id(21))).toBeUndefined();
    await finish(boss);
  }, 30_000);
});
