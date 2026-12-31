import { describe, expect, it } from 'vitest';
import { FLASH_GAP_MS, FLASH_MS, HIT_SHAKE_MS, HitLook } from './hitLook.ts';

/** The moments of a run of blows at which a flash begins. */
function flashes(blows: number[]): number[] {
  const look = new HitLook();
  const begun: number[] = [];
  let white = false;
  for (let time = 0; time <= 3000; time += 10) {
    if (blows.includes(time)) {look.strike(time);}
    const flashing = look.flashing(time, false);
    if (flashing && !white) {begun.push(time);}
    white = flashing;
  }
  return begun;
}

describe('a blow', () => {
  it('flashes once and shakes a pixel to each side for a moment', () => {
    const look = new HitLook();
    look.strike(1000);
    expect([1000, 1000 + FLASH_MS - 1, 1000 + FLASH_MS].map((time) => look.flashing(time, false))).toEqual([true, true, false]);
    expect([1000, 1050, 1100, 1150, 1000 + HIT_SHAKE_MS].map((time) => look.shake(time, false))).toEqual([1, -1, 1, -1, 0]);
  });

  it('flashes at most once a second, however many land', () => {
    const volley = Array.from({ length: 30 }, (_, index) => 100 * (index + 1));
    const begun = flashes(volley);
    expect(begun).toHaveLength(3);
    for (const [index, time] of begun.slice(1).entries()) {expect(time - (begun[index] ?? 0)).toBeGreaterThanOrEqual(FLASH_GAP_MS);}
  });

  it('does neither with reduced motion', () => {
    const look = new HitLook();
    look.strike(1000);
    expect([look.flashing(1000, true), look.shake(1000, true)]).toEqual([false, 0]);
  });
});
