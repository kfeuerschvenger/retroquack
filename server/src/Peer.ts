import type { ServerMessages } from '@retroquack/shared';

/** A connection, as far as a service of the room needs it: who it is and how to tell it something. A Colyseus client is one, and so is anything that a test makes up. */
export interface Peer {
  readonly sessionId: string;
  send<K extends keyof ServerMessages>(type: K, payload: ServerMessages[K]): void;
}
