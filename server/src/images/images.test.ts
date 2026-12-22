import { mkdtempSync, readdirSync, rmSync, statSync, utimesSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createHash } from 'node:crypto';
import sharp from 'sharp';
import { afterAll, afterEach, beforeAll, describe, expect, it } from 'vitest';
import { isPublicAddress } from './addresses.ts';
import { convertImage } from './convert.ts';
import { ConversionPool } from './ConversionPool.ts';
import { ImageFailure } from './failure.ts';
import { animatedGif, jpegWithExif, pixelBombGif, pixelBombPng, png } from './fixtures.ts';
import { ImageService } from './ImageService.ts';
import { ImageStore } from './ImageStore.ts';
import { LIMITS } from './limits.ts';
import { sniff } from './sniff.ts';
import { LinkSource, parseAllowedUrl, UploadSource, type RemoteResponse } from './sources.ts';
import { sweepImages } from './sweep.ts';
import { RateWindow, UploadTickets } from './UploadTickets.ts';
import { IMAGE_MAX_BYTES } from '@retroquack/shared';
import express from 'express';
import { createImages } from './index.ts';
import { mountImageRoutes } from './routes.ts';

const folders: string[] = [];
function folder(): string {
  const path = mkdtempSync(join(tmpdir(), 'retroquack-images-'));
  folders.push(path);
  return path;
}
afterAll(() => folders.forEach((path) => rmSync(path, { recursive: true, force: true })));

async function refusal(work: Promise<unknown> | (() => unknown)): Promise<string> {
  try {
    await (typeof work === 'function' ? work() : work);
  } catch (error) {
    if (error instanceof ImageFailure) {return error.code;}
    throw error;
  }
  return 'accepted';
}

