import { CARRIED_MUG, DEFAULT_LOOK, type Direction, type Emote, type Point } from '@retroquack/shared';
import Phaser from 'phaser';
import { SEAT_LIFT, showsDaze, staggerOffset } from './chairLook.ts';
import type { LampWearer } from './EventShow.ts';
import { shakeOffset, showsCup } from './coffeeLook.ts';
import { setDepthIfChanged } from './depth.ts';
import { arrivalPose, DROP_MS, dropHeight, landsBetween, type Arrival } from './duckRain.ts';
import { effectsOf } from './Effects.ts';
import { HitLook } from './hitLook.ts';
import { breathAt, gestureAt, glanceOf, rhythmOf, type Gesture } from './idle.ts';
import { looksOf, type LookTextures } from './looks.ts';
import { FLAP_POSES, FLIGHT_PACE, officeFrameIndex, officeGlanceIndex, poseOf, type OfficeAnimation } from './officeSheet.ts';
import { isRetryable } from './paint.ts';
import { RUNNING_CUPS, stanceOf } from './stance.ts';
import { Shadow } from './shadows.ts';
import { PersonTrail, type Emit, type PersonMotion } from './trails.ts';

/** The height of a character frame, and the row of it where the feet touch the floor. */
const FRAME_HEIGHT = 64;
const FEET_ROW = 61;
const FEET = FEET_ROW / FRAME_HEIGHT;
/** The width of the shadow under a person, and how tall a person stands in their frame. */
const SHADOW_WIDTH = 28;
const STANDING_HEIGHT = 48;
/** How much of its opacity a person who is offline keeps, for the character and for the name. */
const OFFLINE_CHARACTER_ALPHA = 0.4;
const OFFLINE_NAME_ALPHA = 0.6;
/** The space between the name and the bubble over it. */
const BUBBLE_GAP = 12;
/** High enough to leave a tall hat in view. */
const NAME_HEIGHT = 60;
const BUBBLE_SECONDS = 2.6;
const FLAP: OfficeAnimation = 'flap';
const IDLE: OfficeAnimation = 'idle';
/** From this many cups on a person trembles, and stands as still as the tremble lets them. */
const TREMBLING_CUPS = RUNNING_CUPS + 1;
/** Over the furniture while a person falls in. */
const FALL_DEPTH = 940;
/** A person whose look takes longer than this to be drawn has been seen to be there, and does not fall in. */
const LATEST_DROP_MS = 4000;
/** The pose in which wings are held still with reduced motion: the one that reads best as open. */
const OPEN_WINGS = FLAP_POSES.spread;
/** How long to wait before a failed download starts again. */
const RETRY_MS = 10_000;
const WHITE = 0xffffff;
/** The look that is drawn when the one that a person chose cannot be. */
const DEFAULT_TEXT = JSON.stringify(DEFAULT_LOOK);
/** Where the cup of a caffeinated person sits, from the feet. */
const CUP_OFFSET = { x: 16, y: 40 };
/** How high over the feet a throw strikes a body: low enough for the pop of a tomato to leave the face in view. */
const CHEST_HEIGHT = 22;
/** Names stay above the furniture and below the bubbles. */
const NAME_DEPTH = 945;
/** Goes before the name of whoever holds the role of facilitator. */
const FACILITATOR_MARK = '\u2605';

/** A person in the office: the character, its shadow, its name and its emotes. */
export class Avatar {
  readonly sprite: Phaser.GameObjects.Sprite;
  direction: Direction = 'down';
  /** The cups of coffee that still work. */
  cups = 0;
  /** Whether this person sits on a chair. */
  private seated = false;
  /** How far down the seat under this person has given. */
  private sag = 0;
  /** When a chair last ran into this person. */
  private bumpedAt = Number.NEGATIVE_INFINITY;
  private readonly daze: Phaser.GameObjects.Image;
  /** What the throws that hit this person do to them. */
  private readonly blows = new HitLook();
  /** Whether the character is drawn white. */
  private white = false;
  /** How far to the side the character is drawn while it shakes or staggers. */
  private jitter = 0;
  /** Where it stands on the floor, which floating does not change. The camera follows this. */
  readonly ground: Point = { x: 0, y: 0 };
  /** How far over the floor it is drawn. */
  private lift = 0;
  private readonly lamp: LampWearer = { x: 0, y: 0, frame: 0, depth: 0, alpha: 1, dressed: false };
  private readonly looks: LookTextures;
  private readonly shadow: Shadow;
  private readonly tag: Phaser.GameObjects.Text;
  private readonly bubble: Phaser.GameObjects.Image;
  private readonly cup: Phaser.GameObjects.Image;
  private bubbleLeft = 0;
  private look = '';
  /** Counts the changes of look, so that a slow drawing never replaces a newer one. */
  private version = 0;
  /** The key of the texture that is on show, and the look it was drawn for. */
  private texture: string | null = null;
  private wearing: string | null = null;
  /** Whether the character on show has wings. */
  private winged = false;
  private waving = false;
  private gone = false;
  private moving = false;
  /** Whether this person is connected. One who is away is drawn grey and holds still, which is what says so. */
  private online = true;
  /** Whether a bump, a throw or coffee has hold of the body. */
  private shaken = false;
  private readonly rhythm = rhythmOf(Math.random);
  private breath: 0 | 1 = 0;
  private gesture: Gesture = 'none';
  /** The pixel that a stretch adds. */
  private stretch = 0;
  /** When this person was said to come in, while they have not fallen in yet. */
  private enteredAt: number | null = null;
  private arrival: Arrival | null = null;
  private drop = 0;
  /** How high over their place a person is while they fall in. */
  private airborne = 0;
  private joltedAt = 0;
  private readonly scene: Phaser.Scene;
  private readonly trail = new PersonTrail();
  /** What the trail is told. It is filled again on each frame. */
  private readonly motion: PersonMotion = { x: 0, y: 0, seconds: 0, cups: 0, seated: false, floating: false, frame: null };
  private readonly raise: Emit = (burst, x, y) => effectsOf(this.scene).explode(burst, x, y);

