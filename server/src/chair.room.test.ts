import { CloseCode, matchMaker, Room, type Server } from '@colyseus/core';
import { schema, t } from '@colyseus/schema';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { CHAIRS, DEFAULT_LOOK, Floor, FLOOR_BOUNDS, OBSTACLES, OfficeRoomState, RESIDENT_DUCK_ID, ROOM_NAME, THROW_FLIGHT_MS, type ChairId, type ServerMessages } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import type { DuckPond } from './DuckPond.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_693;
const KEY = 'patito';
const [PURPLE, RED, GREEN] = CHAIRS;
/** The reconnection window of a lost connection in this test, in place of the real one. */
const SHORT_WINDOW_SECONDS = 1;
type Office = ClientRoom<unknown, OfficeRoomState>;

// The state as a page of 0.17.0 declares it, copied from that release. It stays as it is: a page decodes by the position of each field, so this fails as soon as a field of the server is no longer where that page expects it.
const Person017 = schema({ name: t.string(), look: t.string(), x: t.float32(), y: t.float32(), online: t.boolean(), coffee: t.uint8().default(0) }, 'Person');
const DuckState017 = schema({ x: t.uint16(), y: t.uint16(), rain: t.boolean() }, 'DuckState');
const GooseState017 = schema({ present: t.boolean(), x: t.uint16(), y: t.uint16() }, 'GooseState');
const ChairState017 = schema({ rider: t.string(), x: t.uint16(), y: t.uint16() }, 'ChairState');
const RetroState017 = schema(
  {
    id: t.string(),
    title: t.string(),
    subtitle: t.string(),
    titleDoc: t.string(),
    subtitleDoc: t.string(),
    sprint: t.uint16(),
    nextSprint: t.uint16(),
    phase: t.string(),
    timerEndsAt: t.float64(),
    readyCount: t.uint16(),
    moreCount: t.uint16(),
    expanded: t.string(),
    vote: t.string(),
  },
  'RetroState',
);
const ChaosState017 = schema({ focus: t.boolean(), event: t.string(), eventEndsAt: t.float64(), restEndsAt: t.float64() }, 'ChaosState');
const State017 = schema({ people: t.map(Person017), ducks: t.map(DuckState017), goose: t.ref(GooseState017), facilitator: t.string(), retro: t.ref(RetroState017), chaos: t.ref(ChaosState017), chair: t.ref(ChairState017) }, 'OfficeRoomState');
type OldOffice = ClientRoom<unknown, InstanceType<typeof State017>>;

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

/** Enters with the options and the state of one version of the page. */
async function join<State>(name: string, State: new () => State, options: object): Promise<ClientRoom<unknown, State>> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK }, ...options }, State as never)) as unknown as ClientRoom<unknown, State>;
  for (const type of ['marks', 'clock', 'rideStarted', 'bump', 'correct', 'thrown', 'duck']) {room.onMessage(type, () => {});}
  await vi.waitFor(() => expect((room.state as OfficeRoomState).people?.get(room.sessionId)).toBeDefined());
  return room;
}

/** Enters as this version of the page does. */
const enter = (name: string): Promise<Office> => join(name, OfficeRoomState, { knowsLaterState: true });

const floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
/** A step and the fake time that it takes, which is slower than walking. */
const STEP = { length: 40, ms: 500 };

/** Walks to a point around the furniture in short steps, letting time pass for each, so that the server accepts every one. */
async function walkTo(room: Office | OldOffice, to: { x: number; y: number }): Promise<void> {
  const person = room.state.people.get(room.sessionId);
  let from = { x: person?.x ?? to.x, y: person?.y ?? to.y };
  for (const end of floor.findPath(from, to)) {
    const steps = Math.max(1, Math.ceil(Math.hypot(end.x - from.x, end.y - from.y) / STEP.length));
    for (let step = 1; step <= steps; step += 1) {
      const x = from.x + ((end.x - from.x) * step) / steps;
      time += STEP.ms;
      room.send('move', { x, y: from.y + ((end.y - from.y) * step) / steps });
      await vi.waitFor(() => expect(room.state.people.get(room.sessionId)?.x).toBeCloseTo(x, 0));
    }
    from = end;
  }
}

/** Far from where people appear and from where this file walks them, so that nobody wakes a duck that sleeps there. */
const NAP_SPOT = { x: 120, y: 590 };

