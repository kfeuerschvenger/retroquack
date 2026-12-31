import type { PlaceId } from '@retroquack/shared';
import type { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { readFocus } from '../net/useFocus.ts';
import { es } from '../ui/es.ts';
import { CHAIR_OBJECTS } from './chair.ts';
import { coffeeRefusal, coffeeState } from './coffee.ts';
import { crateState, releaseRefusal } from './duckCrate.ts';
import { buttonState, redButtonRefusal } from './redButton.ts';

/** What an object that does something other than open a window can reach. */
export interface ObjectContext {
  session: OfficeSession;
  bridge: OfficeBridge;
}

/** What using an object does: it opens its window, or it runs an action of its own, such as a sound or an emote. */
export type ObjectUse = { kind: 'window' } | { kind: 'action'; run: (context: ObjectContext) => void };

/** What makes an object ask for attention, with a pulse under an arrow, until the person has seen it. */
export type Attention = 'untilUsed' | 'newsUnseen' | 'never';

/** Everything the office knows about an object that people use, apart from where it stands, which `PLACES` of the shared layout says because the server needs it too. */
export interface ObjectDeclaration {
  /** The names of its pictures. An object that opens a window shows `open` while the window is out. With a `frame`, `closed` is a sheet that the office loads, and the object is one frame of it. */
  sprites: { closed: string; open?: string; strike?: readonly string[]; frame?: number };
  /** What the label over it says. The words are in `es.objects`. `restricted` is what it says to a person who may not use it. `detail` tells objects of one name apart, and is only said aloud. */
  label: { name: string; action: string; restricted?: string; detail?: string };
  /** Objects of one kind ask for attention as one: using any of them is enough, and one of them shows it. */
  kind?: 'chair';
  /** Only the facilitator may use it. For everybody else it neither glows nor asks for attention. */
  facilitatorOnly?: boolean;
  /** Its label can be pressed while it says that using it is refused, because using it then still answers. */
  answersRefusal?: boolean;
  use: ObjectUse;
  /** Whether using it would do something now. An object that would not neither glows nor asks for attention. Without this it always would. */
  ready?: (session: OfficeSession) => boolean;
  attention: Attention;
  /** Using it needs contact, as getting on it does, so a walk goes all the way to it, even from within reach. */
  contact?: boolean;
  /** What its label says once somebody else has taken it away, so that there is no point in walking on to it, or null while nobody has. */
  taken?: (session: OfficeSession) => string | null;
  /** How far in front of the things at its height it is drawn, for an object that lies on a piece of furniture. Those have no shadow of their own. */
  lift?: number;
  /** The width of its shadow, when it is not the usual one. */
  shadow?: number;
  /** How tall it stands, which sets how far its shadow leans, when its picture is taller than that. */
  castHeight?: number;
  /** Which side of the object the arrow of a pending object sits on. An object at the top of the wall has no room above it. */
  arrow?: 'above' | 'below';
}

/** Striking the gong turns focus mode on, or off when it is on. The server says who hears it. */
function strikeGong({ session }: ObjectContext): void {
  if (session.facilitator === session.id) {session.setFocus(!readFocus(session.state));}
}

/** A rest this close to its end may already be over for the server, whose clock this page only estimates. */
const REST_DOUBT_MS = 1000;

/** The server picks the event. A press that it will surely refuse is not sent, and the office says so where it was made. In doubt it is sent, and the server decides. */
function pressRedButton({ session, bridge }: ObjectContext): void {
  // Until the clock is synchronised, no rest can be told to be running.
  const soon = session.clockSynced ? session.serverNow() + REST_DOUBT_MS : Number.POSITIVE_INFINITY;
  const sent = redButtonRefusal(buttonState(session.state), soon) === null;
  if (sent) {session.pressRedButton();}
  bridge.emit('pressed', sent);
}

const crateRefusal = (session: OfficeSession): string | null => releaseRefusal(crateState(session.state, session.duckWait.get()), session.serverNow());

/** A release that the label refuses is not sent, so that it starts no wait. */
function releaseDuck({ session }: ObjectContext): void {
  if (crateRefusal(session) === null) {session.releaseDuck();}
}

const coffeeRefused = (session: OfficeSession): boolean => coffeeRefusal(coffeeState(session), session.serverNow()) !== null;

/** A cup that the label refuses is not asked for. */
function drinkCoffee({ session }: ObjectContext): void {
  if (!coffeeRefused(session)) {session.drinkCoffee();}
}

/**
 * The objects of the office, one declaration each, in the order in which they are offered to somebody who stands between two. A place of the shared layout without a declaration here, or the other way around, does not compile. The chairs come from `chair.ts`, one for each chair of the layout. An object needs its place in `shared/src/layout.ts`, its words in `es.objects`, its declaration here, and, if it opens a window, a line in `ui/windows.ts` and the module of the window.
 */
export const OFFICE_OBJECTS = {
  board: { sprites: { closed: 'board-closed', open: 'board-open' }, label: es.objects.board, use: { kind: 'window' }, attention: 'untilUsed', lift: 0, arrow: 'below' },
  cabinet: { sprites: { closed: 'cabinet-closed', open: 'cabinet-open' }, label: es.objects.cabinet, use: { kind: 'window' }, attention: 'untilUsed' },
  wardrobe: { sprites: { closed: 'wardrobe-closed', open: 'wardrobe-open' }, label: es.objects.wardrobe, use: { kind: 'window' }, attention: 'untilUsed' },
  news: { sprites: { closed: 'news-closed', open: 'news-open' }, label: es.objects.news, use: { kind: 'window' }, attention: 'newsUnseen', lift: 50 },
  feedback: { sprites: { closed: 'feedback-closed', open: 'feedback-open' }, label: es.objects.feedback, use: { kind: 'window' }, attention: 'untilUsed' },
  gong: {
    sprites: { closed: 'gong-closed', strike: ['gong-strike-1', 'gong-strike-2'] },
    label: es.objects.gong,
    use: { kind: 'action', run: strikeGong },
    attention: 'untilUsed',
    facilitatorOnly: true,
  },
  redButton: {
    sprites: { closed: 'red-button' },
    label: es.objects.redButton,
    use: { kind: 'action', run: pressRedButton },
    answersRefusal: true,
    ready: (session: OfficeSession) => redButtonRefusal(buttonState(session.state), session.serverNow()) === null,
    attention: 'untilUsed',
  },
  duckCrate: {
    sprites: { closed: 'duck-crate' },
    label: es.objects.duckCrate,
    use: { kind: 'action', run: releaseDuck },
    ready: (session: OfficeSession) => crateRefusal(session) === null,
    attention: 'untilUsed',
  },
  coffee: {
    sprites: { closed: 'coffee-counter' },
    label: es.objects.coffee,
    use: { kind: 'action', run: drinkCoffee },
    ready: (session: OfficeSession) => !coffeeRefused(session),
    attention: 'untilUsed',
    shadow: 98,
  },
  ...CHAIR_OBJECTS,
} as const satisfies Record<PlaceId, ObjectDeclaration>;

export type ObjectId = PlaceId;
export const OBJECT_IDS = Object.keys(OFFICE_OBJECTS) as ObjectId[];

type UseOf<K extends ObjectId> = (typeof OFFICE_OBJECTS)[K]['use']['kind'];
/** The objects that open a window. */
export type WindowId = { [K in ObjectId]: UseOf<K> extends 'window' ? K : never }[ObjectId];

export const WINDOW_IDS = OBJECT_IDS.filter(isWindowObject);

export function isWindowObject(id: ObjectId): id is WindowId {
  return OFFICE_OBJECTS[id].use.kind === 'window';
}

/** The declaration of an object, with the optional parts that some declarations leave out. */
export const declarationOf = (id: ObjectId): ObjectDeclaration => OFFICE_OBJECTS[id];

/** Every single picture that the objects need, so that the scene loads what the declarations name and nothing is listed twice. The sheets are loaded as sheets. */
export const OBJECT_SPRITES: readonly string[] = OBJECT_IDS.flatMap((id) => {
  const { closed, open, strike = [], frame } = declarationOf(id).sprites;
  return frame === undefined ? [closed, ...(open ? [open] : []), ...strike] : [];
});

/** What a screen reader calls an object, which tells apart those that share a name. */
export function spokenName(id: ObjectId): string {
  const { name, detail } = declarationOf(id).label;
  return detail ? `${name} ${detail}` : name;
}

/** Whether a person may use an object, which depends on whether they facilitate. */
export const usableBy = (id: ObjectId, facilitating: boolean): boolean => facilitating || !declarationOf(id).facilitatorOnly;

/** Whether this person may use an object and using it would do something now. Only then does it glow, and only then does a use count as the first one, which takes the arrow away. */
export const usableNow = (id: ObjectId, session: OfficeSession): boolean => usableBy(id, session.facilitator === session.id) && (declarationOf(id).ready?.(session) ?? true);

/** The declarations that the functions below read, which a test may replace with its own. */
type Declarations = Readonly<Record<string, Pick<ObjectDeclaration, 'use'>>>;

/** The use of an object in a set of declarations, which must have it. */
function usageOf(objects: Declarations, id: ObjectId): ObjectUse {
  const declaration = objects[id];
  if (!declaration) {
    throw new Error(`The object ${id} has no declaration`);
  }
  return declaration.use;
}

/** Asks the office to use an object, which walks to it first when it is far. It is what a click on its label, a click on the object itself and the use key all do. */
export function triggerObject(bridge: OfficeBridge, id: ObjectId): void {
  bridge.emit('use', id);
}

/** Runs the action of an object. A window object has none. */
export function runAction(id: ObjectId, context: ObjectContext, objects: Declarations = OFFICE_OBJECTS): void {
  const use = usageOf(objects, id);
  if (use.kind === 'action') {
    use.run(context);
  }
}
