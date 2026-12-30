import { canThrowAt, THROW_FLIGHT_MS, THROW_REACH, type Point, type ServerMessages, type ThrowKind } from '@retroquack/shared';
import type Phaser from 'phaser';
import { throwRefusal } from '../objects/throwables.ts';
import { setDepthIfChanged } from './depth.ts';
import { effectsOf } from './Effects.ts';
import { MARK_DEPTH, MarkLayer, type Marks } from './MarkLayer.ts';
import { isFlipped, SETTLE_FRAME, spreadFrame } from './markLook.ts';
import type { Burst } from './particleKinds.ts';
import { isFresh, POP, throwPose, type Aim, type PopStep, type ThrowPose } from './throwArc.ts';

/** What each thing does in the air and as it lands: its first frame in the sheet of projectiles, and the bits that fly off the floor or off a body. */
const KINDS: Record<ThrowKind, { frame: number; floor: Burst; body: Burst }> = {
  tomato: { frame: 0, floor: 'splash', body: 'shedJuice' },
  paper: { frame: 4, floor: 'scraps', body: 'shedScraps' },
};

/** A projectile and what is on a body are drawn over the furniture and under the names. */
const THROW_DEPTH = 944;
/** A shadow lies with the other shadows, and the wet mark of a pop just over the dry ones. */
const SHADOW_DEPTH = 1;
const SPREAD_LIFT = 0.05;
const SPREAD_DEPTH = MARK_DEPTH + SPREAD_LIFT;
/** Where the landing point lies in a frame of the pop, as shares of its size. Every other picture is centred, as an image is by default. */
const POP_ANCHOR_ROW = 13;
const POP_HEIGHT = 22;
const CENTRE = 0.5;
const POP_ORIGIN = { x: CENTRE, y: POP_ANCHOR_ROW / POP_HEIGHT };
/** The frames of the shadow, by the height under which each is used. The last is for anything higher. */
const LOW_FLIGHT = 20;
const MIDDLE_FLIGHT = 44;
const SHADOW_HEIGHTS = [LOW_FLIGHT, MIDDLE_FLIGHT] as const;
/** The reach and the landing mark of aim mode lie on the floor, in the pale yellow and the ink of the office. */
const AIM_DEPTH = 2;
const AIM_COLOUR = 0xfff09a;
const INK = 0x271920;
const AIM_MARK_RADIUS = 8;
/** The lines of the reach and of the mark: their widths and how opaque they are. A mark that cannot throw yet is dim. */
const REACH_WIDTH = 1;
const REACH_ALPHA = 0.6;
const MARK_EDGE_WIDTH = 3;
const MARK_EDGE_ALPHA = 0.8;
const MARK_WIDTH = 1;
const MARK_ALPHA = 1;
const COOLING_ALPHA = 0.25;

/** What aim mode shows: who throws, where it would land and whether the wait of the last throw still runs. */
export interface AimShown {
  from: Point;
  target: Point;
  cooling: boolean;
}

/** A person as a throw strikes them: where they stand, where their chest is drawn, and what a blow does to them. */
export interface Body extends Point {
  chest: Point;
  hit: (time: number) => void;
}

/** What the room says that concerns the throws. */
export interface ThrowState {
  chaos?: { focus: boolean };
  retro?: { phase: string };
  floorMarks?: Marks;
}

interface Flying {
  thrown: ServerMessages['thrown'];
  startedAt: number;
  image: Phaser.GameObjects.Image;
  shadow: Phaser.GameObjects.Image;
  aim: Aim;
  landed: boolean;
}

function shadowFrame(height: number): number {
  const frame = SHADOW_HEIGHTS.findIndex((under) => height < under);
  return frame < 0 ? SHADOW_HEIGHTS.length : frame;
}

/** The throws on screen, the marks that they leave and the marks of aim mode. */
export class ThrowView {
  private readonly scene: Phaser.Scene;
  private readonly bodyOf: (session: string) => Body | undefined;
  private readonly aimLayer: Phaser.GameObjects.Graphics;
  private readonly marks: MarkLayer;
  private flying: Flying[] = [];
  private aiming = false;

  constructor(scene: Phaser.Scene, bodyOf: (session: string) => Body | undefined) {
    this.scene = scene;
    this.bodyOf = bodyOf;
    this.aimLayer = scene.add.graphics().setDepth(AIM_DEPTH);
    this.marks = new MarkLayer(scene, (id) => this.flying.some(({ thrown }) => thrown.mark === id));
  }

  /** Starts to draw a throw that the server let through. A hidden tab draws none, so that on the way back its mark simply lies there. */
  launch(thrown: ServerMessages['thrown'], now: number): void {
    if (document.hidden) {return;}
    const image = this.scene.add.image(thrown.from.x, thrown.from.y, 'throw-balls').setVisible(false);
    const shadow = this.scene.add.image(thrown.from.x, thrown.from.y, 'flight-shadows').setDepth(SHADOW_DEPTH).setVisible(false);
    this.flying.push({ thrown, startedAt: now, image, shadow, aim: { at: thrown.to, floor: thrown.to }, landed: false });
  }