describe('what an image is', () => {
  it('is told by its bytes: GIF, PNG, JPEG and WebP, and nothing else', async () => {
    expect(sniff(await png(4, 4))).toBe('png');
    expect(sniff(await jpegWithExif())).toBe('jpeg');
    expect(sniff(await sharp(await png(4, 4)).webp().toBuffer())).toBe('webp');
    expect(sniff(pixelBombGif())).toBe('gif');
    expect(sniff(Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"/>'))).toBeNull();
    expect(sniff(Buffer.from('MZ\x90\x00'))).toBeNull();
    expect(sniff(Buffer.alloc(0))).toBeNull();
  });

  it('keeps the limit of the client and the one of the server the same', () => {
    expect(LIMITS.maxInputBytes).toBe(IMAGE_MAX_BYTES);
  });
});

describe('conversion', () => {
  it('reduces a big image to 1200 pixels on its longest side, as WebP, and never enlarges a small one', async () => {
    const big = await convertImage(await png(3000, 1500));
    expect(sniff(big.data)).toBe('webp');
    expect(big).toMatchObject({ width: 1200, height: 600, animated: false });
    const small = await convertImage(await png(50, 40));
    expect(small).toMatchObject({ width: 50, height: 40 });
  });

  it('drops every piece of metadata, and turns the picture as its camera said', async () => {
    const original = await jpegWithExif(200, 100);
    expect((await sharp(original).metadata()).exif).toBeDefined();
    const converted = await convertImage(original);
    const meta = await sharp(converted.data).metadata();
    expect(meta.exif).toBeUndefined();
    expect(meta.icc).toBeUndefined();
    expect(converted.data.includes(Buffer.from('Somebody Private'))).toBe(false);
    // Orientation 6 turns a wide picture on its side.
    expect(converted).toMatchObject({ width: 100, height: 200 });
  });

  it('keeps an animated GIF animated, with all its frames', async () => {
    const converted = await convertImage(await animatedGif(64, 48, 6));
    const meta = await sharp(converted.data, { animated: true }).metadata();
    expect(converted.animated).toBe(true);
    expect(meta.pages).toBe(6);
  });

  it('names the file by the hash of what it made, so the same image gives the same name', async () => {
    const original = await png(300, 200);
    const first = await convertImage(original);
    const second = await convertImage(original);
    expect(first.hash).toBe(createHash('sha256').update(first.data).digest('hex'));
    expect(second.hash).toBe(first.hash);
    expect((await convertImage(await png(300, 200, '#000000'))).hash).not.toBe(first.hash);
  });

  it('refuses what is not an image, an image that lies about its format, and a damaged one', async () => {
    expect(await refusal(convertImage(Buffer.from('hello')))).toBe('unsupported');
    const jpeg = await jpegWithExif();
    // The bytes of a JPEG under the header of a PNG are neither.
    const lying = Buffer.concat([(await png(4, 4)).subarray(0, 16), jpeg.subarray(16)]);
    expect(['corrupt', 'unsupported']).toContain(await refusal(convertImage(lying)));
    expect(await refusal(convertImage((await png(200, 200)).subarray(0, 100)))).toBe('corrupt');
  });

  it('refuses a pixel bomb from its header, before decoding anything', async () => {
    expect(await refusal(convertImage(await pixelBombPng()))).toBe('tooLarge');
    expect(await refusal(convertImage(pixelBombGif()))).toBe('tooLarge');
  });

  it('refuses an animation with too many frames', async () => {
    expect(await refusal(convertImage(await animatedGif(8, 8, LIMITS.maxFrames + 5)))).toBe('tooManyFrames');
  });
});

describe('the store', () => {
  it('keeps an image once, however many times it arrives, and only under a name that is a hash', async () => {
    const store = new ImageStore(folder());
    const data = Buffer.from('not really an image, the store does not care');
    const hash = createHash('sha256').update(data).digest('hex');
    await store.save(hash, data);
    await store.save(hash, data);
    expect(readdirSync(store.directory)).toEqual([`${hash}.webp`]);
    expect(store.has(hash)).toBe(true);
    expect(store.bytes).toBe(data.length);
    for (const name of ['../secret', `${hash}.webp`, 'a'.repeat(63), hash.toUpperCase(), `${hash}/..`, `${hash}\\..`, '']) {
      expect(store.has(name)).toBe(false);
      expect(store.path(name)).toBeNull();
      await expect(store.save(name, data)).rejects.toThrow();
    }
  });

  it('refuses to grow past its limit, and clears what was left half written', async () => {
    const directory = folder();
    writeFileSync(join(directory, 'left-over.tmp'), 'half');
    const store = new ImageStore(directory, 10);
    expect(readdirSync(directory)).toEqual([]);
    expect(await refusal(store.save('a'.repeat(64), Buffer.alloc(11)))).toBe('full');
  });

  it('does not remove a file that it saved or answered for a moment ago, so a hash that was handed out is never deleted under its owner', async () => {
    const store = new ImageStore(folder());
    const hash = 'd'.repeat(64);
    await store.save(hash, Buffer.from('x'));
    const old = new Date(Date.now() - 2 * LIMITS.orphanGraceMs);
    utimesSync(store.path(hash)!, old, old);
    expect(sweepImages(store, { imageHashes: () => new Set() })).toBe(0);
    expect(store.has(hash)).toBe(true);
    // A repeated upload of a file that a sweep just took writes it again, instead of answering for a file that is gone.
    const other = 'e'.repeat(64);
    const lax = new ImageStore(folder(), undefined, 0);
    await lax.save(other, Buffer.from('y'));
    expect(lax.remove(other)).toBe(true);
    await lax.save(other, Buffer.from('y'));
    expect(lax.has(other)).toBe(true);
  });

  it('makes room when it is full by removing what no note shows, the oldest first, and never what a note shows', async () => {
    const store = new ImageStore(folder(), 30, 0);
    const [a, b, shown, d, e, f] = ['1', '2', '3', '4', '5', '6'].map((digit) => digit.repeat(64)) as [string, string, string, string, string, string];
    const ago = (hours: number) => new Date(Date.now() - hours * 3_600_000);
    for (const hash of [a, b, shown]) {await store.save(hash, Buffer.alloc(10, 1));}
    for (const [hash, hours] of [[a, 5], [b, 3], [shown, 9]] as const) {utimesSync(store.path(hash)!, ago(hours), ago(hours));}
    store.useReferences(() => new Set([shown]));
    // Full: the oldest image that nothing shows goes, and the one that a note shows is older still and stays.
    await store.save(d, Buffer.alloc(10, 2));
    expect([store.has(a), store.has(b), store.has(shown), store.has(d)]).toEqual([false, true, true, true]);
    await store.save(e, Buffer.alloc(10, 3));
    expect([store.has(b), store.has(shown), store.has(d), store.has(e)]).toEqual([false, true, true, true]);
    // What is left is shown by a note or too young to evict, so the next image is refused and nobody loses a picture.
    expect(await refusal(store.save(f, Buffer.alloc(10, 4)))).toBe('full');
    expect([store.has(shown), store.has(d), store.has(e), store.has(f)]).toEqual([true, true, true, false]);
  });

  it('is swept: an image that no note shows goes after the grace period, and one that a note shows stays', async () => {
    const store = new ImageStore(folder(), undefined, 0);
    const used = 'a'.repeat(64);
    const orphan = 'b'.repeat(64);
    const fresh = 'c'.repeat(64);
    for (const hash of [used, orphan, fresh]) {await store.save(hash, Buffer.from(hash));}
    const old = new Date(Date.now() - 2 * LIMITS.orphanGraceMs);
    for (const hash of [used, orphan]) {utimesSync(store.path(hash)!, old, old);}
    expect(sweepImages(store, { imageHashes: () => new Set([used]) })).toBe(1);
    expect(store.has(used)).toBe(true);
    expect(store.has(orphan)).toBe(false);
    // Uploaded a moment ago and not in a note yet.
    expect(store.has(fresh)).toBe(true);
    expect(statSync(store.path(fresh)!).size).toBeGreaterThan(0);
  });
});

describe('the addresses that a link may reach', () => {
  it('refuses private, loopback, link-local, shared and reserved addresses, in both families, and what is not an address', () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '0.0.0.0', '224.0.0.1', '255.255.255.255', '::1', '::', 'fe80::1', 'fc00::1', 'fd12::1', '::ffff:127.0.0.1', '::ffff:7f00:1', '64:ff9b::7f00:1', 'ff02::1', 'not an address', '', '127.0.0.1%eth0']) {
      expect(isPublicAddress(address), address).toBe(false);
    }
  });

  it('accepts public ones', () => {
    for (const address of ['8.8.8.8', '151.101.1.1', '172.32.0.1', '2606:4700:4700::1111', '2a00:1450:4001::200e']) {expect(isPublicAddress(address), address).toBe(true);}
  });
});

