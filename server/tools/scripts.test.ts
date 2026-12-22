import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { runScript, startTestOffice, type TestOffice } from '../src/testSetup.ts';
import { runSeed } from './lib/seedRetro.ts';

const TEAM_KEY = 'patito';
const FACILITATOR_KEY = 'capitan';
const INTERRUPT_AFTER_MS = 600;
const SCRIPT_TIMEOUT_MS = 60_000;
const UNREACHABLE = 'http://127.0.0.1:1';

const mocks = vi.hoisted(() => ({ typed: { key: '' } }));

// The key is asked for in the terminal, so the question is answered here.
vi.mock('node:readline/promises', () => ({
  createInterface: () => ({ question: async () => mocks.typed.key, close: () => undefined }),
}));

const scripts = {
  seed: () => import('./seed.ts'),
  load: () => import('./load-test.ts'),
  hashKey: () => import('./hash-key.ts'),
};

let office: TestOffice;

beforeAll(async () => {
  office = await startTestOffice(TEAM_KEY, FACILITATOR_KEY);
});
afterAll(async () => {
  await office.close();
});
afterEach(() => {
  vi.restoreAllMocks();
});

const run = (script: keyof typeof scripts, args: string[], environment: Record<string, string | undefined> = {}) => runScript(scripts[script], script, args, { TEAM_KEY, FACILITATOR_KEY, ...environment });

describe('npm run hash-key', () => {
  it('prints the hash of the team key that was typed, as the variable that the server reads', async () => {
    mocks.typed.key = '  una clave larga  ';
    const outcome = await run('hashKey', []);
    expect(outcome.printed).toHaveLength(1);
    expect(outcome.printed[0]).toMatch(/^TEAM_KEY_HASH=.+/);
    expect(outcome.printed[0]).not.toContain('una clave larga');
    expect(outcome.exit).not.toHaveBeenCalled();
  });

  it('prints the hash of the facilitator key for --facilitator, and it is not the hash of the same text as a team key', async () => {
    mocks.typed.key = 'otra clave larga';
    const team = await run('hashKey', []);
    const facilitator = await run('hashKey', ['--facilitator']);
    expect(facilitator.printed[0]).toMatch(/^FACILITATOR_KEY_HASH=.+/);
    // Each hash carries its own salt, so two hashes of one key differ.
    expect(facilitator.printed[0]?.split('=')[1]).not.toBe(team.printed[0]?.split('=')[1]);
  });

  it('refuses a key that is too short, and says how long it has to be', async () => {
    mocks.typed.key = 'corta';
    const outcome = await run('hashKey', []);
    expect(outcome.errors).toEqual(['The key needs at least 6 characters.']);
    expect(outcome.exit).toHaveBeenCalledWith(1);
  });
});

describe('npm run load', () => {
  it('walks people for the seconds that it was told, prints the measures as a table and ends well', async () => {
    const outcome = await run('load', ['--url', office.url, '--people', '2', '--seconds', '1']);
    expect(outcome.printed[0]).toMatch(/^2 people are in\. Walking for 1 seconds\.$/);
    expect(Object.keys(outcome.table[0] as object)).toContain('lost connections');
    expect(outcome.exit).toHaveBeenCalledWith(0);
    expect(outcome.errors).toEqual([]);
  }, SCRIPT_TIMEOUT_MS);

  it('takes the facilitator role and writes on the board with --board', async () => {
    const outcome = await run('load', ['--url', office.url, '--people', '4', '--seconds', '1', '--board', '--writers', '2']);
    expect(outcome.printed[0]).toContain('with 2 of them writing');
    expect(Object.keys(outcome.table[0] as object)).toContain('board afterwards');
    expect((outcome.table[0] as Record<string, string>)['board afterwards']).toBe('notes deleted and retro discarded');
    expect(outcome.exit).toHaveBeenCalledWith(0);
  }, SCRIPT_TIMEOUT_MS);

  it('ends with an error when nobody answers at the address', async () => {
    const outcome = await run('load', ['--url', UNREACHABLE, '--people', '2', '--seconds', '1']);
    expect(outcome.errors[0]).toContain('Could not enter the office');
    expect(outcome.exit).toHaveBeenCalledWith(1);
    expect(outcome.table).toEqual([]);
  });

  it('asks for the key of a server that is not on this machine, which is never read from the command line', async () => {
    const outcome = await run('load', ['--url', 'https://retroquack.example.com'], { TEAM_KEY: undefined, FACILITATOR_KEY: undefined });
    expect(outcome.errors).toEqual(['Set TEAM_KEY in the environment: the key of the office at this address.']);
    expect(outcome.exit).toHaveBeenCalledWith(1);
  });

  it('stops the run and says so on the first Ctrl+C', async () => {
    const outcome = await run('load', ['--url', office.url, '--people', '2', '--seconds', '1']);
    expect(outcome.interrupt).toBeTypeOf('function');
    outcome.interrupt?.();
    expect(outcome.errors).toContain('Stopping, and taking the notes of the run away. Press Ctrl+C again to leave them.');
  }, SCRIPT_TIMEOUT_MS);
});

