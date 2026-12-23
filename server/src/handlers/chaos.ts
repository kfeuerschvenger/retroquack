import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** A facilitator turns focus mode on or off by clicking, and nobody needs to do it more than once a second. */
const FOCUS_INTERVAL_MS = 1000;

/** The messages that ask for something of the office chaos. A refusal is silent, because the shared state already shows what holds. */
export function chaosHandlers({ announce, chaos, role, throttles }: RoomContext): HandlersFor<'setFocus'> {
  const focusTurn = throttles.limit('focus', FOCUS_INTERVAL_MS);
  return {
    setFocus: (client, { focus }) => {
      if (!role.holds(client.sessionId) || !focusTurn.take(client.sessionId)) {return;}
      // The gong sounds when focus mode begins. Its end is silent.
      if (chaos.setFocus(focus) && focus) {announce('gong', {});}
    },
  };
}
