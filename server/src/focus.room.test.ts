import { CloseCode, matchMaker, Room, type Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { DEFAULT_LOOK, OfficeRoomState, ROOM_NAME } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import type { ChaosDesk } from './ChaosDesk.ts';
import { createOfficeDeps, startServer } from './createServer.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_683;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
/** Longer than both the wait of a connection and the gap of the room between two changes of focus. */
const PAST_THROTTLE_MS = 1500;
/** Longer than the gap of the room and shorter than the wait of a connection. */
const PAST_ROOM_GAP_MS = 700;
/** The reconnection window that the test of a lost connection gives, in place of the real one. */
const SHORT_WINDOW_SECONDS = 2;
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
  time += PAST_THROTTLE_MS;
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

const chaosOf = (room: Office) => (matchMaker.getLocalRoomById(room.roomId) as unknown as { chaos: ChaosDesk }).chaos;

/** Waits until the server has handled everything that this connection sent before. */
async function settled(room: Office): Promise<void> {
  time += PAST_THROTTLE_MS;
  await answeredClock(room);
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

const focus = (room: Office) => room.state.chaos.focus;
/** What the server holds, which a patch may not have carried to a client yet. */
const held = (room: Office) => (matchMaker.getLocalRoomById(room.roomId) as unknown as { state: OfficeRoomState }).state.chaos.focus;

describe('focus mode', () => {
  it('is turned on and off by the facilitator, for everybody and for who joins late', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect(focus(luis)).toBe(true));
    const late = await enter('Eva');
    expect(focus(late)).toBe(true);
    time += PAST_THROTTLE_MS;
    ana.send('setFocus', { focus: false });
    await vi.waitFor(() => expect([focus(ana), focus(luis), focus(late)]).toEqual([false, false, false]));
  });

  it('cannot be set by anybody else', async () => {
    await facilitator();
    const luis = await enter('Luis');
    luis.send('setFocus', { focus: true });
    await settled(luis);
    expect(focus(luis)).toBe(false);
  });

  it('runs a registered hook once', async () => {
    const ana = await facilitator();
    const quiet = vi.fn();
    chaosOf(ana).onQuiet(quiet);
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect(focus(ana)).toBe(true));
    time += PAST_THROTTLE_MS;
    ana.send('setFocus', { focus: true });
    await settled(ana);
    expect(quiet).toHaveBeenCalledTimes(1);
  });

  /** How many strikes of the gong this connection has heard. */
  function strikes(room: Office): { count: number } {
    const heard = { count: 0 };
    room.onMessage('gong', () => (heard.count += 1));
    return heard;
  }

  it('strikes the gong for everybody when it begins, not when it ends and not for who joins late', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    const [mine, theirs] = [strikes(ana), strikes(luis)];
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect([mine.count, theirs.count]).toEqual([1, 1]));
    const late = await enter('Eva');
    const missed = strikes(late);
    time += PAST_THROTTLE_MS;
    ana.send('setFocus', { focus: false });
    await vi.waitFor(() => expect(focus(late)).toBe(false));
    await answeredClock(late);
    await answeredClock(luis);
    expect([theirs.count, missed.count]).toEqual([1, 0]);
  });

  it('keeps the gong silent for anybody else and for a refused strike', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    const heard = strikes(luis);
    luis.send('setFocus', { focus: true });
    await settled(luis);
    expect(heard.count).toBe(0);
    ana.send('setFocus', { focus: true });
    ana.send('setFocus', { focus: true });
    await answeredClock(ana);
    await settled(luis);
    expect(heard.count).toBe(1);
  });

  it('refuses a burst', async () => {
    const ana = await facilitator();
    ana.send('setFocus', { focus: true });
    ana.send('setFocus', { focus: false });
    await answeredClock(ana);
    expect(held(ana)).toBe(true);
    // Past the gap of the room and within the wait of the connection, so only that wait can refuse the change.
    time += PAST_ROOM_GAP_MS;
    ana.send('setFocus', { focus: false });
    await answeredClock(ana);
    expect(held(ana)).toBe(true);
  });

  it('survives a handover and ends when the role is dropped', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect(focus(luis)).toBe(true));
    ana.send('handOverFacilitator', { to: luis.sessionId });
    await vi.waitFor(() => expect(luis.state.facilitator).toBe(luis.sessionId));
    expect(focus(luis)).toBe(true);
    luis.send('dropFacilitator', {});
    await vi.waitFor(() => expect(focus(ana)).toBe(false));
  });

  it('holds while the connection of the facilitator is lost, and ends when the window expires', async () => {
    const allow = Room.prototype.allowReconnection;
    const short = vi.spyOn(OfficeRoom.prototype, 'allowReconnection').mockImplementation(function (this: OfficeRoom, client) {
      return allow.call(this, client, SHORT_WINDOW_SECONDS);
    });
    try {
      const ana = await facilitator();
      const luis = await enter('Luis');
      ana.send('setFocus', { focus: true });
      await vi.waitFor(() => expect(focus(luis)).toBe(true));
      // The client never comes back, so the window runs out.
      ana.reconnection.maxRetries = 0;
      ana.connection.close(CloseCode.MAY_TRY_RECONNECT);
      open.splice(open.indexOf(ana), 1);
      await vi.waitFor(() => expect(luis.state.people.get(ana.sessionId)?.online).toBe(false));
      expect(held(luis)).toBe(true);
      expect(focus(luis)).toBe(true);
      await vi.waitFor(() => expect(focus(luis)).toBe(false));
      expect(luis.state.facilitator).toBe('');
    } finally {
      short.mockRestore();
    }
  });

  it('ends when the facilitator leaves', async () => {
    const ana = await facilitator();
    const luis = await enter('Luis');
    ana.send('setFocus', { focus: true });
    await vi.waitFor(() => expect(focus(luis)).toBe(true));
    await ana.leave();
    open.splice(open.indexOf(ana), 1);
    await vi.waitFor(() => expect(focus(luis)).toBe(false));
  });
});
