import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, FEEDBACK_PAGE, OfficeRoomState, ROOM_NAME, type FeedbackAnswer, type FeedbackPage } from '@retroquack/shared';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { createOfficeDeps, startServer } from './createServer.ts';
import { FeedbackLimiter } from './FeedbackLimiter.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { databasePath } from './storage/dataDir.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';
import { APP_VERSION } from './version.ts';

const PORT = 25_676;
const KEY = 'patito';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let deps: OfficeDeps;
let folder: string;
const open: Office[] = [];

beforeAll(async () => {
  folder = mkdtempSync(join(tmpdir(), 'retroquack-feedback-room-'));
  storage = openStorage(databasePath(folder));
  const keys = { team: await hashKey(KEY), facilitator: await hashKey('capitan') };
  deps = createOfficeDeps(keys, storage);
  server = await startServer(PORT, keys, storage, undefined, deps);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
  rmSync(folder, { recursive: true, force: true });
});
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  if (roomId) {await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));}
  deps.feedbackLimiter = new FeedbackLimiter();
  deps.storage = storage;
});

async function enter(name: string): Promise<Office> {
  const room = (await new Client(`http://localhost:${PORT}`).join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

function send(room: Office, payload: object): Promise<FeedbackAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('feedbackAnswer', (answer: FeedbackAnswer) => {
      stop();
      resolve(answer);
    });
    room.send('sendFeedback', payload);
  });
}

function ask(room: Office, before: number | null): Promise<FeedbackPage> {
  return new Promise((resolve) => {
    const stop = room.onMessage('feedbackList', (page: FeedbackPage) => {
      if (page.before !== before) {return;}
      stop();
      resolve(page);
    });
    room.send('requestFeedback', { before });
  });
}

/** What the database holds, read through another connection. */
function rows(): Record<string, unknown>[] {
  const db = new DatabaseSync(databasePath(folder), { readOnly: true });
  try {
    return db.prepare('SELECT * FROM feedback ORDER BY id').all() as Record<string, unknown>[];
  } finally {
    db.close();
  }
}

describe('the list of opinions', () => {
  it('pages from the newest, 20 at a time, to anybody in the office and with nothing but the five fields', async () => {
    for (let n = 1; n <= 25; n += 1) {storage.feedback.add({ text: `Opinión ${n}`, name: n % 2 ? 'Ana' : null, version: '0.13.0' });}
    const reader = await enter('Luis');
    const first = await ask(reader, null);
    if (!first.ok) {throw new Error('The first page was refused');}
    expect(first.opinions).toHaveLength(FEEDBACK_PAGE);
    expect(first.more).toBe(true);
    const ids = first.opinions.map((opinion) => opinion.id);
    expect(ids).toEqual([...ids].sort((a, b) => b - a));
    expect(first.opinions[0]!.text).toMatch(/^Opinión /);
    for (const opinion of first.opinions) {expect(Object.keys(opinion).sort()).toEqual(['createdAt', 'id', 'name', 'text', 'version']);}

    await new Promise((resolve) => setTimeout(resolve, 350));
    const second = await ask(reader, ids.at(-1)!);
    if (!second.ok) {throw new Error('The second page was refused');}
    expect(second.opinions.every((opinion) => opinion.id < ids.at(-1)!)).toBe(true);
    expect(new Set([...ids, ...second.opinions.map((opinion) => opinion.id)]).size).toBe(ids.length + second.opinions.length);
    // The second page holds the rest of what the table had before this file's other tests added theirs, and it ends the list.
    expect(second.more).toBe(false);
  });

  it('answers a request that comes too soon with the throttled answer, which says which request it was', async () => {
    const reader = await enter('Eva');
    const [one, two] = await Promise.all([ask(reader, null), ask(reader, 1_000_000)]);
    expect(one.ok).toBe(true);
    expect(two).toEqual({ ok: false, before: 1_000_000, reason: 'throttled' });
  });

  it('is reached through the room only: nothing over HTTP serves an opinion, and a guest with the wrong key never gets in', async () => {
    storage.feedback.add({ text: 'Texto que no sale por HTTP', name: null, version: '0.13.0' });
    for (const path of ['/feedback', '/api/feedback', '/opinions', '/feedback.json']) {
      const response = await fetch(`http://localhost:${PORT}${path}`);
      expect(await response.text()).not.toContain('Texto que no sale por HTTP');
    }
    await expect(new Client(`http://localhost:${PORT}`).join(ROOM_NAME, { key: 'incorrecta', character: { name: 'Intruso', look: DEFAULT_LOOK } }, OfficeRoomState)).rejects.toMatchObject({ code: 401 });
  });
});

