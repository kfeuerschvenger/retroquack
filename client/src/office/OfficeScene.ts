import {
  CHAIRS, chairRiddenBy, DAYLIGHT, EMOTES, facing, isChairId, Floor, FLOOR_BOUNDS, MOVE_INTERVAL_MS, OBSTACLES, PLACES, voteZones, WALL_HEIGHT, WORLD, frameSeconds, reportRoute, walkKeys, walkPath, travelSpeed,
  type ChairId, type Point, type VoteZone,
} from '@retroquack/shared';
import Phaser from 'phaser';
import { assetUrl } from '../assetUrl.ts';
import type { Highlight, OfficeBridge, ScreenRect } from '../bridge/officeBridge.ts';
import { voteOf } from '../net/retroTexts.ts';
import type { OfficeSession } from '../net/session.ts';
import { declarationOf, OBJECT_IDS, OBJECT_SPRITES, triggerObject, usableNow, type ObjectId, type WindowId } from '../objects/registry.ts';
import { AmbientLife } from './AmbientLife.ts';
import { AttentionTurns } from './attentionTurns.ts';
import { Avatar } from './Avatar.ts';
import { addBackdrop } from './backdrop.ts';
import { ChairView } from './ChairView.ts';
import { applyMotion, cameraFollow, cameraZoom, screenTop, standingOffset } from './camera.ts';
import { DuckFlock } from './DuckFlock.ts';
import { Errand } from './errand.ts';
import { rainIsFalling } from './duckRain.ts';
import { EventShow, type LampWearer, type ShowFrame } from './EventShow.ts';
import { beaconElapsed, eventView, floatHeight } from './eventView.ts';
import { Furniture } from './Furniture.ts';
import { ObjectResponses } from './ObjectResponses.ts';
import { addProps, type PlacedProp } from './props.ts';
import { isWithin, nearestYielding, REACH } from './reach.ts';
import { warmShaders } from './shaderWarmup.ts';
import { OFFICE_SHEETS } from './sheets.ts';
import { createTexture, daylightTexture, shadowTexture } from './textures.ts';
import { duckTarget, objectTarget } from './targets.ts';
import { snapAim, ThrowAim, type AimBody } from './throwAim.ts';
import { ThrowView } from './ThrowView.ts';
import { Track } from './Track.ts';

const SHADOW_DEPTH = 1;
const OFFICE_SPRITES = [
  'wall', 'window',
  'daze', 'rug', 'clock-face',
  'poster', 'bin', 'sofa', 'low-table', 'bookshelf', 'meeting-table', 'arrow', 'mirror-ball-1', 'mirror-ball-2', 'beacon-1', 'beacon-2', 'helmet-down', 'helmet-up', 'helmet-left', 'helmet-right',
  // The pictures of the objects that people use are the ones that their declarations name.
  ...OBJECT_SPRITES,
  ...EMOTES.map((emote) => `emote-${emote}`),
];

/** The tint of each zone of a vote, from the palette of the office. They differ in hue and in lightness, and the interface names every zone as well, so that colour is never the only way to tell them apart. */
const ZONE_COLOURS = ['1f78e0', '468a47', 'f0a826', 'c0507e'].map(hexColour);
/** The ink of the office, which outlines the zones and is the colour of a zone that has none of its own. */
const INK = hexColour('271920');
const ZONE_DEPTH = 0.5;
/** How opaque the fill and the outline of a zone are while the vote is open and once it ended. */
const ZONE_FILL_ALPHA = { open: 0.55, ended: 0.28 };
const ZONE_LINE_ALPHA = { open: 0.85, ended: 0.45 };

/** The size of the patch of daylight that each window throws. */
const DAYLIGHT_SIZE = { width: 230, height: 208 };
/** The depth of the dust over everything but the names and the bubbles. */
const DUST_DEPTH = 901;
/** How opaque a speck of dust is at the brightest moment of its life. */
const DUST_PEAK_ALPHA = 0.7;

/** The destination mark that appears where a walk ends: its width, its colour and how opaque it starts. */
const MARKER_WIDTH = 18;
const MARKER_TINT = hexColour('fff09a');
const MARKER_ALPHA = 0.8;

