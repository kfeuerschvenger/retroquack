import type { ServerMessages } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** Answering a vote takes one click, so a faster second answer is a double click or a script. */
const VOTE_INTERVAL_MS = 250;

/** The messages that ask for something of a vote. */
type VoteMessages = 'startVote' | 'endVote' | 'dismissVote' | 'castVote';

/** The votes: the facilitator opens, ends and dismisses them, and everybody answers. */
export function voteHandlers({ retro, votes, throttles }: RoomContext): HandlersFor<VoteMessages> {
  const cast = throttles.limit('vote', VOTE_INTERVAL_MS);
  return {
    startVote: (client, request) => retro.facilitated(client, 'vote', () => votes.start(request)),
    endVote: (client) => retro.facilitated(client, 'vote', () => votes.end()),
    dismissVote: (client) => retro.facilitated(client, 'vote', () => votes.dismiss()),
    castVote: (client, { id, option }) => {
      if (cast.take(client.sessionId)) {votes.cast(client.sessionId, id, option);}
      else {client.send('voteAnswer', { action: 'cast', id, ok: false, reason: 'throttled' } satisfies ServerMessages['voteAnswer']);}
    },
  };
}
