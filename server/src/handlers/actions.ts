import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';
import { behind, noteEditTurn } from './notes.ts';

/** A facilitator reviews a handful of actions by clicking, and a double click is the fastest honest use. */
const REVIEW_INTERVAL_MS = 100;

/** The actions that a retro leaves behind: naming who is responsible for one, and the closing review. */
export function actionHandlers(ctx: RoomContext): HandlersFor<'setActionOwner' | 'reviewAction'> {
  const { notes, throttles } = ctx;
  const id = ({ id: noteId }: { id: string }) => noteId;
  // Naming an owner shares its wait with editing a note, which is the same kind of change.
  const owner = noteEditTurn(ctx);
  const review = throttles.limit('review', REVIEW_INTERVAL_MS);
  return {
    setActionOwner: behind(ctx, owner, 'owner', (session, request) => notes.setOwner(session, request), id),
    reviewAction: behind(ctx, review, 'review', (session, request) => notes.review(session, request), id),
  };
}