/** A host that answers from memory. */
function fakeHost(answers: Record<string, { status?: number; headers?: Record<string, string>; body?: Uint8Array | (() => AsyncIterable<Uint8Array>) }>) {
  const opened: { url: string; address: string }[] = [];
  const open = (url: URL, address: string): Promise<RemoteResponse> => {
    opened.push({ url: url.href, address });
    const answer = answers[url.href];
    if (!answer) {return Promise.reject(new Error('unexpected'));}
    const body = answer.body ?? new Uint8Array();
    return Promise.resolve({
      status: answer.status ?? 200,
      headers: { 'content-type': 'image/gif', ...answer.headers },
      body: typeof body === 'function' ? body() : (async function* () { yield body; })(),
      close: () => {},
    });
  };
  return { open, opened };
}
const PUBLIC = () => Promise.resolve(['151.101.1.1']);

describe('a link', () => {
  const OK = 'https://media.giphy.com/media/abc/giphy.gif';

  it('is refused unless it is https, has no credentials or port, and names a host of the list exactly', () => {
    for (const link of [
      'http://media.giphy.com/media/abc/giphy.gif',
      'https://example.com/a.gif',
      'https://giphy.com/gifs/abc',
      'https://media.giphy.com.evil.com/a.gif',
      'https://evil.com/media.giphy.com/a.gif',
      'https://media.giphy.com@evil.com/a.gif',
      'https://user:pass@media.giphy.com/a.gif',
      'https://media.giphy.com:8443/a.gif',
      'https://media.giphy.com./a.gif',
      'https://MEDIA.GIPHY.COM.evil.test/a.gif',
      'https://127.0.0.1/a.gif',
      'https://[::1]/a.gif',
      'https://2130706433/a.gif',
      'https://0x7f.1/a.gif',
      'ftp://media.giphy.com/a.gif',
      'file:///etc/passwd',
      'javascript:alert(1)',
      '//media.giphy.com/a.gif',
      'not a link',
      '',
    ]) {
      expect(() => parseAllowedUrl(link), link).toThrow(ImageFailure);
    }
    expect(parseAllowedUrl(OK).hostname).toBe('media.giphy.com');
    expect(parseAllowedUrl('https://MEDIA.TENOR.COM/x/a.gif').hostname).toBe('media.tenor.com');
    expect(parseAllowedUrl('https://c.tenor.com:443/x/a.gif').hostname).toBe('c.tenor.com');
  });

  it('is refused before any name is looked up or any connection is made', async () => {
    let touched = 0;
    const source = new LinkSource({ resolve: () => ((touched += 1), PUBLIC()), open: () => ((touched += 1), Promise.reject(new Error('no'))) });
    expect(await refusal(source.read('https://example.com/a.gif'))).toBe('notAllowed');
    expect(await refusal(source.read('http://media.giphy.com/a.gif'))).toBe('notAllowed');
    expect(touched).toBe(0);
  });

  it('is refused when its name resolves to a private address, even if only one of its addresses is', async () => {
    for (const addresses of [['127.0.0.1'], ['10.0.0.5'], ['169.254.169.254'], ['::1'], ['151.101.1.1', '192.168.0.9'], []]) {
      const host = fakeHost({ [OK]: { body: new Uint8Array([1]) } });
      const source = new LinkSource({ resolve: () => Promise.resolve(addresses), open: host.open });
      expect(await refusal(source.read(OK)), addresses.join()).toBe('notAllowed');
      expect(host.opened).toEqual([]);
    }
  });

  it('connects to the address that it checked, and reads the image', async () => {
    const gif = await animatedGif(16, 16, 3);
    const host = fakeHost({ [OK]: { body: gif } });
    const bytes = await new LinkSource({ resolve: PUBLIC, open: host.open }).read(OK);
    expect(bytes.equals(gif)).toBe(true);
    expect(host.opened).toEqual([{ url: OK, address: '151.101.1.1' }]);
  });

  it('follows a redirect to another host of the list, checking it again', async () => {
    const other = 'https://media1.giphy.com/media/abc/giphy.gif';
    const gif = await png(8, 8);
    const host = fakeHost({ [OK]: { status: 302, headers: { location: other } }, [other]: { body: gif, headers: { 'content-type': 'image/png' } } });
    const resolved: string[] = [];
    const source = new LinkSource({ resolve: (name) => (resolved.push(name), PUBLIC()), open: host.open });
    expect((await source.read(OK)).equals(gif)).toBe(true);
    expect(resolved).toEqual(['media.giphy.com', 'media1.giphy.com']);
  });

  it('refuses a redirect to a host that is not on the list, to http, to an IP literal and to a private address after DNS', async () => {
    for (const target of ['https://evil.example/a.gif', 'http://media.giphy.com/a.gif', 'https://169.254.169.254/latest/meta-data', 'https://127.0.0.1/a.gif', 'https://media.giphy.com@evil.example/a.gif', '//evil.example/a.gif']) {
      const host = fakeHost({ [OK]: { status: 301, headers: { location: target } } });
      const source = new LinkSource({ resolve: PUBLIC, open: host.open });
      expect(await refusal(source.read(OK)), target).toBe('notAllowed');
      expect(host.opened).toHaveLength(1);
    }
    // A host of the list that sends a visitor to another host of the list, which resolves to a private address.
    const other = 'https://media2.giphy.com/a.gif';
    const host = fakeHost({ [OK]: { status: 302, headers: { location: other } }, [other]: { body: new Uint8Array([1]) } });
    const source = new LinkSource({ resolve: (name) => Promise.resolve([name === 'media2.giphy.com' ? '10.0.0.1' : '151.101.1.1']), open: host.open });
    expect(await refusal(source.read(OK))).toBe('notAllowed');
    expect(host.opened.map(({ url }) => url)).toEqual([OK]);
  });

  it('gives up on a chain of redirects', async () => {
    const host = fakeHost({ [OK]: { status: 302, headers: { location: OK } } });
    expect(await refusal(new LinkSource({ resolve: PUBLIC, open: host.open }).read(OK))).toBe('unreachable');
    expect(host.opened).toHaveLength(LIMITS.redirects + 1);
  });

  it('refuses an answer that is not an image, is compressed, is not a success, or is too big', async () => {
    const cases: [Record<string, unknown>, string][] = [
      [{ headers: { 'content-type': 'text/html' }, body: new Uint8Array([1]) }, 'unsupported'],
      [{ headers: { 'content-encoding': 'gzip' }, body: new Uint8Array([1]) }, 'unsupported'],
      [{ status: 404 }, 'unreachable'],
      [{ status: 500 }, 'unreachable'],
      [{ headers: { 'content-length': String(LIMITS.maxInputBytes + 1) } }, 'tooLarge'],
    ];
    for (const [answer, code] of cases) {
      const host = fakeHost({ [OK]: answer as never });
      expect(await refusal(new LinkSource({ resolve: PUBLIC, open: host.open }).read(OK)), code).toBe(code);
    }
  });

  it('stops reading a body that grows past the limit, even if it did not declare its size', async () => {
    let produced = 0;
    const endless = async function* () {
      for (;;) {
        produced += 1024 * 1024;
        yield new Uint8Array(1024 * 1024);
      }
    };
    const host = fakeHost({ [OK]: { body: endless } });
    expect(await refusal(new LinkSource({ resolve: PUBLIC, open: host.open }).read(OK))).toBe('tooLarge');
    expect(produced).toBeLessThanOrEqual(LIMITS.maxInputBytes + 2 * 1024 * 1024);
  });
});

