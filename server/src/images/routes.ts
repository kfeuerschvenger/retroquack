import { createReadStream } from 'node:fs';
import { stat } from 'node:fs/promises';
import { IMAGE_HASH_PATTERN, imageLinkSchema, IMAGES_ROUTE, TICKET_HEADER, type ImageStored } from '@retroquack/shared';
import express, { type Application, type NextFunction, type Request, type Response } from 'express';
import { FAILURE_STATUS, ImageFailure, type ImageFailureCode } from './failure.ts';
import type { ImageService } from './ImageService.ts';
import type { ImageStore } from './ImageStore.ts';
import { log } from '../log.ts';
import { LIMITS } from './limits.ts';
import type { LinkSource, UploadSource } from './sources.ts';
import type { UploadTickets } from './UploadTickets.ts';

const SHARED_ADDRESS = 'everybody';
const HTTP_NOT_MODIFIED = 304;
const HTTP_NOT_FOUND = 404;
const FILE_NAME = new RegExp(String.raw`^(${IMAGE_HASH_PATTERN.source.slice(1, -1)})\.webp$`);

export interface ImageRouteDeps {
  store: ImageStore;
  service: ImageService;
  tickets: UploadTickets;
  upload: UploadSource;
  link: LinkSource;
  /** The header where the proxy writes the address of the client, read when a request comes. */
  addressHeader: () => string | undefined;
  /** How long a request waits for its answer. It is `LIMITS.requestDeadlineMs` unless a test shortens it. */
  deadlineMs?: number;
}

function addressOf(request: Request, header: string | undefined): string {
  const value = header ? request.headers[header.toLowerCase()] : undefined;
  const last = (Array.isArray(value) ? value.join(',') : value)?.split(',').at(-1)?.trim();
  return last || SHARED_ADDRESS;
}

function fail(response: Response, code: ImageFailureCode): void {
  // Whatever may still be arriving is not wanted, so the connection closes after the answer.
  if (code === 'tooLarge' || code === 'rateLimited' || code === 'busy' || code === 'unauthorized') {response.set('Connection', 'close');}
  // This runs in the handlers of a promise, where a throw is an unhandled rejection that ends the process and takes the office with it. A code that the table does not know is a plain failure.
  const known = Object.hasOwn(FAILURE_STATUS, code);
  response.status(known ? FAILURE_STATUS[code] : FAILURE_STATUS.failed).set('Cache-Control', 'no-store').json({ error: known ? code : 'failed' });
}

/**
 * The routes of the images. Sending one needs the ticket of someone who is in the office, and is limited for each ticket and each address. Reading one needs only its hash, which is the whole name of the file: 64 hexadecimal characters that cannot be guessed, and that appear only in notes that the server sends once they are revealed.
 */
export function mountImageRoutes(app: Application, deps: ImageRouteDeps): void {
  const { store, service, tickets } = deps;

  /** Lets a request through only with a ticket that is alive and within its limits, before a single byte of the body is read. */
  const admit = (request: Request, response: Response, next: NextFunction): void => {
    const ticket = request.header(TICKET_HEADER);
    if (!tickets.isValid(ticket)) {
      fail(response, 'unauthorized');
      return;
    }
    const address = addressOf(request, deps.addressHeader());
    // The window of a minute and the bytes of the hour are both counted here, before any byte of the body is read.
    if (!tickets.take(ticket, address) || tickets.overBudget(address)) {
      response.set('Retry-After', '60');
      fail(response, 'rateLimited');
      return;
    }
    if (service.busy) {
      fail(response, 'busy');
      return;
    }
    next();
  };

  const deadlineMs = deps.deadlineMs ?? LIMITS.requestDeadlineMs;
  /**
   * Answers with the image that the work stores, or with why it could not. The answer comes within `deadlineMs` whatever happens to the work, because the proxy in front gives up at 60 seconds, and an answer that arrives after it reaches nobody. The work may finish later, and then the image is simply kept.
   */
  const answer = (request: Request, work: Promise<ImageStored>, response: Response): void => {
    const address = addressOf(request, deps.addressHeader());
    const timer = setTimeout(() => {
      if (!response.headersSent) {fail(response, 'tooSlow');}
    }, deadlineMs);
    work.then(
      (stored) => {
        clearTimeout(timer);
        // What an address adds to the folder counts against its hour, whether the file is new or was only renewed.
        tickets.spend(address, store.sizeOf(stored.hash));
        if (!response.headersSent) {response.set('Cache-Control', 'no-store').json(stored);}
      },
      (error: unknown) => {
        clearTimeout(timer);
        if (!(error instanceof ImageFailure)) {log.error('An image could not be handled', error instanceof Error ? error.message : 'unknown error');}
        if (!response.headersSent) {fail(response, error instanceof ImageFailure ? error.code : 'failed');}
      },
    ).catch((error: unknown) => {
      // Whatever went wrong while answering stays a failure of this one request.
      log.error('An image could not be answered', error instanceof Error ? error.message : 'unknown error');
      if (!response.headersSent) {fail(response, 'failed');}
    });
  };

  app.post(IMAGES_ROUTE, admit, (request, response) => {
    // When the answer is out, the connection goes with whatever is left of the body, so that a refused upload does not keep a socket busy.
    response.on('finish', () => {
      if (!request.complete) {request.destroy();}
    });
    answer(request, service.ingest(deps.upload, request), response);
  });

  app.post(`${IMAGES_ROUTE}/link`, admit, express.json({ limit: '4kb' }), (request, response) => {
    const body = imageLinkSchema.safeParse(request.body);
    if (!body.success) {
      fail(response, 'notAllowed');
      return;
    }
    answer(request, service.ingest(deps.link, body.data.url), response);
  });

  app.get(`${IMAGES_ROUTE}/:file`, (request, response) => {
    const hash = FILE_NAME.exec(String(request.params.file))?.[1];
    const path = hash ? store.path(hash) : null;
    if (!hash || !path) {
      response.status(HTTP_NOT_FOUND).end();
      return;
    }
    stat(path).then(
      ({ size }) => {
        // The name is the hash of the content, so a copy that a browser holds is right for as long as it likes.
        response.set({
          'Content-Type': 'image/webp',
          'Content-Length': String(size),
          'Cache-Control': 'public, max-age=31536000, immutable',
          ETag: `"${hash}"`,
          'X-Content-Type-Options': 'nosniff',
          'Content-Security-Policy': "default-src 'none'; sandbox",
          'Cross-Origin-Resource-Policy': 'same-origin',
          'Content-Disposition': 'inline',
        });
        if (request.header('if-none-match') === `"${hash}"`) {
          response.status(HTTP_NOT_MODIFIED).end();
          return;
        }
        createReadStream(path).on('error', () => response.destroy()).pipe(response);
      },
      () => void response.status(HTTP_NOT_FOUND).end(),
    );
  });

  // Nothing else under the folder exists: no listing, and no way into the files of the client.
  app.use(IMAGES_ROUTE, (_request, response) => void response.status(HTTP_NOT_FOUND).end());
}
