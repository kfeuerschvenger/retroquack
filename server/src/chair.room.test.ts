import { CloseCode, Room, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { CHAIR_HOME, DEFAULT_LOOK, OfficeRoomState, ROOM_NAME } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_693;
const KEY = 'patito';
/** The reconnection window of a lost connection in this test, in place of the real one. */
const SHORT_WINDOW_SECONDS = 1;
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let deps: OfficeDeps;
let time = Date.now();

beforeAll(async () => {
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey('capitan') };
  deps = createOfficeDeps(keys, storage);
  deps.now = () => time;
  server = await startServer(PORT, keys, storage, undefined, deps);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['marks', 'clock', 'rideStarted', 'bump', 'correct']) {room.onMessage(type, () => {});}
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

/** Walks to a point in short steps, letting time pass for each, so that the server accepts every one. */
async function walkTo(room: Office, to: { x: number; y: number }): Promise<void> {
  const person = room.state.people.get(room.sessionId);
  const from = { x: person?.x ?? to.x, y: person?.y ?? to.y };
  const steps = 10;
  for (let step = 1; step <= steps; step += 1) {
    const x = from.x + ((to.x - from.x) * step) / steps;
    time += 1000;
    room.send('move', { x, y: from.y + ((to.y - from.y) * step) / steps });
    await vi.waitFor(() => expect(room.state.people.get(room.sessionId)?.x).toBeCloseTo(x, 0));
  }
}

describe('the chair in the room', () => {
  it('shows the rider to who joins late, and frees itself when the rider leaves', async () => {
    const ana = await enter('Ana');
    await walkTo(ana, { x: CHAIR_HOME.x + 40, y: CHAIR_HOME.y + 20 });
    ana.send('ride', { on: true });
    await vi.waitFor(() => expect(ana.state.chair.rider).toBe(ana.sessionId));
    const late = await enter('Luis');
    expect(late.state.chair.rider).toBe(ana.sessionId);
    expect(late.state.chair.x).toBe(CHAIR_HOME.x + 40);
    await ana.leave();
    await vi.waitFor(() => expect(late.state.chair.rider).toBe(''));
    await late.leave();
  });
  /** Walks next to the chair and gets on it. */
  async function mount(room: Office): Promise<void> {
    await walkTo(room, { x: CHAIR_HOME.x + 40, y: CHAIR_HOME.y + 20 });
    time += 10_000;
    room.send('ride', { on: true });
    await vi.waitFor(() => expect(room.state.chair.rider).toBe(room.sessionId));
  }

  it('tells the room whom the rider bumps into', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    const heard: unknown[] = [];
    luis.onMessage('bump', (bump) => heard.push(bump));
    const spot = { x: CHAIR_HOME.x + 100, y: CHAIR_HOME.y + 20 };
    await walkTo(luis, spot);
    await mount(ana);
    await walkTo(ana, spot);
    // The fake time of the steps may outlast the wait of the pair, so only the first bump is pinned.
    await vi.waitFor(() => expect(heard[0]).toEqual({ id: luis.sessionId }));
    await ana.leave();
    await luis.leave();
  });

  it('frees the chair as soon as the connection of the rider is lost', async () => {
    const allow = Room.prototype.allowReconnection;
    const short = vi.spyOn(OfficeRoom.prototype, 'allowReconnection').mockImplementation(function (this: OfficeRoom, client) {
      return allow.call(this, client, SHORT_WINDOW_SECONDS);
    });
    try {
      const ana = await enter('Ana');
      const luis = await enter('Luis');
      await mount(ana);
      ana.reconnection.maxRetries = 0;
      ana.connection.close(CloseCode.MAY_TRY_RECONNECT);
      await vi.waitFor(() => expect(luis.state.chair.rider).toBe(''));
      expect(luis.state.people.get(ana.sessionId)?.online).toBe(false);
      await vi.waitFor(() => expect(luis.state.people.get(ana.sessionId)).toBeUndefined(), { timeout: 3000 });
      await luis.leave();
    } finally {
      short.mockRestore();
    }
  });
});
