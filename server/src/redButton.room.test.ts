import { matchMaker, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { CHAOS_BEACON_MS, CHAOS_EVENT_MS, CHAOS_REST_MS, DEFAULT_LOOK, isChaosEvent, OfficeRoomState, ROOM_NAME } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_684;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
/** Longer than the wait of a connection between two presses. */
const PAST_THROTTLE_MS = 6000;
/** An event from the press to its end, beacon included. */
const RUN_MS = CHAOS_BEACON_MS + CHAOS_EVENT_MS;
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let deps: OfficeDeps;
let time = Date.now();
const open: Office[] = [];

beforeAll(async () => {
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) };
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
  // Past the event and the rest, so that each test finds a button that is ready.
  time += RUN_MS + CHAOS_REST_MS;
  if (roomId) {await vi.waitFor(() => expect(heldChaos(roomId).event).toBe(''));}
  time += CHAOS_REST_MS;
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['facilitatorAnswer', 'marks', 'clock']) {room.onMessage(type, () => {});}
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

async function facilitator(name = 'Ana'): Promise<Office> {
  const room = await enter(name);
  room.send('claimFacilitator', { key: FACILITATOR_KEY });
  await vi.waitFor(() => expect(room.state.facilitator).toBe(room.sessionId));
  return room;
}

/** Asks for the clock and waits for the answer, which the server gives after what this connection sent before. */
async function answeredClock(room: Office): Promise<void> {
  const answered = new Promise<void>((resolve) => {
    const stop = room.onMessage('clock', () => {
      stop();
      resolve();
    });
  });
  room.send('clock', {});
  await answered;
}

/** What the server holds, which a patch may not have carried to a client yet. */
function heldChaos(roomId: string) {
  return (matchMaker.getLocalRoomById(roomId) as unknown as { state: OfficeRoomState }).state.chaos;
}

const eventOf = (room: Office) => room.state.chaos.event;

describe('the red button', () => {
  it('starts and ends one event for everybody, and a late joiner receives it with its end', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    luis.send('pressRedButton', {});
    await vi.waitFor(() => expect(isChaosEvent(eventOf(ana))).toBe(true));
    const late = await enter('Eva');
    expect(eventOf(late)).toBe(eventOf(ana));
    expect(late.state.chaos.eventEndsAt).toBe(time + RUN_MS);
    time += RUN_MS;
    await vi.waitFor(() => expect([eventOf(ana), eventOf(luis), eventOf(late)]).toEqual(['', '', '']));
    expect(ana.state.chaos.restEndsAt).toBe(time + CHAOS_REST_MS);
  });

  it('takes one press of a connection every five seconds', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect(luis.state.chaos.focus).toBe(true));
    // Refused by focus mode, and the press still counts against the wait.
    luis.send('pressRedButton', {});
    await answeredClock(luis);
    time += 1000;
    ana.send('setFocus', { focus: false });
    await vi.waitFor(() => expect(luis.state.chaos.focus).toBe(false));
    luis.send('pressRedButton', {});
    await answeredClock(luis);
    expect(heldChaos(luis.roomId).event).toBe('');
    time += PAST_THROTTLE_MS;
    luis.send('pressRedButton', {});
    await vi.waitFor(() => expect(eventOf(luis)).not.toBe(''));
  });

  it('loses its event when private writing starts, and who joins then sees none', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(ana.state.retro.phase).toBe('waiting'));
    luis.send('pressRedButton', {});
    await vi.waitFor(() => expect(eventOf(luis)).not.toBe(''));
    ana.send('moveRetro', { from: 'waiting', direction: 'next' });
    await vi.waitFor(() => expect([ana.state.retro.phase, eventOf(ana), eventOf(luis)]).toEqual(['writing', '', '']));
    expect(luis.state.chaos.restEndsAt).toBe(time + CHAOS_REST_MS);
    const late = await enter('Eva');
    expect(eventOf(late)).toBe('');
    // The retro goes back to waiting, where the button works for the next test.
    ana.send('moveRetro', { from: 'writing', direction: 'back' });
    await vi.waitFor(() => expect(ana.state.retro.phase).toBe('waiting'));
  });

  it('loses its event when the facilitator turns focus mode on', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    luis.send('pressRedButton', {});
    await vi.waitFor(() => expect(eventOf(luis)).not.toBe(''));
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect([eventOf(ana), eventOf(luis)]).toEqual(['', '']));
  });
});
