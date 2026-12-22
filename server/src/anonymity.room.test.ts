import { Client, type Room } from '@colyseus/sdk';
import { matchMaker, type Server } from '@colyseus/core';
import { DEFAULT_LOOK, OfficeRoomState, ROOM_NAME, textDocument, type NoteAnswer, type Phase, type Region, type RetroAnswer, type ServerMessages } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer } from './createServer.ts';
import { hashOwnerKey } from './ownerKey.ts';
import type { NoteRecord } from './storage/NoteStore.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

/**
 * Pins what each kind of person is sent about a note in every phase of a retro, over a real websocket. The rules are written out here on their own, without the helpers that the server uses, so that moving them to another module cannot change them without failing this file.
 */
const PORT = 25_679;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
type Office = Room<unknown, OfficeRoomState>;
type Notes = ServerMessages['notes'];
type Message = { type: string; payload: unknown };

let server: Server;
let storage: Storage;
const open: Office[] = [];
const log = new WeakMap<Office, Message[]>();
/** Every distinct shared state that each connection held, as text. */
const states = new WeakMap<Office, string[]>();
const TYPES = ['retroAnswer', 'notes', 'noteAnswer', 'spotlight'];

beforeAll(async () => {
  storage = openStorage(':memory:');
  // A retro that was closed with one action kept, so that the next one opens with a carried action.
  const old = storage.retros.create({ title: textDocument('Anterior') });
  storage.notes.create({ id: id(900), retroId: old.id, region: 'actions', content: textDocument('ACCION-HEREDADA'), ownerKeyHash: hashOwnerKey(key(900)), x: 20, y: 20 });
  storage.notes.setReview(id(900), 'keep');
  storage.retros.close(old.id);
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage);
});
afterAll(async () => {
  const leaving = open.splice(0);
  const roomId = leaving[0]?.roomId;
  await Promise.all(leaving.map((room) => room.leave()));
  if (roomId) {await vi.waitFor(() => expect(matchMaker.getLocalRoomById(roomId)?.clients.length).toBe(0));}
  await server.gracefullyShutdown(false);
  storage.close();
});

async function enter(name: string): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  const received: Message[] = [];
  const held: string[] = [];
  log.set(room, received);
  states.set(room, held);
  for (const type of TYPES) {room.onMessage(type, (payload: unknown) => void received.push({ type, payload }));}
  room.onMessage('*', (type: string | number, payload: unknown) => void received.push({ type: String(type), payload }));
  room.onStateChange(() => {
    const text = JSON.stringify(room.state.toJSON());
    if (held.at(-1) !== text) {held.push(text);}
  });
  open.push(room);
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

function id(n: number): string {
  return n.toString(16).padStart(24, '0');
}
function key(n: number): string {
  return n.toString(16).padStart(48, '0');
}
const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));
const messages = (room: Office) => log.get(room)!;
const updates = (room: Office, from = 0) => messages(room).slice(from).filter(({ type }) => type === 'notes').map(({ payload }) => payload as Notes);
const replaces = (room: Office) => updates(room).filter(({ replace }) => replace);

const ACTION_OF: Record<string, string> = { moveRetro: 'move' };
function retroAsk(room: Office, type: string, payload: object): Promise<RetroAnswer> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => {
      stop();
      reject(new Error(`No answer to ${type}`));
    }, 5000);
    const stop = room.onMessage('retroAnswer', (answer: RetroAnswer) => {
      if (answer.action !== ACTION_OF[type]) {return;}
      clearTimeout(timer);
      stop();
      resolve(answer);
    });
    room.send(type, payload);
  });
}

/** The phases, in the order that the facilitator walks them, and whether the notes are turned over in each. This is the rule under test, written out in full. */
const PHASE_TABLE: { phase: Phase; turnedOver: boolean }[] = [
  { phase: 'waiting', turnedOver: false },
  { phase: 'writing', turnedOver: false },
  { phase: 'reveal', turnedOver: true },
  { phase: 'discussion', turnedOver: true },
  { phase: 'closing', turnedOver: true },
];
const turnedOver = (phase: Phase) => PHASE_TABLE.find((row) => row.phase === phase)!.turnedOver;