describe('npm run seed', () => {
  it('refuses a stage that does not exist, before it enters the office', async () => {
    const outcome = await run('seed', ['--url', office.url, '--through', 'closed']);
    expect(outcome.errors).toEqual(['--through must be one of writing, reveal, discussion, closing, archive']);
    expect(outcome.exit).toHaveBeenCalledWith(1);
  });

  it('refuses a facilitator key that is wrong, and does not print the key', async () => {
    const outcome = await run('seed', ['--url', office.url, '--bots', '3'], { FACILITATOR_KEY: 'incorrecta' });
    expect(outcome.errors).toEqual(['The office refused the facilitator key. Check FACILITATOR_KEY.']);
    expect(outcome.exit).toHaveBeenCalledWith(1);
  });

  it('refuses a number of bots that the vote cannot work with', async () => {
    const outcome = await run('seed', ['--url', office.url, '--bots', '2']);
    expect(outcome.errors[0]).toContain('--bots must be a whole number from 3 to 20');
    expect(outcome.exit).toHaveBeenCalledWith(1);
  });

  it('writes the notes of a retro and describes what it left on the board', async () => {
    const outcome = await run('seed', ['--url', office.url, '--through', 'writing', '--bots', '3']);
    const text = outcome.printed.join('\n');
    expect(text).toContain('The facilitator holds the role.');
    expect(text).toContain('3 bots are in.');
    expect(text).toContain('Retro "Retro de ejemplo", sprint 1, left at the stage "writing".');
    expect(text).toContain('Notes: 8 went well, 9 went badly, 8 ideas, 0 actions. 2 of them carry an image.');
    expect(outcome.exit).toHaveBeenCalledWith(0);
    expect(outcome.errors).toEqual([]);
  }, SCRIPT_TIMEOUT_MS);

  it('refuses a board that already has notes, and adds to it with --force', async () => {
    const refused = await run('seed', ['--url', office.url, '--through', 'writing', '--bots', '3']);
    expect(refused.errors[0]).toContain('The board already has 25 notes. Use --force');
    expect(refused.exit).toHaveBeenCalledWith(1);
    const forced = await run('seed', ['--url', office.url, '--through', 'writing', '--bots', '3', '--force']);
    expect(forced.printed.join('\n')).toContain('Notes: 16 went well, 18 went badly, 16 ideas, 0 actions.');
    expect(forced.exit).toHaveBeenCalledWith(0);
  }, SCRIPT_TIMEOUT_MS);

  it('stops at once when it is interrupted, and what was written stays on the board', async () => {
    const interruption = new AbortController();
    setTimeout(() => interruption.abort(), INTERRUPT_AFTER_MS);
    await expect(runSeed({ url: office.url, teamKey: TEAM_KEY, facilitatorKey: FACILITATOR_KEY, through: 'writing', force: true, signal: interruption.signal })).rejects.toThrow('Interrupted. What was written so far stays on the board.');
  }, SCRIPT_TIMEOUT_MS);

  it('says what the first Ctrl+C does', async () => {
    const outcome = await run('seed', ['--url', office.url, '--through', 'closed']);
    outcome.interrupt?.();
    expect(outcome.errors).toContain('Stopping. What was written so far stays on the board.');
  });
});
