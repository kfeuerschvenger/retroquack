/** How long a person who was hit is drawn white, and the least time between two flashes, so that many throws at one person never make them strobe. */
export const FLASH_MS = 80;
export const FLASH_GAP_MS = 1000;
/** How long they shake, how long they stay on each side and how far they go, in world pixels. */
export const HIT_SHAKE_MS = 200;
const HIT_SHAKE_STEP_MS = 50;
const HIT_SHAKE_PIXELS = 1;

/** What a throw does to the person that it hits, from the moment of each blow. */
export class HitLook {
  private shakenAt = Number.NEGATIVE_INFINITY;
  private flashedAt = Number.NEGATIVE_INFINITY;

  strike(time: number): void {
    this.shakenAt = time;
    if (time - this.flashedAt >= FLASH_GAP_MS) {this.flashedAt = time;}
  }

  /** How far to the side the person is drawn at a moment. They stand where they did. */
  shake(time: number, reducedMotion: boolean): number {
    const passed = time - this.shakenAt;
    if (reducedMotion || passed < 0 || passed >= HIT_SHAKE_MS) {return 0;}
    return Math.floor(passed / HIT_SHAKE_STEP_MS) % 2 === 0 ? HIT_SHAKE_PIXELS : -HIT_SHAKE_PIXELS;
  }

  flashing(time: number, reducedMotion: boolean): boolean {
    const passed = time - this.flashedAt;
    return !reducedMotion && passed >= 0 && passed < FLASH_MS;
  }
}
