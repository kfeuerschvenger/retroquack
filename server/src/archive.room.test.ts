import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, documentText, OfficeRoomState, REFUSAL, ROOM_NAME, textDocument, type ArchivedBoardAnswer, type ArchiveList, type NoteAnswer, type NoteView, type Phase, type RetroAnswer, type ServerMessages, type VoteAnswer } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_675;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
const open: Office[] = [];
const log = new WeakMap<Office, { type: string; payload: unknown }[]>();
const TYPES = ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock', 'marks', 'notes', 'spotlight', 'noteAnswer', 'voteAnswer', 'archive', 'archivedBoard'];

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
  log.set(room, received);
  for (const type of TYPES) {room.onMessage(type, (payload: unknown) => void received.push({ type, payload }));}
  room.onMessage('*', (type: string | number, payload: unknown) => void received.push({ type: String(type), payload }));
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const id = (n: number) => n.toString(16).padStart(24, '0');
const key = (n: number) => n.toString(16).padStart(48, '0');
const received = <T>(room: Office, type: string) => log.get(room)!.filter((message) => message.type === type).map((message) => message.payload as T);
const noteAnswers = (room: Office) => received<NoteAnswer>(room, 'noteAnswer');
const phaseOf = (room: Office) => room.state.retro.phase;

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

async function facilitate(name: string): Promise<Office> {
  const boss = await enter(name);
  boss.send('claimFacilitator', { key: FACILITATOR_KEY });
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
  await vi.waitFor(() => expect(phaseOf(boss)).toBe('waiting'));
  return boss;
}

async function release(boss: Office) {
  boss.send('dropFacilitator', {});
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
}

/** Answers the next archive list that the room sends to this person. */
async function askArchive(room: Office): Promise<ArchiveList> {
  const before = received(room, 'archive').length;
  room.send('requestArchive', {});
  await vi.waitFor(() => expect(received(room, 'archive')).toHaveLength(before + 1));
  return received<ArchiveList>(room, 'archive').at(-1)!;
}

async function askBoard(room: Office, boardId: string): Promise<ArchivedBoardAnswer> {
  // The room spaces the requests of one person a little.
  await sleep(120);
  const before = received(room, 'archivedBoard').length;
  room.send('requestArchivedBoard', { id: boardId });
  await vi.waitFor(() => expect(received(room, 'archivedBoard')).toHaveLength(before + 1));
  return received<ArchivedBoardAnswer>(room, 'archivedBoard').at(-1)!;
}

/**
 * A retro that wrote two actions, kept the first and dropped the other and every action that it received, and closed. The notes of each call have their own ids, because the storage is shared by the tests of this file.
 */
