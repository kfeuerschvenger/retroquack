import { mkdtempSync, readdirSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, OfficeRoomState, ROOM_NAME, textDocument, TICKET_HEADER, type NoteAnswer, type Phase, type RetroAnswer, type ServerMessages } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer } from '../createServer.ts';
import { openStorage, type Storage } from '../storage/Storage.ts';
import { hashKey } from '../teamKey.ts';
import { createImages, type Images } from './index.ts';
import { animatedGif, jpegWithExif, noisePng, pixelBombGif, png } from './fixtures.ts';
import { LIMITS } from './limits.ts';
import type { RemoteResponse } from './sources.ts';

const PORT = 25_673;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
const BASE = `http://localhost:${PORT}`;
const GIPHY = 'https://media.giphy.com/media/real/giphy.gif';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
let images: Images;
let directory: string;
/** What the pretend GIF host answers. */
let hostAnswer: Buffer;
const opened: string[] = [];
const open: Office[] = [];
const log = new WeakMap<Office, { type: string; payload: unknown }[]>();

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'retroquack-room-images-'));
  storage = openStorage(':memory:');
  hostAnswer = await png(64, 48);
  images = createImages(join(directory, 'images'), {
    // The worker of a server under `node --watch`, which tells the room about every module that it loads, so that every conversion of this file runs the way it does in development.
    pool: { workerFile: new URL('./watchModeWorker.ts', import.meta.url) },
    link: {
      resolve: () => Promise.resolve(['151.101.1.1']),
      open: (url): Promise<RemoteResponse> => {
        opened.push(url.href);
        return Promise.resolve({ status: 200, headers: { 'content-type': 'image/png' }, body: (async function* () { yield hostAnswer; })(), close: () => {} });
      },
    },
  });
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage, images);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  await images.close();
  storage.close();
  rmSync(directory, { recursive: true, force: true });
});
afterEach(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  if (roomId) await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));
});

