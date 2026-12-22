import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { hashKey } from './teamKey.ts';

const PORT_FROM_ENVIRONMENT = '4321';
const DEFAULT_PORT = 2567;
const WORKERS = '3';

/** What the boot script asked of the modules around it. */
interface Boot {
  started: { port: number; keys: { team: string; facilitator: string } }[];
  warnings: string[];
  errors: string[];
  imageOptions: unknown[];
  closed: string[];
  onShutdown: (() => Promise<void>) | undefined;
}

let boot: Boot;
let teamHash: string;
let facilitatorHash: string;

const VARIABLES = ['TEAM_KEY_HASH', 'FACILITATOR_KEY_HASH', 'CLIENT_IP_HEADER', 'PORT', 'IMAGE_WORKERS'] as const;
const saved: Record<string, string | undefined> = {};
const savedArgv = [...process.argv];

beforeEach(async () => {
  teamHash = await hashKey('team');
  facilitatorHash = await hashKey('facilitator');
  for (const name of VARIABLES) {
    saved[name] = process.env[name];
    delete process.env[name];
  }
  boot = { started: [], warnings: [], errors: [], imageOptions: [], closed: [], onShutdown: undefined };
  vi.resetModules();
  vi.doMock('./log.ts', () => ({
    log: {
      info: () => {},
      warn: (message: string) => boot.warnings.push(message),
      error: (message: string) => boot.errors.push(message),
    },
  }));
  vi.doMock('./storage/dataDir.ts', () => ({ dataDir: () => 'data-directory', databasePath: (directory: string) => `${directory}/db` }));
  vi.doMock('./storage/Storage.ts', () => ({ openStorage: () => ({ close: () => boot.closed.push('storage') }) }));
  vi.doMock('./images/index.ts', () => ({
    imagesPath: (directory: string) => `${directory}/images`,
    createImages: (_path: string, options: unknown) => {
      boot.imageOptions.push(options);
      return { close: () => { boot.closed.push('images'); return Promise.resolve(); } };
    },
  }));
  vi.doMock('./createServer.ts', () => ({
    createOfficeDeps: () => ({}),
    sweepQuietly: () => {},
    startServer: (port: number, keys: { team: string; facilitator: string }) => {
      boot.started.push({ port, keys });
      return Promise.resolve({ onShutdown: (handler: () => Promise<void>) => { boot.onShutdown = handler; } });
    },
  }));
  vi.spyOn(process, 'exit').mockImplementation((() => { throw new Error('exit'); }) as never);
});

afterEach(() => {
  for (const name of VARIABLES) {
    if (saved[name] === undefined) {delete process.env[name];} else {process.env[name] = saved[name];}
  }
  process.argv = [...savedArgv];
  vi.restoreAllMocks();
  for (const path of ['./log.ts', './storage/dataDir.ts', './storage/Storage.ts', './images/index.ts', './createServer.ts']) {vi.doUnmock(path);}
  vi.resetModules();
});

describe('starting the server', () => {
  it('listens on the default port with the hashes it was given, and shuts the workers down before the database', async () => {
    process.env.TEAM_KEY_HASH = teamHash;
    process.env.FACILITATOR_KEY_HASH = facilitatorHash;
    await import('./main.ts');
    expect(boot.started).toEqual([{ port: DEFAULT_PORT, keys: { team: teamHash, facilitator: facilitatorHash } }]);
    expect(boot.imageOptions).toEqual([{ pool: { workers: 1 } }]);
    expect(boot.warnings).toHaveLength(1);
    expect(boot.warnings[0]).toContain('CLIENT_IP_HEADER');
    await boot.onShutdown?.();
    expect(boot.closed).toEqual(['images', 'storage']);
  });

  it('takes the port, the image workers and the address header from the environment, and then has nothing to warn about', async () => {
    process.env.TEAM_KEY_HASH = teamHash;
    process.env.FACILITATOR_KEY_HASH = facilitatorHash;
    process.env.CLIENT_IP_HEADER = 'x-forwarded-for';
    process.env.PORT = PORT_FROM_ENVIRONMENT;
    process.env.IMAGE_WORKERS = WORKERS;
    await import('./main.ts');
    expect(boot.started[0]?.port).toBe(Number(PORT_FROM_ENVIRONMENT));
    expect(boot.imageOptions).toEqual([{ pool: { workers: Number(WORKERS) } }]);
    expect(boot.warnings).toEqual([]);
  });

  it('refuses to start without the key of the team, or with a malformed one', async () => {
    process.env.FACILITATOR_KEY_HASH = facilitatorHash;
    await expect(import('./main.ts')).rejects.toThrow('exit');
    expect(boot.errors[0]).toContain('TEAM_KEY_HASH is missing or malformed');
    expect(boot.started).toEqual([]);
  });

  it('refuses a malformed hash even in development, because it is a mistake and not an absence', async () => {
    process.argv = [...savedArgv, '--development'];
    process.env.TEAM_KEY_HASH = teamHash;
    process.env.FACILITATOR_KEY_HASH = 'not a hash';
    await expect(import('./main.ts')).rejects.toThrow('exit');
    expect(boot.errors[0]).toContain('FACILITATOR_KEY_HASH is missing or malformed');
  });

  it('starts a development server without keys, announcing the ones it uses instead', async () => {
    process.argv = [...savedArgv, '--development'];
    await import('./main.ts');
    expect(boot.warnings.some((message) => message.includes('"cuac"'))).toBe(true);
    expect(boot.warnings.some((message) => message.includes('"pato"'))).toBe(true);
    expect(boot.warnings.some((message) => message.includes('CLIENT_IP_HEADER'))).toBe(false);
    expect(boot.started).toHaveLength(1);
    expect(boot.started[0]?.keys.team).toMatch(/^[0-9a-f]{32}:[0-9a-f]{64}$/);
  });
});
