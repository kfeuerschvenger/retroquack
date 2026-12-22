import type { Client } from '@colyseus/core';
import { NOTES_PER_PERSON, type NoteAction } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { Throttle } from '../Throttles.ts';
import type { RoomContext } from './context.ts';

/** Writing a note takes longer than any of these, so an honest person never meets them. A drag sends one move when it ends, and a held arrow key sends one every few tenths of a second. */
const NOTE_CREATE_INTERVAL_MS = 300;
const NOTE_MOVE_INTERVAL_MS = 100;
const NOTE_EDIT_INTERVAL_MS = 250;

/** The wait that edits, deletes, tidying, the spotlight and the owner of an action share. */
export const noteEditTurn = ({ throttles }: Pick<RoomContext, 'throttles'>): Throttle => throttles.limit('noteEdit', NOTE_EDIT_INTERVAL_MS);

/** Runs a request of the board behind a wait, and answers `throttled` to the one that comes too soon. */
export function behind<R>(ctx: Pick<RoomContext, 'notes'>, turn: Throttle, action: NoteAction, run: (session: string, request: R) => void, idOf?: (request: NoInfer<R>) => string): (client: Client, request: R) => void {
  return (client, request) => {
    if (turn.take(client.sessionId)) {run(client.sessionId, request);}
    else {ctx.notes.refuse(client.sessionId, action, 'throttled', idOf?.(request));}
  };
}

/** The messages that ask for something of the notes. */
type NoteMessages = 'requestNotes' | 'createNote' | 'moveNote' | 'editNote' | 'deleteNote' | 'unstackNote' | 'tidyRegion' | 'spotlightNote';

/** The notes of the open retro: reading, writing, moving, editing, deleting, stacking, tidying and the spotlight. Every one of them goes through the board, and only the board turns a note into a message. */
export function noteHandlers(ctx: RoomContext): HandlersFor<NoteMessages> {
  const { notes, guests, state, throttles } = ctx;
  const create = throttles.limit('noteCreate', NOTE_CREATE_INTERVAL_MS);
  const move = throttles.limit('noteMove', NOTE_MOVE_INTERVAL_MS);
  const edit = noteEditTurn(ctx);
  const id = ({ id: noteId }: { id: string }) => noteId;

  return {
    // Never throttled: a request that is dropped leaves the author on the incognito duck after a reconnection, and nothing waits to ask again. It is cheap, it answers only the person who asked, and the limit of messages per second of the room bounds it.
    requestNotes: (client, { keys }) => notes.request(client.sessionId, keys),
    // Within what one connection may write in one retro.
    createNote: (client, request) => {
      const guest = guests.get(client.sessionId);
      if (!guest) {return;}
      if (!create.take(client.sessionId)) {
        notes.refuse(client.sessionId, 'create', 'throttled', request.id);
        return;
      }
      const retro = state.retro.id;
      if (guest.written.retro !== retro) {guest.written = { retro, count: 0 };}
      if (guest.written.count >= NOTES_PER_PERSON) {
        notes.refuse(client.sessionId, 'create', 'limitPerson', request.id);
        return;
      }
      if (notes.create(client.sessionId, request)) {guest.written.count += 1;}
    },
    moveNote: (client, request) => {
      if (move.take(client.sessionId)) {
        notes.move(client.sessionId, request);
        return;
      }
      notes.refuse(client.sessionId, 'move', 'throttled', request.id);
      // The mover has already put the note somewhere else on its own screen.
      notes.restore(client.sessionId, request.id, request.key);
    },
    editNote: behind(ctx, edit, 'edit', (session, request) => notes.edit(session, request), id),
    deleteNote: behind(ctx, edit, 'delete', (session, request) => notes.remove(session, request), id),
    unstackNote: behind(ctx, move, 'unstack', (session, request) => notes.unstack(session, request), id),
    tidyRegion: behind(ctx, edit, 'tidy', (session, { region }) => notes.tidy(session, region)),
    spotlightNote: behind(ctx, edit, 'spotlight', (session, request) => notes.spotlight(session, request)),
  };
}
