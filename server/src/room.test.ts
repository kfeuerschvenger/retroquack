import { readFileSync } from 'node:fs';
import { matchMaker, type Server } from '@colyseus/core';
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_LOOK, MAX_PEOPLE, OfficeRoomState, REFUSAL, ROOM_NAME, type FacilitatorAnswer, type ServerMessages } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { startServer } from './createServer.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_671;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
const open: Office[] = [];

beforeAll(async () => {
  // The database lives in memory, so no test touches the data folder.
  storage = openStorage(':memory:');
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});
beforeEach(() => {
  OfficeRoom.limiter = new AttemptLimiter();
  OfficeRoom.facilitatorLimiter = new AttemptLimiter(5);
});
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  // The server finishes with the people that left a moment later, and the next test must start with an empty office.
  if (roomId) await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));
});

async function enter(name = 'Ana', key = KEY, look: object = DEFAULT_LOOK): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key, character: { name, look } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer']) room.onMessage(type, () => {});
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const me = (room: Office) => room.state.people.get(room.sessionId)!;

describe('entering', () => {
  it('shows everyone with their name and character', async () => {
    const ana = await enter(' Ana ');
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(ana.state.people.get(luis.sessionId)?.name).toBe('Luis'));
    expect(me(ana).name).toBe('Ana');
    expect(JSON.parse(me(ana).look)).toEqual(DEFAULT_LOOK);
  });

  it('refuses a wrong key, an invalid character and an empty name', async () => {
    await expect(enter('Ana', 'ganso')).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    await expect(enter('Ana', KEY, { ...DEFAULT_LOOK, skin: 'plaid' })).rejects.toMatchObject({ code: REFUSAL.invalid });
    await expect(enter('  ')).rejects.toMatchObject({ code: REFUSAL.invalid });
  });

  it('stops listening to an address that keeps failing, even with the right key', async () => {
    OfficeRoom.limiter = new AttemptLimiter(2);
    await expect(enter('Ana', 'a')).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    await expect(enter('Ana', 'b')).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    await expect(enter()).rejects.toMatchObject({ code: REFUSAL.tooManyAttempts });
  });

  it('serves the version of the root package.json', async () => {
    const answer = await fetch(`http://localhost:${PORT}/version`);
    const manifest = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8')) as { version: string };
    expect(answer.status).toBe(200);
    expect(await answer.json()).toEqual({ version: manifest.version });
  });

  it('tells addresses apart only by the header of the proxy', async () => {
    const guess = async (headers: Record<string, string>) => {
      const body = JSON.stringify({ key: 'ganso', character: { name: 'Eva', look: DEFAULT_LOOK } });
      const answer = await fetch(`http://localhost:${PORT}/matchmake/join/${ROOM_NAME}`, { method: 'POST', headers: { 'content-type': 'application/json', ...headers }, body });
      return answer.status;
    };
    OfficeRoom.limiter = new AttemptLimiter(1);
    expect(await guess({ 'x-real-ip': '1.1.1.1' })).toBe(REFUSAL.wrongKey);
    expect(await guess({ 'x-real-ip': '2.2.2.2' })).toBe(REFUSAL.tooManyAttempts);
    OfficeRoom.addressHeader = 'x-forwarded-for';
    expect(await guess({ 'x-forwarded-for': '3.3.3.3, 9.9.9.9' })).toBe(REFUSAL.wrongKey);
    expect(await guess({ 'x-forwarded-for': '4.4.4.4, 9.9.9.9' })).toBe(REFUSAL.tooManyAttempts);
    expect(await guess({ 'x-forwarded-for': '8.8.8.8' })).toBe(REFUSAL.wrongKey);
    OfficeRoom.addressHeader = undefined;
  });

  it('refuses one person too many, and never opens a second office', async () => {
    for (let person = 0; person < MAX_PEOPLE; person += 1) await enter(`P${person}`);
    await expect(enter('Late')).rejects.toBeDefined();
    const client = new Client(`http://localhost:${PORT}`);
    await expect(client.create(ROOM_NAME, { key: KEY, character: { name: 'Eva', look: DEFAULT_LOOK } })).rejects.toBeDefined();
  }, 20_000);
});

