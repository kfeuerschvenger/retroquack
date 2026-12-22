import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** The suggestion box. Open to everybody and in every phase: an opinion is about the app, so it belongs to no retro and needs no facilitator. */
export function feedbackHandlers({ feedback }: RoomContext): HandlersFor<'sendFeedback' | 'requestFeedback'> {
  return {
    sendFeedback: (client, request) => {
      const answer = feedback.send(client.sessionId, request);
      if (answer) {client.send('feedbackAnswer', answer);}
    },
    requestFeedback: (client, { before }) => client.send('feedbackList', feedback.list(client.sessionId, before)),
  };
}
