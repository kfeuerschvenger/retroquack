import { CloseCode, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { DEFAULT_LOOK, OfficeRoomState, PHASES, ROOM_NAME, THROW_FLIGHT_MS, THROW_INTERVAL_MS, THROW_MARK_MAX, type ServerMessages } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_695;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let time = Date.now();

beforeAll(async () => {
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) };
  const deps = createOfficeDeps(keys, storage);
  deps.now = () => time;
  server = await startServer(PORT, keys, storage, undefined, deps);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const options = { key: KEY, character: { name, look: DEFAULT_LOOK }, knowsLaterState: true };
  const room = (await client.join(ROOM_NAME, options, OfficeRoomState)) as unknown as Office;
  for (const type of ['marks', 'clock', 'thrown', 'facilitatorAnswer', 'retroAnswer', 'notes', 'spotlight', 'correct']) {room.onMessage(type, () => {});}
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const marksOf = (room: Office) => [...(room.state.floorMarks?.values() ?? [])].map(({ id, kind, x, y }) => `${id}:${kind}:${x}:${y}`);

/** Throws one thing near the thrower and lets the time of its flight and of the wait for the next one pass. */
async function throwAndLand(room: Office): Promise<void> {
  const heard = new Promise<ServerMessages['thrown']>((resolve) => {
    const stop = room.onMessage('thrown', (thrown: ServerMessages['thrown']) => {
      stop();
      resolve(thrown);
    });
  });
  const person = room.state.people.get(room.sessionId);
  time += THROW_INTERVAL_MS;
  room.send('throw', { kind: 'tomato', x: Math.round(person?.x ?? 0), y: Math.round(person?.y ?? 0) });
  const { mark } = await heard;
  time += THROW_FLIGHT_MS;
  await vi.waitFor(() => expect(room.state.floorMarks?.get(String(mark))).toBeDefined());
}

async function throwMany(room: Office, count: number): Promise<void> {
  for (let thrown = 0; thrown < count; thrown += 1) {await throwAndLand(room);}
}

async function facilitator(name: string): Promise<Office> {
  const room = await enter(name);
  room.send('claimFacilitator', { key: FACILITATOR_KEY });
  await vi.waitFor(() => expect(room.state.facilitator).toBe(room.sessionId));
  return room;
}

async function openRetro(boss: Office): Promise<void> {
  boss.send('createRetro', {});
  await vi.waitFor(() => expect(boss.state.retro.phase).toBe(PHASES[0]));
}

async function closeRetro(boss: Office): Promise<void> {
  for (let index = 1; index < PHASES.length; index += 1) {
    boss.send('moveRetro', { from: PHASES[index - 1], direction: 'next' });
    await vi.waitFor(() => expect(boss.state.retro.phase).toBe(PHASES[index]));
  }
  boss.send('closeRetro', {});
  await vi.waitFor(() => expect(boss.state.retro.id).toBe(''));
}

async function leaveAll(...rooms: Office[]): Promise<void> {
  for (const room of rooms) {await room.leave();}
}

describe('the marks of the room', () => {
  it('are the same 40 for two who saw them land and a third who came late, until the retro closes', async () => {
    const boss = await facilitator('Ana');
    const luis = await enter('Luis');
    await openRetro(boss);
    await throwMany(boss, THROW_MARK_MAX + 2);
    const late = await enter('Sol');
    await vi.waitFor(() => expect(marksOf(late)).toHaveLength(THROW_MARK_MAX));
    await vi.waitFor(() => expect(marksOf(luis)).toEqual(marksOf(late)));
    expect(marksOf(boss)).toEqual(marksOf(late));
    await closeRetro(boss);
    for (const room of [boss, luis, late]) {await vi.waitFor(() => expect(marksOf(room)).toEqual([]));}
    await throwMany(luis, 1);
    await vi.waitFor(() => expect(marksOf(late)).toEqual(marksOf(luis)));
    await leaveAll(boss, luis, late);
  });

  it('stay when a retro is opened and when it is thrown away', async () => {
    const boss = await facilitator('Ana');
    await throwMany(boss, 2);
    const before = marksOf(boss);
    await openRetro(boss);
    boss.send('discardRetro', {});
    await vi.waitFor(() => expect(boss.state.retro.id).toBe(''));
    const late = await enter('Sol');
    await vi.waitFor(() => expect(marksOf(late)).toEqual(before));
    await leaveAll(boss, late);
  });

  it('are gone once the last person left', async () => {
    const ana = await enter('Ana');
    await throwMany(ana, 1);
    await ana.leave();
    const luis = await enter('Luis');
    await throwMany(luis, 1);
    expect(marksOf(luis)).toHaveLength(1);
    await luis.leave();
  });

  it('are cleared for who was disconnected while the retro closed', async () => {
    const boss = await facilitator('Ana');
    const luis = await enter('Luis');
    await openRetro(boss);
    await throwMany(luis, 2);
    const back = vi.fn();
    luis.onReconnect(back);
    Object.assign(luis.reconnection, { minUptime: 0, delay: 600, minDelay: 600 });
    luis.connection.close(CloseCode.MAY_TRY_RECONNECT);
    await vi.waitFor(() => expect(boss.state.people.get(luis.sessionId)?.online).toBe(false));
    await closeRetro(boss);
    expect(back).not.toHaveBeenCalled();
    await vi.waitFor(() => expect(back).toHaveBeenCalled(), { timeout: 3000 });
    await vi.waitFor(() => expect(marksOf(luis)).toEqual([]));
    await throwMany(boss, 1);
    await vi.waitFor(() => expect(marksOf(luis)).toEqual(marksOf(boss)));
    await leaveAll(boss, luis);
  });
});
