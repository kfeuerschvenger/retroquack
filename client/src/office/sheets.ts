import { TILE } from '@retroquack/shared';

/** The pictures of the office that hold several variants side by side, with the size of one. One file costs one request, however many variants it holds. */
export const OFFICE_SHEETS = {
  'floor-tiles': { frameWidth: TILE, frameHeight: TILE },
  'wall-marks': { frameWidth: 24, frameHeight: 24 },
} as const;
