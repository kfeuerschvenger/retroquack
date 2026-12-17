import { schema, t, type SchemaType } from '@colyseus/schema';

/** Someone in the office. The look is JSON text, because it changes rarely and always as a whole. */
export const Person = schema(
  {
    name: t.string(),
    look: t.string(),
    x: t.float32(),
    y: t.float32(),
    /** False while the connection is lost and the place is kept. */
    online: t.boolean(),
  },
  'Person',
);
export type Person = SchemaType<typeof Person>;

export const DuckState = schema({ x: t.uint16(), y: t.uint16() }, 'DuckState');
export type DuckState = SchemaType<typeof DuckState>;

/**
 * Everything that all the browsers share. `facilitator` is the session id of the person who holds the role, or an empty text while it is vacant. It names a connection, never an identity, and it is cleared when that connection ends.
 */
export const OfficeRoomState = schema({ people: t.map(Person), duck: t.ref(DuckState), facilitator: t.string() }, 'OfficeRoomState');
export type OfficeRoomState = SchemaType<typeof OfficeRoomState>;
