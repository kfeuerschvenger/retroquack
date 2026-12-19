import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@retroquack/shared';
import express from 'express';
import { mountImageRoutes } from './images/routes.ts';
import { sweepImages } from './images/sweep.ts';
import type { Images } from './images/index.ts';
import { OfficeRoom } from './OfficeRoom.ts';
import type { Storage } from './storage/Storage.ts';
import { APP_VERSION } from './version.ts';

/** The largest message a client may send. A character is the biggest one, at about 1 KB. */
const MAX_PAYLOAD = 8 * 1024;
const CLIENT_FILES = fileURLToPath(new URL('../../client/dist/', import.meta.url));

/** Files that the build names after their content. The rest keep their name when they change, so a browser has to ask each time. */
const HASHED = /[\\/]assets[\\/][^\\/]+-[\w-]{8}\.(js|css|woff2?)$/;

/** Removes the images that no note shows, and says so when it did. A failure here must never reach the room. */
export function sweepQuietly(images: Images, storage: Storage): void {
  try {
    const removed = sweepImages(images.store, storage.notes);
    if (removed > 0) console.log(`Removed ${removed} images that no note shows`);
  } catch (error) {
    console.error('The images could not be swept', error);
  }
}

/** The hashes of the two keys. Each one is created with `npm run hash-key`. */
export interface KeyHashes {
  team: string;
  facilitator: string;
}

/**
 * Starts the server with its only office, and returns it. The caller owns the storage and the images and closes them. Without images the office has none: the routes are not mounted and a note that names one is refused.
 */
export async function startServer(port: number, keys: KeyHashes, storage: Storage, images?: Images) {
  OfficeRoom.keyHash = keys.team;
  OfficeRoom.facilitatorKeyHash = keys.facilitator;
  OfficeRoom.storage = storage;
  OfficeRoom.images = images?.store;
  OfficeRoom.tickets = images?.tickets;
  images?.watch(storage.notes);
  // Closing a retro is when notes are deleted in numbers, and a quiet moment to remove the images that nothing shows any more.
  OfficeRoom.afterClose = images && (() => void sweepQuietly(images, storage));
  // There is one office, opened below. Clients that could create rooms would split the team, and could fill the memory.
  matchMaker.controller.exposedMethods = ['join', 'reconnect'];
  const server = defineServer({
    greet: false,
    transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD }),
    rooms: { [ROOM_NAME]: defineRoom(OfficeRoom) },
    express: (app) => {
      app.get('/health', (_request, response) => void response.json({ ok: true }));
      app.get('/version', (_request, response) => void response.set('Cache-Control', 'no-cache').json({ version: APP_VERSION }));
      if (images) mountImageRoutes(app, { ...images, addressHeader: () => OfficeRoom.addressHeader });
      if (existsSync(CLIENT_FILES)) app.use(express.static(CLIENT_FILES, { setHeaders: (response, path) => void response.setHeader('Cache-Control', HASHED.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
    },
  });
  await server.listen(port);
  await matchMaker.createRoom(ROOM_NAME, {});
  return server;
}