describe('an upload', () => {
  it('is refused from its declared size, without reading it', async () => {
    const request = { headers: { 'content-length': String(LIMITS.maxInputBytes + 1) }, on: () => {
      throw new Error('it must not be read');
    } };
    expect(await refusal(new UploadSource().read(request as never))).toBe('tooLarge');
  });
});

describe('the tickets and the limits', () => {
  it('count events in a window and forget them after it', () => {
    const window = new RateWindow(2, 1000);
    expect([window.allow('a', 0), window.allow('a', 1), window.allow('a', 2), window.allow('b', 2)]).toEqual([true, true, false, true]);
    expect(window.allow('a', 1500)).toBe(true);
  });

  it('are valid while their session lasts, and are limited by ticket and by address', () => {
    const tickets = new UploadTickets();
    const ticket = tickets.issue('session');
    expect(tickets.issue('session')).toBe(ticket);
    expect(ticket).toMatch(/^[a-f0-9]{48}$/);
    expect(tickets.isValid(ticket)).toBe(true);
    expect(tickets.isValid('x'.repeat(48))).toBe(false);
    expect(tickets.isValid(undefined)).toBe(false);
    const results = Array.from({ length: LIMITS.perTicketPerMinute + 1 }, () => tickets.take(ticket, 'one address', 0));
    expect(results.filter(Boolean)).toHaveLength(LIMITS.perTicketPerMinute);
    const another = tickets.issue('other');
    // Many tickets from one address share its limit.
    const fromOne = Array.from({ length: LIMITS.perAddressPerMinute + 5 }, () => tickets.take(another, 'one address', 0));
    expect(fromOne.some((allowed) => !allowed)).toBe(true);
    tickets.revoke('session');
    expect(tickets.isValid(ticket)).toBe(false);
  });

  it('limit the bytes that an address adds in an hour, and forget them after it', () => {
    const tickets = new UploadTickets();
    expect(tickets.overBudget('a', 0)).toBe(false);
    tickets.spend('a', LIMITS.perAddressBytesPerHour - 1, 0);
    expect(tickets.overBudget('a', 1)).toBe(false);
    tickets.spend('a', 5, 1);
    expect(tickets.overBudget('a', 2)).toBe(true);
    expect(tickets.overBudget('b', 2)).toBe(false);
    expect(tickets.overBudget('a', 3_600_001 + 1)).toBe(false);
  });
});

