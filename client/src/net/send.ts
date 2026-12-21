import type { ClientMessageType, Payload } from '@retroquack/shared';

/** Sends one message to the room. The type picks the payload, so a message that was renamed in the protocol, or a field that changed in its schema, stops compiling here. */
export type Send = <K extends ClientMessageType>(type: K, payload: Payload<K>) => void;