/** Who wrote each note of the test, which the server never keeps and the test knows. Every region has a note of each author, so the table covers the four of them. */
const NOTES: { n: number; region: Region; author: 'ana' | 'luis'; secret: string; x: number; y: number }[] = [
  { n: 1, region: 'well', author: 'ana', secret: 'SECRETO-BIEN-ANA', x: 40, y: 40 },
  { n: 2, region: 'well', author: 'luis', secret: 'SECRETO-BIEN-LUIS', x: 400, y: 40 },
  { n: 3, region: 'badly', author: 'ana', secret: 'SECRETO-MAL-ANA', x: 40, y: 40 },
  { n: 4, region: 'badly', author: 'luis', secret: 'SECRETO-MAL-LUIS', x: 400, y: 40 },
  { n: 5, region: 'ideas', author: 'ana', secret: 'SECRETO-IDEA-ANA', x: 40, y: 40 },
  { n: 6, region: 'ideas', author: 'luis', secret: 'SECRETO-IDEA-LUIS', x: 400, y: 40 },
  { n: 7, region: 'actions', author: 'ana', secret: 'SECRETO-ACCION-ANA', x: 40, y: 40 },
  { n: 8, region: 'actions', author: 'luis', secret: 'SECRETO-ACCION-LUIS', x: 400, y: 40 },
];
const KEYS = { ana: NOTES.filter(({ author }) => author === 'ana').map(({ n }) => key(n)), luis: NOTES.filter(({ author }) => author === 'luis').map(({ n }) => key(n)), boss: [] as string[] };
type Viewer = keyof typeof KEYS;

/** What a person with these keys is sent about one stored note in a phase. */
function expectedView(note: NoteRecord, phase: Phase, keys: readonly string[]): Record<string, unknown> {
  const { id: noteId, region, x, y } = note;
  const full = (stackId: string | null) => ({ id: noteId, region, x, y, hidden: false, stackId, content: note.content, owner: note.responsible, carried: note.timesCarried, review: note.reviewStatus });
  if (turnedOver(phase)) {return full(note.stackId);}
  const wrote = keys.some((held) => hashOwnerKey(held) === note.ownerKeyHash);
  if (wrote || note.timesCarried > 0) {return full(null);}
  return { id: noteId, region, x, y, hidden: true };
}

function expectedBoard(retroId: string, phase: Phase, keys: readonly string[]) {
  return storage.notes.list(retroId).map((note) => expectedView(note, phase, keys)).sort(byId);
}
const byId = (a: Record<string, unknown>, b: Record<string, unknown>) => String(a['id']).localeCompare(String(b['id']));
const boardOf = (update: Notes | undefined) => [...((update?.notes ?? []) as unknown as Record<string, unknown>[])].sort(byId);

/** Asks for the notes with the keys that the person holds, and answers the board that comes back. */
async function ask(room: Office, keys: readonly string[]) {
  const before = replaces(room).length;
  room.send('requestNotes', { keys });
  await vi.waitFor(() => expect(replaces(room)).toHaveLength(before + 1));
  return replaces(room).at(-1)!;
}

/** Edits a note, and asks again when the room spaces the requests too closely. */
async function edit(room: Office, noteId: string, noteKey: string, text: string): Promise<void> {
  const answers = () => messages(room).filter(({ type }) => type === 'noteAnswer').map(({ payload }) => payload as NoteAnswer);
  for (let attempt = 0; attempt < 20; attempt += 1) {
    const count = answers().length;
    room.send('editNote', { id: noteId, key: noteKey, content: textDocument(text) });
    await vi.waitFor(() => expect(answers()).toHaveLength(count + 1));
    const answer = answers().at(-1)!;
    if (answer.ok) {return;}
    expect(answer).toMatchObject({ reason: 'throttled' });
    await sleep(60);
  }
  throw new Error('The edit was throttled every time');
}

