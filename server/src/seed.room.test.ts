import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { Server } from '@colyseus/core';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { readKeys, ToolError } from '../tools/lib/office.ts';
import { describeSeed, runSeed } from '../tools/lib/seedRetro.ts';
import { startServer } from './createServer.ts';
import { createImages, type Images } from './images/index.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_677;
const URL = `http://localhost:${PORT}`;
const KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
const keys = { url: URL, teamKey: KEY, facilitatorKey: FACILITATOR_KEY };

let server: Server;
let storage: Storage;
let images: Images;
let directory: string;

beforeAll(async () => {
  directory = mkdtempSync(join(tmpdir(), 'retroquack-seed-'));
  storage = openStorage(':memory:');
  images = createImages(join(directory, 'images'));
  server = await startServer(PORT, { team: await hashKey(KEY), facilitator: await hashKey(FACILITATOR_KEY) }, storage, images);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  await images.close();
  storage.close();
  rmSync(directory, { recursive: true, force: true });
});

describe('seeding a retro', () => {
  it('walks a whole retro into the filing cabinet, with its notes, images, stacks, votes and actions', async () => {
    const summary = await runSeed({ ...keys, through: 'archive' });
    expect(summary).toMatchObject({ archived: true, images: 2, notes: { well: 8, badly: 9, ideas: 8, actions: 5 }, stacks: [2, 3, 2] });
    expect(summary.votes.map(({ mode }) => mode)).toEqual(['anonymous', 'zones']);
    // Five bots answer the anonymous vote, so its split is shown and stored.
    expect(summary.votes[0]).toMatchObject({ totals: [4, 1], answered: 5 });
    expect(summary.votes[1]?.totals?.reduce((sum, count) => sum + count, 0)).toBe(5);
    expect(summary.actions.filter(({ owner }) => owner !== null)).toHaveLength(4);
    expect(summary.actions.map(({ review }) => review).sort()).toEqual(['drop', 'drop', 'keep', 'keep', 'keep']);

    // Closing leaves no retro open, so the next facilitator starts a new one.
    expect(storage.retros.open()).toBeUndefined();
    expect(describeSeed(summary).join('\n')).toContain('closed and in the filing cabinet');
  });

  it('starts the next retro with the kept actions, which do not count as a board that already has notes', async () => {
    const summary = await runSeed({ ...keys, through: 'writing' });
    expect(summary).toMatchObject({ archived: false, stage: 'writing', notes: { well: 8, badly: 9, ideas: 8, actions: 3 } });
  });

  it('refuses a board that already has notes unless it is forced', async () => {
    await expect(runSeed({ ...keys, through: 'writing' })).rejects.toThrow(/already has 25 notes.*--force/);
    const summary = await runSeed({ ...keys, through: 'writing', force: true });
    expect(summary.notes).toMatchObject({ well: 16, badly: 18, ideas: 16 });
  });

  it('refuses a facilitator key that is wrong, and options that cannot work', async () => {
    await expect(runSeed({ ...keys, facilitatorKey: 'incorrecta' })).rejects.toThrow(/facilitator key/);
    await expect(runSeed({ ...keys, teamKey: 'incorrecta' })).rejects.toThrow(/team key/);
    await expect(runSeed({ ...keys, bots: 2 })).rejects.toThrow(/--bots/);
    await expect(runSeed({ ...keys, through: 'closed' as never })).rejects.toThrow(/--through/);
  });
});

describe('reading the keys', () => {
  it('uses the development keys only for a server on this machine', () => {
    expect(readKeys('http://localhost:2567', {})).toEqual({ teamKey: 'cuac', facilitatorKey: 'pato' });
    expect(() => readKeys('https://retroquack.example.com', {})).toThrow(ToolError);
    // A run that never takes the role does not need its key.
    expect(readKeys('https://retroquack.example.com', { TEAM_KEY: 'a'.repeat(6) }, false)).toEqual({ teamKey: 'aaaaaa', facilitatorKey: undefined });
    expect(readKeys('wss://retroquack.example.com', { TEAM_KEY: 'a'.repeat(6), FACILITATOR_KEY: 'b'.repeat(6) })).toEqual({ teamKey: 'aaaaaa', facilitatorKey: 'bbbbbb' });
  });
});
