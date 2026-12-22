import type { Server as HttpServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { fileURLToPath } from 'node:url';
import { defineRoom, defineServer, matchMaker, type Server } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@retroquack/shared';
import { mountImageRoutes } from './images/routes.ts';
import { sweepImages } from './images/sweep.ts';
import type { Images } from './images/index.ts';
import { AttemptLimiter } from './AttemptLimiter.ts';
import { FeedbackLimiter } from './FeedbackLimiter.ts';
import { log } from './log.ts';
import type { OfficeDeps } from './OfficeDeps.ts';
import { officeRoom } from './OfficeRoom.ts';
import { mountClient } from './staticFiles.ts';
import type { Storage } from './storage/Storage.ts';
import { APP_VERSION } from './version.ts';

/** The largest message a client may send. A character is the biggest one, at about 1 KB. */
const MAX_PAYLOAD = 8 * 1024;
/** The failed facilitator keys that one address may send before it is refused, fewer than for the team key because the role holds more power. */
const FACILITATOR_KEY_ATTEMPTS = 5;
const CLIENT_FILES = fileURLToPath(new URL('../../client/dist/', import.meta.url));

/** Removes the images that no note shows, and says so when it did. A failure here must never reach the room. */
export function sweepQuietly(images: Images, storage: Storage): void {
  try {
    const removed = sweepImages(images.store, storage.notes);
    if (removed > 0) {log.info(`Removed ${removed} images that no note shows`);}
  } catch (error) {
    log.error('The images could not be swept', error);
  }
}

/** The hashes of the two keys. Each one is created with `npm run hash-key`. */
export interface KeyHashes {
  team: string;
  facilitator: string;
}

/** The limits, the keys, the storage and the images of one office, with fresh counters. `addressHeader` is the header where the proxy of the deployment writes the address of the client. */
export function createOfficeDeps(keys: KeyHashes, storage: Storage, images?: Images, addressHeader?: string): OfficeDeps {
  return {
    storage,
    keyHash: keys.team,
    facilitatorKeyHash: keys.facilitator,
    limiter: new AttemptLimiter(),
    facilitatorLimiter: new AttemptLimiter(FACILITATOR_KEY_ATTEMPTS),
    feedbackLimiter: new FeedbackLimiter(),
    addressHeader,
    images: images && { store: images.store, tickets: images.tickets },
    // Closing a retro is when notes are deleted in numbers, and a quiet moment to remove the images that nothing shows any more.
    afterClose: images && (() => void sweepQuietly(images, storage)),
    now: () => Date.now(),
  };
}

/**
 * Starts the server with its only office, and returns it. The caller owns the storage and the images and closes them. Without images the office has none: the routes are not mounted and a note that names one is refused. The office is built from `deps`, which defaults to the ones that `createOfficeDeps` makes, and a test passes its own to change them while the server runs.
 */
export async function startServer(port: number, keys: KeyHashes, storage: Storage, images?: Images, deps: OfficeDeps = createOfficeDeps(keys, storage, images)) {
  images?.watch(storage.notes);
  // There is one office, opened below. Clients that could create rooms would split the team, and could fill the memory.
  matchMaker.controller.exposedMethods = ['join', 'reconnect'];
  const server = defineServer({
    greet: false,
    transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD }),
    rooms: { [ROOM_NAME]: defineRoom(officeRoom(deps)) },
    express: (app) => {
      app.get('/health', (_request, response) => void response.json({ ok: true }));
      app.get('/version', (_request, response) => void response.set('Cache-Control', 'no-cache').json({ version: APP_VERSION }));
      if (images) {mountImageRoutes(app, { ...images, addressHeader: () => deps.addressHeader });}
      mountClient(app, CLIENT_FILES);
    },
  });
  await server.listen(port);
  await matchMaker.createRoom(ROOM_NAME, {});
  return server;
}

/** The port that a started server listens on, which is the one that the system chose when the server was started on port 0. */
export function portOf(server: Server): number {
  const { server: http } = server.transport as unknown as { server: HttpServer };
  return (http.address() as AddressInfo).port;
}