describe('in the office', () => {
  it('shares a possible move and corrects an impossible one', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    const corrections: ServerMessages['correct'][] = [];
    ana.onMessage('correct', (payload: ServerMessages['correct']) => corrections.push(payload));
    const { x, y } = me(ana);
    ana.send('move', { x: x + 5, y });
    await vi.waitFor(() => expect(luis.state.people.get(ana.sessionId)?.x).toBe(x + 5));
    ana.send('move', { x: 900, y: 600 });
    await vi.waitFor(() => expect(corrections).toEqual([{ x: x + 5, y }]));
    expect(me(ana).x).toBe(x + 5);
  });

  it('shares emotes and the scared duck, and limits a burst of emotes', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    const heard: unknown[] = [];
    luis.onMessage('emote', (payload: unknown) => heard.push(payload));
    const quacks = vi.fn();
    luis.onMessage('duck', quacks);
    for (let time = 0; time < 5; time += 1) ana.send('emote', { emote: 'heart' });
    ana.send('pokeDuck', {});
    await vi.waitFor(() => expect(quacks).toHaveBeenCalledWith({ action: 'quack' }));
    expect(heard).toEqual([{ id: ana.sessionId, emote: 'heart' }]);
  });

  it('changes the character of someone who is already in', async () => {
    const ana = await enter();
    ana.send('character', { name: 'Ana P.', look: { ...DEFAULT_LOOK, skin: 'green' } });
    await vi.waitFor(() => expect(me(ana).name).toBe('Ana P.'));
    expect(JSON.parse(me(ana).look).skin).toBe('green');
  });

  it('keeps the place of a lost connection and gives it back', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    const seen = () => luis.state.people.get(ana.sessionId);
    ana.reconnection.minUptime = 0;
    const back = new Promise<void>((resolve) => ana.onReconnect(() => resolve()));
    ana.connection.close(4010);
    await vi.waitFor(() => expect(seen()?.online).toBe(false));
    await back;
    await vi.waitFor(() => expect(seen()?.online).toBe(true));
  }, 15_000);

  it('removes at once someone who sends nonsense', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(luis.state.people.size).toBe(2));
    ana.send('move', { x: 'left' });
    await vi.waitFor(() => expect(luis.state.people.size).toBe(1));
  });

  it('removes someone who leaves', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(luis.state.people.size).toBe(2));
    await open.splice(open.indexOf(ana), 1)[0].leave();
    await vi.waitFor(() => expect(luis.state.people.size).toBe(1));
  });
});

