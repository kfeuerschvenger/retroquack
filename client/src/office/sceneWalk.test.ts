import { CHAIRS, isChairId, PLACES, PLAYER_START, type ChairId, type Point } from '@retroquack/shared';
import { describe, expect, it, vi, type Mock } from 'vitest';
import { OfficeBridge } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { es } from '../ui/es.ts';
import { Furniture } from './Furniture.ts';
import { OfficeScene } from './OfficeScene.ts';

vi.mock('phaser', () => {
  const events = { Events: { RESIZE: 'resize', RENDER: 'render', SHUTDOWN: 'shutdown', DESTROY: 'destroy' } };
  return { default: { Scene: class {}, Input: { Keyboard: { KeyCodes: {} } }, Scale: events, Scenes: events, TintModes: {}, BlendModes: {}, Math: {}, GameObjects: {} } };
});
vi.mock('./textures.ts', () => ({ createGlow: vi.fn(), createTexture: vi.fn(), daylightTexture: vi.fn(), shadowTexture: () => 'shadow' }));

const FRAME_MS = 20;
/** Long enough to cross the office. */
const WHOLE_WALK = 600;

/** The parts of the scene that walking to an object goes through, which the test reaches without building the office. */
interface Wiring {
  me: Point & { direction: string; cups: number; riding: boolean; jolt: () => void; place: (at: Point) => void; animate: () => void; float: () => void; stop: () => void; sink?: () => void };
  furniture: object[];
  errand: unknown;
  path: Point[];
  keys: Record<string, { isDown: boolean }>;
  throwAim: { takeClick: () => boolean };
  flock: object;
  chairViews: object[];
  colleagues: Map<string, { avatar: object }>;
  drawChairs: () => void;
  throws: object;
  responses: { listen: () => never[]; sync: Mock; play: Mock; update: Mock };
  ambient: { listen: () => () => void; welcome: Mock; seen: Mock; update: Mock };
  game: object;
  time: object;
  input: object;
  add: object;
  scale: object;
  events: object;
  tweens: object;
  buildErrand: () => unknown;
  listen: () => void;
  moveMe: (seconds: number) => void;
  update: () => void;
  zoneKey: string;
  pokeDuck: (id: string) => void;
}

/** An object as the scene sees it, with the facing of the real one. */
function furnitureOf(id: 'cabinet' | ChairId) {
  const { at, spot } = PLACES[id];
  return { id, at, spot, kind: isChairId(id) ? 'chair' : undefined, hovered: false, wasUsed: false, open: vi.fn(), offer: vi.fn(), update: vi.fn(), facingPoint: Furniture.prototype.facingPoint };
}

function office() {
  const handlers = new Map<string, (payload?: unknown) => void>();
  const on = (name: string, handler: (payload?: unknown) => void) => handlers.set(name, handler);
  const bridge = new OfficeBridge();
  const opened = vi.fn();
  bridge.on('open', opened);
  const state = { people: new Map(), retro: { vote: '' }, chairs: new Map(CHAIRS.map(({ id, home }) => [id, { rider: '', ...home }])), chaos: { focus: false, event: '', eventEndsAt: 0 } };
  const pokeDuck = vi.fn();
  const session = {
    id: 'me',
    facilitator: '',
    state,
    pokeDuck,
    move: vi.fn(),
    serverNow: () => 0,
    rideWait: { get: () => 0 },
    getConnection: () => ({ online: true }),
    onState: (handler: () => void) => {
      on('state', handler);
      return () => {};
    },
    on: (name: string, handler: (payload?: unknown) => void) => {
      on(name, handler);
      return () => {};
    },
  } as unknown as OfficeSession;
  const scene = new OfficeScene(bridge, session, false) as unknown as Wiring;
  const keys = Object.fromEntries(['up', 'down', 'left', 'right', 'w', 'a', 's', 'd'].map((name) => [name, { isDown: false }]));
  const image = { setTint: () => image, setTintMode: () => image, setDepth: () => image, setAlpha: () => image, setPosition: () => image };
  const me: Wiring['me'] = { ...PLAYER_START, direction: 'down', cups: 0, riding: false, jolt: vi.fn(), place: ({ x, y }) => Object.assign(me, { x, y }), animate: vi.fn(), float: vi.fn(), stop: vi.fn() };
  const duck: Point = { x: 0, y: 0 };
  scene.me = me;
  scene.furniture = [furnitureOf('cabinet'), ...CHAIRS.map(({ id }) => furnitureOf(id))];
  scene.flock = { update: vi.fn(), sync: vi.fn(), pokeableAt: () => duck };
  scene.chairViews = [];
  scene.throws = { showAim: vi.fn(), update: vi.fn(), sync: vi.fn() };
  scene.responses = { listen: () => [], sync: vi.fn(), play: vi.fn(), update: vi.fn() };
  scene.ambient = { listen: () => () => {}, welcome: vi.fn(), seen: vi.fn(), update: vi.fn() };
  scene.game = { loop: { rawDelta: FRAME_MS } };
  scene.time = { now: 0 };
  scene.input = { keyboard: { addKeys: () => keys, on: (name: string, handler: () => void) => on(name, handler) }, on };
  scene.add = { image: () => image };
  scene.scale = { on: vi.fn() };
  // The end of the scene is heard with the scene as its context, as Phaser binds it.
  scene.events = { on: vi.fn(), once: (name: string, handler: () => void, context: object) => on(name, handler.bind(context)) };
  scene.throwAim = { takeClick: () => false };
  scene.tweens = { add: vi.fn(), killTweensOf: vi.fn() };
  scene.errand = scene.buildErrand();
  scene.listen();
  const frames = (count = WHOLE_WALK) => {
    for (let frame = 0; frame < count; frame += 1) {scene.update();}
  };
  return { scene, bridge, keys, opened, state, duck, pokeDuck, frames, fire: (name: string, payload?: unknown) => handlers.get(name)?.(payload) };
}

