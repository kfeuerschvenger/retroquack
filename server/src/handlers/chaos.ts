import { COFFEE_INTERVAL_MS, DUCK_RELEASE_INTERVAL_MS, type ServerMessages } from '@retroquack/shared';
import type { HandlersFor } from '../messageHandlers.ts';
import type { RoomContext } from './context.ts';

/** A facilitator turns focus mode on or off by clicking, and nobody needs to do it more than once a second. */
const FOCUS_INTERVAL_MS = 1000;
/** How often one connection may press the red button. */
const PRESS_INTERVAL_MS = 5000;

/** The messages that ask for something of the office chaos. */
type ChaosMessages = 'setFocus' | 'pressRedButton' | 'releaseDuck' | 'drinkCoffee';

/** The handlers of those messages. A refusal is silent, because the shared state already shows what holds. */
export function chaosHandlers({ announce, chaos, coffee, ducks, role, throttles }: RoomContext): HandlersFor<ChaosMessages> {
  const focusTurn = throttles.limit('focus', FOCUS_INTERVAL_MS);
  const pressTurn = throttles.limit('redButton', PRESS_INTERVAL_MS);
  const releaseTurn = throttles.limit('releaseDuck', DUCK_RELEASE_INTERVAL_MS);
  const coffeeTurn = throttles.limit('coffee', COFFEE_INTERVAL_MS);
  return {
    drinkCoffee: (client) => {
      if (!coffeeTurn.ready(client.sessionId) || !coffee.drink(client.sessionId)) {return;}
      coffeeTurn.spend(client.sessionId);
      client.send('coffeeServed', {} satisfies ServerMessages['coffeeServed']);
    },
    // A refused release costs no wait and is not answered. The room-wide limits are the cap of ducks and the visit of the goose.
    releaseDuck: (client) => {
      if (!releaseTurn.ready(client.sessionId) || !ducks.release()) {return;}
      releaseTurn.spend(client.sessionId);
      // Only the sender hears of it, so nothing tells anybody else who released.
      client.send('duckReleased', {} satisfies ServerMessages['duckReleased']);
    },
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
