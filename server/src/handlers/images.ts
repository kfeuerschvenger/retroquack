import type { ServerMessages } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

const TICKET_INTERVAL_MS = 1000;

/** The ticket that proves, to the routes of the images, that whoever sends an image is in the office. */
export function imageHandlers({ deps, throttles }: RoomContext): HandlersFor<'requestImageTicket'> {
  const ticket = throttles.limit('ticket', TICKET_INTERVAL_MS);
  return {
    requestImageTicket: (client) => {
      const tickets = deps.images?.tickets;
      if (tickets && ticket.take(client.sessionId)) {client.send('imageTicket', { ticket: tickets.issue(client.sessionId) } satisfies ServerMessages['imageTicket']);}
    },
  };
}
