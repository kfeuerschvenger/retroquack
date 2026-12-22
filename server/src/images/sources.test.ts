import { EventEmitter } from 'node:events';
import { request as httpRequest, createServer, type Server } from 'node:http';
import type { AddressInfo } from 'node:net';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ImageFailure } from './failure.ts';
import { LIMITS } from './limits.ts';
import { collect, LinkSource, UploadSource, withTimeout, type RemoteResponse } from './sources.ts';

const LINK = 'https://media.giphy.com/media/abc/giphy.gif';
const PUBLIC_ADDRESS = '151.101.1.1';
const IPV6_ADDRESS = '2606:4700::1111';
const HTTP_OK = 200;
const HTTP_FOUND = 302;
const SMALL_TIMEOUT_MS = 20;
const TEN_BYTES = 10;
const HELLO = 'hello';
const DECLARED_PARTIAL = '100';
const FAMILY_V4 = 4;
const FAMILY_V6 = 6;
const BODY_LENGTH = 3;

async function refusal(work: Promise<unknown>): Promise<string> {
  try {
    await work;
  } catch (error) {
    // The code is read by shape: a module loaded again after a reset has its own ImageFailure class.
    if (error instanceof Error && 'code' in error && typeof error.code === 'string') {return error.code;}
    throw error;
  }
  return 'accepted';
}

function answer(status: number, headers: RemoteResponse['headers'], body: Uint8Array = new Uint8Array([1, 2, 3])): RemoteResponse {
  return { status, headers, body: (async function* () { yield body; })(), close: () => {} };
}

describe('collect and withTimeout', () => {
  it('joins the chunks of a stream and refuses one that grows past the limit', async () => {
    const chunks = (async function* () { yield new Uint8Array([1, 2]); yield new Uint8Array([3]); })();
    expect([...(await collect(chunks))]).toEqual([1, 2, 3]);
    const long = (async function* () { yield new Uint8Array(TEN_BYTES); })();
    expect(await refusal(collect(long, TEN_BYTES - 1))).toBe('tooLarge');
  });

  it('refuses work that outlasts the time given, and aborts the signal the work was told about', async () => {
    let aborted = false;
    const slow = withTimeout(SMALL_TIMEOUT_MS, (signal) => new Promise<never>(() => signal.addEventListener('abort', () => { aborted = true; })));
    expect(await refusal(slow)).toBe('tooSlow');
    expect(aborted).toBe(true);
    expect(await withTimeout(SMALL_TIMEOUT_MS, () => Promise.resolve('done'))).toBe('done');
  });
});

describe('a link read through its own checks', () => {
  const open = (response: RemoteResponse) => () => Promise.resolve(response);
  const resolvePublic = () => Promise.resolve([PUBLIC_ADDRESS]);

  it('treats a name that does not resolve, or resolves to nothing, as unreachable and as refused', async () => {
    const failing = new LinkSource({ resolve: () => Promise.reject(new Error('ENOTFOUND')), open: open(answer(HTTP_OK, {})) });
    expect(await refusal(failing.read(LINK))).toBe('unreachable');
    const empty = new LinkSource({ resolve: () => Promise.resolve([]), open: open(answer(HTTP_OK, {})) });
    expect(await refusal(empty.read(LINK))).toBe('notAllowed');
  });

  it('turns a connection that fails in an unexpected way into an unreachable host', async () => {
    const source = new LinkSource({ resolve: resolvePublic, open: () => Promise.reject(new Error('boom')) });
    expect(await refusal(source.read(LINK))).toBe('unreachable');
  });

  it('keeps the reason of a connection that failed with a refusal of its own', async () => {
    const source = new LinkSource({ resolve: resolvePublic, open: () => Promise.reject(new ImageFailure('tooSlow')) });
    expect(await refusal(source.read(LINK))).toBe('tooSlow');
  });

  it('refuses a redirect that names no place, and reads a location given as a list', async () => {
    const without = new LinkSource({ resolve: resolvePublic, open: open(answer(HTTP_FOUND, {})) });
    expect(await refusal(without.read(LINK))).toBe('unreachable');
    const target = 'https://media1.giphy.com/media/abc/giphy.gif';
    const opened: string[] = [];
    const chain = new LinkSource({
      resolve: resolvePublic,
      open: (url) => {
        opened.push(url.href);
        return Promise.resolve(url.href === LINK ? answer(HTTP_FOUND, { location: [target, 'ignored'] }) : answer(HTTP_OK, { 'content-type': 'image/gif' }));
      },
    });
    expect(await chain.read(LINK)).toHaveLength(BODY_LENGTH);
    expect(opened).toEqual([LINK, target]);
  });

  it('gives up when the redirects never end', async () => {
    const source = new LinkSource({ resolve: resolvePublic, open: () => Promise.resolve(answer(HTTP_FOUND, { location: LINK })) });
    expect(await refusal(source.read(LINK))).toBe('unreachable');
  });

  it('turns a body that breaks halfway into an unreachable host', async () => {
    const broken: RemoteResponse = {
      status: HTTP_OK,
      headers: { 'content-type': 'image/gif' },
      body: (async function* () { yield new Uint8Array([1]); throw new Error('reset'); })(),
      close: () => {},
    };
    expect(await refusal(new LinkSource({ resolve: resolvePublic, open: open(broken) }).read(LINK))).toBe('unreachable');
  });

  it('resolves the name through the system resolver when none is given, and refuses a loopback address', async () => {
    const source = new LinkSource({ hosts: ['localhost'], open: () => Promise.reject(new Error('it must not connect')) });
    expect(await refusal(source.read('https://localhost/a.gif'))).toBe('notAllowed');
  });
});