  /** Moves every throw to where it is now, and lets go of those that are over, whose marks then show. */
  update(now: number, reducedMotion: boolean): void {
    const before = this.flying.length;
    if (before === 0) {return;}
    this.flying = this.flying.filter((item) => this.advance(item, now, reducedMotion));
    if (this.flying.length < before) {this.marks.refresh();}
  }

  /** Brings the throws and the marks up to date with the room. Focus mode and private writing cut what is in the air, and leave the marks. */
  sync({ chaos, retro, floorMarks }: ThrowState): void {
    if (throwRefusal(chaos?.focus ?? false, retro?.phase ?? '') !== null) {this.clear();}
    this.marks.sync(floorMarks);
  }

  /** Everything in the air vanishes. */
  clear(): void {
    for (const item of this.flying) {this.drop(item);}
    this.flying = [];
  }

  /** Shows how far a throw reaches and where it would land, or nothing outside aim mode. */
  showAim(shown: AimShown | null): void {
    if (!shown) {
      if (this.aiming) {this.aimLayer.clear();}
      this.aiming = false;
      return;
    }
    this.aiming = true;
    const layer = this.aimLayer.clear();
    const { from, target, cooling } = shown;
    layer.lineStyle(REACH_WIDTH, AIM_COLOUR, REACH_ALPHA).strokeCircle(from.x, from.y, THROW_REACH);
    if (!canThrowAt(from, target)) {return;}
    layer.lineStyle(MARK_EDGE_WIDTH, INK, cooling ? COOLING_ALPHA : MARK_EDGE_ALPHA).strokeCircle(target.x, target.y, AIM_MARK_RADIUS);
    layer.lineStyle(MARK_WIDTH, AIM_COLOUR, cooling ? COOLING_ALPHA : MARK_ALPHA).strokeCircle(target.x, target.y, AIM_MARK_RADIUS);
  }

  private drop({ image, shadow }: Flying): void {
    image.destroy();
    shadow.destroy();
  }

  /** Draws one throw, and answers whether it is still to be drawn. */
  private advance(item: Flying, now: number, reducedMotion: boolean): boolean {
    const age = now - item.startedAt;
    const body = item.thrown.hit === null ? undefined : this.bodyOf(item.thrown.hit);
    // A throw follows the person that it hits until it reaches them.
    if (body && !item.landed) {item.aim = { at: body.chest, floor: { x: body.x, y: body.y } };}
    if (!item.landed && age >= THROW_FLIGHT_MS) {this.land(item, body, age, reducedMotion ? null : now);}
    const pose = throwPose(item.thrown, item.aim, age, reducedMotion);
    if (pose.stage === 'done') {
      this.drop(item);
      return false;
    }
    this.draw(item, pose, body);
    return true;
  }

  /** The impact of a throw, once. With reduced motion there is no time to show it at, and there is none. */
  private land(item: Flying, body: Body | undefined, age: number, now: number | null): void {
    item.landed = true;
    if (now === null || !isFresh(age)) {return;}
    const { floor, body: onBody } = KINDS[item.thrown.kind];
    body?.hit(now);
    const { x, y } = item.aim.at;
    effectsOf(this.scene).explode(body ? onBody : floor, x, y);
  }

  private draw(item: Flying, pose: Exclude<ThrowPose, { stage: 'done' }>, body: Body | undefined): void {
    const { image, shadow } = item;
    image.setVisible(pose.stage !== 'unseen');
    shadow.setVisible(pose.stage === 'air');
    switch (pose.stage) {
      case 'air':
        this.drawInAir(item, pose);
        break;
      case 'pop':
        this.drawPop(item, pose.step, body);
        break;
      case 'settle':
        image.setTexture('throw-marks', SETTLE_FRAME).setFlipX(isFlipped(item.thrown.mark ?? 0)).setPosition(pose.x, pose.y);
        setDepthIfChanged(image, SPREAD_DEPTH);
        break;
      default:
        break;
    }
  }

  private drawInAir({ thrown, image, shadow }: Flying, { x, y, floor, turn }: Extract<ThrowPose, { stage: 'air' }>): void {
    image.setTexture('throw-balls', KINDS[thrown.kind].frame + turn).setPosition(x, y);
    setDepthIfChanged(image, THROW_DEPTH);
    shadow.setTexture('flight-shadows', shadowFrame(floor.y - y)).setPosition(floor.x, floor.y);
  }

  /** The squash and the burst go with whoever was hit, or stay where that person was last seen, and otherwise stand on the floor, over their own mark. The wet mark lies flat where the mark is to be. */
  private drawPop({ thrown, image, aim }: Flying, step: PopStep, body: Body | undefined): void {
    const wet = step === POP.spread;
    const mark = thrown.mark ?? 0;
    const at = wet ? thrown.to : body?.chest ?? aim.at;
    image.setTexture('tomato-pop', wet ? spreadFrame(mark) : step).setOrigin(POP_ORIGIN.x, POP_ORIGIN.y).setFlipX(wet && isFlipped(mark)).setPosition(at.x, at.y);
    let depth = body ? THROW_DEPTH : thrown.to.y + 1;
    if (wet) {depth = SPREAD_DEPTH;}
    setDepthIfChanged(image, depth);
  }
}
