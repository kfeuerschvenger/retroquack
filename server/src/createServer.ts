import { existsSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { defineRoom, defineServer, matchMaker } from '@colyseus/core';
import { WebSocketTransport } from '@colyseus/ws-transport';
import { ROOM_NAME } from '@retroquack/shared';
import express from 'express';
import { OfficeRoom } from './OfficeRoom.ts';
import type { Storage } from './storage/Storage.ts';
import { APP_VERSION } from './version.ts';

/** The largest message a client may send. A character is the biggest one, at about 1 KB. */
const MAX_PAYLOAD = 8 * 1024;
const CLIENT_FILES = fileURLToPath(new URL('../../client/dist/', import.meta.url));

/** Files that the build names after their content. The rest keep their name when they change, so a browser has to ask each time. */
const HASHED = /[\\/]assets[\\/][^\\/]+-[\w-]{8}\.(js|css|woff2?)$/;

/** The hashes of the two keys. Each one is created with `npm run hash-key`. */
export interface KeyHashes {
  team: string;
  facilitator: string;
}

/** Starts the server with its only office, and returns it. The caller owns the storage and closes it. */
export async function startServer(port: number, keys: KeyHashes, storage: Storage) {
  OfficeRoom.keyHash = keys.team;
  OfficeRoom.facilitatorKeyHash = keys.facilitator;
  OfficeRoom.storage = storage;
  // There is one office, opened below. Clients that could create rooms would split the team, and could fill the memory.
  matchMaker.controller.exposedMethods = ['join', 'reconnect'];
  const server = defineServer({
    greet: false,
    transport: new WebSocketTransport({ maxPayload: MAX_PAYLOAD }),
    rooms: { [ROOM_NAME]: defineRoom(OfficeRoom) },
    express: (app) => {
      app.get('/health', (_request, response) => void response.json({ ok: true }));
      app.get('/version', (_request, response) => void response.set('Cache-Control', 'no-cache').json({ version: APP_VERSION }));
      if (existsSync(CLIENT_FILES)) app.use(express.static(CLIENT_FILES, { setHeaders: (response, path) => void response.setHeader('Cache-Control', HASHED.test(path) ? 'public, max-age=31536000, immutable' : 'no-cache') }));
    },
  });
  await server.listen(port);
  await matchMaker.createRoom(ROOM_NAME, {});
  return server;
}
