import { promises as dns } from 'node:dns';
import type { IncomingMessage } from 'node:http';
import { request as httpsRequest } from 'node:https';
import { GIF_HOSTS } from '@retroquack/shared';
import { isPublicAddress } from './addresses.ts';
import { ImageFailure } from './failure.ts';
import { LIMITS } from './limits.ts';

/** The address families that a socket is opened with. */
const IP_V4 = 4;
const IP_V6 = 6;

/** The statuses that matter to a fetch: success, and the range of the redirects, which ends where the client errors begin. */
const HTTP_OK = 200;
const HTTP_REDIRECT_MIN = 300;
const HTTP_CLIENT_ERROR_MIN = 400;

/**
 * Where the bytes of an image come from. A source only brings bytes: what they are, how big they may get and what becomes of them is decided after, in one place, whatever the source. A GIF search plugs in here, as a source that turns the id of a result into bytes by asking a host of the list (with `LinkSource`, so that the same guards apply) and that has no way to reach anywhere else.
 */
export interface ImageSource<Input> {
  readonly name: string;
  read(input: Input): Promise<Buffer>;
}

/** Collects a stream of chunks into one buffer, and gives up as soon as it holds more than `maxBytes`, without reading the rest. */
export async function collect(chunks: AsyncIterable<Uint8Array>, maxBytes: number = LIMITS.maxInputBytes): Promise<Buffer> {
  const parts: Uint8Array[] = [];
  let size = 0;
  for await (const chunk of chunks) {
    size += chunk.byteLength;
    if (size > maxBytes) {throw new ImageFailure('tooLarge', 'over the limit while reading');}
    parts.push(chunk);
  }
  return Buffer.concat(parts, size);
}

/** Runs `work` and refuses it when it takes longer than `ms`. The work is told, so that it can close what it holds. */
export async function withTimeout<T>(ms: number, work: (signal: AbortSignal) => Promise<T>): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), ms);
  try {
    return await Promise.race([
      work(controller.signal),
      new Promise<never>((_resolve, reject) => controller.signal.addEventListener('abort', () => reject(new ImageFailure('tooSlow', 'the source was too slow')), { once: true })),
    ]);
  } finally {
    clearTimeout(timer);
  }
}

/** An upload: the body of the request itself, read as it arrives. */
export class UploadSource implements ImageSource<IncomingMessage> {
  readonly name = 'upload';

  async read(request: IncomingMessage): Promise<Buffer> {
    const declared = Number(request.headers['content-length']);
    if (Number.isFinite(declared) && declared > LIMITS.maxInputBytes) {throw new ImageFailure('tooLarge', 'declared size');}
    try {
      return await withTimeout(LIMITS.readTimeoutMs, () => this.collectBody(request));
    } catch (error) {
      // Nothing more is read. The route answers and then closes the connection, so that the rest of the body is never taken in.
      request.pause();
      request.removeAllListeners('data');
      throw error instanceof ImageFailure ? error : new ImageFailure('failed', 'the upload broke');
    }
  }

  /** Reads by events and not with `for await`, because an iterator that stops early destroys the request, and the answer could no longer be sent. */
  private collectBody(request: IncomingMessage): Promise<Buffer> {
    return new Promise((resolve, reject) => {
      const parts: Buffer[] = [];
      let size = 0;
      request.on('data', (chunk: Buffer) => {
        size += chunk.length;
        if (size > LIMITS.maxInputBytes) {
          reject(new ImageFailure('tooLarge', 'over the limit while reading'));
          return;
        }
        parts.push(chunk);
      });
      request.on('end', () => resolve(Buffer.concat(parts, size)));
      request.on('error', () => reject(new ImageFailure('failed', 'the upload broke')));
      request.on('close', () => {
        if (!request.complete) {reject(new ImageFailure('failed', 'the upload was cut'));}
      });
    });
  }
}

/** The answer of a host, as far as this code needs it. A test stands in for the network by giving its own. */
export interface RemoteResponse {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: AsyncIterable<Uint8Array>;
  close(): void;
}

export interface LinkOptions {
  hosts?: readonly string[];
  /** Every address of a name. */
  resolve?: (hostname: string) => Promise<string[]>;
  /** Asks `url` at `address`, the one that was checked. The name is only for the certificate and the Host header. */
  open?: (url: URL, address: string, signal: AbortSignal) => Promise<RemoteResponse>;
}

/** The URL that a link stands for, or a refusal. Only https, only a host of the list by its exact name, no credentials, and no port but the usual one. */
export function parseAllowedUrl(raw: string, hosts: readonly string[] = GIF_HOSTS): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImageFailure('notAllowed', 'not a URL');
  }
  const hasCredentials = url.username !== '' || url.password !== '';
  const hasOtherPort = url.port !== '' && url.port !== '443';
  if (url.protocol !== 'https:' || hasCredentials || hasOtherPort || !hosts.includes(url.hostname)) {
    throw new ImageFailure('notAllowed', 'not a host of the list');
  }
  return url;
}

async function resolveAll(hostname: string): Promise<string[]> {
  const found = await dns.lookup(hostname, { all: true, verbatim: true });
  return found.map(({ address }) => address);
}

