import {
  CHAIR, DAYLIGHT, EMOTES, facing, Floor, FLOOR_BOUNDS, MOVE_INTERVAL_MS, OBSTACLES, PLACES, PROPS, readVote, RUG, TILE, voteZones, WALL_HEIGHT, WALL_PROPS, WORLD, frameSeconds, reportRoute, walkKeys, walkPath,
  type Point, type VoteZone,
} from '@retroquack/shared';
import Phaser from 'phaser';
import { assetUrl } from '../assetUrl.ts';
import type { Highlight, OfficeBridge, ScreenRect } from '../bridge/officeBridge.ts';
import type { OfficeSession } from '../net/session.ts';
import { declarationOf, OBJECT_IDS, OBJECT_SPRITES, runAction, triggerObject, type ObjectId } from '../objects/registry.ts';
import { Avatar } from './Avatar.ts';
import { cameraZoom, standingOffset } from './camera.ts';
import { Duck } from './Duck.ts';
import { Furniture } from './Furniture.ts';
import { daylightTexture, shadowTexture } from './textures.ts';
import { Track } from './Track.ts';

const SHADOW_DEPTH = 1;
const OFFICE_SPRITES = [
  'floor-1', 'floor-2', 'floor-3', 'floor-4', 'wall', 'window', 'desk', 'computer', 'mug', 'papers',
  'chair-seat', 'chair-back', 'plant', 'rug', 'clock',
  'poster', 'bin', 'cooler', 'sofa', 'low-table', 'bookshelf', 'coffee-counter', 'meeting-table', 'arrow',
  // The pictures of the objects that people use are the ones that their declarations name.
  ...OBJECT_SPRITES,
  ...EMOTES.map((emote) => `emote-${emote}`),
];

/** The tint of each zone of a vote, from the palette of the office. They differ in hue and in lightness, and the interface names every zone as well, so that colour is never the only way to tell them apart. */
const ZONE_COLOURS = [0x1f78e0, 0x468a47, 0xf0a826, 0xc0507e] as const;
const ZONE_DEPTH = 0.5;

type Keys = Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;

/** Someone else in the office, with the positions that arrived for them. */
interface Colleague {
  avatar: Avatar;
  track: Track;
}

/** The office: the room, the people in it, the duck and the objects that open windows. */
export class OfficeScene extends Phaser.Scene {
  private readonly bridge: OfficeBridge;
  private readonly session: OfficeSession;
  private readonly reducedMotion: boolean;
  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private readonly colleagues = new Map<string, Colleague>();
  private me!: Avatar;
  private furniture: Furniture[] = [];
  private marker!: Phaser.GameObjects.Image;
  private duck!: Duck;
  private keys!: Keys;
  private path: Point[] = [];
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

  preload(): void {
    for (const name of OFFICE_SPRITES) this.load.image(name, assetUrl(`office/${name}.png`));
    this.load.spritesheet('duck', assetUrl('office/duck.png'), { frameWidth: 32, frameHeight: 32 });
  }

  create(): void {
    this.buildRoom();
    const { id, state } = this.session;
    const { x, y } = state.people.get(id)!;
    this.me = new Avatar(this, { x, y }, true);
    this.lastSent = { x, y };
    this.duck = new Duck(this, state.duck, () => this.session.pokeDuck());
    this.buildAtmosphere();
    this.listen();
    this.syncState();
    this.fitCamera();
  }

  update(): void {
    // The loop's own delta is smoothed, and it is cut to one 60 Hz frame for the first 120 frames and after every return to the tab, which would slow every walk then. The raw time is walked in short stretches instead.
    const seconds = frameSeconds(this.game.loop.rawDelta);
    const now = performance.now();
    this.moveMe(seconds);
    this.reportMove(now);
    for (const { avatar, track } of this.colleagues.values()) {
      const target = track.at(now);
      const dx = target.x - avatar.x;
      const dy = target.y - avatar.y;
      avatar.direction = facing(dx, dy, avatar.direction);
      avatar.place(target);
      avatar.animate(Math.hypot(dx, dy) > 0.01, seconds);
    }
    this.duck.update(now, seconds);
    this.updateFurniture();
  }

