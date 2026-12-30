/** Which frame of the floor sheet each place of the floor shows, counting places in tiles from the top left of the office. */

/** The first frames of the sheet are common planks, and the special pieces follow them. */
export const COMMON_FRAMES = 6;

/** The darker board takes three frames, because it is as long as two or three tiles side by side. */
export const PIECE = { knot: 6, scratch: 7, nailed: 8, darkStart: 9, darkMiddle: 10, darkEnd: 11 } as const;

/** The pieces that catch the eye, at fixed places that no furniture, rug or vote zone covers. */
export const SPECIAL_PIECES: readonly { column: number; row: number; frame: number }[] = [
  { column: 8, row: 6, frame: PIECE.knot },
  { column: 22, row: 17, frame: PIECE.knot },
  { column: 7, row: 13, frame: PIECE.scratch },
  { column: 19, row: 5, frame: PIECE.scratch },
  { column: 17, row: 7, frame: PIECE.nailed },
  { column: 3, row: 7, frame: PIECE.darkStart },
  { column: 4, row: 7, frame: PIECE.darkMiddle },
  { column: 5, row: 7, frame: PIECE.darkEnd },
  { column: 24, row: 14, frame: PIECE.darkStart },
  { column: 25, row: 14, frame: PIECE.darkEnd },
];

/** Large odd numbers that scatter neighbouring places over the common planks. A sum of column and row would repeat in diagonal lines that the eye picks up. */
const COLUMN_MIX = 374761393;
const ROW_MIX = 668265263;
const FINAL_MIX = 1274126177;
const HIGH_BITS = 13;
const HALF_BITS = 16;

function scatter(column: number, row: number): number {
  const seed = Math.imul(column, COLUMN_MIX) ^ Math.imul(row, ROW_MIX);
  const mixed = Math.imul(seed ^ (seed >>> HIGH_BITS), FINAL_MIX);
  return (mixed ^ (mixed >>> HALF_BITS)) >>> 0;
}

/** The frame of a place: its special piece, or one of the common planks, always the same for the same place. */
export function floorFrame(column: number, row: number): number {
  const special = SPECIAL_PIECES.find((piece) => piece.column === column && piece.row === row);
  return special?.frame ?? scatter(column, row) % COMMON_FRAMES;
}
