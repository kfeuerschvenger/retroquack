import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { vi, type MockInstance } from 'vitest';
import type { Session } from '../tools/lib/office.ts';

/** The longest a room test waits for something the server has to send, which is several round trips when the machine is busy. */
const WAIT_TIMEOUT_MS = 5000;
const waitForOnce = vi.waitFor.bind(vi);

// vi.waitFor gives up after one second unless told otherwise, which is shorter than the setup of a room test under load.
vi.waitFor = (callback, options) => waitForOnce(callback, typeof options === 'number' ? options : { timeout: WAIT_TIMEOUT_MS, ...options });

/** An office that listens on a port that the system picked, with the keys that it was started with. */
export interface TestOffice {
  /** The address that the tools take as `--url`. */
  url: string;
  teamKey: string;
  facilitatorKey: string;
  storage: import('./storage/Storage.ts').Storage;
  /** Stops the server and removes everything that it kept. */
  close: () => Promise<void>;
}

/** Starts an office with images on an ephemeral port, so that test files running side by side never meet the same port. */
export async function startTestOffice(teamKey: string, facilitatorKey: string): Promise<TestOffice> {
  const { portOf, startServer } = await import('./createServer.ts');
  const { createImages } = await import('./images/index.ts');
  const { openStorage } = await import('./storage/Storage.ts');
  const { hashKey } = await import('./teamKey.ts');
  const directory = mkdtempSync(join(tmpdir(), 'retroquack-tools-'));
  const storage = openStorage(':memory:');
  const images = createImages(join(directory, 'images'));
  const server = await startServer(0, { team: await hashKey(teamKey), facilitator: await hashKey(facilitatorKey) }, storage, images);
  const close = async () => {
    await server.gracefullyShutdown(false);
    await images.close();
    storage.close();
    rmSync(directory, { recursive: true, force: true });
  };
  return { url: `http://localhost:${portOf(server)}`, teamKey, facilitatorKey, storage, close };
}

type Listener = (type: string, payload: unknown) => void;

/** A person of the office that records what it sends and lets a test play the room: `emit` reaches whoever listens, and `receive` reaches the handler that the code registered for a type of message. */
export function fakeSession(id = 'me') {
  const listeners = new Set<Listener>();
  const handlers = new Map<string, (payload: unknown) => void>();
  const sent: { type: string; payload: unknown }[] = [];
  return {
    id,
    name: `Fake ${id}`,
    sent,
    notes: new Map<string, unknown>(),
    refusals: [] as unknown[],
    room: {
      sessionId: id,
      state: { facilitator: '', people: new Map<string, { x: number; y: number }>(), retro: { id: '', phase: 'waiting', title: '', subtitle: '', sprint: 1, vote: undefined as unknown } },
      onMessage: (type: string, handler: (payload: never) => void) => void handlers.set(type, handler as (payload: unknown) => void),
    },
    send: (type: string, payload: unknown) => void sent.push({ type, payload }),
    listen: (listener: Listener) => {
      listeners.add(listener);
      return () => void listeners.delete(listener);
    },
    emit: (type: string, payload: unknown) => {
      for (const listener of listeners) {listener(type, payload);}
    },
    receive: (type: string, payload: unknown) => handlers.get(type)?.(payload),
    request: vi.fn(),
    retro: vi.fn(),
    note: vi.fn(),
  };
}

/** The fake person, as the type that the tools expect. */
export const asSession = (fake: ReturnType<typeof fakeSession>): Session => fake as unknown as Session;

/** What a script of the tools did: how it ended, and what it printed. */
export interface ScriptOutcome {
  exit: MockInstance;
  printed: string[];
  errors: string[];
  table: unknown[];
  /** The handler that the script installed for the interruption of the terminal. */
  interrupt?: () => void;
}

/** Runs a script of the tools in this process, as `node tools/<script>.ts <args>` would, with its process kept from ending. The caller restores the mocks when it is done with the outcome. `environment` sets variables for the run, and a value of `undefined` removes one. */
export async function runScript(load: () => Promise<unknown>, name: string, args: string[], environment: Record<string, string | undefined> = {}): Promise<ScriptOutcome> {
  const argv = [...process.argv];
  const variables = { ...process.env };
  vi.resetModules();
  const printed: string[] = [];
  const errors: string[] = [];
  const table: unknown[] = [];
  vi.spyOn(console, 'log').mockImplementation((...parts: unknown[]) => void printed.push(parts.join(' ')));
  vi.spyOn(console, 'error').mockImplementation((...parts: unknown[]) => void errors.push(parts.map(String).join(' ')));
  vi.spyOn(console, 'table').mockImplementation((rows: unknown) => void table.push(rows));
  const exit = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never);
  process.argv = ['node', name, ...args];
  for (const [variable, value] of Object.entries(environment)) {
    if (value === undefined) {delete process.env[variable];}
    else {process.env[variable] = value;}
  }
  const before = process.listeners('SIGINT');
  try {
    await load();
  } finally {
    process.argv = argv;
    process.env = variables;
  }
  const interrupt = process.listeners('SIGINT').find((listener) => !before.includes(listener));
  if (interrupt) {process.off('SIGINT', interrupt);}
  return { exit, printed, errors, table, interrupt: interrupt as (() => void) | undefined };
}