/** The time that the wave of a pending object takes to go round. */
const WAVE_PERIOD_MS = 260;

/** A colour written the way CSS writes it, without the hash, as the number that Phaser takes. */
function hexColour(hex: string): number {
  return Number.parseInt(hex, 16);
}

type Keys = Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;

/** Someone else in the office, with the positions that arrived for them. */
interface Colleague {
  avatar: Avatar;
  track: Track;
}

/** The office: the room, the people in it, the ducks and the objects that open windows. */
export class OfficeScene extends Phaser.Scene {
  private readonly bridge: OfficeBridge;
  private readonly session: OfficeSession;
  private reducedMotion: boolean;
  private dust: Phaser.GameObjects.Particles.ParticleEmitter[] = [];
  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly colleagues = new Map<string, Colleague>();
  private me!: Avatar;
  private furniture: Furniture[] = [];
  private marker!: Phaser.GameObjects.Image;
  private chairViews: { id: ChairId; view: ChairView }[] = [];
  private readonly turns = new AttentionTurns();
  private throws!: ThrowView;
  private responses!: ObjectResponses;
  private ambient!: AmbientLife;
  private throwAim!: ThrowAim;
  /** How far over the floor a running event makes things float. */
  private floating = 0;
  private flock!: DuckFlock;
  private show!: EventShow;
  /** Whether the last frame drew an event or its beacon. */
  private showing = false;
  /** What the show is drawn from. These are filled again each frame instead of made again. */
  private readonly wearers: LampWearer[] = [];
  private readonly glows: Point[] = [];
  private readonly frame: ShowFrame = { view: null, beacon: null, reducedMotion: false, wearers: this.wearers, glows: this.glows, top: { x: 0, y: 0 } };
  private keys!: Keys;
  private path: Point[] = [];
  private errand!: Errand;
  private lastSent: Point = { x: 0, y: 0 };
  /** The stretches walked since the last report, which the server checks when the straight line to the end would cut a corner. */
  private trail: Point[] = [];
  private lastSentAt = 0;
  private focused: ObjectId | null = null;
  private unsubscribe: (() => void)[] = [];
  private zoneLayer!: Phaser.GameObjects.Graphics;
  /** The vote whose zones are drawn, so that they are drawn again only when it changes. */
  private zoneKey = '';
  private zones: VoteZone[] = [];

  constructor(bridge: OfficeBridge, session: OfficeSession, reducedMotion: boolean) {
    super('office');
    this.bridge = bridge;
    this.session = session;
    this.reducedMotion = reducedMotion;
  }

  /** Follows the setting of the animations while the office is open. */
  setReducedMotion(reduced: boolean): void {
    this.reducedMotion = reduced;
    applyMotion(reduced, this.dust, this.cameras?.main);
  }

  preload(): void {
    for (const name of OFFICE_SPRITES) {this.load.image(name, assetUrl(`office/${name}.png`));}
    for (const [name, size] of Object.entries(OFFICE_SHEETS)) {this.load.spritesheet(name, assetUrl(`office/${name}.png`), size);}
    this.load.spritesheet('duck', assetUrl('office/duck.png'), { frameWidth: 32, frameHeight: 32 });
    this.load.spritesheet('goose', assetUrl('office/goose.png'), { frameWidth: 48, frameHeight: 48 });
  }

  create(): void {
    const props = this.buildRoom();
    const { id, state } = this.session;
    const self = state.people.get(id);
    if (!self) {
      throw new Error('The office opened without the person who entered it');
    }
    const { x, y } = self;
    this.me =new Avatar(this, { x, y }, true);
    this.lastSent = { x, y };
    this.throwAim = new ThrowAim({
      bridge: this.bridge,
      canAct: () => this.canMove(),
      from: () => this.me,
      target: () => this.aimTarget(),
      now: () => performance.now(),
      throwAt: (kind, target) => this.session.throwAt(kind, target),
    });
    this.errand = this.buildErrand();
    this.flock = new DuckFlock(this, (duck) => this.throwAim.clickTarget(() => this.pokeDuck(duck)));
    this.throws = new ThrowView(this, (session) => this.avatarOf(session));
    this.responses = new ObjectResponses(this, { session: this.session, bridge: this.bridge, object: (object) => this.find(object) });
    this.buildAtmosphere();
    this.show = new EventShow(this);
    this.ambient = this.buildAmbient(props);
    this.me.dropIn();
    this.listen();
    this.syncState();
    this.fitCamera();
    warmShaders(this, [...Object.keys(OFFICE_SHEETS), ...OFFICE_SPRITES]);
  }