  private buildRoom(): void {
    for (let row = WALL_HEIGHT / TILE; row < WORLD.height / TILE; row += 1) {
      for (let column = 0; column < WORLD.width / TILE; column += 1) {
        const variant = 1 + ((column * 7 + row * 5 + ((column * row) % 3)) % 4);
        this.add.image(column * TILE, row * TILE, `floor-${variant}`).setOrigin(0);
      }
    }
    for (let x = 0; x < WORLD.width; x += TILE) this.add.image(x, 0, 'wall').setOrigin(0);
    this.add.image(RUG.x, RUG.y, 'rug');
    for (const prop of WALL_PROPS) this.add.image(prop.x, prop.y, prop.sprite).setOrigin(0.5, 1);
    for (const prop of PROPS) {
      if (prop.shadow) this.addShadow(prop, prop.shadow);
      this.add.image(prop.x, prop.y, prop.sprite).setOrigin(0.5, 1).setDepth(prop.y + (prop.lift ?? 0));
    }
    this.furniture = OBJECT_IDS.map((id) => {
      const { sprites, lift, arrow } = declarationOf(id);
      const { at, spot } = PLACES[id];
      return new Furniture(this, {
        id, at, spot, sprites, lift, arrow,
        onUse: () => {
          if (!this.bridge.inputLocked) triggerObject(this.bridge, id);
        },
      });
    });
    this.zoneLayer = this.add.graphics().setDepth(ZONE_DEPTH);
    this.addShadow(CHAIR, 32);
    this.add.image(CHAIR.x, CHAIR.y, 'chair-seat').setOrigin(0.5, 1).setDepth(CHAIR.y - 2);
    this.add.image(CHAIR.x, CHAIR.y - 9, 'chair-back').setOrigin(0.5, 1).setDepth(CHAIR.y);
  }

  private addShadow(at: Point, width: number): void {
    this.add.image(at.x, at.y - 1, shadowTexture(this, width)).setDepth(SHADOW_DEPTH);
  }

  private buildAtmosphere(): void {
    const daylight = daylightTexture(this, 230, 208);
    for (const x of DAYLIGHT) this.add.image(x, WALL_HEIGHT, daylight).setOrigin(0).setDepth(SHADOW_DEPTH).setBlendMode(Phaser.BlendModes.ADD);
    if (this.reducedMotion) return;
    const dust = this.textures.createCanvas('dust', 1, 1)!;
    dust.context.fillStyle = '#fff6d8';
    dust.context.fillRect(0, 0, 1, 1);
    dust.refresh();
    for (const x of DAYLIGHT) this.addDust(x);
  }

  private addDust(left: number): void {
    this.add
      .particles(left, 0, 'dust', {
        x: { min: 16, max: 176 },
        y: { min: 100, max: 280 },
        lifespan: { min: 4000, max: 7000 },
        speedX: { min: 1, max: 6 },
        speedY: { min: -4, max: 3 },
        alpha: { onEmit: () => 0, onUpdate: (_p: unknown, _k: unknown, t: number) => Math.sin(t * Math.PI) * 0.7 },
        frequency: 260,
      })
      .setDepth(901);
  }

