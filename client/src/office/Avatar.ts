import { DEFAULT_LOOK, DIRECTIONS, lookSchema, type Direction, type Emote, type Look, type Point } from '@retroquack/shared';
import Phaser from 'phaser';
import { frameIndex, paintCharacter } from './paint.ts';
import { addSheet, shadowTexture } from './textures.ts';

/** The row of a character frame where the feet touch the floor. */
const FEET = 61 / 64;
/** High enough to leave a tall hat in view. */
const NAME_HEIGHT = 60;
const BUBBLE_SECONDS = 2.6;
/** How long to wait before a failed download starts again. */
const RETRY_MS = 10_000;
/** Names stay above the furniture and below the bubbles. */
const NAME_DEPTH = 945;
/** Goes before the name of whoever holds the role of facilitator. */
const FACILITATOR_MARK = '\u2605';
const STEPS = { idle: [0, 0, 0, 1], walk: [1, 2, 3, 4, 5, 6, 7, 8], emote: [0, 1, 2, 2, 1, 2, 2, 2, 0] } as const;
const RATES = { idle: 3, walk: 11, emote: 5 };
type Action = keyof typeof STEPS;
const ACTIONS = Object.keys(STEPS) as Action[];

/** A person in the office: the character, its shadow, its name and its emotes. */
export class Avatar {
  readonly sprite: Phaser.GameObjects.Sprite;
  direction: Direction = 'down';
  private readonly scene: Phaser.Scene;
  private readonly id: string;
  private readonly shadow: Phaser.GameObjects.Image;
  private readonly tag: Phaser.GameObjects.Text;
  private readonly bubble: Phaser.GameObjects.Image;
  private bubbleLeft = 0;
  private look = '';
  /** Counts the changes of look, so that a slow drawing never replaces a newer one. */
  private version = 0;
  private texture: string | null = null;
  private waving = false;
  private gone = false;

  constructor(scene: Phaser.Scene, id: string, at: Point, isMe: boolean) {
    this.scene = scene;
    this.id = id;
    this.shadow = scene.add.image(at.x, at.y - 1, shadowTexture(scene, 28)).setDepth(1);
    // The character stays hidden until it is drawn. Its name already shows where it is.
    this.sprite = scene.add.sprite(at.x, at.y, '__DEFAULT').setOrigin(0.5, FEET).setVisible(false);
    this.sprite.on(Phaser.Animations.Events.ANIMATION_COMPLETE, () => (this.waving = false));
    this.tag = scene.add
      .text(at.x, at.y, '', {
        fontFamily: '"Instrument Sans Variable", sans-serif',
        fontSize: '8px',
        fontStyle: '600',
        color: isMe ? '#271920' : '#fdf8ee',
        backgroundColor: isMe ? '#ffe98f' : 'rgba(39, 25, 32, 0.72)',
        padding: { x: 3, y: 1 },
        resolution: 4,
      })
      .setOrigin(0.5, 1)
      .setDepth(isMe ? NAME_DEPTH + 1 : NAME_DEPTH);
    this.bubble = scene.add.image(at.x, at.y, 'emote-heart').setOrigin(0.5, 1).setDepth(NAME_DEPTH + 2).setVisible(false);
    this.place(at);
  }

  get x(): number {
    return this.sprite.x;
  }

  get y(): number {
    return this.sprite.y;
  }

  /** Applies the shared description. It does nothing when nothing changed, so it can run on every update. */
  describe(name: string, look: string, online: boolean, facilitator: boolean): void {
    const label = facilitator ? `${FACILITATOR_MARK} ${name}` : name;
    if (this.tag.text !== label) this.tag.setText(label);
    this.sprite.setAlpha(online ? 1 : 0.4);
    this.tag.setAlpha(online ? 1 : 0.6);
    if (look === this.look) return;
    this.look = look;
    void this.dress(look);
  }

  place({ x, y }: Point): void {
    this.sprite.setPosition(x, y).setDepth(y);
    this.shadow.setPosition(x, y - 1);
    this.tag.setPosition(x, y - NAME_HEIGHT);
    this.bubble.setPosition(x, y - NAME_HEIGHT - 12);
  }

  /** Shows the character walking or still. A wave goes on until it ends or the person walks. */
  animate(walking: boolean, seconds: number): void {
    if (walking) this.waving = false;
    if (this.bubbleLeft > 0 && (this.bubbleLeft -= seconds) <= 0) this.bubble.setVisible(false);
    if (!this.waving) this.play(walking ? 'walk' : 'idle');
  }

  emote(emote: Emote): void {
    this.bubble.setTexture(`emote-${emote}`).setVisible(true);
    this.bubbleLeft = BUBBLE_SECONDS;
    if (emote !== 'wave' || !this.texture) return;
    this.waving = true;
    this.play('emote', false);
  }

  /** Forgets any drawing in progress, for when the whole office closes and takes its textures with it. */
  stop(): void {
    this.gone = true;
  }

  destroy(): void {
    this.stop();
    for (const part of [this.sprite, this.shadow, this.tag, this.bubble]) part.destroy();
    this.dropTexture(this.texture);
  }

  private play(action: Action, keepGoing = true): void {
    if (this.texture) this.sprite.play(`${this.texture}:${action}:${this.direction}`, keepGoing);
  }

  private async dress(text: string): Promise<void> {
    const version = (this.version += 1);
    let canvas: HTMLCanvasElement;
    try {
      canvas = await paintCharacter(readLook(text));
    } catch {
      // A sheet did not download. The person keeps the old look meanwhile.
      setTimeout(() => {
        if (!this.gone && version === this.version) void this.dress(text);
      }, RETRY_MS);
      return;
    }
    if (this.gone || version !== this.version) return;
    const previous = this.texture;
    const key = `avatar:${this.id}:${version}`;
    addSheet(this.scene, key, canvas);
    this.createAnimations(key);
    this.texture = key;
    this.waving = false;
    this.sprite.setTexture(key, 0).setVisible(true);
    this.play('idle', false);
    this.dropTexture(previous);
  }

  private createAnimations(key: string): void {
    for (const action of ACTIONS) {
      for (const direction of DIRECTIONS) {
        this.scene.anims.create({
          key: `${key}:${action}:${direction}`,
          frames: STEPS[action].map((step) => ({ key, frame: frameIndex(action, direction, step) })),
          frameRate: RATES[action],
          repeat: action === 'emote' ? 0 : -1,
        });
      }
    }
  }

  private dropTexture(key: string | null): void {
    if (!key) return;
    for (const action of ACTIONS) for (const direction of DIRECTIONS) this.scene.anims.remove(`${key}:${action}:${direction}`);
    this.scene.textures.remove(key);
  }
}

/** Reads a shared look. A server with a newer catalogue could send one that this page cannot draw. */
function readLook(text: string): Look {
  try {
    return lookSchema.parse(JSON.parse(text));
  } catch {
    return DEFAULT_LOOK;
  }
}