describe('the suggestion box', () => {
  it('keeps an opinion with the version of the app, and nothing that says who sent it', async () => {
    const before = rows().length;
    const room = await enter('Ana Pato');
    const answer = await send(room, { text: '  Me encanta el pato.\n\nGracias.  ', name: ' Ana ' });
    // The sender gets the opinion back as stored, to see it on the list.
    expect(answer).toMatchObject({ action: 'send', ok: true, opinion: { text: 'Me encanta el pato.\n\nGracias.', name: 'Ana', version: APP_VERSION } });
    const kept = rows().slice(before);
    expect(kept).toHaveLength(1);
    expect(kept[0]).toMatchObject({ version: APP_VERSION, text: 'Me encanta el pato.\n\nGracias.', name: 'Ana' });
    expect(Object.keys(kept[0]!).sort()).toEqual(['created_at', 'id', 'name', 'text', 'version']);
    // Nothing in the row can be tied back to the connection or the character.
    const everything = JSON.stringify(kept[0]);
    expect(everything).not.toContain(room.sessionId);
    expect(everything).not.toContain('Ana Pato');
    expect(everything).not.toMatch(/127\.0\.0\.1|::1|localhost|everybody/);
  });

  it('stores an opinion without a name as an anonymous one', async () => {
    const before = rows().length;
    const room = await enter('Luis');
    expect(await send(room, { text: 'Falta un modo oscuro.', name: '   ' })).toMatchObject({ ok: true, opinion: { name: null } });
    expect(rows().slice(before)[0]).toMatchObject({ name: null });
  });

  it('works in any phase, also without a retro, and for people who do not facilitate', async () => {
    const room = await enter('Eva');
    expect(room.state.retro.phase).toBe('');
    expect(await send(room, { text: 'Sin retro, igual opino.', name: '' })).toMatchObject({ ok: true });
  });

  it('asks a connection to wait before sending a second opinion', async () => {
    const before = rows().length;
    const room = await enter('Ana');
    expect(await send(room, { text: 'Primera.', name: '' })).toMatchObject({ ok: true });
    expect(await send(room, { text: 'Segunda.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'throttled' });
    expect(rows()).toHaveLength(before + 1);
  });

  it('stops an address once it reaches its share of the day, whichever connection it uses', async () => {
    deps.feedbackLimiter = new FeedbackLimiter(2);
    const [one, two, three] = [await enter('Uno'), await enter('Dos'), await enter('Tres')];
    expect(await send(one, { text: 'Uno.', name: '' })).toMatchObject({ ok: true });
    expect(await send(two, { text: 'Dos.', name: '' })).toMatchObject({ ok: true });
    expect(await send(three, { text: 'Tres.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'daily' });
  });

  it('refuses politely when the table is full, and when there is no storage', async () => {
    const room = await enter('Ana');
    deps.storage = Object.assign(Object.create(storage) as Storage, { feedback: { add: () => false } });
    expect(await send(room, { text: 'Lleno.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'full' });
    deps.feedbackLimiter = new FeedbackLimiter();
    deps.storage = undefined;
    const other = await enter('Eva');
    expect(await send(other, { text: 'Sin disco.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'unavailable' });
  });

  it('does not spend the wait or the place in the day on an opinion that was refused for being full or for a failing disk', async () => {
    deps.feedbackLimiter = new FeedbackLimiter(1);
    const room = await enter('Ana');
    const page = () => ({ opinions: [], more: false });
    const full = { add: () => null, page };
    const failing = { add: () => { throw new Error('disk'); }, page };
    const logged = vi.spyOn(console, 'error').mockImplementation(() => {});
    deps.storage = Object.assign(Object.create(storage) as Storage, { feedback: full });
    expect(await send(room, { text: 'No entra.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'full' });
    deps.storage = Object.assign(Object.create(storage) as Storage, { feedback: failing });
    expect(await send(room, { text: 'No entra.', name: '' })).toEqual({ action: 'send', ok: false, reason: 'unavailable' });
    logged.mockRestore();
    deps.storage = storage;
    // The same connection and the same address, at once: neither the 30 seconds nor the one place of the day was used up.
    expect(await send(room, { text: 'Ahora sí.', name: '' })).toMatchObject({ ok: true });
    expect(await send(room, { text: 'Y ahora no.', name: '' })).toMatchObject({ ok: false, reason: 'throttled' });
  });

  it('removes someone who sends an opinion that is empty, too long, or carries anything else', async () => {
    const before = rows().length;
    const watcher = await enter('Ana');
    for (const payload of [{ text: '   ', name: '' }, { text: 'a'.repeat(1001), name: '' }, { text: 'Hola', name: 'a'.repeat(41) }, { text: 'Hola', name: '', session: watcher.sessionId }]) {
      const sender = await enter('Mal');
      await vi.waitFor(() => expect(watcher.state.people.size).toBe(2));
      sender.send('sendFeedback', payload);
      await vi.waitFor(() => expect(watcher.state.people.size).toBe(1));
      open.splice(open.indexOf(sender), 1);
    }
    expect(rows()).toHaveLength(before);
  });
});
