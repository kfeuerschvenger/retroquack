import type { DuckEvent, OfficeRoomState, Point } from '@retroquack/shared';
import type Phaser from 'phaser';
import { Duck } from './Duck.ts';
import { Goose } from './Goose.ts';

/** Every duck of the office and the goose, drawn as the shared state holds them. */
export class DuckFlock {
  private readonly scene: Phaser.Scene;
  private readonly onPoke: (id: string) => void;
  private readonly ducks = new Map<string, Duck>();
  private goose: Goose | null = null;

  constructor(scene: Phaser.Scene, onPoke: (id: string) => void) {
    this.scene = scene;
    this.onPoke = onPoke;
  }

  /** Brings who is on the floor, and where each one is heading, up to date. */
  sync({ ducks, goose, chaos }: OfficeRoomState, time: number): void {
    for (const [id, at] of ducks) {
      let duck = this.ducks.get(id);
      if (!duck) {
        duck = new Duck(this.scene, at, () => this.onPoke(id));
        this.ducks.set(id, duck);
      }
      duck.pokeable = !chaos?.focus;
      duck.moveTo(at, time);
    }
    for (const [id, duck] of this.ducks) {
      if (ducks.has(id)) {continue;}
      duck.destroy();
      this.ducks.delete(id);
    }
    if (goose?.present) {
      this.goose ??= new Goose(this.scene, goose);
      this.goose.moveTo(goose, time);
    } else {
      this.goose?.destroy();
      this.goose = null;
    }
  }

  act(event: DuckEvent): void {
    this.ducks.get(event.id)?.act(event);
  }

  update(time: number, seconds: number, float: number): void {
    for (const duck of this.ducks.values()) {duck.update(time, seconds, float);}
    this.goose?.update(time, float);
  }

  /** Adds the middle of each bird, which glows faintly in the dark. */
  addGlows(glows: Point[]): void {
    for (const duck of this.ducks.values()) {glows.push(duck.middle);}
    if (this.goose) {glows.push(this.goose.middle);}
  }
}
