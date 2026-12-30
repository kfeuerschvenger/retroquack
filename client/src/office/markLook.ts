/**
 * How a mark on the floor looks, which follows from its id alone, so that all browsers show the same. It knows the sheets and not Phaser.
 */
import type { ThrowKind } from '@retroquack/shared';

/** The sheet of the marks holds the variants of each kind side by side, then the paper that settles. */
const VARIANTS = 3;
const FIRST_FRAME: Record<ThrowKind, number> = { tomato: 0, paper: VARIANTS };
export const SETTLE_FRAME = VARIANTS * 2;
/** The spread frames of the pop follow the squash and the burst, one for each variant of the tomato mark. */
const FIRST_SPREAD_FRAME = 2;

const variantOf = (id: number): number => id % VARIANTS;

export const markFrame = (kind: string, id: number): number => (kind === 'paper' ? FIRST_FRAME.paper : FIRST_FRAME.tomato) + variantOf(id);

/** The frame of a tomato that lies wet on the mark that it leaves. */
export const spreadFrame = (id: number): number => FIRST_SPREAD_FRAME + variantOf(id);

/** Every other run of variants is mirrored, so each shape shows both ways. */
export const isFlipped = (id: number): boolean => Math.floor(id / VARIANTS) % 2 === 1;