  update(): void {
    // The loop's own delta is smoothed, and it is cut to one 60 Hz frame for the first 120 frames and after every return to the tab, which would slow every walk then. The raw time is walked in short stretches instead.
    const seconds = frameSeconds(this.game.loop.rawDelta);
    const now = performance.now();
    this.me.jolt(now, this.reducedMotion);
    this.moveMe(seconds);
    this.reportMove(now);
    for (const { avatar, track } of this.colleagues.values()) {
      const target = track.at(now);
      const dx = target.x - avatar.x;
      const dy = target.y - avatar.y;
      avatar.direction = facing(dx, dy, avatar.direction);
      avatar.jolt(now, this.reducedMotion);
      avatar.place(target);
      avatar.animate(Math.hypot(dx, dy) > 0.01, seconds, this.reducedMotion);
    }
    this.updateEvent(now, seconds);
    this.responses.update(now);
    this.ambient.update(now, this.reducedMotion);
    this.drawChairs();
    this.drawThrows(now);
    this.updateFurniture();
    // Last, so that it reads where the ducks and the chairs are drawn in this frame.
    this.errand.step(now);
  }

  /** Draws the running event of the red button. It only changes what is seen: everybody stands and walks where they did. Without an event it draws nothing and allocates nothing, past the one time that puts the office back. */
  private updateEvent(now: number, seconds: number): void {
    const { chaos } = this.session.state;
    const serverTime = this.session.serverNow();
    const view = eventView(chaos, serverTime);
    const beacon = beaconElapsed(chaos, serverTime);
    const height = floatHeight(view, this.reducedMotion);
    this.floating = height;
    this.flock.update(now, seconds, height);
    const showing = view !== null || beacon !== null;
    if (!showing && !this.showing) {return;}
    this.showing = showing;
    this.me.float(height);
    for (const { avatar } of this.colleagues.values()) {avatar.float(height);}
    const { frame } = this;
    frame.view = view;
    frame.beacon = beacon;
    frame.reducedMotion = this.reducedMotion;
    this.lightUp(view?.event === 'blackout');
    screenTop(this.cameras.main, frame.top);
    this.show.draw(frame);
  }

  /** Says who wears a headlamp and what glows, which is nobody and nothing outside a blackout. */
  private lightUp(dark: boolean): void {
    this.wearers.length = 0;
    this.glows.length = 0;
    if (!dark) {return;}
    this.wearers.push(this.me.headlamp);
    for (const { avatar } of this.colleagues.values()) {this.wearers.push(avatar.headlamp);}
    this.flock.addGlows(this.glows);
  }

  private buildAmbient(props: readonly PlacedProp[]): AmbientLife {
    const people = () => [this.me, ...[...this.colleagues.values()].map(({ avatar }) => avatar)];
    return new AmbientLife(this, { session: this.session, props, people, ducks: this.flock });
  }

  private buildRoom(): PlacedProp[] {
    addBackdrop(this);
    const props = addProps(this);
    this.furniture = OBJECT_IDS.map((id) => {
      const { sprites, lift, arrow, shadow, kind } = declarationOf(id);
      const { at, spot } = PLACES[id];
      return new Furniture(this, {
        id, at, spot, sprites, lift, arrow, shadow, kind,
        onUse: () => this.throwAim.clickTarget(() => triggerObject(this.bridge, id)),
      });
    });
    this.zoneLayer = this.add.graphics().setDepth(ZONE_DEPTH);
    this.chairViews = CHAIRS.map(({ id, row }) => ({ id, view: new ChairView(this, this.find(id), row) }));
    return props;
  }