describe('the connection of a link', () => {
  const requested: { options?: Record<string, unknown> } = {};

  beforeEach(() => {
    vi.resetModules();
    vi.doMock('node:https', () => ({
      request: (options: Record<string, unknown>, onResponse: (response: unknown) => void) => {
        requested.options = options;
        const emitter = Object.assign(new EventEmitter(), {
          end: () => {
            const link = (options.host as string) === 'down.giphy.com' ? undefined : Object.assign(new EventEmitter(), { statusCode: undefined, headers: { 'content-type': 'image/gif' }, destroy: vi.fn() });
            if (link) {onResponse(link);} else {emitter.emit('error', new Error('refused'));}
          },
        });
        return emitter;
      },
    }));
  });

  afterEach(() => {
    vi.doUnmock('node:https');
    vi.resetModules();
  });

  async function load() {
    return import('./sources.ts');
  }

  it('connects to the checked address by the name of the host, answers with status zero when none is given, and closes the answer', async () => {
    const { LinkSource: Fresh } = await load();
    const source = new Fresh({ resolve: () => Promise.resolve([PUBLIC_ADDRESS]) });
    // The fake answer has no status, which is not a success, so the read is refused after the connection was made as asked.
    expect(await refusal(source.read(LINK))).toBe('unreachable');
    expect(requested.options).toMatchObject({ host: 'media.giphy.com', port: 443, path: '/media/abc/giphy.gif', method: 'GET', agent: false });
    const lookup = requested.options?.lookup as (name: string, options: object, callback: (...args: unknown[]) => void) => void;
    const single = vi.fn();
    lookup('media.giphy.com', {}, single);
    expect(single).toHaveBeenCalledWith(null, PUBLIC_ADDRESS, FAMILY_V4);
    const all = vi.fn();
    lookup('media.giphy.com', { all: true }, all);
    expect(all).toHaveBeenCalledWith(null, [{ address: PUBLIC_ADDRESS, family: FAMILY_V4 }]);
  });

  it('uses the IPv6 family for an address with colons', async () => {
    const { LinkSource: Fresh } = await load();
    await refusal(new Fresh({ resolve: () => Promise.resolve([IPV6_ADDRESS]) }).read(LINK));
    const lookup = requested.options?.lookup as (name: string, options: object, callback: (...args: unknown[]) => void) => void;
    const single = vi.fn();
    lookup('media.giphy.com', {}, single);
    expect(single).toHaveBeenCalledWith(null, IPV6_ADDRESS, FAMILY_V6);
  });

  it('reports a connection that errors as unreachable', async () => {
    const { LinkSource: Fresh } = await load();
    const source = new Fresh({ hosts: ['down.giphy.com'], resolve: () => Promise.resolve([PUBLIC_ADDRESS]) });
    expect(await refusal(source.read('https://down.giphy.com/a.gif'))).toBe('unreachable');
  });
});

describe('an upload over a real connection', () => {
  let server: Server | undefined;

  afterEach(() => {
    server?.closeAllConnections();
    server?.close();
    server = undefined;
  });

  /** Starts a server on an ephemeral port whose only route reads the body with an `UploadSource`, and sends `send` to it. */
  async function upload(send: (port: number) => Promise<void>): Promise<{ code: string; size: number }> {
    let outcome: { code: string; size: number } | undefined;
    const done = new Promise<void>((resolve) => {
      server = createServer((request, response) => {
        new UploadSource().read(request).then(
          (bytes) => { outcome = { code: 'accepted', size: bytes.length }; },
          (error: unknown) => { outcome = { code: error instanceof ImageFailure ? error.code : 'other', size: 0 }; },
        ).finally(() => { response.end(); resolve(); });
      });
    });
    await new Promise<void>((resolve) => server?.listen(0, '127.0.0.1', resolve));
    await send((server?.address() as AddressInfo).port);
    await done;
    return outcome ?? { code: 'none', size: 0 };
  }

  const post = (body: Buffer | undefined, declared?: number) => (port: number) => new Promise<void>((resolve) => {
    const request = httpRequest({ port, host: '127.0.0.1', method: 'POST', headers: declared === undefined ? {} : { 'content-length': String(declared) } }, (response) => { response.resume(); response.on('end', resolve); });
    request.on('error', () => resolve());
    request.end(body);
  });

  it('reads the body as it arrives', async () => {
    expect(await upload(post(Buffer.from(HELLO)))).toEqual({ code: 'accepted', size: HELLO.length });
  });

  it('refuses a body that grows past the limit while it streams in, whatever it declared', async () => {
    const big = Buffer.alloc(LIMITS.maxInputBytes + 1);
    expect((await upload(post(big))).code).toBe('tooLarge');
  });

  it('refuses a request that is cut before its body is complete', async () => {
    const cut = (port: number) => new Promise<void>((resolve) => {
      const request = httpRequest({ port, host: '127.0.0.1', method: 'POST', headers: { 'content-length': DECLARED_PARTIAL } });
      request.on('error', () => resolve());
      request.write('partial');
      setTimeout(() => request.destroy(), SMALL_TIMEOUT_MS);
    });
    expect((await upload(cut)).code).toBe('failed');
  });
});