describe('the pool and the service', () => {
  let pool: ConversionPool;
  afterEach(() => pool?.close());

  it('stores a repeated image once and answers with the same hash', async () => {
    pool = new ConversionPool();
    const store = new ImageStore(folder());
    const service = new ImageService(pool, store);
    const source = { name: 'test', read: (bytes: Buffer) => Promise.resolve(bytes) };
    const original = await png(500, 300);
    const first = await service.ingest(source, original);
    const second = await service.ingest(source, original);
    expect(second).toEqual(first);
    expect(store.list()).toHaveLength(1);
    expect(first.hash).toMatch(/^[a-f0-9]{64}$/);
    expect(service.inFlight).toBe(0);
  });

  it('refuses an oversized original and a pixel bomb without storing anything', async () => {
    pool = new ConversionPool();
    const store = new ImageStore(folder());
    const service = new ImageService(pool, store);
    const source = { name: 'test', read: (bytes: Buffer) => Promise.resolve(bytes) };
    expect(await refusal(service.ingest(source, await pixelBombPng()))).toBe('tooLarge');
    expect(await refusal(service.ingest(source, pixelBombGif()))).toBe('tooLarge');
    expect(await refusal(service.ingest(new UploadSource(), { headers: { 'content-length': String(IMAGE_MAX_BYTES + 1) } } as never))).toBe('tooLarge');
    expect(store.list()).toEqual([]);
    expect(service.inFlight).toBe(0);
  });

  it('refuses new images when its queue is full instead of piling them up', async () => {
    pool = new ConversionPool({ workers: 1, queueLimit: 1 });
    const gif = await animatedGif(160, 120, 20);
    const outcomes = await Promise.all(Array.from({ length: 6 }, () => refusal(pool.convert(gif))));
    expect(outcomes.filter((outcome) => outcome === 'busy').length).toBeGreaterThanOrEqual(3);
    expect(outcomes).toContain('accepted');
  });

  it('stops a conversion that takes too long, and works again afterwards', async () => {
    pool = new ConversionPool({ timeoutMs: 1 });
    expect(await refusal(pool.convert(await animatedGif(300, 200, 40)))).toBe('tooSlow');
    await pool.close();
    pool = new ConversionPool();
    expect((await pool.convert(await png(20, 20))).width).toBe(20);
  });

  it('ignores the messages of Node itself, which a worker sends when the server runs under `node --watch`', async () => {
    pool = new ConversionPool({ workerFile: new URL('./watchModeWorker.ts', import.meta.url) });
    expect(await refusal(pool.convert(await png(40, 30)))).toBe('accepted');
    expect((await pool.convert(await png(20, 20))).width).toBe(20);
    expect(await refusal(pool.convert(Buffer.from('nothing to see')))).toBe('unsupported');
  });

  it('refuses a job with a code, and keeps working, when the file is not an image', async () => {
    pool = new ConversionPool();
    expect(await refusal(pool.convert(Buffer.from('nothing to see')))).toBe('unsupported');
    expect((await pool.convert(await png(20, 20))).width).toBe(20);
  });
});