/** An office whose person is on their way to the cabinet. */
function walking() {
  const made = office();
  made.bridge.emit('use', 'cabinet');
  return made;
}

type Office = ReturnType<typeof office>;

describe('the walk to an object in the office', () => {
  it('starts when an object is used from afar, and names it', () => {
    const { scene, bridge, opened } = walking();
    expect(scene.path).not.toEqual([]);
    expect(bridge.getState().heading).toBe('cabinet');
    expect(opened).not.toHaveBeenCalled();
  });

  it('opens the window once on arrival, with the person turned to the object', () => {
    const { scene, opened, frames } = walking();
    expect(scene.me.direction).toBe('down');
    frames();
    expect(opened).toHaveBeenCalledExactlyOnceWith('cabinet');
    expect(scene.me.direction).toBe('up');
  });

  it.each([
    ['a movement key', ({ scene, keys }: Office) => {
      keys.left.isDown = true;
      scene.moveMe(0);
    }],
    ['Escape', ({ fire }: Office) => fire('keydown-ESC')],
    ['a correction by the server', ({ fire }: Office) => fire('correct', PLAYER_START)],
    ['the end of the scene', ({ fire }: Office) => fire('shutdown')],
    ['a window that the interface opens', ({ bridge }: Office) => bridge.emit('open', 'cabinet')],
  ])('ends with %s', (_cause, happen) => {
    const made = walking();
    happen(made);
    expect(made.scene.path).toEqual([]);
    expect(made.bridge.getState().heading).toBeNull();
  });

  it('gives way to a click on the floor, which Escape leaves alone', () => {
    const { scene, bridge, fire } = walking();
    const floor = { x: 450, y: 560 };
    fire('pointerdown', { worldX: floor.x, worldY: floor.y });
    fire('keydown-ESC');
    expect(scene.path.at(-1)).toEqual(floor);
    expect(bridge.getState().heading).toBeNull();
  });

  it.each(CHAIRS)('says why and shows the label of the $id that somebody takes on the way', ({ id }) => {
    const { bridge, state, frames } = office();
    bridge.emit('use', id);
    frames(5);
    Object.assign(state.chairs.get(id) ?? {}, { rider: 'other' });
    frames(1);
    expect(bridge.getState().refusal).toEqual({ id, reason: es.chair.taken });
    frames(1);
    expect(bridge.getState().highlight?.id).toBe(id);
  });

  it('goes on while somebody takes another chair', () => {
    const { bridge, state, frames } = office();
    bridge.emit('use', 'redChair');
    frames(5);
    Object.assign(state.chairs.get('greenChair') ?? {}, { rider: 'other' });
    frames(1);
    expect([bridge.getState().heading, bridge.getState().refusal]).toEqual(['redChair', null]);
  });
});