/** Sends a request about the role and waits for the answer. */
function ask(room: Office, type: 'claimFacilitator' | 'handOverFacilitator' | 'dropFacilitator', payload: object = {}): Promise<FacilitatorAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('facilitatorAnswer', (answer: FacilitatorAnswer) => {
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}

const claim = (room: Office, key = FACILITATOR_KEY) => ask(room, 'claimFacilitator', { key });
const holder = (room: Office) => room.state.facilitator;
/** The office is shared by every test, so one test waits for the role that the last one left behind. */
const vacant = (room: Office) => vi.waitFor(() => expect(holder(room)).toBe(''));

describe('the facilitator role', () => {
  it('is vacant when somebody enters, and a wrong key does not give it', async () => {
    const ana = await enter();
    await vacant(ana);
    expect(await claim(ana, 'ganso')).toEqual({ action: 'claim', ok: false, code: REFUSAL.wrongKey });
    expect(holder(ana)).toBe('');
  });

  it('is not given for the key of the team', async () => {
    const ana = await enter();
    await vacant(ana);
    expect(await claim(ana, KEY)).toMatchObject({ ok: false, code: REFUSAL.wrongKey });
  });

  it('stops listening to an address that keeps failing, even with the right key', async () => {
    OfficeRoom.facilitatorLimiter = new AttemptLimiter(2);
    const ana = await enter();
    await vacant(ana);
    expect(await claim(ana, 'a')).toMatchObject({ code: REFUSAL.wrongKey });
    expect(await claim(ana, 'b')).toMatchObject({ code: REFUSAL.wrongKey });
    expect(await claim(ana)).toEqual({ action: 'claim', ok: false, code: REFUSAL.tooManyAttempts });
    expect(holder(ana)).toBe('');
  });

  it('counts failed keys apart from the ones of the team', async () => {
    const ana = await enter();
    await vacant(ana);
    OfficeRoom.limiter = new AttemptLimiter(1);
    await expect(enter('Eva', 'ganso')).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    await expect(enter('Eva')).rejects.toMatchObject({ code: REFUSAL.tooManyAttempts });
    expect(await claim(ana)).toEqual({ action: 'claim', ok: true });
  });

  it('counts failures by the address that the proxy wrote when the person entered', async () => {
    OfficeRoom.addressHeader = 'x-real-ip';
    try {
      const reserve = async (address: string) => {
        const body = JSON.stringify({ key: KEY, character: { name: 'Eva', look: DEFAULT_LOOK } });
        const answer = await fetch(`http://localhost:${PORT}/matchmake/join/${ROOM_NAME}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': address }, body });
        const room = (await new Client(`http://localhost:${PORT}`).consumeSeatReservation((await answer.json()) as Parameters<Client['consumeSeatReservation']>[0], OfficeRoomState)) as unknown as Office;
        for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer']) room.onMessage(type, () => {});
        open.push(room);
        return room;
      };
      OfficeRoom.facilitatorLimiter = new AttemptLimiter(1);
      const first = await reserve('1.1.1.1');
      await vacant(first);
      expect(await claim(first, 'ganso')).toMatchObject({ code: REFUSAL.wrongKey });
      const second = await reserve('2.2.2.2');
      expect(await claim(second, 'ganso')).toMatchObject({ code: REFUSAL.wrongKey });
      expect(await claim(first)).toMatchObject({ code: REFUSAL.tooManyAttempts });
    } finally {
      OfficeRoom.addressHeader = undefined;
    }
  });

  it('is given for the right key, and everybody sees who holds it', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    expect(await claim(ana)).toEqual({ action: 'claim', ok: true });
    await vi.waitFor(() => expect(holder(luis)).toBe(ana.sessionId));
    expect(holder(ana)).toBe(ana.sessionId);
  });

  it('is held by one person only', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    expect(await claim(ana)).toMatchObject({ ok: true });
    expect(await claim(luis)).toEqual({ action: 'claim', ok: false, code: REFUSAL.taken });
    expect(await claim(ana)).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(holder(luis)).toBe(ana.sessionId));
  });

  it('is given to only one of two people who ask at the same time', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    const answers = await Promise.all([claim(ana), claim(luis)]);
    expect(answers.filter((answer) => answer.ok)).toHaveLength(1);
    expect(answers.find((answer) => !answer.ok)).toMatchObject({ code: REFUSAL.taken });
    await vi.waitFor(() => expect(holder(ana)).toBe(answers[0]!.ok ? ana.sessionId : luis.sessionId));
  });

  it('passes to someone who is in the room', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    expect(await ask(ana, 'handOverFacilitator', { to: luis.sessionId })).toEqual({ action: 'handOver', ok: true });
    await vi.waitFor(() => expect(holder(ana)).toBe(luis.sessionId));
    // The new holder can pass it on, and the old one cannot.
    expect(await ask(ana, 'handOverFacilitator', { to: ana.sessionId })).toMatchObject({ ok: false, code: REFUSAL.notFacilitator });
    expect(await ask(luis, 'handOverFacilitator', { to: ana.sessionId })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(holder(luis)).toBe(ana.sessionId));
  });

  it('does not pass to someone who is not in the room, or to oneself', async () => {
    const ana = await enter();
    await vacant(ana);
    await claim(ana);
    expect(await ask(ana, 'handOverFacilitator', { to: 'nobody' })).toEqual({ action: 'handOver', ok: false, code: REFUSAL.absent });
    expect(await ask(ana, 'handOverFacilitator', { to: ana.sessionId })).toMatchObject({ ok: false, code: REFUSAL.invalid });
    await vi.waitFor(() => expect(holder(ana)).toBe(ana.sessionId));
  });

  it('does not pass to someone whose connection is lost', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    luis.reconnection.minUptime = 0;
    const back = new Promise<void>((resolve) => luis.onReconnect(() => resolve()));
    luis.connection.close(4010);
    await vi.waitFor(() => expect(ana.state.people.get(luis.sessionId)?.online).toBe(false));
    expect(await ask(ana, 'handOverFacilitator', { to: luis.sessionId })).toMatchObject({ ok: false, code: REFUSAL.absent });
    await vi.waitFor(() => expect(holder(ana)).toBe(ana.sessionId));
    await back;
  }, 15_000);

  it('cannot be given by someone who does not hold it', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    expect(await ask(luis, 'handOverFacilitator', { to: luis.sessionId })).toEqual({ action: 'handOver', ok: false, code: REFUSAL.notFacilitator });
    expect(await ask(luis, 'dropFacilitator')).toMatchObject({ ok: false, code: REFUSAL.notFacilitator });
    await vi.waitFor(() => expect(holder(luis)).toBe(ana.sessionId));
  });

  it('is left vacant by the facilitator, and anyone with the key can take it', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    expect(await ask(ana, 'dropFacilitator')).toEqual({ action: 'drop', ok: true });
    await vi.waitFor(() => expect(holder(luis)).toBe(''));
    expect(await claim(luis)).toMatchObject({ ok: true });
  });

  it('becomes vacant when the facilitator leaves', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(holder(luis)).toBe(ana.sessionId));
    await open.splice(open.indexOf(ana), 1)[0]!.leave();
    await vi.waitFor(() => expect(holder(luis)).toBe(''));
    expect(await claim(luis)).toMatchObject({ ok: true });
  });

  it('is kept while the connection of the facilitator is lost, and returns with it', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    ana.reconnection.minUptime = 0;
    const back = new Promise<void>((resolve) => ana.onReconnect(() => resolve()));
    ana.connection.close(4010);
    await vi.waitFor(() => expect(luis.state.people.get(ana.sessionId)?.online).toBe(false));
    expect(holder(luis)).toBe(ana.sessionId);
    expect(await claim(luis)).toMatchObject({ ok: false, code: REFUSAL.taken });
    await back;
    expect(holder(luis)).toBe(ana.sessionId);
  }, 15_000);

  it('removes at once someone who sends a malformed request about it', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(luis.state.people.size).toBe(2));
    ana.send('handOverFacilitator', { to: 42 });
    await vi.waitFor(() => expect(luis.state.people.size).toBe(1));
  });
});