/** Puts the resident duck to sleep at `NAP_SPOT` without a roll of chance, and waits until a page hears of it. */
async function nap(room: Office): Promise<void> {
  const [listing] = await matchMaker.query({ name: ROOM_NAME });
  const local = listing && matchMaker.getLocalRoomById(listing.roomId);
  const { ducks } = local as unknown as { ducks: DuckPond };
  const { members } = ducks as unknown as { members: Map<string, { brain: object }> };
  Object.assign(members.get(RESIDENT_DUCK_ID)?.brain ?? {}, { position: { ...NAP_SPOT }, path: [], sleeping: true });
  ducks.tick(0);
  await vi.waitFor(() => expect(room.state.ducks.get(RESIDENT_DUCK_ID)?.asleep).toBe(true));
}

/** Who rides each chair, as one page sees it. */
const riders = (room: Office) => CHAIRS.map(({ id }) => room.state.chairs?.get(id)?.rider);

/** Walks next to the home of a chair, which takes the fake time that a ride may last, so everybody walks before anybody gets on. */
const approach = (room: Office | OldOffice, { home }: { home: { x: number; y: number } }) => walkTo(room, { x: home.x + 40, y: home.y + 20 });

async function getOn(room: Office, chair: ChairId): Promise<void> {
  room.send('ride', { on: true, chair });
  await vi.waitFor(() => expect(room.state.chairs.get(chair)?.rider).toBe(room.sessionId));
}

