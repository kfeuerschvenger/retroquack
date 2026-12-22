import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** A person changes their mark by clicking, and a double click is the fastest honest use. */
const MARK_INTERVAL_MS = 150;

/** The messages that ask for something of the retro. */
type RetroMessages = 'createRetro' | 'editRetro' | 'discardRetro' | 'moveRetro' | 'closeRetro' | 'startTimer' | 'addTime' | 'stopTimer' | 'expandRegion' | 'markReady';

/** The retro and its phases, for the facilitator: setting it up, moving it, closing it, its timer and the view of a region. Also the mark of every person. */
export function retroHandlers({ director, retro, throttles }: RoomContext): HandlersFor<RetroMessages> {
  const mark = throttles.limit('mark', MARK_INTERVAL_MS);
  return {
    createRetro: (client, request) => retro.facilitated(client, 'create', () => director.create(request)),
    editRetro: (client, request) => retro.facilitated(client, 'edit', () => director.edit(request)),
    discardRetro: (client) => retro.facilitated(client, 'discard', () => director.discard()),
    moveRetro: (client, { from, direction }) => retro.facilitated(client, 'move', () => director.move(from, direction)),
    closeRetro: (client) => retro.facilitated(client, 'close', () => retro.close()),
    startTimer: (client, { minutes }) => retro.facilitated(client, 'timer', () => director.startTimer(minutes)),
    addTime: (client, { minutes }) => retro.facilitated(client, 'timer', () => director.addTime(minutes)),
    stopTimer: (client) => retro.facilitated(client, 'timer', () => director.stopTimer()),
    expandRegion: (client, { region }) => retro.facilitated(client, 'expand', () => director.expand(region)),
    markReady: (client, { mark: kind }) => {
      if (mark.take(client.sessionId)) {director.mark(client.sessionId, kind);}
    },
  };
}
