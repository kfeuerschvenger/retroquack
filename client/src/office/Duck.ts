import type Phaser from 'phaser';
import { es } from '../ui/es.ts';
import { DIRECTIONS, facing, type Direction } from './characters.ts';
import { FLOOR_BOUNDS } from './layout.ts';
import type { Floor, Point } from './path.ts';
import { createGlow, shadowTexture } from './textures.ts';

const WALK_SPEED = 62;
const DASH_SPEED = 170;
const SPIN: readonly Direction[] = ['left', 'up', 'right', 'down'];
const HOP_SECONDS = 0.6;
const COLUMNS = 8;
const FRAME = 32;
const FEET = 30 / 32;
const STEPS = { idle: [0, 0, 0, 1], walk: [2, 3, 4, 5], quack: [6, 7, 6, 0] };
const RATES = { idle: 4, walk: 8, quack: 8 };

/** A restless duck. It wanders, dashes across the office, hops and spins, and it runs away after being clicked. */
export class Duck {
  private readonly scene: Phaser.Scene;
  private readonly floor: Floor;
  private readonly sprite: Phaser.GameObjects.Sprite;
  private readonly glow: Phaser.GameObjects.Image;
  private readonly shadow: Phaser.GameObjects.Image;
  private direction: Direction = 'down';
  private path: Point[] = [];
  private rest = 0.5;
  private speed = WALK_SPEED;
  /** Seconds left of the current hop, which lifts the sprite off its shadow. */
  private hop = 0;
  private startled = false;
  private position: Point;
  private hovered = false;

  constructor(scene: Phaser.Scene, floor: Floor, at: Point) {
    this.scene = scene;
    this.floor = floor;
    this.position = { ...at };
    for (const name of ['idle', 'walk', 'quack'] as const) {
      DIRECTIONS.forEach((direction, row) => {
        scene.anims.create({
          key: `duck:${name}:${direction}`,
          frames: STEPS[name].map((step) => ({ key: 'duck', frame: row * COLUMNS + step })),
          frameRate: RATES[name],
          repeat: name === 'quack' ? 1 : -1,
        });
      });
    }
    createGlow(scene, 'duck-glow', 'duck', FRAME, FRAME);
    this.shadow = scene.add.image(at.x, at.y, shadowTexture(scene, 20)).setDepth(1);
    this.glow = scene.add.image(at.x, at.y, 'duck-glow', 0).setAlpha(0);
    this.sprite = scene.add.sprite(at.x, at.y, 'duck', 0).setOrigin(0.5, FEET).setInteractive({ useHandCursor: true });
    this.sprite.on('pointerover', () => (this.hovered = true));
    this.sprite.on('pointerout', () => (this.hovered = false));
    this.sprite.on('pointerdown', (_p: unknown, _x: unknown, _y: unknown, event: Phaser.Types.Input.EventData) => {
      event.stopPropagation();
      this.quack();
      this.startled = true;
      this.rest = 0.7;
    });
  }

  update(seconds: number): void {
    const { sprite } = this;
    if (this.path.length > 0) this.walk(this.speed * seconds);
    else if ((this.rest -= seconds) <= 0) this.decide();
    this.hop = Math.max(0, this.hop - seconds);
    const { x, y } = this.position;
    const height = Math.round(Math.abs(Math.sin((this.hop / HOP_SECONDS) * Math.PI * 2)) * 12);
    sprite.setPosition(x, y - height).setDepth(y);
    this.shadow.setPosition(x, y - 1);
    this.glow
      .setFrame(sprite.frame.name)
      .setPosition(sprite.x, sprite.y - FRAME * (FEET - 0.5))
      .setDepth(y - 0.5)
      .setAlpha(this.hovered ? 1 : 0);
  }

  /** Stops, hops twice, opens the beak and says its line. */
  private quack(): void {
    this.path = [];
    this.rest = 0.9;
    this.hop = HOP_SECONDS;
    this.sprite.anims.timeScale = 1;
    this.sprite.play(`duck:quack:${this.direction}`).chain(`duck:idle:${this.direction}`);
    const text = this.scene.add
      .text(this.sprite.x, this.sprite.y - 30, es.duck.quack, {
        fontFamily: '"Pixelify Sans Variable", monospace',
        fontSize: '12px',
        color: '#271920',
        backgroundColor: '#fdf8ee',
        padding: { x: 5, y: 2 },
        resolution: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(950);
    this.scene.tweens.add({ targets: text, y: text.y - 8, duration: 1100, onComplete: () => text.destroy() });
    this.scene.tweens.add({ targets: text, alpha: 0, delay: 750, duration: 350 });
  }

  private decide(): void {
    const mood = Math.random();
    if (this.startled || mood < 0.35) this.go(DASH_SPEED, 140, 320);
    else if (mood < 0.75) this.go(WALK_SPEED, 50, 170);
    else if (mood < 0.88) this.quack();
    else this.spin();
    this.startled = false;
  }

  private go(speed: number, nearest: number, furthest: number): void {
    const { left, top, right, bottom } = FLOOR_BOUNDS;
    const angle = Math.random() * Math.PI * 2;
    const distance = nearest + Math.random() * (furthest - nearest);
    const target = {
      x: Math.min(right, Math.max(left, this.position.x + Math.cos(angle) * distance)),
      y: Math.min(bottom, Math.max(top, this.position.y + Math.sin(angle) * distance)),
    };
    this.speed = speed;
    this.path = this.floor.findPath(this.position, target);
    this.rest = 0.2;
  }

  /** Turns around on the spot, one direction per call of the timer. */
  private spin(): void {
    this.rest = 1;
    SPIN.forEach((direction, index) =>
      this.scene.time.delayedCall(index * 110, () => {
        if (this.path.length > 0) return;
        this.direction = direction;
        this.sprite.play(`duck:idle:${direction}`);
      }),
    );
  }

  private walk(step: number): void {
    const { sprite, position } = this;
    const target = this.path[0];
    const dx = target.x - position.x;
    const dy = target.y - position.y;
    const distance = Math.hypot(dx, dy);
    this.direction = facing(dx, dy, this.direction);
    if (distance > step) {
      this.position = { x: position.x + (dx / distance) * step, y: position.y + (dy / distance) * step };
      sprite.play(`duck:walk:${this.direction}`, true);
      sprite.anims.timeScale = this.speed / WALK_SPEED;
      return;
    }
    this.position = { x: target.x, y: target.y };
    this.path.shift();
    if (this.path.length === 0) {
      this.rest = 0.15 + Math.random() * 0.9;
      sprite.anims.timeScale = 1;
      sprite.play(`duck:idle:${this.direction}`);
    }
  }
}
