import { readFileSync } from 'node:fs';
import type { Server } from '@colyseus/core';
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_LOOK, MAX_PEOPLE, OfficeRoomState, REFUSAL, ROOM_NAME, type ServerMessages } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { startServer } from './createServer.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_671;
const KEY = 'patito';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
const open: Office[] = [];

beforeAll(async () => {
  server = await startServer(PORT, await hashKey(KEY));
});
afterAll(() => server.gracefullyShutdown(false));
beforeEach(() => {
  OfficeRoom.limiter = new AttemptLimiter();
});
afterEach(async () => {
  await Promise.all(open.splice(0).map((room) => room.leave()));
});

async function enter(name = 'Ana', key = KEY, look: object = DEFAULT_LOOK): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key, character: { name, look } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['correct', 'emote', 'duck']) room.onMessage(type, () => {});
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