  constructor(scene: Phaser.Scene, at: Point, isMe: boolean) {
    this.scene = scene;
    this.looks = looksOf(scene);
    this.shadow = new Shadow(scene, at, SHADOW_WIDTH, STANDING_HEIGHT);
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
    this.cup = scene.add.image(at.x, at.y, CARRIED_MUG.sprite, CARRIED_MUG.frame).setDepth(NAME_DEPTH).setVisible(false);
    this.daze = scene.add.image(at.x, at.y, 'daze').setDepth(NAME_DEPTH).setVisible(false);
    this.place(at);
  }

  get x(): number {
    return this.ground.x;
  }

  get y(): number {
    return this.ground.y;
  }

  /** The height on screen of the feet, over the floor while floating or seated. */
  get feet(): number {
    return this.y - this.lift - (this.seated ? SEAT_LIFT - this.sag : 0);
  }

  /** The middle of the body as it is drawn, where a throw strikes. */
  get chest(): Point {
    return { x: this.x + this.jitter, y: this.feet - CHEST_HEIGHT };
  }

  /** Applies the shared description. It does nothing when nothing changed, so it can run on every update. */
  describe(name: string, look: string, online: boolean, facilitator: boolean): void {
    const label = facilitator ? `${FACILITATOR_MARK} ${name}` : name;
    if (this.tag.text !== label) {this.tag.setText(label);}
    this.online = online;
    this.sprite.setAlpha(online ? 1 : OFFLINE_CHARACTER_ALPHA);
    this.tag.setAlpha(online ? 1 : OFFLINE_NAME_ALPHA);
    this.cup.setAlpha(online ? 1 : OFFLINE_CHARACTER_ALPHA);
    if (look === this.look) {return;}
    this.look = look;
    void this.dress(look);
  }

  place({ x, y }: Point): void {
    this.ground.x = x;
    this.ground.y = y;
    this.draw();
  }

  get riding(): boolean {
    return this.seated;
  }

  set riding(seated: boolean) {
    if (seated === this.seated) {return;}
    this.seated = seated;
    this.sag = 0;
    this.waving = false;
    this.draw();
  }

  /** Goes down with the seat that they sit on. */
  sink(sag: number): void {
    if (sag === this.sag) {return;}
    this.sag = sag;
    this.draw();
  }

  /** A chair ran into this person. */
  stagger(time: number): void {
    this.bumpedAt = time;
    if (this.lift === 0) {this.raise('crash', this.x, this.y);}
  }

  /** A throw hit this person. */
  hit(time: number): void {
    this.blows.strike(time);
  }

  /** Shows the effect of the coffee, of a bump and of a throw at a moment. It runs each frame, and draws again only when something changes. */
  jolt(time: number, reducedMotion: boolean): void {
    this.cup.setVisible(showsCup(this.cups, reducedMotion));
    this.daze.setVisible(showsDaze(this.bumpedAt, time, reducedMotion));
    this.flash(this.blows.flashing(time, reducedMotion));
    // One shake at a time, the stronger first, so that two never cancel each other out into a stutter.
    const jitter = staggerOffset(this.bumpedAt, time, reducedMotion) || this.blows.shake(time, reducedMotion) || shakeOffset(this.cups, time, reducedMotion);
    this.shaken = jitter !== 0 || this.white || this.daze.visible;
    const height = this.fall(time, reducedMotion);
    if (jitter === this.jitter && height === this.airborne) {return;}
    this.jitter = jitter;
    this.airborne = height;
    this.draw();
  }

