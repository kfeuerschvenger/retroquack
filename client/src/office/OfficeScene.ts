import Phaser from 'phaser';
import type { CabinetHighlight, OfficeBridge, ScreenRect } from '../bridge/officeBridge.ts';
import { DIRECTIONS, facing, frameIndex, OUTFITS, type CharacterId, type Direction, type LayerManifest } from './characters.ts';
import { Duck } from './Duck.ts';
import { CABINET, CABINET_SPOT, CHAIR, DAYLIGHT, DUCK_START, FLOOR_BOUNDS, KNIGHT_SPOT, OBSTACLES, PLAYER_START, PROPS, RUG, TILE, WALL_HEIGHT, WALL_PROPS, WORLD } from './layout.ts';
import { Floor, type Point } from './path.ts';
import { composeCharacter, createGlow, daylightTexture, shadowTexture } from './textures.ts';

const WALK_SPEED = 112;
const REACH = 58;
/** The row of a character frame where the feet touch the floor. */
const FEET = 61 / 64;
const SHADOW_DEPTH = 1;
const OFFICE_SPRITES = [
  'floor-1', 'floor-2', 'floor-3', 'floor-4', 'wall', 'window', 'board', 'desk', 'computer', 'mug', 'papers',
  'chair-seat', 'chair-back', 'plant', 'cabinet-closed', 'cabinet-open', 'rug', 'clock', 'poster', 'bin', 'cooler',
  'sofa', 'low-table', 'bookshelf', 'coffee-counter', 'meeting-table', 'arrow',
];

type Keys = Record<'up' | 'down' | 'left' | 'right' | 'w' | 'a' | 's' | 'd', Phaser.Input.Keyboard.Key>;

/** The office: the room, the characters, the duck and the filing cabinet. */
export class OfficeScene extends Phaser.Scene {
  private readonly bridge: OfficeBridge;
  private readonly reducedMotion: boolean;
  private readonly floor = new Floor(FLOOR_BOUNDS, OBSTACLES);
  private player!: Phaser.GameObjects.Sprite;
  private playerShadow!: Phaser.GameObjects.Image;
  private cabinet!: Phaser.GameObjects.Image;
  private cabinetGlow!: Phaser.GameObjects.Image;
  private cabinetArrow!: Phaser.GameObjects.Image;
  private marker!: Phaser.GameObjects.Image;
  private duck!: Duck;
  private keys!: Keys;
  private direction: Direction = 'down';
  private path: Point[] = [];
  private cabinetHovered = false;
  private cabinetFocused = false;
  private cabinetUsed = false;
  private unsubscribe: (() => void)[] = [];

  constructor(bridge: OfficeBridge, reducedMotion: boolean) {
    super('office');
    this.bridge = bridge;
    this.reducedMotion = reducedMotion;
  }

  preload(): void {
    this.load.setPath('assets/');
    this.load.json('layers', 'lpc/manifest.json');
    for (const name of new Set(Object.values(OUTFITS).flat())) this.load.image(`layer:${name}`, `lpc/${name}.png`);
    for (const name of OFFICE_SPRITES) this.load.image(name, `office/${name}.png`);
    this.load.spritesheet('duck', 'office/duck.png', { frameWidth: 32, frameHeight: 32 });
  }

  create(): void {
    this.buildRoom();
    this.buildCharacters();
    this.buildCabinet();
    this.duck = new Duck(this, this.floor, DUCK_START);
    this.buildAtmosphere();
    this.listen();
    this.fitCamera();
  }

  update(_time: number, delta: number): void {
    // A tab in the background can report a huge step, which would carry a character through a wall.
    const seconds = Math.min(delta, 50) / 1000;
    this.movePlayer(seconds);
    this.duck.update(seconds);
    this.updateCabinet();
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
  }

  private buildCharacters(): void {
    const manifest = this.cache.json.get('layers') as LayerManifest;
    for (const [id, layers] of Object.entries(OUTFITS)) {
      composeCharacter(this, id, layers, manifest);
      this.createAnimations(id as CharacterId, manifest);
    }
    this.playerShadow = this.addShadow(PLAYER_START, 28);
    this.player = this.addCharacter('player', PLAYER_START);
    this.player.play('player:idle:down');

    this.addShadow(KNIGHT_SPOT, 30);
    const knight = this.addCharacter('knight', KNIGHT_SPOT);
    knight.play('knight:idle:down');
    this.time.addEvent({ delay: 4200, loop: true, callback: () => knight.play('knight:emote:down').chain('knight:idle:down') });

    this.addShadow(CHAIR, 32);
    this.add.image(CHAIR.x, CHAIR.y, 'chair-seat').setOrigin(0.5, 1).setDepth(CHAIR.y - 2);
    const wizard = this.addCharacter('wizard', { x: CHAIR.x, y: CHAIR.y - 9 });
    wizard.setFrame(frameIndex(manifest, 'sit', 'up', 2)).setDepth(CHAIR.y - 1);
    this.add.image(CHAIR.x, CHAIR.y - 9, 'chair-back').setOrigin(0.5, 1).setDepth(CHAIR.y);
  }