describe('what each person is sent about a note, phase by phase', () => {
  let boss: Office;
  let ana: Office;
  let luis: Office;
  let viewers: [Viewer, Office][];
  let retroId: string;
  let carried: NoteRecord;
  let version = 0;

  beforeAll(async () => {
    boss = await enter('Eva');
    ana = await enter('Ana');
    luis = await enter('Luis');
    viewers = [['boss', boss], ['ana', ana], ['luis', luis]];
    boss.send('claimFacilitator', { key: FACILITATOR_KEY });
    await vi.waitFor(() => expect(boss.state.facilitator).toBe(boss.sessionId));
    await vi.waitFor(() => expect(boss.state.retro.phase).toBe('waiting'));
    retroId = storage.retros.open()!.id;
    for (const { n, region, secret, x, y } of NOTES) {storage.notes.create({ id: id(n), retroId, region, content: textDocument(secret), ownerKeyHash: hashOwnerKey(key(n)), x, y });}
    carried = storage.notes.list(retroId).find((note) => note.timesCarried > 0)!;
    expect(carried).toMatchObject({ region: 'actions', timesCarried: 1 });
  });

  const secrets = (viewer: Viewer) => NOTES.filter(({ author }) => author !== viewer).map(({ secret }) => secret);
  /** What a person has been sent since a point, as text. */
  const sent = (room: Office, from: number) => JSON.stringify(messages(room).slice(from));

  /** Every check that holds in a phase, whichever way the retro arrived at it. `marks` is where each person's log stood before the move into the phase. */
  async function check(phase: Phase, marks: Map<Office, number>): Promise<void> {
    // Asking with the keys that a person holds gives them their own notes and nothing else.
    for (const [viewer, room] of viewers) {
      const board = await ask(room, KEYS[viewer]);
      expect(boardOf(board), `${viewer} in ${phase}`).toEqual(expectedBoard(retroId, phase, KEYS[viewer]));
      expect(board.removed).toEqual([]);
      for (const view of board.notes) {
        // The shape of a note that is not for this person is exactly these five fields, and of a note that is, exactly these ten.
        const keys = Object.keys(view).sort();
        expect(keys, `${viewer} in ${phase}`).toEqual(view.hidden ? ['hidden', 'id', 'region', 'x', 'y'] : ['carried', 'content', 'hidden', 'id', 'owner', 'region', 'review', 'stackId', 'x', 'y']);
      }
    }
    // The action that an earlier retro handed on is shown to everybody in every phase, with no stack until the reveal.
    for (const [, room] of viewers) {expect(replaces(room).at(-1)!.notes.find((view) => view.id === carried.id)).toMatchObject({ hidden: false, carried: 1, review: null });}
    // The shared state that every connection held, in any phase, never carries the text of anybody else's note.
    for (const [viewer, room] of viewers) {
      const held = states.get(room)!.join('\n') + JSON.stringify(room.state.toJSON());
      for (const secret of secrets(viewer)) {expect(held, `the state of ${viewer} in ${phase}`).not.toContain(secret);}
    }
    if (!turnedOver(phase)) {
      for (const [viewer, room] of viewers) {
        const text = sent(room, marks.get(room)!);
        for (const secret of secrets(viewer)) {expect(text, `${viewer} in ${phase}`).not.toContain(secret);}
        // No note was ever described as part of a stack.
        expect(text, `${viewer} in ${phase}`).not.toMatch(/"stackId":"/);
      }
    }
  }

  /** The author edits a note: before the reveal only the author hears of it, and after it everybody does. */
  async function editAndWatch(phase: Phase): Promise<void> {
    const note = NOTES[0]!;
    const at = new Map(viewers.map(([, room]) => [room, messages(room).length] as const));
    version += 1;
    await edit(ana, id(note.n), key(note.n), `${note.secret} ${version}`);
    // Whatever the room would send to the others has arrived before the answer to a request that they make afterwards.
    for (const room of [boss, luis]) {await ask(room, []);}
    const stored = storage.notes.find(id(note.n))!;
    const change = (room: Office) => updates(room, at.get(room)).filter(({ replace }) => !replace);
    const mine = change(ana);
    expect(mine).toHaveLength(1);
    expect(mine[0]).toEqual({ replace: false, notes: [expectedView(stored, phase, KEYS.ana)], removed: [] });
    for (const room of [boss, luis]) {
      if (turnedOver(phase)) {expect(change(room)).toEqual([{ replace: false, notes: [expectedView(stored, phase, [])], removed: [] }]);}
      else {expect(change(room), `an edit in ${phase}`).toEqual([]);}
    }
  }

  async function visit(phase: Phase, direction: 'next' | 'back', from: Phase | undefined, beforeChecks?: () => Promise<void>): Promise<void> {
    const marks = new Map(viewers.map(([, room]) => [room, messages(room).length] as const));
    const counts = new Map(viewers.map(([, room]) => [room, replaces(room).length] as const));
    if (from) {
      expect(await retroAsk(boss, 'moveRetro', { from, direction })).toMatchObject({ ok: true });
      await vi.waitFor(() => expect(boss.state.retro.phase).toBe(phase));
      // The room tells everybody the board again when the phase changes, and the author is not given their text back by it: an author asks with their keys.
      const expected = expectedBoard(retroId, phase, []);
      for (const [viewer, room] of viewers) {
        const before = counts.get(room);
        expect(before, `a baseline for ${viewer}`).toBeDefined();
        await vi.waitFor(() => expect(replaces(room)).toHaveLength(before! + 1));
        expect(boardOf(replaces(room).at(-1)), `${viewer} after the move into ${phase}`).toEqual(expected);
      }
    }
    await beforeChecks?.();
    await check(phase, marks);
    await editAndWatch(phase);
  }

  // At the reveal, two people group notes by dropping one on another.
  const stack = async () => {
    luis.send('moveNote', { id: id(2), x: 0, y: 0, onto: id(1) });
    await vi.waitFor(() => expect(storage.notes.find(id(2))?.stackId).not.toBeNull());
    ana.send('moveNote', { id: id(5), x: 0, y: 0, onto: id(6), key: key(5) });
    await vi.waitFor(() => expect(storage.notes.find(id(5))?.stackId).not.toBeNull());
  };

  // The steps share one retro and run in order: each one starts where the one before it ended.
  it('in waiting, sends hidden notes to everybody but their author, and the carried action to all', () => visit('waiting', 'next', undefined));
  it('in writing, sends the same, and tells only the author about an edit', () => visit('writing', 'next', 'waiting'));
  it('at the reveal, turns every note over for everybody and shows the groups that people make', async () => {
    await visit('reveal', 'next', 'writing', stack);
    expect(storage.notes.find(id(1))!.stackId).toBe(storage.notes.find(id(2))!.stackId);
    expect(storage.notes.find(id(5))!.stackId).toBe(storage.notes.find(id(6))!.stackId);
  });
  it('in the discussion, keeps everything turned over', () => visit('discussion', 'next', 'reveal'));
  it('in the closing review, keeps everything turned over', () => visit('closing', 'next', 'discussion'));
  it('going back to the discussion, keeps the notes and the groups', () => visit('discussion', 'back', 'closing'));
  it('going back to the reveal, keeps the notes and the groups', async () => {
    await visit('reveal', 'back', 'discussion');
    expect(storage.notes.find(id(1))!.stackId).not.toBeNull();
  });
  it('going back before the reveal, hides the notes again and takes every group apart', async () => {
    await visit('writing', 'back', 'reveal');
    expect(storage.notes.list(retroId).every(({ stackId }) => stackId === null)).toBe(true);
  });
  it('turning the notes over again does not bring the groups back', async () => {
    await visit('reveal', 'next', 'writing');
    expect(storage.notes.list(retroId).every(({ stackId }) => stackId === null)).toBe(true);
    for (const [, room] of viewers) {expect(replaces(room).at(-1)!.notes.every((view) => !('stackId' in view) || view.stackId === null)).toBe(true);}
  });
});