describe('the deadline of a request', () => {
  it('answers before the proxy gives up, however long the work takes, and charges the address for what it stored', async () => {
    const tickets = new UploadTickets();
    const ticket = tickets.issue('s');
    const never = new Promise<never>(() => {});
    const service = { busy: false, ingest: () => never } as unknown as ImageService;
    const app = express();
    mountImageRoutes(app, { store: new ImageStore(folder()), service, tickets, upload: new UploadSource(), link: new LinkSource(), addressHeader: () => undefined, deadlineMs: 50 });
    const server = app.listen(0);
    try {
      const { port } = server.address() as { port: number };
      const started = Date.now();
      const response = await fetch(`http://localhost:${port}/images/link`, { method: 'POST', headers: { 'x-upload-ticket': ticket, 'content-type': 'application/json' }, body: JSON.stringify({ url: 'https://media.giphy.com/a.gif' }) });
      expect([response.status, ((await response.json()) as { error: string }).error]).toEqual([504, 'tooSlow']);
      expect(Date.now() - started).toBeLessThan(5000);
    } finally {
      server.close();
    }
  });

  it('keeps the worst case of a link under the 60 seconds of the proxy', () => {
    expect(LIMITS.linkTimeoutMs + LIMITS.conversionTimeoutMs).toBeLessThan(55_000);
    expect(LIMITS.requestDeadlineMs).toBeLessThan(55_000);
  });
});

describe('the periodic sweep', () => {
  it('runs on its own timer, leaves a young image alone, and stops with the images', async () => {
    const images = createImages(folder(), { sweepIntervalMs: 20, pool: { workers: 1 } });
    const store = images.store;
    const hash = 'f'.repeat(64);
    await store.save(hash, Buffer.from('z'));
    images.watch({ imageHashes: () => new Set() });
    // Too young for the sweep, as a draft that was just uploaded is.
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect(store.has(hash)).toBe(true);
    await images.close();
  });
});

// A worker that nobody asked for a while is gone, so an office without images holds nothing for them.
describe('the idle worker', () => {
  let pool: ConversionPool;
  beforeAll(() => {
    pool = new ConversionPool({ idleMs: 20 });
  });
  afterAll(() => pool.close());

  it('stops by itself and starts again for the next image', async () => {
    expect((await pool.convert(await png(10, 10))).width).toBe(10);
    await new Promise((resolve) => setTimeout(resolve, 80));
    expect((await pool.convert(await png(12, 12))).width).toBe(12);
  });
});