  private buildAtmosphere(): void {
    const daylight = daylightTexture(this, DAYLIGHT_SIZE.width, DAYLIGHT_SIZE.height);
    for (const x of DAYLIGHT) {this.add.image(x, WALL_HEIGHT, daylight).setOrigin(0).setDepth(SHADOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD);}
    const dust = createTexture(this, 'dust', 1, 1);
    dust.context.fillStyle = '#fff6d8';
    dust.context.fillRect(0, 0, 1, 1);
    dust.refresh();
    this.dust = DAYLIGHT.map((x) => this.addDust(x).setVisible(!this.reducedMotion));
  }

  private addDust(left: number): Phaser.GameObjects.Particles.ParticleEmitter {
    return this.add
      .particles(left, 0, 'dust', {
        x: { min: 16, max: 176 },
        y: { min: 100, max: 280 },
        lifespan: { min: 4000, max: 7000 },
        speedX: { min: 1, max: 6 },
        speedY: { min: -4, max: 3 },
        alpha: { onEmit: () => 0, onUpdate: (_p: unknown, _k: unknown, t: number) => Math.sin(t * Math.PI) * DUST_PEAK_ALPHA },
        frequency: 260,
      })
      .setDepth(DUST_DEPTH);
  }

  private listen(): void {
    const { KeyCodes } = Phaser.Input.Keyboard;
    const keyboard = this.input.keyboard;
    if (!keyboard) {
      throw new Error('The office needs the keyboard of the game');
    }
    // Keys are read without capturing them, so the browser keeps its own shortcuts and the interface receives what is typed.
    this.keys = keyboard.addKeys(
      { up: KeyCodes.UP, down: KeyCodes.DOWN, left: KeyCodes.LEFT, right: KeyCodes.RIGHT, w: KeyCodes.W, a: KeyCodes.A, s: KeyCodes.S, d: KeyCodes.D },
      false,
    ) as Keys;
    const use = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) {return;}
      // A focused control handles its own Enter key, and answering here as well would reopen a window that it has just closed.
      if (event.target !== document.body || this.bridge.inputLocked) {return;}
      const near = this.nearFurniture();
      if (near) {triggerObject(this.bridge, near.id);}
    };
    keyboard.on('keydown-ENTER', use);
    keyboard.on('keydown-E', use);
    // A window or a dialog that takes Escape prevents its default, which Phaser then leaves alone, and no walk goes on behind one.
    keyboard.on('keydown-ESC', () => this.errand.letGo());

    this.marker = this.add.image(0, 0, shadowTexture(this, MARKER_WIDTH)).setTint(MARKER_TINT).setTintMode(Phaser.TintModes.FILL).setDepth(2).setAlpha(0);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.canMove() && !this.throwAim.takeClick()) {this.walkTo({ x: pointer.worldX, y: pointer.worldY });}
    });

    this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
    // The camera settles while rendering, so reading it earlier would leave the labels one frame behind.
    this.events.on(Phaser.Scenes.Events.RENDER, () => {
      const objects: Partial<Record<ObjectId, ScreenRect>> = {};
      for (const item of this.furniture) {objects[item.id] = item.onScreen(this);}
      const { zoom, worldView } = this.cameras.main;
      const scale = zoom * this.scale.zoom;
      const round = (value: number) => Math.round(value * 10) / 10;
      const zones = this.zones.map((zone) => ({ x: round((zone.x - worldView.x) * scale), y: round((zone.y - worldView.y) * scale), width: round(zone.width * scale), height: round(zone.height * scale) }));
      this.bridge.update({ objects, zones });
    });
    this.unsubscribe = [
      this.bridge.on('use', (id) => this.use(id)),
      this.bridge.on('open', (id) => this.showOpen(id)),
      this.bridge.on('filed', (id) => this.find(id).close()),
      this.bridge.on('walkTo', (point) => {
        if (this.session.getConnection().online) {this.walkTo(point);}
      }),
      this.bridge.on('focusObject', (id) => (this.focused = id)),
      this.session.onState(() => this.syncState()),
      this.session.on('correct', (point) => {
        this.errand.cancel();
        this.trail = [];
        this.lastSent = point;
        this.me.place(point);
      }),
      this.session.on('emote', ({ id, emote }) => this.avatarOf(id)?.emote(emote)),
      this.session.on('bump', ({ id }) => this.avatarOf(id)?.stagger(performance.now())),
      this.session.on('duck', (event) => this.flock.act(event)),
      this.session.on('thrown', (thrown) => this.throws.launch(thrown, performance.now())),
      // With reduced motion the banner of focus mode is the only sign of a strike.
      this.session.on('gong', () => this.find('gong').strike(this.reducedMotion)),
      ...this.responses.listen(),
      this.ambient.listen(),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.release, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.release, this);
  }

  private find(id: ObjectId): Furniture {
    const item = this.furniture.find((candidate) => candidate.id === id);
    if (!item) {
      throw new Error(`The office has no object ${id}`);
    }
    return item;
  }

  private avatarOf(id: string): Avatar | undefined {
    return id === this.session.id ? this.me : this.colleagues.get(id)?.avatar;
  }

  /** Each chair goes with its rider as they are drawn, and otherwise stands where the server left it. */
  private drawChairs(): void {
    for (const { id, view } of this.chairViews) {
      const chair = this.session.state.chairs?.get(id);
      if (!chair) {continue;}
      const rider = this.avatarOf(chair.rider);
      view.draw(rider ?? chair, rider?.direction ?? null, rider ? this.floating : 0);
      rider?.sink(view.sink);
    }
  }

  /** Where the pointer aims. The place under it is worked out here, because the camera scrolls while the mouse rests. */
  private aimTarget(): Point {
    const { x, y } = this.input.activePointer;
    const bodies: AimBody[] = [];
    for (const [id, { avatar }] of this.colleagues) {
      const person = this.session.state.people.get(id);
      if (person?.online) {bodies.push({ x: avatar.x, feet: avatar.feet, floor: person });}
    }
    return snapAim(this.cameras.main.getWorldPoint(x, y), bodies);
  }

  /** Draws what is in the air and, in aim mode, where a click would land. */
  private drawThrows(now: number): void {
    const aiming = this.bridge.getState().aim !== null && this.canMove();
    this.throws.showAim(aiming ? { from: this.me, target: this.aimTarget(), cooling: this.throwAim.cooling } : null);
    this.throws.update(now, this.reducedMotion);
  }

  private release(): void {
    for (const stop of this.unsubscribe) {
      stop();
    }
    this.unsubscribe = [];
    this.errand.cancel();
    this.me.stop();
    for (const { avatar } of this.colleagues.values()) {avatar.stop();}
  }

  /** Brings the office up to date with the shared state: who is in, what they look like and where they are. */
  private syncState(): void {
    const { id, state } = this.session;
    const now = performance.now();
    const { facilitator } = this.session;
    for (const [key, person] of state.people) {
      if (key === id) {
        this.me.describe(person.name, person.look, person.online, key === facilitator);
        this.me.cups = person.coffee ?? 0;
        this.me.riding = chairRiddenBy(state.chairs, key) !== undefined;
        continue;
      }
      let colleague = this.colleagues.get(key);
      if (!colleague) {
        colleague = { avatar: new Avatar(this, person, false), track: new Track(person) };
        this.colleagues.set(key, colleague);
        this.ambient.welcome(colleague.avatar);
      }
      colleague.avatar.describe(person.name, person.look, person.online, key === facilitator);
      colleague.avatar.cups = person.coffee ?? 0;
      colleague.avatar.riding = chairRiddenBy(state.chairs, key) !== undefined;
      colleague.track.push(person, now);
    }
    for (const [key, { avatar }] of this.colleagues) {
      if (state.people.has(key)) {continue;}
      avatar.destroy();
      this.colleagues.delete(key);
    }
    this.throws.sync(state);
    this.flock.sync(state, now, { falling: rainIsFalling(state.chaos, this.session), reducedMotion: this.reducedMotion });
    this.responses.sync(state);
    this.ambient.seen();
    this.drawZones();
  }

  /** Draws the zones of the vote that is shown, if it is a vote in zone mode, and clears them when there is none. */
  private drawZones(): void {
    const vote = voteOf(this.session.state.retro.vote ?? '');
    const shown = vote?.mode === 'zones' ? vote : null;
    const key = shown ? `${shown.id}:${shown.status}` : '';
    if (key === this.zoneKey) {return;}
    this.zoneKey = key;
    this.zones = shown ? voteZones(shown.options.length) : [];
    const layer = this.zoneLayer.clear();
    const ended = shown?.status === 'ended';
    const phase = ended ? 'ended' : 'open';
    for (const [index, zone] of this.zones.entries()) {
      layer.fillStyle(ZONE_COLOURS[index] ?? INK, ZONE_FILL_ALPHA[phase]).fillRect(zone.x, zone.y, zone.width, zone.height);
      layer.lineStyle(2, INK, ZONE_LINE_ALPHA[phase]).strokeRect(zone.x + 1, zone.y + 1, zone.width - 2, zone.height - 2);
    }
  }

  /** Nobody starts walking behind an open window, nor while the server cannot see it. */
  private canMove(): boolean {
    return !this.bridge.inputLocked && this.session.getConnection().online;
  }

  private buildErrand(): Errand {
    return new Errand({
      at: this.me,
      free: () => this.canMove(),
      aiming: () => this.bridge.getState().aim !== null,
      endAim: () => this.bridge.update({ aim: null }),
      route: (to) => this.floor.findPath(this.me, to),
      walking: () => this.path.length > 0,
      follow: (path) => (this.path = path),
      halt: () => (this.path = []),
      mark: (point) => this.showMarker(point),
      heading: (heading) => this.bridge.update({ heading }),
      tell: (refusal) => this.bridge.update({ refusal }),
    });
  }

  private use(id: ObjectId): void {
    const item = this.find(id);
    const face = () => this.turnTo(item.facingPoint(this.me));
    this.errand.seek(objectTarget(id, { item, face }, { session: this.session, bridge: this.bridge }), performance.now());
  }

  private pokeDuck(id: string): void {
    const poke = (at: Point) => {
      this.turnTo(at);
      this.session.pokeDuck(id);
    };
    this.errand.seek(duckTarget(id, () => this.flock.pokeableAt(id), poke), performance.now());
  }

  /** A window that opens ends any walk. The board button also opens one from here, so whoever is next to the object turns to it. */
  private showOpen(id: WindowId): void {
    this.errand.cancel();
    const item = this.find(id);
    item.open();
    this.responses.play(id, 'bounce');
    if (isWithin(this.me, item.spot, REACH)) {this.turnTo(item.facingPoint(this.me));}
  }

  private turnTo({ x, y }: Point): void {
    this.me.direction = facing(x - this.me.x, y - this.me.y, this.me.direction);
  }

  /** Walks to a place of the floor, which takes the place of a walk to a thing. */
  private walkTo(target: Point): void {
    this.errand.cancel();
    this.path = this.floor.findPath(this.me, target);
    const goal = this.path.at(-1);
    if (goal) {this.showMarker(goal);}
  }

  private showMarker(goal: Point): void {
    this.tweens.killTweensOf(this.marker);
    this.marker.setPosition(goal.x, goal.y).setAlpha(MARKER_ALPHA);
    this.tweens.add({ targets: this.marker, alpha: 0, duration: 700 });
  }

  /** Moves this person at once, without waiting for the server, which checks every step afterwards. */
  private moveMe(seconds: number): void {
    const { keys, me } = this;
    const active = this.canMove();
    const held = (a: Phaser.Input.Keyboard.Key, b: Phaser.Input.Keyboard.Key) => (active && (a.isDown || b.isDown) ? 1 : 0);
    let dx = held(keys.right, keys.d) - held(keys.left, keys.a);
    let dy = held(keys.down, keys.s) - held(keys.up, keys.w);
    const before = { x: me.x, y: me.y };
    // Coffee and a chair make the same frame cover more ground, at the factor that the server checks.
    const stride = seconds * travelSpeed(me.cups, me.riding);
    let next: Point = before;
    if (dx !== 0 || dy !== 0) {
      this.errand.cancel();
      next = walkKeys(this.floor, before, dx, dy, stride, this.trail);
    } else if (this.path.length > 0 && this.session.getConnection().online) {
      const walk = walkPath(before, this.path, stride, this.trail);
      next = walk.position;
      this.path = walk.path;
      dx = next.x - before.x;
      dy = next.y - before.y;
    }
    const moved = next.x !== before.x || next.y !== before.y;
    me.direction = facing(dx, dy, me.direction);
    me.place(next);
    me.animate(moved, seconds, this.reducedMotion);
    if (moved) {this.bridge.update({ hasMoved: true });}
  }

  private reportMove(now: number): void {
    const { x, y } = this.me;
    if (now - this.lastSentAt < MOVE_INTERVAL_MS || (x === this.lastSent.x && y === this.lastSent.y)) {return;}
    if (!this.session.getConnection().online) {return;}
    const route = reportRoute(this.floor, this.lastSent, this.trail, { x, y });
    this.trail = [];
    this.lastSent = { x, y };
    this.lastSentAt = now;
    for (const point of route) {this.session.move(point);}
  }

  /** A chair with a rider gives way to any other object, and so do all the chairs for who rides one, so that their own stays the one to get off. */
  private nearFurniture(): Furniture | undefined {
    const { chairs } = this.session.state;
    return nearestYielding(this.furniture, this.me, (item) => isChairId(item.id) && (this.me.riding || Boolean(chairs?.get(item.id)?.rider)));
  }

  /** The object to point out: the one under the pointer, else the one that the keyboard can use, and none behind an open window. */
  private highlighted(): Highlight | null {
    if (this.bridge.inputLocked) {return null;}
    const hovered = this.furniture.find((item) => item.hovered)?.id;
    // An object that was refused on the way shows its label, which says why.
    const reachable = this.bridge.getState().refusal?.id ?? this.focused ?? this.nearFurniture()?.id;
    if (hovered && hovered !== reachable) {return { id: hovered, by: 'pointer' };}
    return reachable ? { id: reachable, by: 'key' } : null;
  }

  private asksAttention(item: Furniture, newsUnseen: boolean): boolean {
    switch (declarationOf(item.id).attention) {
      case 'untilUsed':
        return this.turns.take(item);
      case 'newsUnseen':
        return newsUnseen;
      case 'never':
        return false;
    }
  }

  private updateFurniture(): void {
    const highlight = this.highlighted();
    const wave = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time.now / WAVE_PERIOD_MS);
    const { newsUnseen } = this.bridge.getState();
    this.turns.start(this.furniture);
    const riding = this.me.riding ? chairRiddenBy(this.session.state.chairs, this.session.id) : undefined;
    for (const item of this.furniture) {
      // The highlight also shows the label, which tells a person why they may not use an object. The glow and the arrow are only for who may.
      const usable = usableNow(item.id, this.session);
      item.offer(usable);
      // The rider sits on their own chair, so it neither glows nor points at itself. Its label stays, which says how to get off.
      const beneath = item.id === riding;
      item.update(!beneath && usable && highlight?.id === item.id, wave, !beneath && usable && this.asksAttention(item, newsUnseen));
    }
    this.bridge.update({ highlight });
  }

  /**
   * Fills the window with the office. The zoom is the smallest whole number that leaves no empty border, so every sprite pixel covers the same number of screen pixels, and the camera follows this person over the rest.
   */
  private fitCamera(): void {
    const camera = this.cameras.main;
    const { width, height } = this.scale;
    const zoom = cameraZoom(width, height);
    // Phaser puts the camera at the target minus the offset, so a positive offset leaves this person below the middle.
    const below = standingOffset(height, zoom, this.me.y);
    camera.setSize(width, height).setZoom(zoom).setBounds(0, 0, WORLD.width, WORLD.height);
    const follow = cameraFollow(this.reducedMotion);
    camera.startFollow(this.me.ground, true, follow, follow, 0, below);
    camera.centerOn(this.me.x, this.me.y - below);
  }
}
