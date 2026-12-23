import { matchMaker, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { COFFEE_INTERVAL_MS, COFFEE_LASTS_MS, DEFAULT_LOOK, OfficeRoomState, ROOM_NAME } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_692;
const KEY = 'patito';
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let deps: OfficeDeps;
let time = Date.now();
const open: Office[] = [];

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
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  if (roomId) {await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));}
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['marks', 'clock', 'coffeeServed']) {room.onMessage(type, () => {});}
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const cupsOf = (room: Office, of: Office) => room.state.people.get(of.sessionId)?.coffee;

describe('coffee in the room', () => {
  it('shows the cups to who joins late, and takes them away when their time is up', async () => {
    const ana = await enter('Ana');
    for (let cup = 1; cup <= 3; cup += 1) {
      ana.send('drinkCoffee', {});
      await vi.waitFor(() => expect(cupsOf(ana, ana)).toBe(cup));
      time += COFFEE_INTERVAL_MS;
    }
    const late = await enter('Luis');
    expect(cupsOf(late, ana)).toBe(3);
    expect(cupsOf(late, late)).toBe(0);
    time += COFFEE_LASTS_MS;
    await vi.waitFor(() => expect(cupsOf(late, ana)).toBe(0));
  });
});