  /** Comes in from above, once there is a character to see. */
  dropIn(): void {
    this.enteredAt = performance.now();
    this.startFall();
  }

  private startFall(): void {
    const entered = this.enteredAt;
    if (entered === null || this.texture === null) {return;}
    this.enteredAt = null;
    const now = performance.now();
    if (now - entered > LATEST_DROP_MS || document.hidden) {return;}
    this.arrival = { since: now, style: 'fall' };
    this.joltedAt = now;
    this.drop = dropHeight(this.y, this.scene.cameras.main.worldView.y);
  }

  /** How high over their place a person is at a moment. It raises their dust where they land. */
  private fall(time: number, reducedMotion: boolean): number {
    const { arrival, joltedAt } = this;
    this.joltedAt = time;
    if (!arrival) {return 0;}
    if (reducedMotion || time - arrival.since >= DROP_MS) {this.arrival = null;}
    if (reducedMotion) {return 0;}
    if (landsBetween(arrival, joltedAt, time)) {this.raise('landing', this.x, this.y);}
    return arrivalPose(arrival, time, this.drop).lift;
  }

  /** Breathes, looks aside and stretches as the time says, when they stand with nothing else going on. */
  idle(time: number, reducedMotion: boolean): void {
    this.breath = reducedMotion ? 0 : breathAt(time, this.rhythm);
    this.gesture = reducedMotion ? 'none' : gestureAt(time, this.rhythm);
    if (!this.moving && !this.waving && this.stance(false) === IDLE) {this.stand();}
  }

  /** Whether nothing else has hold of the body. */
  private get calm(): boolean {
    const aloft = this.lift !== 0 || this.airborne !== 0;
    return this.online && !aloft && this.cups < TREMBLING_CUPS && !this.shaken;
  }

  private stand(): void {
    if (!this.texture) {return;}
    const { calm } = this;
    const frame = calm ? this.calmFrame() : officeFrameIndex(IDLE, this.direction, 0);
    if (this.sprite.anims.isPlaying) {this.sprite.anims.stop();}
    if (Number(this.sprite.frame.name) !== frame) {this.sprite.setFrame(frame);}
    this.rise(calm && this.gesture === 'stretch' ? 1 : 0);
  }

  /** The frame of somebody at rest, who breathes or looks aside. */
  private calmFrame(): number {
    const facing = glanceOf(this.direction, this.gesture);
    return facing === this.direction ? officeFrameIndex(IDLE, facing, this.breath) : officeGlanceIndex(this.direction, facing);
  }

  private rise(stretch: number): void {
    if (stretch === this.stretch) {return;}
    this.stretch = stretch;
    this.draw();
  }

  /** Fills the character with white, or gives it back its colours. The Canvas renderer draws no tint, and shows no flash. */
  private flash(white: boolean): void {
    if (white === this.white) {return;}
    this.white = white;
    if (white) {this.sprite.setTint(WHITE).setTintMode(Phaser.TintModes.FILL);}
    else {this.sprite.clearTint();}
  }

  /** Draws the character, its name and its emotes over the floor, while the shadow stays on it. */
  float(height: number): void {
    if (height === this.lift) {return;}
    this.lift = height;
    this.draw();
  }

  /** How it wears a headlamp: where its feet are drawn and what of the character shows. It is the same object each time, brought up to date. */
  get headlamp(): LampWearer {
    const { lamp } = this;
    lamp.dressed = this.texture !== null;
    lamp.frame = lamp.dressed ? Number(this.sprite.frame.name) : officeFrameIndex('idle', this.direction, 0);
    // The helmet is on the head, so it shakes, stretches and falls with the body.
    lamp.x = this.x + this.jitter;
    lamp.y = this.drawnFeet;
    // A person who falls in is over the furniture, and so is what they wear.
    lamp.depth = this.sprite.depth;
    lamp.alpha = this.sprite.alpha;
    return lamp;
  }

  private draw(): void {
    const { x, y } = this.ground;
    const { feet, drawnFeet } = this;
    this.sprite.setPosition(x + this.jitter, drawnFeet);
    setDepthIfChanged(this.sprite, this.airborne > 0 ? FALL_DEPTH : y);
    this.cup.setPosition(x + CUP_OFFSET.x, drawnFeet - CUP_OFFSET.y);
    this.daze.setPosition(x, feet - NAME_HEIGHT - BUBBLE_GAP);
    this.shadow.moveTo(x, y, this.seated || this.lift > 0 || this.airborne > 0);
    this.tag.setPosition(x, feet - NAME_HEIGHT);
    this.bubble.setPosition(x, feet - NAME_HEIGHT - BUBBLE_GAP);
  }

  /** Where the character is drawn. Its name and its bubble stay where the feet are. */
  private get drawnFeet(): number {
    return this.feet - this.stretch - this.airborne;
  }

