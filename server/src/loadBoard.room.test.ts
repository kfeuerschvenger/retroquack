import type { Server } from '@colyseus/core';
import { textDocument, type Phase } from '@retroquack/shared';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { claimFacilitator, randomHex, readBoard, Session, until } from '../tools/lib/office.ts';
import { runLoad } from '../tools/lib/loadRun.ts';
import { startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_678;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
const BASE = `http://localhost:${PORT}`;
const options = { url: BASE, teamKey: KEY, facilitatorKey: FACILITATOR_KEY, warmupMs: 300 };

let server: Server;
let storage: Storage;

beforeAll(async () => {
  storage = openStorage(':memory:');
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});

/** Takes the role of facilitator for a while, which opens a retro when none is open. */
async function withRole<T>(work: (facilitator: Session) => Promise<T>): Promise<T> {
  const facilitator = await Session.join(BASE, KEY, 'Anfitrión');
  try {
    await claimFacilitator(facilitator, FACILITATOR_KEY);
    return await work(facilitator);
  } finally {
    await facilitator.leave();
    // The next claim waits for the room to free the role, so there is nothing to sleep for.
  }
}

/** Puts the office back as a test found it: no notes, and a retro that waits. */
async function restoreOffice(): Promise<void> {
  const open = storage.retros.open();
  if (!open || (open.phase === 'waiting' && storage.notes.count(open.id) === 0)) {return;}
  await withRole(async (facilitator) => {
    for (const { id } of await readBoard(facilitator)) {await facilitator.note('deleteNote', { id }, 'delete');}
    while (facilitator.room.state.retro.phase !== 'waiting') {
      const from = facilitator.room.state.retro.phase as Phase;
      expect(await facilitator.retro('moveRetro', { from, direction: 'back' })).toBeUndefined();
      await until(() => facilitator.room.state.retro.phase !== from, 'the retro to move back');
    }
  });
}

afterEach(restoreOffice);

describe('the load test with board traffic', () => {
  it('walks people while some of them write, reveals the notes, and leaves the office as it found it', async () => {
    const report = await runLoad({ ...options, people: 8, seconds: 3, board: true, writers: 3 });
    const { board } = report;
    expect(report.drops).toBe(0);
    expect(board).toBeDefined();
    // Every writer starts by making a note, and an honest pace meets no throttle of the room.
    expect(board!.requests.create).toBeGreaterThan(0);
    expect(board!.refused).toBe(0);
    expect(board!.writerFailures).toBe(0);
    expect(board!.echo.create.length).toBeGreaterThan(0);
    expect(board!.fanOut.length).toBeGreaterThan(0);
    // The walking and the board are counted apart, and the board's share is not nothing.
    expect(report.bytes.walking).toBeGreaterThan(0);
    expect(report.bytes.board).toBeGreaterThan(0);
    expect(board!.reveal).toHaveLength(8);
    expect(board!.cleanup).toBe('notes deleted and retro discarded');
    expect(storage.retros.open()).toBeUndefined();
    expect(Object.keys(report.rows)).toEqual(expect.arrayContaining(['delay until the others see a step, median', 'received by each person, walking', 'received by each person, board', 'refused by the room']));
  });

  it('runs the plain load test without the facilitator key, which it never uses', async () => {
    const report = await runLoad({ url: BASE, teamKey: KEY, people: 4, seconds: 1, warmupMs: 300 });
    expect(report.board).toBeUndefined();
    expect(report.delays.length).toBeGreaterThan(0);
    expect(report.drops).toBe(0);
    expect(Object.keys(report.rows)).not.toContain('refused by the room');
    // A board run takes the role, so it asks for the key before it enters.
    await expect(runLoad({ url: BASE, teamKey: KEY, people: 4, seconds: 1, board: true })).rejects.toThrow(/FACILITATOR_KEY/);
  });

  it('refuses options that cannot work', async () => {
    await expect(runLoad({ ...options, people: 3, seconds: 1, board: true })).rejects.toThrow(/at least 4/);
    await expect(runLoad({ ...options, people: 26, seconds: 1 })).rejects.toThrow(/--people/);
    await expect(runLoad({ ...options, facilitatorKey: 'incorrecta', people: 4, seconds: 1, board: true })).rejects.toThrow(/facilitator key/);
  });

  it('takes its notes away and discards its own retro when it is interrupted', async () => {
    const interruption = new AbortController();
    setTimeout(() => interruption.abort(), 2800);
    await expect(runLoad({ ...options, people: 5, seconds: 30, board: true, writers: 2, signal: interruption.signal })).rejects.toThrow(/Interrupted/);
    // A retro that holds notes cannot be discarded, so a retro that is gone means that every note was deleted first.
    expect(storage.retros.open()).toBeUndefined();
  });

  it('leaves a retro that was open before the run waiting, and deletes only its own notes', async () => {
    await withRole(async () => undefined);
    const before = storage.retros.open()!;
    expect(before.phase).toBe('waiting');
    const report = await runLoad({ ...options, people: 5, seconds: 1, board: true, writers: 2 });
    expect(report.board!.cleanup).toBe('notes deleted, the retro that was already open is left waiting');
    const after = storage.retros.open()!;
    expect(after.id).toBe(before.id);
    expect(after.phase).toBe('waiting');
    expect(storage.notes.count(after.id)).toBe(0);
  });

  it('keeps its notes and its retro when asked to', async () => {
    const report = await runLoad({ ...options, people: 5, seconds: 2, board: true, writers: 3, keep: true });
    expect(report.board!.cleanup).toBe('kept as asked');
    const kept = storage.retros.open()!;
    expect(kept.phase).toBe('reveal');
    expect(storage.notes.count(kept.id)).toBeGreaterThan(0);
    // Put the office back in order for the tests that follow.
    await restoreOffice();
    expect(storage.notes.count(kept.id)).toBe(0);
  });

  it('refuses a waiting retro that has a title of its own', async () => {
    await withRole(async (facilitator) => {
      expect(await facilitator.retro('editRetro', { title: textDocument('Retro del lunes'), subtitle: null, sprint: facilitator.room.state.retro.sprint })).toBeUndefined();
    });
    await expect(runLoad({ ...options, people: 4, seconds: 1, board: true })).rejects.toThrow(/title/);
    expect(storage.retros.open()?.phase).toBe('waiting');
    await withRole(async (facilitator) => {
      await facilitator.retro('editRetro', { title: textDocument('Retro'), subtitle: null, sprint: facilitator.room.state.retro.sprint });
    });
  });

  it('refuses a board that already has notes, and leaves them alone', async () => {
    const retroId = await withRole(async (facilitator) => {
      expect(await facilitator.retro('moveRetro', { from: 'waiting', direction: 'next' })).toBeUndefined();
      await until(() => facilitator.room.state.retro.phase === 'writing', 'writing');
      const id = randomHex(12);
      const answer = await facilitator.note('createNote', { id, key: randomHex(24), region: 'well', content: textDocument('Una nota que ya estaba'), x: 10, y: 10 }, 'create');
      expect(answer.ok).toBe(true);
      expect(await facilitator.retro('moveRetro', { from: 'writing', direction: 'back' })).toBeUndefined();
      await until(() => facilitator.room.state.retro.phase === 'waiting', 'waiting');
      return facilitator.room.state.retro.id;
    });
    await expect(runLoad({ ...options, people: 4, seconds: 1, board: true })).rejects.toThrow(/already has 1 notes/);
    expect(storage.notes.count(retroId)).toBe(1);
  });
});
