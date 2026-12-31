/** Odd constants with well spread bits, as integer hashes use them, and the shifts between them. */
const FIRST_PRIME = 0x27d4eb2d;
const SECOND_PRIME = 0x165667b1;
const THIRD_PRIME = 0x85ebca6b;
const FOURTH_PRIME = 0xc2b2ae35;
const HIGH_SHIFT = 15;
const MIDDLE_SHIFT = 13;
const LOW_SHIFT = 16;
/** One past the largest number of 32 bits. */
const RANGE = 4_294_967_296;

/** A number from 0 to just under 1 that looks random and is always the same for the same two numbers, so that pages that share a clock agree without a message. */
export function noise(first: number, second: number): number {
  let mixed = Math.imul(first, FIRST_PRIME) ^ Math.imul(second + 1, SECOND_PRIME);
  mixed = Math.imul(mixed ^ (mixed >>> HIGH_SHIFT), THIRD_PRIME);
  mixed = Math.imul(mixed ^ (mixed >>> MIDDLE_SHIFT), FOURTH_PRIME);
  return ((mixed ^ (mixed >>> LOW_SHIFT)) >>> 0) / RANGE;
}