  /** Whether the person is in the air on their own wings. */
  private get flying(): boolean {
    return this.lift > 0 && this.winged && this.stance(false) === FLAP;
  }

  /** Shows the character moving or still. A wave goes on until it ends, the person moves or takes off. */
  animate(moving: boolean, seconds: number, reducedMotion: boolean): void {
    this.moving = moving;
    if (moving || this.flying) {this.waving = false;}
    if (this.bubbleLeft > 0 && (this.bubbleLeft -= seconds) <= 0) {this.bubble.setVisible(false);}
    if (!this.waving) {this.pose(moving, reducedMotion);}
    this.leaveDust(seconds);
  }

  /** Plays what the person is doing. With reduced motion whoever flies holds their wings open. */
  private pose(moving: boolean, reducedMotion: boolean): void {
    const action = this.stance(moving);
    if (action === FLAP && reducedMotion) {
      this.holdWingsOpen();
      return;
    }
    this.play(action);
    // It is set for every animation, since the sprite keeps it from one to the next.
    this.sprite.anims.timeScale = action === FLAP && moving ? FLIGHT_PACE : 1;
  }

  private holdWingsOpen(): void {
    if (!this.texture) {return;}
    if (this.sprite.anims.isPlaying) {this.sprite.anims.stop();}
    this.sprite.setFrame(officeFrameIndex(FLAP, this.direction, OPEN_WINGS));
  }

  private leaveDust(seconds: number): void {
    const { motion } = this;
    motion.x = this.x;
    motion.y = this.y;
    motion.seconds = seconds;
    motion.cups = this.cups;
    motion.seated = this.seated;
    motion.floating = this.lift > 0;
    motion.frame = this.texture === null ? null : poseOf(Number(this.sprite.frame.name));
    this.trail.follow(motion, this.raise);
  }

  emote(emote: Emote): void {
    this.bubble.setTexture(`emote-${emote}`).setVisible(true);
    this.bubbleLeft = BUBBLE_SECONDS;
    // The wave is drawn on the ground, with the wings folded, so whoever flies keeps flying and shows only the bubble.
    if (emote !== 'wave' || !this.texture || this.seated || this.flying) {return;}
    this.waving = true;
    this.play('emote', false);
  }

  /** Forgets any drawing in progress, for when the whole office closes and takes its textures with it. */
  stop(): void {
    this.gone = true;
  }

  destroy(): void {
    this.stop();
    for (const part of [this.sprite, this.shadow, this.tag, this.bubble, this.cup, this.daze]) {part.destroy();}
    if (this.wearing !== null) {this.looks.release(this.wearing);}
    this.wearing = null;
    this.texture = null;
  }

  private stance(moving: boolean): OfficeAnimation {
    return stanceOf({ cups: this.cups, seated: this.seated, floating: this.lift > 0, moving, wings: this.winged });
  }

  private play(action: OfficeAnimation, keepGoing = true): void {
    if (!this.texture) {return;}
    // The standing pose is a frame that the clock of the office picks, and not an animation.
    if (action === IDLE) {
      this.stand();
      return;
    }
    this.rise(0);
    const key = `${this.texture}:${action}:${this.direction}`;
    this.sprite.play(action === FLAP ? { key, startFrame: this.flapPhase() } : key, keepGoing);
  }

  /** The step of the flap that shows, so that turning round or changing clothes goes on from it. */
  private flapPhase(): number {
    const { isPlaying, currentAnim, currentFrame } = this.sprite.anims;
    if (!isPlaying || !currentAnim?.key.includes(`:${FLAP}:`) || !currentFrame) {return 0;}
    // Phaser counts the steps of an animation from 1.
    return currentFrame.index - 1;
  }

  private async dress(text: string): Promise<void> {
    const version = (this.version += 1);
    let key: string;
    try {
      key = await this.looks.acquire(text);
    } catch (error) {
      if (!isRetryable(error)) {
        // A look that cannot be drawn at all, because a sheet is missing or cannot be decoded, never will be: the person shows with the default look, and with nothing if even that fails, and no more tries are made.
        if (text !== DEFAULT_TEXT && this.wearing === null) {void this.dress(DEFAULT_TEXT);}
        return;
      }
      // A sheet did not download. The person keeps the old look meanwhile.
      setTimeout(() => {
        if (!this.gone && version === this.version) {void this.dress(text);}
      }, RETRY_MS);
      return;
    }
    if (this.gone || version !== this.version) {
      this.looks.release(text);
      return;
    }
    const previous = this.wearing;
    this.wearing = text;
    this.texture = key;
    this.winged = this.looks.winged(text);
    this.waving = false;
    this.sprite.setTexture(key, 0).setVisible(true);
    this.play(this.stance(false), false);
    this.startFall();
    if (previous !== null) {this.looks.release(previous);}
  }
}
