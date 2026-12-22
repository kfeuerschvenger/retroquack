import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, documentText, NOTES_PER_PERSON, OfficeRoomState, ROOM_NAME, textDocument, type NoteAnswer, type NoteView, type Phase, type RetroAnswer, type ServerMessages } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_672;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;
const open: Office[] = [];
/** Every message that each connection received, of any type. */
const log = new WeakMap<Office, { type: string; payload: unknown }[]>();
const TYPES = ['correct', 'emote', 'duck', 'facilitatorAnswer', 'retroAnswer', 'clock', 'marks', 'notes', 'spotlight', 'noteAnswer'];

beforeAll(async () => {
  storage = openStorage(':memory:');
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage);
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
  const received: { type: string; payload: unknown }[] = [];
  log.set(room, received);
  for (const type of TYPES) {room.onMessage(type, (payload: unknown) => void received.push({ type, payload }));}
  room.onMessage('*', (type: string | number, payload: unknown) => void received.push({ type: String(type), payload }));
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
/** Each test gets its own ids, because the notes of earlier tests stay in the shared storage. */
let offset = 0;
beforeEach(() => {
  offset += 1000;
});
const id = (n: number) => (n + offset).toString(16).padStart(24, '0');
const key = (n: number) => (n + offset).toString(16).padStart(48, '0');

/** What a client holds after its updates, the way that the interface applies them. */
function held(room: Office, mine: readonly string[] = []): Map<string, NoteView> {
  const notes = new Map<string, NoteView>();
  for (const { type, payload } of log.get(room)!) {
    if (type !== 'notes') {continue;}
    const update = payload as ServerMessages['notes'];
    if (update.replace) {notes.clear();}
    update.removed.forEach((removed) => notes.delete(removed));
    update.notes.forEach((note) => {
      const before = notes.get(note.id);
      // An author keeps the text of their own note when a change comes without it.
      notes.set(note.id, note.hidden && before && !before.hidden && mine.includes(note.id) && !update.replace ? { ...before, x: note.x, y: note.y } : note);
    });
  }
  return notes;
}
const text = (value: string, ...marks: string[]) => ({ type: 'text', text: value, ...(marks.length > 0 && { marks: marks.map((type) => ({ type })) }) });
const paragraph = (...content: unknown[]) => ({ type: 'paragraph', content });
const item = (...content: unknown[]) => ({ type: 'listItem', content: [paragraph(...content)] });
/** A note that uses every format that notes allow, with a secret that only the hidden view must keep out. */
const richNote = (secret: string) => ({
  type: 'doc',
  content: [
    paragraph(text(secret, 'bold'), text(' en '), text('cursiva', 'italic'), text(' y '), text('subrayado', 'underline'), text(' o '), text('tachado', 'strike', 'bold')),
    paragraph(text('con salto'), { type: 'hardBreak' }, text('de linea \u{1F986}')),
    { type: 'bulletList', content: [item(text('una vineta')), item(text('otra', 'italic'))] },
    { type: 'orderedList', attrs: { start: 2 }, content: [item(text('segunda'))] },
  ],
});
const answers = (room: Office) => log.get(room)!.filter(({ type }) => type === 'noteAnswer').map(({ payload }) => payload as NoteAnswer);
const everything = (room: Office) => JSON.stringify(log.get(room)!);

/** The action that each retro request is answered with. */
const ACTION_OF: Record<string, string> = { createRetro: 'create', editRetro: 'edit', discardRetro: 'discard', moveRetro: 'move', closeRetro: 'close' };

/** Sends a retro request and waits for the answer to that request: an answer to another action is not it, and a lost answer fails the test instead of hanging it. */
function retroAsk(room: Office, type: string, payload: object = {}): Promise<RetroAnswer> {
  return new Promise((resolve, reject) => {
    const action = ACTION_OF[type];
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`No answer to ${type}`));
    }, 5000);
    const stop = room.onMessage('retroAnswer', (answer: RetroAnswer) => {
      if (action !== undefined && answer.action !== action) {return;}
      clearTimeout(timer);
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}
const phaseOf = (room: Office) => room.state.retro.phase;
async function move(facilitator: Office, from: Phase, direction: 'next' | 'back' = 'next') {
  expect(await retroAsk(facilitator, 'moveRetro', { from, direction })).toMatchObject({ ok: true });
}

/** A facilitator, with a retro in private writing, and the people who write. */
async function writingRetro(...names: string[]): Promise<{ boss: Office; people: Office[] }> {
  const boss = await enter('Eva');
  const people = await Promise.all(names.map(enter));
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
  boss.send('claimFacilitator', { key: FACILITATOR_KEY });
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
  await vi.waitFor(() => expect(phaseOf(boss)).toBe('waiting'));
  await move(boss, 'waiting');
  await vi.waitFor(() => expect(phaseOf(people[0]!)).toBe('writing'));
  return { boss, people };
}

async function finish(boss: Office): Promise<void> {
  // The phase that the facilitator sees may be one patch behind the last move that was answered, so a move that is refused for that is asked again from the phase that arrives.
  for (let attempt = 0; phaseOf(boss) !== 'closing'; attempt += 1) {
    expect(attempt).toBeLessThan(40);
    const from = phaseOf(boss) as Phase;
    const answer = await retroAsk(boss, 'moveRetro', { from, direction: 'next' });
    if (answer.ok) {await vi.waitFor(() => expect(phaseOf(boss)).not.toBe(from));}
    else {await sleep(50);}
  }
  // The closing review has to decide about every action before the retro closes.
  boss.send('requestNotes', { keys: [] });
  await sleep(300);
  for (const note of held(boss).values()) {
    if (note.region === 'actions') {boss.send('reviewAction', { id: note.id, status: 'drop' });}
    await sleep(120);
  }
  expect(await retroAsk(boss, 'closeRetro')).toMatchObject({ ok: true });
  await vi.waitFor(() => expect(boss.state.retro.id).toBe(''));
  boss.send('dropFacilitator', {});
  await vi.waitFor(() => expect(boss.state.facilitator).toBe(''));
}

describe('notes over the wire', () => {
  it('never sends the text of a hidden note to anybody but its author, and shows it to everybody at the reveal', async () => {
    const { boss, people } = await writingRetro('Ana', 'Luis');
    const [ana, luis] = people as [Office, Office];
    const SECRET = 'el patito feo se queja del despliegue';
    ana.send('createNote', { id: id(1), key: key(1), region: 'badly', content: textDocument(SECRET), x: 50, y: 50 });
    await vi.waitFor(() => expect(answers(ana)).toEqual([{ action: 'create', id: id(1), ok: true }]));
    await sleep(250);
    ana.send('moveNote', { id: id(1), x: 400, y: 300, key: key(1) });
    await vi.waitFor(() => expect(held(luis).get(id(1))).toMatchObject({ x: 400, y: 300, hidden: true }));
    await sleep(250);
    ana.send('editNote', { id: id(1), content: textDocument(`${SECRET}, otra vez`), key: key(1) });
    await vi.waitFor(() => expect(answers(ana)).toHaveLength(2));
    boss.send('tidyRegion', { region: 'badly' });

    // A person who arrives now gets the view of the phase, and asking again with a wrong key changes nothing.
    const late = await enter('Max');
    late.send('requestNotes', { keys: [key(9)] });
    await vi.waitFor(() => expect(held(late).get(id(1))).toBeDefined());

    for (const room of [luis, boss, late]) {
      expect(everything(room)).not.toContain('patito');
      expect(everything(room)).not.toContain('despliegue');
      expect(held(room).get(id(1))).toMatchObject({ hidden: true, region: 'badly' });
    }
    expect(everything(ana)).toContain('patito');
    expect(documentText((held(ana, [id(1)]).get(id(1)) as { content: unknown }).content)).toBe(`${SECRET}, otra vez`);

    // Reloading the page brings the text back to the author only, through their key.
    ana.send('requestNotes', { keys: [key(1)] });
    await sleep(300);
    luis.send('requestNotes', { keys: [] });

    await move(boss, 'writing');
    await vi.waitFor(() => expect(phaseOf(luis)).toBe('reveal'));
    for (const room of [ana, luis, boss, late]) {
      await vi.waitFor(() => expect(held(room).get(id(1))).toMatchObject({ hidden: false }));
      expect(documentText((held(room).get(id(1)) as { content: unknown }).content)).toBe(`${SECRET}, otra vez`);
    }

    // Going back hides the notes again for everybody but their author, who asks again with their key.
    await move(boss, 'reveal', 'back');
    await vi.waitFor(() => expect(held(luis).get(id(1))).toMatchObject({ hidden: true }));
    await vi.waitFor(() => expect(phaseOf(boss)).toBe('writing'));
    await finish(boss);
  }, 20_000);

  it('lets only the facilitator spotlight a note, and shows it to everybody without saying who wrote it', async () => {
    const { boss, people } = await writingRetro('Ana', 'Luis');
    const [ana, luis] = people as [Office, Office];
    ana.send('createNote', { id: id(1), key: key(1), region: 'well', content: textDocument('una buena'), x: 10, y: 10 });
    await vi.waitFor(() => expect(answers(ana)).toHaveLength(1));
    await move(boss, 'writing');
    await vi.waitFor(() => expect(held(luis).get(id(1))).toMatchObject({ hidden: false }));
    luis.send('spotlightNote', { id: id(1), ask: true });
    await vi.waitFor(() => expect(answers(luis)).toEqual([{ action: 'spotlight', ok: false, reason: 'notFacilitator' }]));
    boss.send('spotlightNote', { id: id(1), ask: true });
    for (const room of [ana, luis, boss]) {await vi.waitFor(() => expect(log.get(room)!.filter(({ type }) => type === 'spotlight').at(-1)?.payload).toEqual({ id: id(1), ask: true }));}
    await finish(boss);
  }, 20_000);

  it('limits how many notes one connection writes, and how fast', async () => {
    const { boss, people } = await writingRetro('Ana');
    const [ana] = people as [Office];
    ana.send('createNote', { id: id(1), key: key(1), region: 'well', content: textDocument('uno'), x: 0, y: 0 });
    ana.send('createNote', { id: id(2), key: key(2), region: 'well', content: textDocument('dos'), x: 300, y: 0 });
    await vi.waitFor(() => expect(answers(ana)).toHaveLength(2));
    expect(answers(ana)[1]).toMatchObject({ ok: false, reason: 'throttled' });
    // Every honest note needs the time that a throttle leaves, and the limit comes after that many.
    for (let n = 2; n <= NOTES_PER_PERSON; n += 1) {
      await sleep(400);
      const region = (['well', 'badly', 'ideas'] as const)[n % 3]!;
      ana.send('createNote', { id: id(n + 10), key: key(n + 10), region, content: textDocument(`nota ${n}`), x: Math.floor(n / 3) * 170, y: Math.floor(n / 3) * 120 });
      await vi.waitFor(() => expect(answers(ana)).toHaveLength(n + 1));
    }
    await sleep(400);
    ana.send('createNote', { id: id(99), key: key(99), region: 'well', content: textDocument('de mas'), x: 700, y: 700 });
    await vi.waitFor(() => expect(answers(ana).at(-1)).toMatchObject({ ok: false, reason: 'limitPerson' }));
    await finish(boss);
  }, 30_000);

  it('answers every request for the notes, however close together, and puts a throttled mover back where the note is', async () => {
    const { boss, people } = await writingRetro('Ana');
    const [ana] = people as [Office];
    ana.send('createNote', { id: id(1), key: key(1), region: 'well', content: textDocument('uno'), x: 100, y: 100 });
    await vi.waitFor(() => expect(answers(ana)).toHaveLength(1));
    const count = () => log.get(ana)!.filter(({ type }) => type === 'notes').length;
    const before = count();
    for (let n = 0; n < 3; n += 1) {ana.send('requestNotes', { keys: [key(1)] });}
    await vi.waitFor(() => expect(count()).toBe(before + 3));

    ana.send('moveNote', { id: id(1), x: 300, y: 300, key: key(1) });
    ana.send('moveNote', { id: id(1), x: 400, y: 400, key: key(1) });
    await vi.waitFor(() => expect(answers(ana).at(-1)).toMatchObject({ action: 'move', ok: false, reason: 'throttled' }));
    await vi.waitFor(() => expect(held(ana, [id(1)]).get(id(1))).toMatchObject({ x: 300, y: 300, hidden: false }));
    await finish(boss);
  }, 20_000);

  it('removes at once someone who sends a malformed note request', async () => {
    const { boss, people } = await writingRetro('Ana', 'Luis');
    const [ana, luis] = people as [Office, Office];
    await vi.waitFor(() => expect(luis.state.people.size).toBe(3));
    ana.send('createNote', { id: 'nope', key: 'nope', region: 'well', content: textDocument('x'), x: 0, y: 0 });
    await vi.waitFor(() => expect(luis.state.people.size).toBe(2));
    await finish(boss);
  });

  it('removes someone who sends a note with a node, a mark or an attribute that is not allowed, and keeps nothing of it', async () => {
    const { boss, people } = await writingRetro('Ana', 'Luis', 'Eva2', 'Max');
    const [ana, luis, eva, max] = people as [Office, Office, Office, Office];
    await vi.waitFor(() => expect(boss.state.people.size).toBe(5));
    const forbidden = [
      { type: 'doc', content: [{ type: 'image', attrs: { src: 'https://example.com/x.png' } }] },
      { type: 'doc', content: [paragraph(text('con enlace', 'link'))] },
      { type: 'doc', content: [{ type: 'paragraph', attrs: { style: 'color:red' }, content: [text('x')] }] },
    ];
    const senders = [ana, luis, eva];
    senders.forEach((room, index) => room.send('createNote', { id: id(index + 1), key: key(index + 1), region: 'well', content: forbidden[index], x: 0, y: 0 }));
    await vi.waitFor(() => expect(boss.state.people.size).toBe(2));
    expect([...boss.state.people.keys()]).toContain(max.sessionId);
    expect([1, 2, 3].map((n) => storage.notes.find(id(n)))).toEqual([undefined, undefined, undefined]);
    await finish(boss);
  }, 20_000);

  it('keeps every format of a note through the server and the database, and shows it to everybody at the reveal', async () => {
    const { boss, people } = await writingRetro('Ana', 'Luis');
    const [ana, luis] = people as [Office, Office];
    const SECRET = 'conspiracion del estanque';
    const note = richNote(SECRET);
    ana.send('createNote', { id: id(1), key: key(1), region: 'badly', content: note, x: 50, y: 50 });
    await vi.waitFor(() => expect(answers(ana)).toEqual([{ action: 'create', id: id(1), ok: true }]));
    await sleep(250);
    ana.send('moveNote', { id: id(1), x: 300, y: 200, key: key(1) });
    boss.send('tidyRegion', { region: 'badly' });
    const late = await enter('Max');
    late.send('requestNotes', { keys: [key(9)] });
    await vi.waitFor(() => expect(held(late).get(id(1))).toBeDefined());
    await vi.waitFor(() => expect(held(luis).get(id(1))).toMatchObject({ hidden: true }));

    // What is stored is the document that was sent. What the author is sent is the same, and nobody else is sent anything derived from it.
    expect(storage.notes.find(id(1))?.content).toEqual(note);
    for (const room of [luis, boss, late]) {
      expect(everything(room)).not.toContain(SECRET);
      for (const word of ['bulletList', 'orderedList', 'listItem', 'hardBreak', 'paragraph', 'bold', 'italic', 'underline', 'strike', 'vineta', 'segunda']) {expect(everything(room)).not.toContain(word);}
      for (const message of log.get(room)!.filter(({ type }) => type === 'notes')) {
        for (const view of (message.payload as ServerMessages['notes']).notes.filter(({ id: noteId }) => noteId === id(1))) {expect(Object.keys(view).sort()).toEqual(['hidden', 'id', 'region', 'x', 'y']);}
      }
    }
    expect(held(ana, [id(1)]).get(id(1))).toMatchObject({ hidden: false, content: note });

    await move(boss, 'writing');
    for (const room of [ana, luis, boss, late]) {
      await vi.waitFor(() => expect(held(room).get(id(1))).toMatchObject({ hidden: false }));
      expect(held(room).get(id(1))).toMatchObject({ content: note });
    }

    // Editing it keeps the format too, and a document of the same note with the formatting removed still has the same words.
    const second = richNote('otra conspiracion');
    ana.send('editNote', { id: id(1), content: second, key: key(1) });
    await vi.waitFor(() => expect(held(luis).get(id(1))).toMatchObject({ content: second }));
    expect(storage.notes.find(id(1))?.content).toEqual(second);
    expect(documentText(second)).toContain('otra conspiracion');
    await finish(boss);
  }, 25_000);
});
