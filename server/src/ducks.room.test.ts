import { matchMaker, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { CHAOS_EVENT_MS, DEFAULT_LOOK, DUCK_CAP, DUCK_RAIN_COUNT, DUCK_RELEASE_INTERVAL_MS, GOOSE_VISIT_MS, OfficeRoomState, RESIDENT_DUCK_ID, ROOM_NAME, type DuckEvent } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_691;
const KEY = 'patito';
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let time = Date.now();

beforeAll(async () => {
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey('capitan') };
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
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  room.onMessage('clock', () => {});
  room.onMessage('duck', () => {});
  room.onMessage('duckReleased', () => {});
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const countOf = (room: Office) => room.state.ducks.size;

describe('the ducks of the office', () => {
  it('shares releases, pokes and the visit of the goose with everybody, late joiners included', async () => {
    const people = await Promise.all(['Ana', 'Luis', 'Eva', 'Juan', 'Sol'].map(enter));
    const [ana, luis] = people as [Office, Office];
    const heard: DuckEvent[] = [];
    luis.onMessage('duck', (event: DuckEvent) => void heard.push(event));
    expect([...luis.state.ducks.keys()]).toEqual([RESIDENT_DUCK_ID]);

    const answered = vi.fn();
    const overheard = vi.fn();
    ana.onMessage('duckReleased', answered);
    luis.onMessage('duckReleased', overheard);
    ana.send('releaseDuck', {});
    // A second one from the same connection is inside its wait.
    ana.send('releaseDuck', {});
    await vi.waitFor(() => expect(countOf(luis)).toBe(2));
    expect(answered).toHaveBeenCalledOnce();
    expect(overheard).not.toHaveBeenCalled();
    luis.send('releaseDuck', {});
    await vi.waitFor(() => expect(countOf(ana)).toBe(3));
    time += DUCK_RELEASE_INTERVAL_MS;
    ana.send('releaseDuck', {});
    luis.send('releaseDuck', {});
    await vi.waitFor(() => expect(countOf(ana)).toBe(DUCK_CAP));
    expect(ana.state.goose.present).toBe(false);

    ana.send('pokeDuck', { id: 'duck-1' });
    await vi.waitFor(() => expect(heard).toContainEqual({ id: 'duck-1', action: 'quack' }));

    people[2]?.send('releaseDuck', {});
    await vi.waitFor(() => expect([ana.state.goose.present, luis.state.goose.present]).toEqual([true, true]));
    const late = await enter('Leo');
    expect(late.state.goose.present).toBe(true);
    expect(countOf(late)).toBe(countOf(ana));

    time += GOOSE_VISIT_MS;
    await vi.waitFor(() => expect([ana.state.goose.present, countOf(ana), countOf(late)]).toEqual([false, 1, 1]));
    await Promise.all([...people, late].map((room) => room.leave()));
  });

  it('shows the same duck rain to everybody, late joiners included, and leaves none behind', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    const held = (matchMaker.getLocalRoomById(ana.roomId) as unknown as { state: OfficeRoomState }).state.chaos;
    // The red button picks at random, so the rain is set as a press would leave it once its beacon is over.
    held.event = 'duckRain';
    held.eventEndsAt = time + CHAOS_EVENT_MS;
    await vi.waitFor(() => expect([countOf(ana), countOf(luis)]).toEqual([DUCK_RAIN_COUNT + 1, DUCK_RAIN_COUNT + 1]));
    const late = await enter('Eva');
    expect([...late.state.ducks.values()].filter((duck) => duck.rain)).toHaveLength(DUCK_RAIN_COUNT);
    time += CHAOS_EVENT_MS;
    await vi.waitFor(() => expect([countOf(ana), countOf(luis), countOf(late)]).toEqual([1, 1, 1]));
    await Promise.all([ana, luis, late].map((room) => room.leave()));
  });
});