/** Connects to the address that was checked and to no other, so that the name cannot be resolved a second time to something else. */
function openHttps(url: URL, address: string, signal: AbortSignal): Promise<RemoteResponse> {
  return new Promise((resolve, reject) => {
    const family = address.includes(':') ? IP_V6 : IP_V4;
    const request = httpsRequest(
      {
        host: url.hostname,
        port: 443,
        path: `${url.pathname}${url.search}`,
        method: 'GET',
        agent: false,
        signal,
        headers: { accept: 'image/gif,image/webp,image/png,image/jpeg', 'accept-encoding': 'identity', 'user-agent': 'RetroQuack' },
        lookup: (_name, options, callback) => {
          if ((options as { all?: boolean }).all) {(callback as unknown as (error: null, all: { address: string; family: number }[]) => void)(null, [{ address, family }]);}
          else {callback(null, address, family);}
        },
      },
      (response) => resolve({ status: response.statusCode ?? 0, headers: response.headers, body: response, close: () => response.destroy() }),
    );
    request.on('error', () => reject(new ImageFailure('unreachable', 'the connection failed')));
    request.end();
  });
}

/**
 * A link to a GIF of one of the hosts of `GIF_HOSTS`. Before any byte is asked for, the address is checked against the list and every address that its name resolves to must be public; the connection then goes to the address that was checked. A redirect is followed only to another address that passes the same checks. The answer must not be compressed, and it is read with a size limit and a time limit.
 */
export class LinkSource implements ImageSource<string> {
  readonly name = 'link';
  private readonly hosts: readonly string[];
  private readonly resolve: (hostname: string) => Promise<string[]>;
  private readonly open: (url: URL, address: string, signal: AbortSignal) => Promise<RemoteResponse>;

  constructor({ hosts = GIF_HOSTS, resolve = resolveAll, open = openHttps }: LinkOptions = {}) {
    this.hosts = hosts;
    this.resolve = resolve;
    this.open = open;
  }

  async read(link: string): Promise<Buffer> {
    // The link is checked at once, so that a refused one costs nothing, not even a name lookup.
    const first = parseAllowedUrl(link, this.hosts);
    return withTimeout(LIMITS.linkTimeoutMs, (signal) => this.follow(first, signal, LIMITS.redirects));
  }

  /** One request, then the next one when the answer is a redirect, each hop with the checks of the first. A chain is followed by recursion because every hop depends on the answer of the one before. */
  private async follow(url: URL, signal: AbortSignal, redirectsLeft: number): Promise<Buffer> {
    const address = await this.publicAddress(url.hostname);
    const response = await this.open(url, address, signal).catch((error: unknown) => {
      throw error instanceof ImageFailure ? error : new ImageFailure('unreachable');
    });
    let next: URL;
    try {
      if (!isRedirect(response.status)) {return await readImageBody(response);}
      next = this.redirectTarget(response, url);
    } catch (error) {
      throw error instanceof ImageFailure ? error : new ImageFailure('unreachable', 'the answer broke');
    } finally {
      response.close();
    }
    if (redirectsLeft <= 0) {throw new ImageFailure('unreachable', 'too many redirects');}
    return this.follow(next, signal, redirectsLeft - 1);
  }

  /** The place a redirect points to. It is checked like the first one: it may be another host of the list and no other. */
  private redirectTarget(response: RemoteResponse, from: URL): URL {
    const location = headerOf(response, 'location');
    if (!location) {throw new ImageFailure('unreachable', 'a redirect without a place');}
    return parseAllowedUrl(new URL(location, from).href, this.hosts);
  }

  /** The address to connect to. The name must resolve, and each address that it resolves to must be public. */
  private async publicAddress(hostname: string): Promise<string> {
    let addresses: string[];
    try {
      addresses = await this.resolve(hostname);
    } catch {
      throw new ImageFailure('unreachable', 'the name does not resolve');
    }
    const [first] = addresses;
    if (!first || !addresses.every(isPublicAddress)) {throw new ImageFailure('notAllowed', 'the host resolves to an address that is not public');}
    return first;
  }
}

function headerOf(response: RemoteResponse, name: string): string | undefined {
  const value = response.headers[name];
  return Array.isArray(value) ? value[0] : value;
}

const isRedirect = (status: number): boolean => status >= HTTP_REDIRECT_MIN && status < HTTP_CLIENT_ERROR_MIN;

function refuseCompressed(response: RemoteResponse): void {
  const encoding = headerOf(response, 'content-encoding');
  if (encoding && encoding.toLowerCase() !== 'identity') {throw new ImageFailure('unsupported', 'compressed answer');}
}

function refuseOversizedDeclaration(response: RemoteResponse): void {
  const declared = Number(headerOf(response, 'content-length'));
  if (Number.isFinite(declared) && declared > LIMITS.maxInputBytes) {throw new ImageFailure('tooLarge', 'declared size');}
}

function refuseNonImage(response: RemoteResponse): void {
  const type = headerOf(response, 'content-type')?.split(';')[0]?.trim().toLowerCase();
  if (!type?.startsWith('image/')) {throw new ImageFailure('unsupported', 'not an image');}
}

/** The body of a final answer, once its status and headers say that it is an uncompressed image of a size that may be read. */
async function readImageBody(response: RemoteResponse): Promise<Buffer> {
  if (response.status !== HTTP_OK) {throw new ImageFailure('unreachable', `status ${response.status}`);}
  refuseCompressed(response);
  refuseOversizedDeclaration(response);
  refuseNonImage(response);
  return collect(response.body);
}
