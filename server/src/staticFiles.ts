import { existsSync } from 'node:fs';
import { extname, join, resolve, sep } from 'node:path';
import express, { type Application, type Request, type RequestHandler, type Response } from 'express';

/** Files that the build names after their content. The rest keep their name when they change, so a browser has to ask each time. */
const HASHED = /[\\/]assets[\\/][^\\/]+-[\w-]{8}\.(js|css|woff2?)(\.br|\.gz)?$/;

/** Images that the build copies as they are, with their content as a version in the address, such as `x.png?v=3f9a1c20`. */
const VERSIONED = /[\\/]assets[\\/](office|lpc)[\\/][^\\/]+\.png$/;
const VERSION = /^[\w-]{8,}$/;

const IMMUTABLE = 'public, max-age=31536000, immutable';

/** The encodings that the build writes next to a text file, in the order of preference when the browser accepts both. */
const ENCODINGS = [
  { name: 'br', suffix: '.br' },
  { name: 'gzip', suffix: '.gz' },
] as const;

/**
 * Sends the compressed copy that the build wrote next to a text file, when the browser accepts it. Compressing here, on every request, would spend the processor of a small machine on each visit, so the work is done once at build time and this only picks a file.
 */
export function precompressed(root: string): RequestHandler {
  const base = resolve(root);
  return (request, response, next) => {
    pointAtCopy(request, response, base);
    next();
  };
}

/** Points the request at the compressed copy of its file when there is one that the browser accepts, and leaves it untouched otherwise. */
function pointAtCopy(request: Request, response: Response, base: string): void {
  if (request.method !== 'GET' && request.method !== 'HEAD') {return;}
  let pathname: string;
  try {
    pathname = decodeURIComponent(request.path);
  } catch {
    return;
  }
  if (pathname.endsWith('/')) {pathname += 'index.html';}
  const file = resolve(join(base, pathname));
  if (!file.startsWith(base + sep)) {return;}
  // The copy depends on the header, so a cache between the server and the browser has to keep them apart. Images and fonts have no copy and are not marked.
  const candidates = ENCODINGS.filter(({ suffix }) => existsSync(file + suffix));
  if (candidates.length === 0) {return;}
  response.vary('Accept-Encoding');
  const chosen = request.acceptsEncodings(candidates.map(({ name }) => name));
  const encoding = candidates.find(({ name }) => name === chosen);
  if (!encoding) {return;}
  // The headers of the copy are set by `copyHeaders` once the file is really sent, so a copy that has vanished since the check never labels an error page as compressed.
  response.locals.copy = { name: encoding.name, type: extname(file) };
  request.url = pathname + encoding.suffix + request.url.slice(request.path.length);
}

/** Labels the answer with the encoding and the type of the original file, when the file that goes out is a compressed copy chosen by `precompressed`. */
function copyHeaders(response: Response): void {
  const copy = response.locals.copy as { name: string; type: string } | undefined;
  if (!copy) {return;}
  response.type(copy.type);
  response.setHeader('Content-Encoding', copy.name);
}

/** The `Cache-Control` of a file of the client. */
export function cacheControl(path: string, version: string | undefined): string {
  if (HASHED.test(path)) {return IMMUTABLE;}
  // A version in the address names the content, so the same address never holds other bytes.
  if (VERSIONED.test(path) && version !== undefined && VERSION.test(version)) {return IMMUTABLE;}
  return 'no-cache';
}

/** Serves the built client: precompressed text, immutable files by content, and everything else checked on every visit. */
export function mountClient(app: Application, root: string): void {
  if (!existsSync(root)) {return;}
  app.use(precompressed(root));
  app.use(
    express.static(root, {
      setHeaders: (response, path) => {
        copyHeaders(response);
        const { query } = response.req;
        const version = typeof query?.v === 'string' ? query.v : undefined;
        response.setHeader('Cache-Control', cacheControl(path, version));
      },
    }),
  );
}