  private createAnimations(id: CharacterId, manifest: LayerManifest): void {
    const steps = { idle: [0, 0, 0, 1], walk: [1, 2, 3, 4, 5, 6, 7, 8], emote: [0, 1, 2, 2, 1, 2, 2, 2, 0] };
    const rates = { idle: 3, walk: 11, emote: 5 };
    for (const name of ['idle', 'walk', 'emote'] as const) {
      for (const direction of DIRECTIONS) {
        this.anims.create({
          key: `${id}:${name}:${direction}`,
          frames: steps[name].map((step) => ({ key: id, frame: frameIndex(manifest, name, direction, step) })),
          frameRate: rates[name],
          repeat: name === 'emote' ? 0 : -1,
        });
      }
    }
  }

  private addCharacter(id: CharacterId, at: Point): Phaser.GameObjects.Sprite {
    return this.add.sprite(at.x, at.y, id, 0).setOrigin(0.5, FEET).setDepth(at.y);
  }

  private addShadow(at: Point, width: number): Phaser.GameObjects.Image {
    return this.add.image(at.x, at.y - 1, shadowTexture(this, width)).setDepth(SHADOW_DEPTH);
  }

  private buildCabinet(): void {
    this.addShadow(CABINET, 46);
    this.cabinet = this.add.image(CABINET.x, CABINET.y, 'cabinet-closed').setOrigin(0.5, 1).setDepth(CABINET.y);
    createGlow(this, 'cabinet-glow', 'cabinet-closed', this.cabinet.width, this.cabinet.height);
    this.cabinetGlow = this.add
      .image(CABINET.x, CABINET.y - this.cabinet.height / 2, 'cabinet-glow', 0)
      .setDepth(CABINET.y - 0.5)
      .setAlpha(0);
    this.cabinetArrow = this.add.image(CABINET.x, 0, 'arrow').setOrigin(0.5, 1).setDepth(940);
    this.cabinet.setInteractive({ useHandCursor: true });
    this.cabinet.on('pointerover', () => (this.cabinetHovered = true));
    this.cabinet.on('pointerout', () => (this.cabinetHovered = false));
    this.cabinet.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      if (!this.bridge.inputLocked) this.bridge.emit('openCabinet');
    });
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
      if (event.target !== document.body || this.bridge.inputLocked || !this.isNearCabinet()) return;
      this.bridge.emit('openCabinet');
    };
    keyboard.on('keydown-ENTER', use);
    keyboard.on('keydown-E', use);

    this.marker = this.add.image(0, 0, shadowTexture(this, 18)).setTint(0xfff09a).setTintMode(Phaser.TintModes.FILL).setDepth(2).setAlpha(0);
    this.input.on('pointerdown', (pointer: Phaser.Input.Pointer) => {
      if (!this.bridge.inputLocked) this.walkTo({ x: pointer.worldX, y: pointer.worldY });
    });

    this.scale.on(Phaser.Scale.Events.RESIZE, this.fitCamera, this);
    // The camera settles while rendering, so reading it earlier would leave the label one frame behind.
    this.events.on(Phaser.Scenes.Events.RENDER, () => this.bridge.update({ cabinet: this.cabinetOnScreen() }));
    this.unsubscribe = [
      this.bridge.on('openCabinet', () => {
        this.cabinetUsed = true;
        this.cabinet.setTexture('cabinet-open');
        this.walkTo(CABINET_SPOT);
      }),
      this.bridge.on('folderFiled', () => this.cabinet.setTexture('cabinet-closed')),
      this.bridge.on('cabinetFocus', (focused) => (this.cabinetFocused = focused)),
    ];
    this.events.once(Phaser.Scenes.Events.SHUTDOWN, this.release, this);
    this.events.once(Phaser.Scenes.Events.DESTROY, this.release, this);
  }

  private release(): void {
    this.unsubscribe.forEach((stop) => stop());
    this.unsubscribe = [];
  }

  private walkTo(target: Point): void {
    this.path = this.floor.findPath(this.player, target);
    const goal = this.path.at(-1);
    if (!goal) return;
    this.tweens.killTweensOf(this.marker);
    this.marker.setPosition(goal.x, goal.y).setAlpha(0.8);
    this.tweens.add({ targets: this.marker, alpha: 0, duration: 700 });
  }

  private movePlayer(seconds: number): void {
    const { keys, player } = this;
    const held = (a: Phaser.Input.Keyboard.Key, b: Phaser.Input.Keyboard.Key) => (!this.bridge.inputLocked && (a.isDown || b.isDown) ? 1 : 0);
    let dx = held(keys.right, keys.d) - held(keys.left, keys.a);
    let dy = held(keys.down, keys.s) - held(keys.up, keys.w);
    const step = WALK_SPEED * seconds;
    const before = { x: player.x, y: player.y };
    if (dx !== 0 || dy !== 0) {
      this.path = [];
      const length = Math.hypot(dx, dy);
      const next = this.floor.slide(before, (dx / length) * step, (dy / length) * step);
      player.setPosition(next.x, next.y);
    } else if (this.path.length > 0) {
      const target = this.path[0];
      dx = target.x - before.x;
      dy = target.y - before.y;
      const distance = Math.hypot(dx, dy);
      if (distance > step) {
        player.setPosition(before.x + (dx / distance) * step, before.y + (dy / distance) * step);
      } else {
        player.setPosition(target.x, target.y);
        this.path.shift();
      }
    }
    const moved = player.x !== before.x || player.y !== before.y;
    this.direction = facing(dx, dy, this.direction);
    if (!moved && this.bridge.inputLocked && this.isNearCabinet()) this.direction = 'up';
    player.play(`player:${moved ? 'walk' : 'idle'}:${this.direction}`, true).setDepth(player.y);
    this.playerShadow.setPosition(player.x, player.y - 1);
    if (moved) this.bridge.update({ hasMoved: true });
  }

  private isNearCabinet(): boolean {
    return Phaser.Math.Distance.BetweenPoints(this.player, CABINET_SPOT) < REACH;
  }

  private updateCabinet(): void {
    let highlight: CabinetHighlight = null;
    if (!this.bridge.inputLocked) {
      if (this.cabinetFocused || this.isNearCabinet()) highlight = 'key';
      else if (this.cabinetHovered) highlight = 'pointer';
    }
    // Until its first use the cabinet pulses under a bouncing arrow, so that nobody has to guess that it can be opened.
    const wave = this.reducedMotion ? 0.5 : 0.5 + 0.5 * Math.sin(this.time.now / 260);
    const pulse = 0.45 + 0.55 * wave;
    const bounce = Math.round(wave * 6);
    this.cabinetArrow.setVisible(!this.cabinetUsed && !highlight).setY(CABINET.y - this.cabinet.height - 8 - bounce);
    const target = highlight ? 1 : this.cabinetUsed ? 0 : pulse;
    this.cabinetGlow.setAlpha(Phaser.Math.Linear(this.cabinetGlow.alpha, target, 0.2));
    this.bridge.update({ cabinetHighlight: highlight });
  }

  /** The cabinet's rectangle in CSS pixels, which is where the folder comes from. */
  private cabinetOnScreen(): ScreenRect {
    const { zoom, worldView } = this.cameras.main;
    const scale = zoom * this.scale.zoom;
    const round = (value: number) => Math.round(value * 10) / 10;
    return {
      x: round((CABINET.x - this.cabinet.width / 2 - worldView.x) * scale),
      y: round((CABINET.y - this.cabinet.height - worldView.y) * scale),
      width: round(this.cabinet.width * scale),
      height: round(this.cabinet.height * scale),
    };
  }

  /**
   * Fills the window with the office. The zoom is the smallest whole number that leaves no empty border, so every sprite pixel covers the same number of screen pixels, and the camera follows the player over the rest.
   */
  private fitCamera(): void {
    const camera = this.cameras.main;
    const { width, height } = this.scale;
    const zoom = Math.max(1, Math.ceil(Math.max(width / WORLD.width, height / WORLD.height)));
    camera.setSize(width, height).setZoom(zoom).setBounds(0, 0, WORLD.width, WORLD.height);
    camera.startFollow(this.player, true, this.reducedMotion ? 1 : 0.12, this.reducedMotion ? 1 : 0.12);
    camera.centerOn(this.player.x, this.player.y);
  }
}