  private listen(): void {
    const { KeyCodes } = Phaser.Input.Keyboard;
    const keyboard = this.input.keyboard!;
    // Keys are read without capturing them, so the browser keeps its own shortcuts and the interface receives what is typed.
    this.keys = keyboard.addKeys(
      { up: KeyCodes.UP, down: KeyCodes.DOWN, left: KeyCodes.LEFT, right: KeyCodes.RIGHT, w: KeyCodes.W, a: KeyCodes.A, s: KeyCodes.S, d: KeyCodes.D },
      false,
    ) as Keys;
    const use = (event: KeyboardEvent) => {
      if (event.repeat || event.ctrlKey || event.metaKey || event.altKey) return;
      // A focused control handles its own Enter key, and answering here as well would reopen a window that it has just closed.
      if (event.target !== document.body || this.bridge.inputLocked) return;
      const near = this.nearFurniture();
      if (near) triggerObject(this.bridge, near.id);
    };
    keyboard.on('keydown-ENTER', use);
    keyboard.on('keydown-E', use);

    this.marker = this.add.image(0, 0, shadowTexture(this, 18)).setTint(0xfff09a).setTintMode(Phaser.TintModes.FILL).setDepth(2).setAlpha(0);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (this.canMove()) this.walkTo({ x: pointer.worldX, y: pointer.worldY });
    });

    this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
    // The camera settles while rendering, so reading it earlier would leave the labels one frame behind.
    this.events.on(Phaser.Scenes.Events.RENDER, () => {
      const objects: Partial<Record<ObjectId, ScreenRect>> = {};
      for (const item of this.furniture) objects[item.id] = item.onScreen(this);
      const { zoom, worldView } = this.cameras.main;
      const scale = zoom * this.scale.zoom;
      const round = (value: number) => Math.round(value * 10) / 10;
      const zones = this.zones.map((zone) => ({ x: round((zone.x - worldView.x) * scale), y: round((zone.y - worldView.y) * scale), width: round(zone.width * scale), height: round(zone.height * scale) }));
      this.bridge.update({ objects, zones });
    });
    const find = (id: ObjectId) => this.furniture.find((item) => item.id === id)!;
    this.unsubscribe = [
      this.bridge.on('open', (id) => {
        find(id).open();
        this.walkTo(find(id).spot);
      }),
      // An object without a window does its own thing where it stands. It counts as used, so that it stops asking for attention.
      this.bridge.on('act', (id) => {
        find(id).open();
        runAction(id, { session: this.session, bridge: this.bridge });
      }),
      this.bridge.on('filed', (id) => find(id).close()),
      this.bridge.on('walkTo', (point) => {
        if (this.session.getConnection().online) this.walkTo(point);
      }),
      this.bridge.on('focusObject', (id) => (this.focused = id)),
      this.session.onState(() => this.syncState()),
      this.session.on('correct', (point) => {
        this.path = [];
        this.trail = [];
        this.lastSent = point;
        this.me.place(point);
      }),
      this.session.on('emote', ({ id, emote }) => (id === this.session.id ? this.me : this.colleagues.get(id)?.avatar)?.emote(emote)),
      this.session.on('duck', (event) => this.duck.act(event)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.release, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.release, this);
  }

  private release(): void {
    this.unsubscribe.forEach((stop) => stop());
    this.unsubscribe = [];
    this.me.stop();
    for (const { avatar } of this.colleagues.values()) avatar.stop();
  }

  /** Brings the office up to date with the shared state: who is in, what they look like and where they are. */
  private syncState(): void {
    const { id, state } = this.session;
    const now = performance.now();
    const { facilitator } = this.session;
    state.people.forEach((person, key) => {
      if (key === id) {
        this.me.describe(person.name, person.look, person.online, key === facilitator);
        return;
      }
      let colleague = this.colleagues.get(key);
      if (!colleague) {
        colleague = { avatar: new Avatar(this, person, false), track: new Track(person) };
        this.colleagues.set(key, colleague);
      }
      colleague.avatar.describe(person.name, person.look, person.online, key === facilitator);
      colleague.track.push(person, now);
    });
    for (const [key, { avatar }] of this.colleagues) {
      if (state.people.has(key)) continue;
      avatar.destroy();
      this.colleagues.delete(key);
    }
    this.duck.moveTo(state.duck, now);
    this.drawZones();
  }

  /** Draws the zones of the vote that is shown, if it is a vote in zone mode, and clears them when there is none. */
  private drawZones(): void {
    const vote = readVote(this.session.state.retro.vote ?? '');
    const shown = vote?.mode === 'zones' ? vote : null;
    const key = shown ? `${shown.id}:${shown.status}` : '';
    if (key === this.zoneKey) return;
    this.zoneKey = key;
    this.zones = shown ? voteZones(shown.options.length) : [];
    const layer = this.zoneLayer.clear();
    const ended = shown?.status === 'ended';
    this.zones.forEach((zone, index) => {
      layer.fillStyle(ZONE_COLOURS[index]!, ended ? 0.28 : 0.55).fillRect(zone.x, zone.y, zone.width, zone.height);
      layer.lineStyle(2, 0x271920, ended ? 0.45 : 0.85).strokeRect(zone.x + 1, zone.y + 1, zone.width - 2, zone.height - 2);
    });
  }

  /** Nobody starts walking behind an open window, nor while the server cannot see it. */
  private canMove(): boolean {
    return !this.bridge.inputLocked && this.session.getConnection().online;
  }

  private walkTo(target: Point): void {
    this.path = this.floor.findPath(this.me, target);
    const goal = this.path.at(-1);
    if (!goal) return;
    this.tweens.killTweensOf(this.marker);
    this.marker.setPosition(goal.x, goal.y).setAlpha(0.8);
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
    let next: Point = before;
    if (dx !== 0 || dy !== 0) {
      this.path = [];
      next = walkKeys(this.floor, before, dx, dy, seconds, this.trail);
    } else if (this.path.length > 0 && this.session.getConnection().online) {
      const walk = walkPath(before, this.path, seconds, this.trail);
      next = walk.position;
      this.path = walk.path;
      dx = next.x - before.x;
      dy = next.y - before.y;
    }
    const moved = next.x !== before.x || next.y !== before.y;
    me.direction = facing(dx, dy, me.direction);
    if (!moved && this.bridge.inputLocked && this.nearFurniture()) me.direction = 'up';
    me.place(next);
    me.animate(moved, seconds);
    if (moved) this.bridge.update({ hasMoved: true });
  }

  private reportMove(now: number): void {
    const { x, y } = this.me;
    if (now - this.lastSentAt < MOVE_INTERVAL_MS || (x === this.lastSent.x && y === this.lastSent.y)) return;
    if (!this.session.getConnection().online) return;
    const route = reportRoute(this.floor, this.lastSent, this.trail, { x, y });
    this.trail = [];
    this.lastSent = { x, y };
    this.lastSentAt = now;
    for (const point of route) this.session.move(point);
  }

  private nearFurniture(): Furniture | undefined {
    return this.furniture.find((item) => item.isNear(this.me));
  }

  private updateFurniture(): void {
    let highlight: Highlight | null = null;
    if (!this.bridge.inputLocked) {
      const hovered = this.furniture.find((item) => item.hovered)?.id;
      const reachable = this.focused ?? this.nearFurniture()?.id;
      if (hovered && hovered !== reachable) highlight = { id: hovered, by: 'pointer' };
      else if (reachable) highlight = { id: reachable, by: 'key' };
    }
    const wave = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time.now / 260);
    const { newsUnseen } = this.bridge.getState();
    const pending = (item: Furniture): boolean => {
      switch (declarationOf(item.id).attention) {
        case 'untilUsed':
          return !item.wasUsed;
        case 'newsUnseen':
          return newsUnseen;
        case 'never':
          return false;
      }
    };
    for (const item of this.furniture) item.update(highlight?.id === item.id, wave, pending(item));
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
    camera.startFollow(this.me.sprite, true, this.reducedMotion ? 1 : 0.12, this.reducedMotion ? 1 : 0.12, 0, below);
    camera.centerOn(this.me.x, this.me.y - below);
  }
}