async function enter(name: string): Promise<Office> {
  const room = (await new Client(BASE).join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  const received: { type: string; payload: unknown }[] = [];
  log.set(room, received);
  for (const type of ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock', 'marks', 'notes', 'spotlight', 'noteAnswer', 'imageTicket']) room.onMessage(type, (payload: unknown) => void received.push({ type, payload }));
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

async function ticketOf(room: Office): Promise<string> {
  room.send('requestImageTicket', {});
  await vi.waitFor(() => expect(log.get(room)!.some(({ type }) => type === 'imageTicket')).toBe(true));
  return (log.get(room)!.find(({ type }) => type === 'imageTicket')!.payload as ServerMessages['imageTicket']).ticket;
}

const send = (path: string, body: Uint8Array | string | null, ticket: string | undefined, headers: Record<string, string> = {}) =>
  fetch(`${BASE}${path}`, { method: 'POST', body, headers: { ...(ticket && { [TICKET_HEADER]: ticket }), ...headers } });
const upload = (data: Buffer, ticket: string | undefined) => send('/images', new Uint8Array(data), ticket, { 'content-type': 'application/octet-stream' });
const link = (url: string, ticket: string | undefined) => send('/images/link', JSON.stringify({ url }), ticket, { 'content-type': 'application/json' });
const files = () => readdirSync(join(directory, 'images'));

describe('sending images', () => {
  it('needs the ticket of someone who is in the office, and is refused for anybody else', async () => {
    expect((await upload(await png(8, 8), undefined)).status).toBe(401);
    expect((await upload(await png(8, 8), 'f'.repeat(48))).status).toBe(401);
    expect((await link(GIPHY, undefined)).status).toBe(401);
    // The team key is no ticket.
    expect((await upload(await png(8, 8), KEY)).status).toBe(401);
    expect(files()).toEqual([]);
  });

  it('keeps an upload as one WebP named by its hash, and a repeated image once', async () => {
    const ticket = await ticketOf(await enter('Ana'));
    const original = await png(1600, 900);
    const first = await upload(original, ticket);
    expect(first.status).toBe(200);
    const stored = (await first.json()) as { hash: string; animated: boolean; width: number; height: number };
    expect(stored).toMatchObject({ animated: false, width: 1200, height: 675 });
    expect(stored.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(((await (await upload(original, ticket)).json()) as { hash: string }).hash).toBe(stored.hash);
    expect(files()).toContain(`${stored.hash}.webp`);
    expect(files().filter((name) => name.endsWith('.webp'))).toHaveLength(files().length);

    const served = await fetch(`${BASE}/images/${stored.hash}.webp`);
    expect(served.status).toBe(200);
    expect(served.headers.get('content-type')).toBe('image/webp');
    expect(served.headers.get('x-content-type-options')).toBe('nosniff');
    expect(served.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    expect(served.headers.get('content-security-policy')).toContain("default-src 'none'");
    expect(Buffer.from(await served.arrayBuffer()).subarray(8, 12).toString()).toBe('WEBP');
    expect((await fetch(`${BASE}/images/${stored.hash}.webp`, { headers: { 'if-none-match': `"${stored.hash}"` } })).status).toBe(304);
  });

  it('stores nothing of the original, not even its metadata', async () => {
    const ticket = await ticketOf(await enter('Ana'));
    const { hash } = (await (await upload(await jpegWithExif(), ticket)).json()) as { hash: string };
    const bytes = Buffer.from(await (await fetch(`${BASE}/images/${hash}.webp`)).arrayBuffer());
    expect(bytes.includes(Buffer.from('Somebody Private'))).toBe(false);
    expect(bytes.includes(Buffer.from('Exif'))).toBe(false);
  });

  it('refuses what is too big, a pixel bomb, and what is not an image', async () => {
    const ticket = await ticketOf(await enter('Ana'));
    const before = files().length;
    const big = await upload(Buffer.alloc(LIMITS.maxInputBytes + 1024), ticket).catch(() => null);
    // The server may close the connection as soon as it has said no, and the client may see that instead of the answer.
    if (big) expect(big.status).toBe(413);
    const bomb = await upload(pixelBombGif(), ticket);
    expect([bomb.status, ((await bomb.json()) as { error: string }).error]).toEqual([413, 'tooLarge']);
    const text = await upload(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'), ticket);
    expect([text.status, ((await text.json()) as { error: string }).error]).toEqual([415, 'unsupported']);
    expect(files()).toHaveLength(before);
  });

  it('limits how many images one ticket sends in a minute', async () => {
    const ticket = await ticketOf(await enter('Ana'));
    const statuses: number[] = [];
    for (let n = 0; n < LIMITS.perTicketPerMinute + 2; n += 1) statuses.push((await upload(await png(8 + n, 8), ticket)).status);
    expect(statuses.filter((status) => status === 429).length).toBeGreaterThanOrEqual(2);
    // Another connection has its own ticket and its own allowance.
    expect((await upload(await png(9, 9), await ticketOf(await enter('Luis')))).status).toBe(200);
  });

  it('refuses a link that is not on the list without asking anybody, and takes one that is', async () => {
    const ticket = await ticketOf(await enter('Ana'));
    opened.length = 0;
    for (const url of ['https://example.com/a.gif', 'http://media.giphy.com/a.gif', 'https://127.0.0.1/a.gif', 'https://media.giphy.com@evil.example/a.gif', 'file:///etc/passwd']) {
      const refused = await link(url, ticket);
      expect([refused.status, ((await refused.json()) as { error: string }).error], url).toEqual([403, 'notAllowed']);
    }
    expect(opened).toEqual([]);
    const taken = await link(GIPHY, ticket);
    expect(taken.status).toBe(200);
    expect(opened).toEqual([GIPHY]);
    expect(files()).toContain(`${((await taken.json()) as { hash: string }).hash}.webp`);
    expect((await link('', ticket)).status).toBe(403);
  });

  it('serves only a hash, and never a path or a listing', async () => {
    const hash = 'a'.repeat(64);
    for (const path of ['/images/', '/images', `/images/${hash}`, `/images/${hash}.webp`, `/images/${hash.toUpperCase()}.webp`, '/images/..%2f..%2fpackage.json', '/images/%2e%2e%2fsecret.webp',`/images/${hash}.webp/..`, '/images/x.webp', '/images/images']) {
      const response = await fetch(`${BASE}${path}`);
      expect(response.status, path).toBe(404);
      expect(await response.text(), path).toBe('');
    }
  });
});

describe('what an upload does to the connection of the room', () => {
  const answered = async (room: Office) => {
    // The room answers the clock at most twice a second.
    await sleep(550);
    const before = log.get(room)!.filter(({ type }) => type === 'clock').length;
    room.send('clock', {});
    await vi.waitFor(() => expect(log.get(room)!.filter(({ type }) => type === 'clock').length).toBeGreaterThan(before));
  };

  it('keeps the room connected through a large image, an oversized one and a refused one, and says why', async () => {
    const ana = await enter('Ana');
    const ticket = await ticketOf(ana);
    let left: number | null = null;
    ana.onLeave((code) => void (left = code));

    // 1920 by 1080 of noise, about 6 MB: what a wallpaper is.
    const large = await noisePng(1920, 1080);
    expect(large.length).toBeGreaterThan(5 * 1024 * 1024);
    const stored = await upload(large, ticket);
    expect([stored.status, ((await stored.json()) as { width: number }).width]).toEqual([200, 1200]);
    await answered(ana);

    // Few bytes and far too many pixels, and more bytes than the limit allows: both are refused with their own answer.
    const wide = await upload(await png(7000, 4000), ticket);
    expect([wide.status, ((await wide.json()) as { error: string }).error]).toEqual([413, 'tooLarge']);
    await answered(ana);
    const heavy = await upload(Buffer.alloc(LIMITS.maxInputBytes + 1024), ticket).catch(() => null);
    if (heavy) expect(heavy.status).toBe(413);
    await answered(ana);

    // After all that the room still serves images, and the person never left.
    expect((await upload(await png(30, 20), ticket)).status).toBe(200);
    await sleep(500);
    expect(left).toBeNull();
    expect(open[0]).toBe(ana);
  }, 60_000);
});

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const everything = (room: Office) => JSON.stringify(log.get(room)!);
const answers = (room: Office) => log.get(room)!.filter(({ type }) => type === 'noteAnswer').map(({ payload }) => payload as NoteAnswer);
const phaseOf = (room: Office) => room.state.retro.phase;
let counter = 100;
const id = () => (counter += 1).toString(16).padStart(24, '0');
const key = () => (counter += 1).toString(16).padStart(48, '0');

function retroAsk(room: Office, type: string, payload: object = {}): Promise<RetroAnswer> {
  return new Promise((resolve) => {
    const stop = room.onMessage('retroAnswer', (answer: RetroAnswer) => {
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}
const move = async (boss: Office, from: Phase) => expect(await retroAsk(boss, 'moveRetro', { from, direction: 'next' })).toMatchObject({ ok: true });

describe('images in notes', () => {
  it('never sends the hash of a hidden note, and sends it to everybody at the reveal', async () => {
    const boss = await enter('Eva');
    const ana = await enter('Ana');
    const luis = await enter('Luis');
    boss.send('claimFacilitator', { key: FACILITATOR_KEY });
    await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
    await retroAsk(boss, 'createRetro', { title: textDocument('Retro') });
    for (const from of ['preparation', 'arrival'] as const) await move(boss, from);
    await vi.waitFor(() => expect(phaseOf(ana)).toBe('writing'));

    const { hash } = (await (await upload(await png(120, 80, '#118833'), await ticketOf(ana))).json()) as { hash: string };
    const noteId = id();
    const noteKey = key();
    const content = { type: 'doc', content: [{ type: 'image', attrs: { hash, alt: 'Un patito verde' } }, { type: 'paragraph', content: [{ type: 'text', text: 'hola' }] }] };
    ana.send('createNote', { id: noteId, key: noteKey, region: 'well', content, x: 40, y: 40 });
    await vi.waitFor(() => expect(answers(ana)).toEqual([{ action: 'create', id: noteId, ok: true }]));
    await sleep(300);
    // The author edits it too, and a late arrival asks for everything.
    ana.send('editNote', { id: noteId, content, key: noteKey });
    await vi.waitFor(() => expect(answers(ana)).toHaveLength(2));
    const late = await enter('Max');
    late.send('requestNotes', { keys: [key()] });
    boss.send('tidyRegion', { region: 'well' });
    await sleep(400);

    // The author sees their own note, and nobody else gets a trace of the image, the hash or its description.
    expect(everything(ana)).toContain(hash);
    for (const room of [luis, boss, late]) {
      expect(everything(room)).not.toContain(hash);
      expect(everything(room)).not.toContain('patito');
      expect(everything(room)).not.toContain('image');
    }

    await move(boss, 'writing');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('reveal'));
    for (const room of [ana, luis, boss, late]) await vi.waitFor(() => expect(everything(room)).toContain(hash));
  }, 20_000);

  it('refuses a note whose image is not in the store', async () => {
    // The retro of the test above is open, and in the reveal. Going back makes the regions open for writing again.
    const boss = await enter('Eva');
    const ana = await enter('Ana');
    boss.send('claimFacilitator', { key: FACILITATOR_KEY });
    await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
    expect(await retroAsk(boss, 'moveRetro', { from: 'reveal', direction: 'back' })).toMatchObject({ ok: true });
    await vi.waitFor(() => expect(phaseOf(ana)).toBe('writing'));
    const missing = { type: 'doc', content: [{ type: 'image', attrs: { hash: 'e'.repeat(64) } }] };
    const first = id();
    ana.send('createNote', { id: first, key: key(), region: 'badly', content: missing, x: 10, y: 10 });
    await vi.waitFor(() => expect(answers(ana)).toEqual([{ action: 'create', id: first, ok: false, reason: 'imageMissing' }]));
    // Hash of a file that is not in the store, and a name that is not a hash, are the same to the server.
    await sleep(350);
    ana.send('createNote', { id: id(), key: key(), region: 'badly', content: { type: 'doc', content: [{ type: 'image', attrs: { hash: '../../etc/passwd' } }] }, x: 10, y: 10 });
    await sleep(300);
    expect(answers(ana)).toHaveLength(1);
  }, 20_000);
});

describe('what a conversion does to the room', () => {
  it('does not stop the thread of the room while a long GIF converts', async () => {
    const ana = await enter('Ana');
    const ticket = await ticketOf(ana);
    const gif = await animatedGif(320, 240, 80);

    // The thread that serves the room is the one that runs this timer: if the conversion held it, the ticks would be late.
    const gaps: number[] = [];
    let last = performance.now();
    const timer = setInterval(() => {
      const now = performance.now();
      gaps.push(now - last);
      last = now;
    }, 10);
    const started = performance.now();
    const converting = upload(gif, ticket);
    const answered = await converting;
    const took = performance.now() - started;
    clearInterval(timer);
    expect(answered.status).toBe(200);
    expect(((await answered.json()) as { animated: boolean }).animated).toBe(true);

    const worst = Math.max(...gaps);
    console.info(`A GIF of ${(gif.length / 1024 / 1024).toFixed(1)} MB with 80 frames converted in ${Math.round(took)} ms, and the longest pause of a 10 ms timer on the main thread was ${Math.round(worst)} ms (${gaps.length} ticks)`);
    // The conversion is far longer than the pause, and the pause is what one ordinary request costs, not what a conversion costs.
    expect(took).toBeGreaterThan(worst * 2);
    expect(worst).toBeLessThan(250);
  }, 60_000);
});
