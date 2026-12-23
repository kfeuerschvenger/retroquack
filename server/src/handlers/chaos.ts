import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** A facilitator turns focus mode on or off by clicking, and nobody needs to do it more than once a second. */
const FOCUS_INTERVAL_MS = 1000;
/** How often one connection may press the red button. */
const PRESS_INTERVAL_MS = 5000;

/** The messages that ask for something of the office chaos. A refusal is silent, because the shared state already shows what holds. */
export function chaosHandlers({ announce, chaos, role, throttles }: RoomContext): HandlersFor<'setFocus' | 'pressRedButton'> {
  const focusTurn = throttles.limit('focus', FOCUS_INTERVAL_MS);
  const pressTurn = throttles.limit('redButton', PRESS_INTERVAL_MS);
  return {
    pressRedButton: (client) => {
      if (pressTurn.take(client.sessionId)) {chaos.press();}
    },
    setFocus: (client, { focus }) => {
      if (!role.holds(client.sessionId) || !focusTurn.take(client.sessionId)) {return;}
      // The gong sounds when focus mode begins. Its end is silent.
      if (chaos.setFocus(focus) && focus) {announce('gong', {});}
    },
  };
}
