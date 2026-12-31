import type { Direction } from '@retroquack/shared';

/** The pictures of one row of the chair sheet: one for each way that a rider faces, and the backrest alone, which is drawn over a rider who faces away. */
const PICTURE = { down: 0, up: 1, left: 2, right: 3, backrest: 4 } as const satisfies Record<Direction | 'backrest', number>;

const PICTURES_PER_ROW = Object.keys(PICTURE).length;

/** The frame of the chair sheet that shows a picture of the chair of a row. */
export const chairFrame = (row: number, picture: keyof typeof PICTURE): number => row * PICTURES_PER_ROW + PICTURE[picture];