describe('the chairs in the office', () => {
  /** Draws nothing but the arrows, and says which objects were asked to show one. */
  const arrows = ({ scene, frames }: Office) => {
    frames(1);
    return scene.furniture.filter((item) => (item as { update: Mock }).update.mock.lastCall?.[2]).map((item) => (item as { id: string }).id);
  };

  it('show one arrow among them, on a free one, and none once any was used', () => {
    const made = office();
    expect(arrows(made)).toEqual(['cabinet', 'purpleChair']);
    Object.assign(made.state.chairs.get('purpleChair') ?? {}, { rider: 'other' });
    expect(arrows(made)).toEqual(['cabinet', 'redChair']);
    (made.scene.furniture[3] as { wasUsed: boolean }).wasUsed = true;
    expect(arrows(made)).toEqual(['cabinet']);
  });

  it('leave their own to the rider who passes a free one', () => {
    const made = office();
    const near = PLACES.redChair.spot;
    made.scene.me.place({ x: near.x, y: near.y });
    made.scene.me.riding = true;
    Object.assign(made.state.chairs.get('purpleChair') ?? {}, { rider: 'me' });
    Object.assign(made.scene.furniture[1] as object, { spot: { x: near.x + 1, y: near.y } });
    made.frames(1);
    expect(made.bridge.getState().highlight?.id).toBe('redChair');
    Object.assign(made.scene.furniture[1] as object, { spot: { x: near.x, y: near.y } });
    made.frames(1);
    expect(made.bridge.getState().highlight?.id).toBe('purpleChair');
  });
});

describe('the drawing of the chairs', () => {
  it('gives each chair its own rider, and leaves a free one where it stands', () => {
    const { scene, state } = office();
    const views = CHAIRS.map(({ id }) => ({ id, view: { draw: vi.fn() } }));
    const other = { x: 300, y: 300, direction: 'left', sink: vi.fn() };
    // The seat of the purple chair has given under its rider.
    Object.assign(views[0]?.view ?? {}, { sink: 3 });
    scene.chairViews = views;
    scene.colleagues = new Map([['other', { avatar: other }]]);
    Object.assign(state.chairs.get('purpleChair') ?? {}, { rider: 'me' });
    Object.assign(state.chairs.get('greenChair') ?? {}, { rider: 'other' });
    scene.me.sink = vi.fn();
    scene.drawChairs();
    expect(views.map(({ view }) => view.draw.mock.lastCall)).toEqual([[scene.me, scene.me.direction, 0], [state.chairs.get('redChair'), null, 0], [other, 'left', 0]]);
    expect(scene.me.sink).toHaveBeenCalledExactlyOnceWith(3);
  });
});

describe('the responses in the office', () => {
  it('move on at every frame', () => {
    const { scene, frames } = office();
    frames(2);
    expect(scene.responses.update).toHaveBeenCalledTimes(2);
    expect(scene.responses.update).toHaveBeenLastCalledWith(expect.any(Number));
  });

  it('are told of every change of the shared state', () => {
    const { scene, state, fire } = office();
    scene.zoneKey = '';
    fire('state');
    expect(scene.responses.sync).toHaveBeenCalledExactlyOnceWith(state);
  });

  it('bounce an object as its window opens', () => {
    const { scene, bridge } = office();
    bridge.emit('open', 'cabinet');
    expect(scene.responses.play).toHaveBeenCalledExactlyOnceWith('cabinet', 'bounce');
  });
});

describe('turning in the office', () => {
  it('is towards an object next to the person when the interface opens its window, and not to one far off', () => {
    const { scene, bridge } = office();
    scene.me.direction = 'left';
    bridge.emit('open', 'cabinet');
    expect(scene.me.direction).toBe('left');
    scene.me.place({ x: PLACES.cabinet.spot.x, y: PLACES.cabinet.spot.y });
    bridge.emit('open', 'cabinet');
    expect(scene.me.direction).toBe('up');
  });

  it('is towards a duck that is poked, after the walk to it when it is far', () => {
    const { scene, duck, pokeDuck, frames } = office();
    Object.assign(duck, { x: PLAYER_START.x + 60, y: PLAYER_START.y });
    scene.pokeDuck('resident');
    expect([pokeDuck.mock.calls, scene.me.direction]).toEqual([[['resident']], 'right']);
    Object.assign(duck, { x: PLAYER_START.x - 300, y: PLAYER_START.y });
    scene.pokeDuck('resident');
    expect(pokeDuck).toHaveBeenCalledOnce();
    frames();
    expect([pokeDuck.mock.calls.length, scene.me.direction]).toEqual([2, 'left']);
  });
});
