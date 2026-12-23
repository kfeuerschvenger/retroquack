import { readFileSync } from 'node:fs';
import { matchMaker, type Server } from '@colyseus/core';
import { Client, type Room } from '@colyseus/sdk';
import { DEFAULT_LOOK, MAX_PEOPLE, OfficeRoomState, REFUSAL, ROOM_NAME, textDocument, type FacilitatorAnswer, type MarksUpdate, type Phase, type RetroAnswer, type ServerMessages } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { createOfficeDeps, startServer } from './createServer.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import type { RetroDirector } from './RetroDirector.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_671;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let deps: OfficeDeps;
const open: Office[] = [];

beforeAll(async () => {
  // The database lives in memory, so no test touches the data folder.
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) };
  deps = createOfficeDeps(keys, storage);
  server = await startServer(PORT, keys, storage, undefined, deps);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});
beforeEach(() => {
  deps.limiter = new AttemptLimiter();
  deps.facilitatorLimiter = new AttemptLimiter(5);
});
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  // The server finishes with the people that left a moment later, and the next test must start with an empty office.
  if (roomId) {await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));}
  // Taking the role opens a retro that outlives the person, so the next test would find it open.
  const director = roomId ? (matchMaker.getLocalRoomById(roomId) as unknown as { director?: RetroDirector } | undefined)?.director : undefined;
  while (director?.isOpen) {
    if (director.phase === 'closing') {director.close();}
    else {director.move(director.phase!, 'next');}
  }
});

async function enter(name = 'Ana', key = KEY, look: object = DEFAULT_LOOK): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key, character: { name, look } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock']) {room.onMessage(type, () => {});}
  listenToMarks(room);
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