async function closedRetro(boss: Office, writer: Office, n: number, withVote = false): Promise<string> {
  const retroId = boss.state.retro.id;
  await move(boss, 'waiting');
  await move(boss, 'writing');
  await move(boss, 'reveal');
  writer.send('createNote', { id: id(n), key: key(n), region: 'actions', content: textDocument(`Alertas ${n}`), x: 20, y: 20 });
  await vi.waitFor(() => expect(noteAnswers(writer)).toContainEqual({ action: 'create', id: id(n), ok: true }));
  await sleep(320);
  writer.send('createNote', { id: id(n + 1), key: key(n + 1), region: 'actions', content: textDocument(`Se descarta ${n}`), x: 300, y: 20 });
  await vi.waitFor(() => expect(noteAnswers(writer)).toContainEqual({ action: 'create', id: id(n + 1), ok: true }));
  await move(boss, 'discussion');
  if (withVote) {
    // A vote that is still running when the retro closes.
    boss.send('startVote', { question: '¿Cerramos con el voto abierto?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [] });
    await vi.waitFor(() => expect(boss.state.retro.vote).not.toBe(''));
  }
  // The review decides about every action of the board, the ones that arrived from the last retro too.
  const actions = storage.notes.list(retroId).filter((note) => note.region === 'actions');
  const [last] = actions.slice(-1);
  for (const note of actions) {
    if (note === last) {expect(await retroAsk(boss, 'closeRetro')).toMatchObject({ ok: false, code: REFUSAL.conflict });}
    await sleep(120);
    boss.send('reviewAction', { id: note.id, status: note.id === id(n) ? 'keep' : 'drop' });
    await vi.waitFor(() => expect(noteAnswers(boss)).toContainEqual({ action: 'review', id: note.id, ok: true }));
  }
  expect(await retroAsk(boss, 'closeRetro')).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(boss.state.retro.id).toBe(''));
  return retroId;
}

describe('the archive over the wire', () => {
  it('ends a vote that is running when the retro closes, and keeps it with that retro', async () => {
    const boss = await facilitate('Eva');
    const writer = await enter('Ana');
    const retroId = await closedRetro(boss, writer, 500, true);
    expect(storage.votes.list(retroId)).toHaveLength(1);
    expect(storage.votes.list(retroId)[0]).toMatchObject({ question: '¿Cerramos con el voto abierto?', answered: 0, totals: null });
    expect(boss.state.retro.vote).toBe('');
    await release(boss);
    const reader = await enter('Luis');
    const answer = await askBoard(reader, retroId);
    expect(answer.ok && answer.board.votes.map((vote) => vote.question)).toEqual(['¿Cerramos con el voto abierto?']);
  });

  it('is answered to people in the office only, and only to the person who asked', async () => {
    const boss = await facilitate('Eva');
    const writer = await enter('Ana');
    const other = await enter('Luis');
    const retroId = await closedRetro(boss, writer, 100);
    const listed = await askArchive(other);
    expect(listed.total).toBeGreaterThanOrEqual(1);
    expect(listed.retros[0]).toMatchObject({ id: retroId });
    const answer = await askBoard(other, retroId);
    expect(answer.ok).toBe(true);
    if (!answer.ok) {return;}
    const texts = answer.board.notes.map((note) => documentText(note.content));
    expect(texts).toContain('Alertas 100');
    expect(texts).toContain('Se descarta 100');
    expect(answer.board.notes.find((note) => note.id === id(100))).toMatchObject({ region: 'actions', review: 'keep', carried: 0, owner: null });
    expect(answer.board.notes.find((note) => note.id === id(101))).toMatchObject({ review: 'drop' });
    // Nobody who did not ask is told anything, and what was sent never carries a key or its hash.
    expect(received(boss, 'archive')).toHaveLength(0);
    expect(received(writer, 'archivedBoard')).toHaveLength(0);
    expect(JSON.stringify(log.get(other))).not.toContain(key(100));
    expect(JSON.stringify(log.get(other))).not.toMatch(/owner_?key/i);
    // A board that is not closed, and one that does not exist, are absent.
    await release(boss);
    const missing = await askBoard(other, '0b0b0b0b-0b0b-4b0b-8b0b-0b0b0b0b0b0b');
    expect(missing).toMatchObject({ ok: false, reason: 'absent' });
  });

  it('is not served by any address: without the key nobody enters, and no route returns a board', async () => {
    const client = new Client(`http://localhost:${PORT}`);
    await expect(client.join(ROOM_NAME, { key: 'no-es-la-clave', character: { name: 'Intruso', look: DEFAULT_LOOK } }, OfficeRoomState)).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    const boss = await facilitate('Eva');
    const writer = await enter('Ana');
    const retroId = await closedRetro(boss, writer, 200);
    for (const path of ['/archive', `/archive/${retroId}`, `/api/archive/${retroId}`, `/retros/${retroId}`, `/export/${retroId}.md`]) {
      const response = await fetch(`http://localhost:${PORT}${path}`);
      const body = await response.text();
      expect(body, path).not.toContain('Alertas 200');
      expect(response.headers.get('content-type') ?? '', path).not.toContain('application/json');
    }
    await release(boss);
  });

  it('refuses every message that would change a closed board, and a vote on it', async () => {
    const boss = await facilitate('Eva');
    const writer = await enter('Ana');
    await closedRetro(boss, writer, 300);
    const retroId = storage.retros.closed(1).retros[0]!.id;
    const before = JSON.stringify([storage.notes.list(retroId), storage.votes.list(retroId)]);
    const noteMessages: [string, object, string][] = [
      ['create', { id: id(310), key: key(310), region: 'actions', content: textDocument('tarde'), x: 10, y: 10 }, 'createNote'],
      ['move', { id: id(300), x: 300, y: 300 }, 'moveNote'],
      ['edit', { id: id(300), content: textDocument('editada') }, 'editNote'],
      ['delete', { id: id(300) }, 'deleteNote'],
      ['unstack', { id: id(300) }, 'unstackNote'],
      ['tidy', { region: 'actions' }, 'tidyRegion'],
      ['spotlight', { id: id(300), ask: false }, 'spotlightNote'],
      ['owner', { id: id(300), owner: 'Alguien' }, 'setActionOwner'],
      ['review', { id: id(300), status: 'drop' }, 'reviewAction'],
    ];
    for (const [action, payload, type] of noteMessages) {
      const sender = type === 'createNote' ? writer : boss;
      const count = noteAnswers(sender).length;
      await sleep(320);
      sender.send(type, payload);
      await vi.waitFor(() => expect(noteAnswers(sender).length).toBeGreaterThan(count));
      expect(noteAnswers(sender).at(-1), type).toMatchObject({ action, ok: false });
    }
    for (const [type, payload] of [['startVote', { question: '¿Seguimos?', mode: 'anonymous', options: ['Sí', 'No'], noteIds: [] }], ['endVote', {}]] as const) {
      expect(await retroAsk(boss, type, payload), type).toMatchObject({ action: 'vote', ok: false });
    }
    const count = received(writer, 'voteAnswer').length;
    writer.send('castVote', { id: 'whatever', option: 0 });
    await vi.waitFor(() => expect(received(writer, 'voteAnswer')).toHaveLength(count + 1));
    expect(received<VoteAnswer>(writer, 'voteAnswer').at(-1)).toMatchObject({ ok: false, reason: 'closed' });
    expect(await retroAsk(boss, 'discardRetro')).toMatchObject({ ok: false });
    expect(await retroAsk(boss, 'moveRetro', { from: 'closing', direction: 'back' })).toMatchObject({ ok: false });
    expect(JSON.stringify([storage.notes.list(retroId), storage.votes.list(retroId)])).toBe(before);
    await release(boss);
  });

  it('starts the next retro with the kept action, shown to a person who arrives during private writing, and nothing of the dropped one', async () => {
    const boss = await facilitate('Eva');
    const writer = await enter('Ana');
    await closedRetro(boss, writer, 400);
    expect(await retroAsk(boss, 'createRetro')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(phaseOf(boss)).toBe('waiting'));
    await move(boss, 'waiting');
    const late = await enter('Luis');
    late.send('requestNotes', { keys: [] });
    await vi.waitFor(() => expect(received<ServerMessages['notes']>(late, 'notes').length).toBeGreaterThan(0));
    const notes = received<ServerMessages['notes']>(late, 'notes').at(-1)!.notes as NoteView[];
    expect(notes).toHaveLength(1);
    const [carried] = notes;
    expect(carried).toMatchObject({ hidden: false, region: 'actions', carried: 1, owner: null, review: null, stackId: null });
    expect(documentText((carried as unknown as { content: never }).content)).toBe('Alertas 400');
    expect(JSON.stringify(log.get(late))).not.toContain('Se descarta 400');
    expect(await retroAsk(boss, 'moveRetro', { from: 'writing', direction: 'back' })).toMatchObject({ ok: true });
    const discarded = storage.retros.open()!.id;
    expect(await retroAsk(boss, 'discardRetro')).toMatchObject({ ok: true });
    expect(storage.retros.open()).toBeUndefined();
    expect(await retroAsk(boss, 'createRetro')).toMatchObject({ ok: true });
    // The retro that was thrown away took its copies with it, and the one that opens now receives them once.
    const reopened = storage.retros.open()!;
    expect(reopened.id).not.toBe(discarded);
    expect(storage.notes.list(reopened.id).map((note) => [documentText(note.content as never), note.timesCarried])).toEqual([['Alertas 400', 1]]);
    await release(boss);
  });
});
