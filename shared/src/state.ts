import { schema, t, type SchemaType } from '@colyseus/schema';

/** What one connection receives of the fields behind `view()`. */
export { StateView } from '@colyseus/schema';

/** Someone in the office. The look is JSON text, because it changes rarely and always as a whole. */
export const Person = schema(
  {
    name: t.string(),
    look: t.string(),
    x: t.float32(),
    y: t.float32(),
    /** False while the connection is lost and the place is kept. */
    online: t.boolean(),
    /** The cups of coffee that still work, from 0 to 3. When they wear off is for the server only. */
    coffee: t.uint8().default(0),
  },
  'Person',
);
export type Person = SchemaType<typeof Person>;

/** A duck on the floor. `asleep` is true while the resident duck naps, and no other duck has it. It is behind `view()`, so a page that does not know it never receives it. */
export const DuckState = schema({ x: t.uint16(), y: t.uint16(), rain: t.boolean(), asleep: t.boolean().view() }, 'DuckState');
export type DuckState = SchemaType<typeof DuckState>;

/** The goose that chases the released ducks out. Its position means something only while it is present. */
export const GooseState = schema({ present: t.boolean(), x: t.uint16(), y: t.uint16() }, 'GooseState');
export type GooseState = SchemaType<typeof GooseState>;

/** A rolling chair: the session id of who rides it, or an empty text while it is free, and where it is. */
export const ChairState = schema({ rider: t.string(), x: t.uint16(), y: t.uint16() }, 'ChairState');
export type ChairState = SchemaType<typeof ChairState>;

/** What a throw left on the floor. It says nothing of who threw it. The browsers pick how it looks from its `id`, so all of them show the same. */
export const MarkState = schema({ id: t.uint32(), kind: t.string(), x: t.uint16(), y: t.uint16() }, 'MarkState');
export type MarkState = SchemaType<typeof MarkState>;

/**
 * The retro that is open. Without one, `id` is an empty text. The title and subtitle come twice: as plain text, for labels and for anything that cannot show formatting, and as the stored document in JSON text, which is what the board draws. A subtitle document is empty text when there is no subtitle.
 */
export const RetroState = schema(
  {
    id: t.string(),
    title: t.string(),
    subtitle: t.string(),
    titleDoc: t.string(),
    subtitleDoc: t.string(),
    sprint: t.uint16(),
    /** The sprint that the next retro suggests. */
    nextSprint: t.uint16(),
    /** One of the phases, or an empty text without a retro. */
    phase: t.string(),
    /** When the timer of private writing ends, in milliseconds since the epoch of the server, or 0 without a timer. It stays after the end, to show that time is up. */
    timerEndsAt: t.float64(),
    /** How many people in the office said that they are ready, and how many said that they need more time. Who said it is for the facilitator only, and it travels in the `marks` message. */
    readyCount: t.uint16(),
    moreCount: t.uint16(),
    /** The region that the facilitator expanded to full screen for everybody, or an empty text when none is. It lives in the room only: a phase change, a closed retro or a restart clears it. */
    expanded: t.string(),
    /** The vote that is open or whose results are on show, as JSON text, or an empty text when there is none. It never holds who answered what. */
    vote: t.string(),
  },
  'RetroState',
);
export type RetroState = SchemaType<typeof RetroState>;

/**
 * The office chaos that lasts, so that somebody who enters sees it at once. `focus` is focus mode, which stops all of it. `event` is the name of the running event, or an empty text without one, and `eventEndsAt` and `restEndsAt` are when it ends and when the next may start, in milliseconds since the epoch of the server, or 0.
 */
export const ChaosState = schema({ focus: t.boolean(), event: t.string(), eventEndsAt: t.float64(), restEndsAt: t.float64() }, 'ChaosState');
export type ChaosState = SchemaType<typeof ChaosState>;

/**
 * Everything that all the browsers share. `ducks` holds every duck by its id. `facilitator` is the session id of the person who holds the role, or an empty text while it is vacant. It names a connection, never an identity, and it is cleared when that connection ends.
 *
 * `chairs` holds every rolling chair by its id. `chair` is the same object as one of them, for pages that know a single chair. `floorMarks` holds the marks of the throws by their id, the oldest first.
 *
 * A page decodes the state by the position of each field, and a field that it does not know garbles what it reads after it, people included. So a field is only added at the end of its structure and behind `view()`, which keeps it from every connection that did not ask for it.
 */
export const OfficeRoomState = schema({ people: t.map(Person), ducks: t.map(DuckState), goose: t.ref(GooseState), facilitator: t.string(), retro: t.ref(RetroState), chaos: t.ref(ChaosState), chair: t.ref(ChairState), chairs: t.map(ChairState).view(), floorMarks: t.map(MarkState).view() }, 'OfficeRoomState');
export type OfficeRoomState = SchemaType<typeof OfficeRoomState>;
