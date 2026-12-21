import { validate, type Client, type MessageHandlerWithFormat } from '@colyseus/core';
import { clientMessages, type ClientMessageType, type ClientRequest } from '@retroquack/shared';

/** One handler for every message that a client may send, each receiving the payload that its schema in `clientMessages` produces. A message that is added to the protocol and has no handler here, or a handler whose message was renamed, does not compile. */
export type MessageHandlers = { [K in ClientMessageType]: (client: Client, request: ClientRequest<K>) => unknown };

/** The handlers of the messages that one feature owns. A feature module returns this for its own messages, and the room spreads the modules into one `MessageHandlers`. */
export type HandlersFor<K extends ClientMessageType> = Pick<MessageHandlers, K>;

/** What Colyseus registers for each message: the handler, behind the validation of the schema that has the same name in `clientMessages`. */
export type RegisteredMessages = Record<ClientMessageType, MessageHandlerWithFormat>;

/** Registers the handlers, so that each one runs only for a payload that passed its schema. */
export function registerMessages(handlers: MessageHandlers): RegisteredMessages {
  const registered: Partial<RegisteredMessages> = {};
  for (const type of Object.keys(clientMessages) as ClientMessageType[]) {
    // The handler of each type takes the payload of its own schema. Here the type is a variable, so the pairing that `MessageHandlers` guarantees is stated once.
    registered[type] = validate(clientMessages[type], handlers[type] as (client: Client, request: unknown) => unknown);
  }
  return registered as RegisteredMessages;
}
