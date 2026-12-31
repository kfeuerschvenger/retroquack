import type { DuckEvent, OfficeRoomState, Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import type { Doze } from './ambientFrames.ts';
import { Duck } from './Duck.ts';
import { fallDelay, type Arrivals } from './duckRain.ts';
import { Goose } from './Goose.ts';

/** Every duck of the office and the goose, drawn as the shared state holds them. */
export class DuckFlock {
  private readonly scene: Phaser.Scene;
  private readonly onPoke: (id: string) => void;
  private readonly ducks = new Map<string, Duck>();
  /** Rain ducks that left the floor and are still fading. */
  private readonly leaving = new Set<Duck>();
  private goose: Goose | null = null;

  constructor(scene: Phaser.Scene, onPoke: (id: string) => void) {
    this.scene = scene;
    this.onPoke = onPoke;
  }

  /** Brings who is on the floor, and where each one is heading, up to date. */
  sync(state: OfficeRoomState, time: number, arrivals: Arrivals): void {
    this.syncDucks(state, time, arrivals);
    this.syncGoose(state, time);
  }

  /** Draws the breath of whoever sleeps. */
  doze(doze: Doze): void {
    for (const duck of this.ducks.values()) {duck.doze(doze);}
  }

  act(event: DuckEvent): void {
    this.ducks.get(event.id)?.act(event);
  }

  /** Where a duck stands, or null when it is gone or a poke would do nothing. */
  pokeableAt(id: string): Point | null {
    const duck = this.ducks.get(id);
    return duck?.pokeable ? duck.floor : null;
  }

  update(time: number, seconds: number, float: number): void {
    for (const duck of this.ducks.values()) {duck.update(time, seconds, float);}
    for (const duck of this.leaving) {
      duck.update(time, seconds, float);
      if (duck.gone(time)) {
        duck.destroy();
        this.leaving.delete(duck);
      }
    }
    this.goose?.update(time, seconds, float);
  }

  /** Adds the middle of each bird, which glows faintly in the dark. */
  addGlows(glows: Point[]): void {
    for (const duck of this.ducks.values()) {glows.push(duck.middle);}
    if (this.goose) {glows.push(this.goose.middle);}
  }

  private syncDucks({ ducks, chaos }: OfficeRoomState, time: number, { falling, reducedMotion }: Arrivals): void {
    let drops = 0;
    for (const [id, at] of ducks) {
      let duck = this.ducks.get(id);
      if (!duck) {
        duck = new Duck(this.scene, at, () => this.onPoke(id));
        this.ducks.set(id, duck);
        if (at.rain && falling) {
          duck.arrive({ since: time + fallDelay(drops), style: reducedMotion ? 'fade' : 'fall' });
          drops += 1;
        }
      }
      duck.pokeable = !chaos?.focus && !at.rain;
      duck.rain = at.rain;
      duck.nap(at.asleep === true ? at : null);
      duck.moveTo(at, time);
    }
    this.dismiss(ducks, time);
  }

  /** Takes away the ducks that left the floor. A rain duck fades out first. */
  private dismiss(present: OfficeRoomState['ducks'], time: number): void {
    for (const [id, duck] of this.ducks) {
      if (present.has(id)) {continue;}
      this.ducks.delete(id);
      if (duck.rain) {
        duck.leave(time);
        this.leaving.add(duck);
      } else {
        duck.destroy();
      }
    }
  }

  private syncGoose({ goose }: OfficeRoomState, time: number): void {
    if (goose?.present) {
      this.goose ??= new Goose(this.scene, goose);
      this.goose.moveTo(goose, time);
    } else {
      this.goose?.destroy();
      this.goose = null;
    }
  }
}