describe('the chairs in the room', () => {
  it('show three riders to who joins late, and free the one whose rider leaves', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    const eva = await enter('Eva');
    await approach(ana, PURPLE);
    await approach(luis, RED);
    await approach(eva, GREEN);
    await getOn(ana, PURPLE.id);
    await getOn(luis, RED.id);
    await getOn(eva, GREEN.id);
    const late = await enter('Sol');
    expect(riders(late)).toEqual([ana.sessionId, luis.sessionId, eva.sessionId]);
    expect(late.state.chairs.get(RED.id)?.x).toBe(RED.home.x + 40);
    await ana.leave();
    await vi.waitFor(() => expect(riders(late)).toEqual(['', luis.sessionId, eva.sessionId]));
    for (const room of [luis, eva, late]) {await room.leave();}
  });

  it('keep a page of 0.17.0 in step, which decodes with its own state and knows a single chair', async () => {
    const old: OldOffice = await join('Ana', State017, {});
    const luis = await enter('Luis');
    const eva = await enter('Eva');
    await approach(old, PURPLE);
    await approach(luis, RED);
    await approach(eva, GREEN);
    await getOn(luis, RED.id);
    await getOn(eva, GREEN.id);
    old.send('ride', { on: true });
    await vi.waitFor(() => expect(old.state.chair?.rider).toBe(old.sessionId));
    await vi.waitFor(() => expect(luis.state.chairs.get(PURPLE.id)?.rider).toBe(old.sessionId));
    expect('chairs' in old.state).toBe(false);
    const seen = ({ state }: Office | OldOffice) => [...state.people].map(([id, { name, x, y }]) => [id, name, x, y]);
    await vi.waitFor(() => expect(seen(old)).toEqual(seen(luis)));
    for (const room of [old, luis, eva]) {await room.leave();}
  });

  it('keep a page of 0.17.0 in step while throws leave marks, which it never receives', async () => {
    // The decoder warns about what its schema cannot place, which is the first sign of a field that an old page must not get.
    const warned = vi.spyOn(console, 'warn');
    const old: OldOffice = await join('Ana', State017, {});
    const luis = await enter('Luis');
    const heard: ServerMessages['thrown'][] = [];
    old.onMessage('thrown', (thrown: ServerMessages['thrown']) => heard.push(thrown));
    const person = luis.state.people.get(luis.sessionId);
    luis.send('throw', { kind: 'tomato', x: Math.round(person?.x ?? 0), y: Math.round(person?.y ?? 0) });
    await vi.waitFor(() => expect(heard).toHaveLength(1));
    expect(heard[0]).toMatchObject({ thrower: luis.sessionId, kind: 'tomato' });
    time += THROW_FLIGHT_MS;
    await vi.waitFor(() => expect(luis.state.floorMarks?.size).toBeGreaterThan(0));
    // What it reads after the marks would be garbled by them, so a step taken afterwards is what it must still see.
    await approach(old, PURPLE);
    old.send('ride', { on: true });
    await vi.waitFor(() => expect(old.state.chair?.rider).toBe(old.sessionId));
    expect('floorMarks' in old.state).toBe(false);
    await vi.waitFor(() => expect(old.state.people.get(luis.sessionId)?.x).toBe(person?.x));
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
    for (const room of [old, luis]) {await room.leave();}
  });

  it('keep a page of 0.17.0 in step while the duck naps, which it never hears of', async () => {
    const warned = vi.spyOn(console, 'warn');
    const old: OldOffice = await join('Ana', State017, {});
    const luis = await enter('Luis');
    // Far from the duck, which sleeps only while nobody is near.
    await walkTo(old, { x: 900, y: 580 });
    await walkTo(luis, { x: 860, y: 580 });
    const napping = (room: Office) => room.state.ducks.get(RESIDENT_DUCK_ID)?.asleep;
    expect(napping(luis)).toBe(false);
    await nap(luis);
    const late = await enter('Sol');
    await vi.waitFor(() => expect(napping(late)).toBe(true));
    // What it reads after the duck would be garbled by the unknown field, so a step taken afterwards is what it must still see.
    await walkTo(old, { x: 880, y: 560 });
    await vi.waitFor(() => expect(old.state.people.get(old.sessionId)?.x).toBe(880));
    const duck = old.state.ducks.get(RESIDENT_DUCK_ID);
    expect('asleep' in (duck ?? {})).toBe(false);
    expect([duck?.x, duck?.y]).toEqual([luis.state.ducks.get(RESIDENT_DUCK_ID)?.x, luis.state.ducks.get(RESIDENT_DUCK_ID)?.y]);
    luis.send('pokeDuck', { id: RESIDENT_DUCK_ID });
    await vi.waitFor(() => expect(napping(luis)).toBe(false));
    expect(napping(late)).toBe(false);
    expect(warned).not.toHaveBeenCalled();
    warned.mockRestore();
    for (const room of [old, luis, late]) {await room.leave();}
  });

  it('keep the list of who comes back after a lost connection, and of who shares it', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    const back = vi.fn();
    ana.onReconnect(back);
    ana.reconnection.minUptime = 0;
    ana.connection.close(CloseCode.MAY_TRY_RECONNECT);
    await vi.waitFor(() => expect(back).toHaveBeenCalled(), { timeout: 3000 });
    const eva = await enter('Eva');
    await approach(eva, GREEN);
    await getOn(eva, GREEN.id);
    for (const room of [ana, luis]) {await vi.waitFor(() => expect(room.state.chairs.get(GREEN.id)?.rider).toBe(eva.sessionId));}
    await luis.leave();
    eva.send('ride', { on: false });
    await vi.waitFor(() => expect(ana.state.chairs.get(GREEN.id)?.rider).toBe(''));
    for (const room of [ana, eva]) {await room.leave();}
  });

  it('tell the room whom a rider bumps into', async () => {
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    const heard: unknown[] = [];
    luis.onMessage('bump', (bump) => heard.push(bump));
    const spot = { x: GREEN.home.x + 100, y: GREEN.home.y + 20 };
    await walkTo(luis, spot);
    await approach(ana, GREEN);
    await getOn(ana, GREEN.id);
    await walkTo(ana, spot);
    // The fake time of the steps may outlast the wait of the pair, so only the first bump is pinned.
    await vi.waitFor(() => expect(heard[0]).toEqual({ id: luis.sessionId }));
    await ana.leave();
    await luis.leave();
  });

  it('are free as soon as the connection of their rider is lost', async () => {
    const allow = Room.prototype.allowReconnection;
    const short = vi.spyOn(OfficeRoom.prototype, 'allowReconnection').mockImplementation(function (this: OfficeRoom, client) {
      return allow.call(this, client, SHORT_WINDOW_SECONDS);
    });
    try {
      const ana = await enter('Ana');
      const luis = await enter('Luis');
      await approach(ana, RED);
      await getOn(ana, RED.id);
      ana.reconnection.maxRetries = 0;
      ana.connection.close(CloseCode.MAY_TRY_RECONNECT);
      await vi.waitFor(() => expect(luis.state.chairs.get(RED.id)?.rider).toBe(''));
      expect(luis.state.people.get(ana.sessionId)?.online).toBe(false);
      await vi.waitFor(() => expect(luis.state.people.get(ana.sessionId)).toBeUndefined(), { timeout: 3000 });
      await luis.leave();
    } finally {
      short.mockRestore();
    }
  });
});
