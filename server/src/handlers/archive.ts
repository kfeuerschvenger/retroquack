import type { ServerMessages } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** Opening a folder asks for one board, and turning its tabs asks for another. A board is read from the database and sent whole, so this is what keeps a script from asking for them all at once. */
const ARCHIVE_INTERVAL_MS = 100;

/** The closed retros. Only a connection that entered with the team key is in the room to send these, and the answer goes to that connection alone. */
export function archiveHandlers({ archive, throttles }: RoomContext): HandlersFor<'requestArchive' | 'requestArchivedBoard'> {
  const list = throttles.limit('archiveList', ARCHIVE_INTERVAL_MS);
  const board = throttles.limit('archiveBoard', ARCHIVE_INTERVAL_MS);
  return {
    requestArchive: (client) => {
      if (list.take(client.sessionId)) {client.send('archive', archive.list() satisfies ServerMessages['archive']);}
    },
    requestArchivedBoard: (client, { id }) => {
      if (board.take(client.sessionId)) {client.send('archivedBoard', archive.board(id) satisfies ServerMessages['archivedBoard']);}
      else {client.send('archivedBoard', { ok: false, id, reason: 'throttled' } satisfies ServerMessages['archivedBoard']);}
    },
  };
}