/** Every `marks` message that each connection received. */
const received = new WeakMap<Office, MarksUpdate[]>();
function listenToMarks(room: Office): void {
  const updates: MarksUpdate[] = [];
  received.set(room, updates);
  room.onMessage('marks', (update: MarksUpdate) => updates.push(update));
}
const lastMarks = (room: Office) => received.get(room)!.at(-1);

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
    deps.limiter = new AttemptLimiter(2);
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
    deps.limiter = new AttemptLimiter(1);
    expect(await guess({ 'x-real-ip': '1.1.1.1' })).toBe(REFUSAL.wrongKey);
    expect(await guess({ 'x-real-ip': '2.2.2.2' })).toBe(REFUSAL.tooManyAttempts);
    deps.addressHeader = 'x-forwarded-for';
    expect(await guess({ 'x-forwarded-for': '3.3.3.3, 9.9.9.9' })).toBe(REFUSAL.wrongKey);
    expect(await guess({ 'x-forwarded-for': '4.4.4.4, 9.9.9.9' })).toBe(REFUSAL.tooManyAttempts);
    expect(await guess({ 'x-forwarded-for': '8.8.8.8' })).toBe(REFUSAL.wrongKey);
    deps.addressHeader = undefined;
  });

  it('refuses one person too many, and never opens a second office', async () => {
    for (let person = 0; person < MAX_PEOPLE; person += 1) {await enter(`P${person}`);}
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
    for (let time = 0; time < 5; time += 1) {ana.send('emote', { emote: 'heart' });}
    ana.send('pokeDuck', { id: 'resident' });
    await vi.waitFor(() => expect(quacks).toHaveBeenCalledWith({ id: 'resident', action: 'quack' }));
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
/** The office is shared by every test, so one test waits for the role and the retro that the last one left behind. The state of a new connection can be up to one patch behind the room, so it may still show a retro that the last test closed. */
const vacant = (room: Office) =>
  vi.waitFor(() => {
    expect(holder(room)).toBe('');
    expect(room.state.retro.id).toBe('');
  });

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
    deps.facilitatorLimiter = new AttemptLimiter(2);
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
    deps.limiter = new AttemptLimiter(1);
    await expect(enter('Eva', 'ganso')).rejects.toMatchObject({ code: REFUSAL.wrongKey });
    await expect(enter('Eva')).rejects.toMatchObject({ code: REFUSAL.tooManyAttempts });
    expect(await claim(ana)).toEqual({ action: 'claim', ok: true });
  });

  it('counts failures by the address that the proxy wrote when the person entered', async () => {
    deps.addressHeader = 'x-real-ip';
    try {
      const reserve = async (address: string) => {
        const body = JSON.stringify({ key: KEY, character: { name: 'Eva', look: DEFAULT_LOOK } });
        const answer = await fetch(`http://localhost:${PORT}/matchmake/join/${ROOM_NAME}`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-real-ip': address }, body });
        const room = (await new Client(`http://localhost:${PORT}`).consumeSeatReservation((await answer.json()) as Parameters<Client['consumeSeatReservation']>[0], OfficeRoomState)) as unknown as Office;
        for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock']) {room.onMessage(type, () => {});}
        listenToMarks(room);
        open.push(room);
        return room;
      };
      deps.facilitatorLimiter = new AttemptLimiter(1);
      const first = await reserve('1.1.1.1');
      await vacant(first);
      expect(await claim(first, 'ganso')).toMatchObject({ code: REFUSAL.wrongKey });
      const second = await reserve('2.2.2.2');
      expect(await claim(second, 'ganso')).toMatchObject({ code: REFUSAL.wrongKey });
      expect(await claim(first)).toMatchObject({ code: REFUSAL.tooManyAttempts });
    } finally {
      deps.addressHeader = undefined;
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

/** Sends a request about the retro and waits for the answer. */
function retroAsk(room: Office, type: string, payload: object = {}): Promise<RetroAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('retroAnswer', (answer: RetroAnswer) => {
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}

const retro = (room: Office) => room.state.retro;
const move = (room: Office, from: Phase, direction: 'next' | 'back' = 'next') => retroAsk(room, 'moveRetro', { from, direction });

/** Closes the open retro from the phase it is in, so that the next test starts without one. */
async function finish(facilitator: Office): Promise<void> {
  const phases: Phase[] = ['waiting', 'writing', 'reveal', 'discussion', 'closing'];
  // The phase in the state may be a patch behind the last answer, so every move is asked and those that do not apply are refused.
  for (const from of phases) {await move(facilitator, from);}
  await retroAsk(facilitator, 'closeRetro');
  await vi.waitFor(() => expect(retro(facilitator).id).toBe(''));
}

describe('the retro', () => {
  it('refuses everything about it to someone who does not facilitate', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    const refused = { ok: false, code: REFUSAL.notFacilitator };
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    expect(await retroAsk(luis, 'createRetro', { title: textDocument('Retro') })).toMatchObject({ action: 'create', ...refused });
    expect(await retroAsk(luis, 'editRetro', { title: textDocument('Otra'), subtitle: null, sprint: 3 })).toMatchObject({ action: 'edit', ...refused });
    expect(retro(ana).title).toBe('Retro');
    expect(await retroAsk(ana, 'createRetro', { title: textDocument('Retro') })).toEqual({ action: 'create', ok: false, code: REFUSAL.conflict });
    expect(await move(luis, 'waiting')).toMatchObject({ action: 'move', ...refused });
    expect(await retroAsk(luis, 'closeRetro')).toMatchObject({ action: 'close', ...refused });
    expect(await retroAsk(luis, 'startTimer', { minutes: 5 })).toMatchObject({ action: 'timer', ...refused });
    expect(await retroAsk(luis, 'addTime', { minutes: 5 })).toMatchObject(refused);
    expect(await retroAsk(luis, 'stopTimer')).toMatchObject(refused);
    expect(retro(ana).phase).toBe('waiting');
    await move(ana, 'waiting');
    await move(ana, 'writing');
    await move(ana, 'reveal');
    await move(ana, 'discussion');
    expect(await retroAsk(ana, 'closeRetro')).toMatchObject({ ok: true });
  });

  it('walks a retro through every phase, shared with everybody, and opens the next one after closing', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis)).toMatchObject({ title: 'Retro', subtitle: '', phase: 'waiting' }));
    expect(await retroAsk(ana, 'editRetro', { title: textDocument('  Retro   del estanque '), subtitle: textDocument('Patos'), sprint: 12 })).toEqual({ action: 'edit', ok: true });
    expect(await retroAsk(ana, 'createRetro', { title: textDocument('Otra') })).toEqual({ action: 'create', ok: false, code: REFUSAL.conflict });
    await vi.waitFor(() => expect(retro(luis)).toMatchObject({ title: 'Retro del estanque', subtitle: 'Patos', sprint: 12, phase: 'waiting' }));

    const late = await enter('Eva');
    await vi.waitFor(() => expect(retro(late).title).toBe('Retro del estanque'));

    expect(await move(ana, 'waiting')).toMatchObject({ ok: true });
    expect(await move(ana, 'waiting')).toMatchObject({ ok: false, code: REFUSAL.conflict });
    expect(await retroAsk(ana, 'editRetro', { title: textDocument('Tarde'), subtitle: null, sprint: 13 })).toEqual({ action: 'edit', ok: false, code: REFUSAL.conflict });
    await vi.waitFor(() => expect(retro(luis).phase).toBe('writing'));
    expect(await retroAsk(ana, 'startTimer', { minutes: 10 })).toEqual({ action: 'timer', ok: true });
    await vi.waitFor(() => expect(retro(luis).timerEndsAt).toBeGreaterThan(Date.now()));
    luis.send('markReady', { mark: 'ready' });
    await vi.waitFor(() => expect(retro(luis).readyCount).toBe(1));
    await vi.waitFor(() => expect(lastMarks(ana)).toEqual({ mine: null, ready: [luis.sessionId], more: [] }));
    expect(lastMarks(luis)).toEqual({ mine: 'ready' });
    expect(await move(ana, 'writing')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(retro(luis).readyCount).toBe(0));
    await vi.waitFor(() => expect(lastMarks(luis)).toEqual({ mine: null }));
    expect(retro(luis).timerEndsAt).toBe(0);
    expect(await move(ana, 'reveal')).toMatchObject({ ok: true });
    expect(await move(ana, 'discussion', 'back')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(retro(luis).phase).toBe('reveal'));
    await move(ana, 'reveal');
    await move(ana, 'discussion');
    expect(await retroAsk(ana, 'closeRetro')).toEqual({ action: 'close', ok: true });
    await vi.waitFor(() => expect(retro(luis)).toMatchObject({ id: '', phase: '', nextSprint: 13 }));
    expect(await retroAsk(ana, 'createRetro', { title: textDocument('Siguiente') })).toEqual({ action: 'create', ok: true });
    await vi.waitFor(() => expect(retro(luis).sprint).toBe(13));
    expect(retro(luis).phase).toBe('waiting');
    for (const from of ['waiting', 'writing', 'reveal', 'discussion'] as const) {await move(ana, from);}
    await retroAsk(ana, 'closeRetro');
    await vi.waitFor(() => expect(retro(luis).id).toBe(''));
  });

  it('opens a retro in waiting when somebody takes the role, and leaves an open one as it is', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    expect(retro(ana).id).toBe('');
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis)).toMatchObject({ phase: 'waiting', title: 'Retro' }));
    expect(retro(luis).sprint).toBeGreaterThan(0);
    const { id } = retro(luis);
    expect(storage.retros.list().filter(({ closedAt }) => closedAt === null)).toHaveLength(1);
    const count = storage.retros.list().length;

    // Handing the role over, dropping it and taking it again opens nothing.
    expect(await ask(ana, 'dropFacilitator')).toEqual({ action: 'drop', ok: true });
    expect(await claim(luis)).toEqual({ action: 'claim', ok: true });
    expect(retro(luis).id).toBe(id);
    expect(storage.retros.list()).toHaveLength(count);

    expect(await move(luis, 'waiting')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(retro(ana).phase).toBe('writing'));
    expect(await move(luis, 'writing', 'back')).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(retro(ana).phase).toBe('waiting'));
    await finish(luis);
  });

  it('discards a waiting retro for the facilitator only, who keeps the role and can open another', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    const count = storage.retros.list().length;
    expect(await retroAsk(luis, 'discardRetro')).toMatchObject({ action: 'discard', ok: false, code: REFUSAL.notFacilitator });
    expect(await retroAsk(ana, 'discardRetro')).toEqual({ action: 'discard', ok: true });
    await vi.waitFor(() => expect(retro(luis).id).toBe(''));
    expect(storage.retros.list()).toHaveLength(count - 1);
    expect(holder(luis)).toBe(ana.sessionId);
    expect(await retroAsk(ana, 'discardRetro')).toMatchObject({ ok: false, code: REFUSAL.absent });
    expect(await retroAsk(ana, 'createRetro')).toEqual({ action: 'create', ok: true });
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    await move(ana, 'waiting');
    expect(await retroAsk(ana, 'discardRetro')).toMatchObject({ ok: false, code: REFUSAL.conflict });
    await finish(ana);
  });

  it('takes the role even when no retro could be opened, and says so', async () => {
    const ana = await enter();
    await vacant(ana);
    const director = (matchMaker.getLocalRoomById(ana.roomId) as unknown as { director: RetroDirector }).director;
    const create = vi.spyOn(director, 'create').mockReturnValue(REFUSAL.unavailable);
    const error = vi.spyOn(console, 'error').mockImplementation(() => {});
    try {
      expect(await claim(ana)).toEqual({ action: 'claim', ok: true, retroFailed: true });
      expect(retro(ana).id).toBe('');
      expect(error).toHaveBeenCalledOnce();
      expect(String(error.mock.calls[0]?.[0])).not.toContain('Ana');
    } finally {
      create.mockRestore();
      error.mockRestore();
    }
    expect(await retroAsk(ana, 'createRetro')).toEqual({ action: 'create', ok: true });
    await finish(ana);
  });

  it('gives no ready mark while the retro waits', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    luis.send('markReady', { mark: 'ready' });
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(retro(ana)).toMatchObject({ readyCount: 0, moreCount: 0 });
    expect(await retroAsk(ana, 'startTimer', { minutes: 5 })).toEqual({ action: 'timer', ok: false, code: REFUSAL.conflict });
    await finish(ana);
  });

  it('gives everybody the counts of the marks and only the facilitator the names behind them', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    const eva = await enter('Eva');
    await vacant(ana);
    await claim(ana);
    await move(ana, 'waiting');
    await vi.waitFor(() => expect(retro(eva).phase).toBe('writing'));
    luis.send('markReady', { mark: 'more' });
    await vi.waitFor(() => expect(lastMarks(ana)).toEqual({ mine: null, ready: [], more: [luis.sessionId] }));
    await vi.waitFor(() => expect([retro(eva).readyCount, retro(eva).moreCount]).toEqual([0, 1]));
    eva.send('markReady', { mark: 'ready' });
    await vi.waitFor(() => expect(lastMarks(ana)?.ready).toEqual([eva.sessionId]));

    // The state that everybody shares holds no name behind a mark, and a person is only told their own.
    expect(JSON.stringify(luis.state.toJSON())).not.toContain('"ready"');
    for (const other of [luis, eva]) {
      for (const update of received.get(other)!) {expect(update).not.toHaveProperty('ready');}
      for (const update of received.get(other)!) {expect(update).not.toHaveProperty('more');}
    }
    expect(lastMarks(luis)).toEqual({ mine: 'more' });
    expect(lastMarks(eva)).toEqual({ mine: 'ready' });

    // The names follow the role: the new facilitator gets them, and the previous one stops getting them.
    expect(await ask(ana, 'handOverFacilitator', { to: luis.sessionId })).toEqual({ action: 'handOver', ok: true });
    await vi.waitFor(() => expect(lastMarks(luis)).toEqual({ mine: 'more', ready: [eva.sessionId], more: [luis.sessionId] }));
    await vi.waitFor(() => expect(lastMarks(ana)).toEqual({ mine: null }));
    expect(received.get(eva)!.some((update) => 'ready' in update)).toBe(false);
    await finish(luis);
  });

  it('answers a burst of clock requests once, and ignores marks that come too soon after the last one', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await move(ana, 'waiting');
    const times: number[] = [];
    ana.onMessage('clock', ({ now }: ServerMessages['clock']) => times.push(now));
    for (let count = 0; count < 5; count += 1) {ana.send('clock', {});}
    luis.send('markReady', { mark: 'ready' });
    luis.send('markReady', { mark: 'more' });
    await vi.waitFor(() => expect(retro(ana).readyCount).toBe(1));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(times).toHaveLength(1);
    expect(retro(ana)).toMatchObject({ readyCount: 1, moreCount: 0 });
    await finish(ana);
  });

  it('removes at once someone who sends a title that is too long or a duration out of bounds', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    const eva = await enter('Eva');
    await vi.waitFor(() => expect(luis.state.people.size).toBe(3));
    ana.send('createRetro', { title: textDocument('x'.repeat(500)) });
    await vi.waitFor(() => expect(luis.state.people.size).toBe(2));
    eva.send('startTimer', { minutes: 5000 });
    await vi.waitFor(() => expect(luis.state.people.size).toBe(1));
    expect(retro(luis).id).toBe('');
  });

  it('lets only the facilitator expand a region, shares it with everybody, and shows it to someone who arrives later', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    expect(await retroAsk(luis, 'expandRegion', { region: 'ideas' })).toEqual({ action: 'expand', ok: false, code: REFUSAL.notFacilitator });
    expect(retro(ana).expanded).toBe('');
    expect(await retroAsk(ana, 'expandRegion', { region: 'ideas' })).toEqual({ action: 'expand', ok: true });
    await vi.waitFor(() => expect(retro(luis).expanded).toBe('ideas'));
    const late = await enter('Eva');
    await vi.waitFor(() => expect(retro(late).expanded).toBe('ideas'));
    expect(await retroAsk(ana, 'expandRegion', { region: null })).toEqual({ action: 'expand', ok: true });
    await vi.waitFor(() => expect(retro(late).expanded).toBe(''));
    await finish(ana);
  });

  it('puts the whole board back in view when the role is handed over, dropped or lost', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vacant(ana);
    await claim(ana);
    await vi.waitFor(() => expect(retro(luis).phase).toBe('waiting'));
    await retroAsk(ana, 'expandRegion', { region: 'well' });
    await vi.waitFor(() => expect(retro(luis).expanded).toBe('well'));
    expect(await ask(ana, 'handOverFacilitator', { to: luis.sessionId })).toEqual({ action: 'handOver', ok: true });
    await vi.waitFor(() => expect(retro(ana).expanded).toBe(''));
    await retroAsk(luis, 'expandRegion', { region: 'badly' });
    await vi.waitFor(() => expect(retro(ana).expanded).toBe('badly'));
    expect(await ask(luis, 'dropFacilitator')).toEqual({ action: 'drop', ok: true });
    await vi.waitFor(() => expect(retro(ana).expanded).toBe(''));
    await claim(ana);
    await retroAsk(ana, 'expandRegion', { region: 'ideas' });
    await vi.waitFor(() => expect(retro(luis).expanded).toBe('ideas'));
    await ana.leave();
    await vi.waitFor(() => expect(holder(luis)).toBe(''));
    expect(retro(luis).expanded).toBe('');
    const next = await enter('Eva');
    await claim(next);
    await finish(next);
  });

  it('removes at once someone who expands a region that does not exist', async () => {
    const ana = await enter();
    const luis = await enter('Luis');
    await vi.waitFor(() => expect(ana.state.people.size).toBe(2));
    luis.send('expandRegion', { region: 'elsewhere' });
    await vi.waitFor(() => expect(ana.state.people.size).toBe(1));
  });

  it('tells the time of the server', async () => {
    const ana = await enter();
    const answer = new Promise<ServerMessages['clock']>((resolve) => ana.onMessage('clock', resolve));
    const before = Date.now();
    ana.send('clock', {});
    expect((await answer).now).toBeGreaterThanOrEqual(before - 5);
  });
});
