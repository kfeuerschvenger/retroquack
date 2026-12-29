import type { Server } from '@colyseus/core';
import { Client, type Room as ClientRoom } from '@colyseus/sdk';
import { DEFAULT_LOOK, OfficeRoomState, ROOM_NAME, type ServerMessages } from '@retroquack/shared';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { startServer } from './createServer.ts';
import { openStorage, type Storage } from './storage/Storage.ts';
import { hashKey } from './teamKey.ts';

const PORT = 25_694;
const KEY = 'patito';
type Office = ClientRoom<unknown, OfficeRoomState>;

let server: Server;
let storage: Storage;

beforeAll(async () => {
  storage = openStorage(':memory:');
  const keys = { team: await hashKey(KEY), facilitator: await hashKey('capitan') };
  server = await startServer(PORT, keys, storage);
});
afterAll(async () => {
  await server.gracefullyShutdown(false);
  storage.close();
});

async function enter(name: string, heard: ServerMessages['thrown'][]): Promise<Office> {
  const client = new Client(`http://localhost:${PORT}`);
  const room = (await client.join(ROOM_NAME, { key: KEY, character: { name, look: DEFAULT_LOOK } }, OfficeRoomState)) as unknown as Office;
  for (const type of ['marks', 'clock']) {room.onMessage(type, () => {});}
  room.onMessage('thrown', (thrown: ServerMessages['thrown']) => heard.push(thrown));
  await vi.waitFor(() => expect(room.state.people?.get(room.sessionId)).toBeDefined());
  return room;
}

describe('a throw in the room', () => {
  it('lands in the same place for everybody, with the hit that the server decided', async () => {
    const heardByAna: ServerMessages['thrown'][] = [];
    const heardByLuis: ServerMessages['thrown'][] = [];
    const ana = await enter('Ana', heardByAna);
    const luis = await enter('Luis', heardByLuis);
    const target = await vi.waitFor(() => {
      const person = ana.state.people.get(luis.sessionId);
      expect(person).toBeDefined();
      return { x: person?.x ?? 0, y: person?.y ?? 0 };
    });
    ana.send('throw', { kind: 'tomato', ...target });
    await vi.waitFor(() => expect(heardByLuis).toHaveLength(1));
    await vi.waitFor(() => expect(heardByAna).toEqual(heardByLuis));
    expect(heardByLuis[0]).toMatchObject({ thrower: ana.sessionId, kind: 'tomato', to: target, hit: luis.sessionId });
    await ana.leave();
    await luis.leave();
  });
});
