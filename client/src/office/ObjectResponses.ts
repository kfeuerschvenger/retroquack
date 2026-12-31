import { PLACES, type OfficeRoomState } from '@retroquack/shared';
import type Phaser from 'phaser';
import type { ObjectId, OfficeBridge } from '../bridge/officeBridge.ts';
import { reducedMotion } from '../net/motionSetting.ts';
import type { OfficeSession } from '../net/session.ts';
import { shakeView } from './cameraShake.ts';
import { ResponseCues } from './responseCues.ts';
import { ResponsePlayer, type Posed, type Prop } from './ResponsePlayer.ts';
import { EXTRAS, type ExtraName, type ResponseName } from './responses.ts';

/** The depth of a picture that lies on the floor, over the shadows. */
const FLOOR_DEPTH = 2;
/** How long after a press of this page an event that starts counts as its doing. */
const PRESS_ANSWER_MS = 2000;

interface Deps {
  session: OfficeSession;
  bridge: OfficeBridge;
  object: (id: ObjectId) => Posed;
}

/** Makes the objects of the office answer: to what the shared state says happened, which everybody sees, and to what only this person did. */
export class ObjectResponses {
  private readonly cues = new ResponseCues();
  private readonly player: ResponsePlayer;
  private readonly extras = new Map<ExtraName, Prop>();
  private readonly scene: Phaser.Scene;
  private readonly deps: Deps;
  private pressedAt = Number.NEGATIVE_INFINITY;

  constructor(scene: Phaser.Scene, deps: Deps) {
    this.scene = scene;
    this.deps = deps;
    this.player = new ResponsePlayer({ object: deps.object, extra: (id, name) => this.extraOf(id, name) });
  }

  /** Listens for what the state does not say, and returns how to stop. */
  listen(): (() => void)[] {
    const { session, bridge } = this.deps;
    return [
      bridge.on('pressed', (sent) => {
        // A press that was not sent cannot be what starts the next event, and neither can one before it.
        this.pressedAt = sent ? performance.now() : Number.NEGATIVE_INFINITY;
        if (!sent) {this.play('redButton', 'jam');}
      }),
      session.on('coffeeServed', () => this.play('coffee', 'serve')),
      // What happened while the connection was down is old news.
      session.subscribe(() => {
        if (session.getConnection().online) {return;}
        this.cues.forget();
        this.pressedAt = Number.NEGATIVE_INFINITY;
      }),
    ];
  }

  sync(state: OfficeRoomState): void {
    for (const { id, response } of this.cues.read(state, this.deps.session.id)) {
      this.play(id, response);
      if (response === 'press') {this.answerPress();}
    }
  }

  play(id: ObjectId, response: ResponseName): void {
    this.player.play(id, response, performance.now(), reducedMotion());
  }

  update(now: number): void {
    this.player.update(now, reducedMotion());
  }

  private answerPress(): void {
    const mine = performance.now() - this.pressedAt < PRESS_ANSWER_MS;
    this.pressedAt = Number.NEGATIVE_INFINITY;
    if (mine && !reducedMotion() && !document.hidden) {shakeView(this.scene.cameras.main);}
  }

  private extraOf(id: ObjectId, name: ExtraName): Prop {
    let prop = this.extras.get(name);
    if (!prop) {
      const { sheet, dx, dy, originX, originY, floor } = EXTRAS[name];
      const { at } = PLACES[id];
      const image = this.scene.add.image(at.x + dx, at.y + dy, sheet, 0).setOrigin(originX, originY).setDepth(floor ? FLOOR_DEPTH : at.y + 1).setVisible(false);
      prop = { show: ({ frame }) => image.setFrame(frame ?? 0).setVisible(true), hide: () => image.setVisible(false) };
      this.extras.set(name, prop);
    }
    return prop;
  }
}
