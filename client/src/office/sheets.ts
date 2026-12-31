import { TILE } from '@retroquack/shared';

/** The pictures of the office that hold several variants side by side, with the size of one. One file costs one request, however many variants it holds. */
export const OFFICE_SHEETS = {
  'floor-tiles': { frameWidth: TILE, frameHeight: TILE },
  'wall-marks': { frameWidth: 24, frameHeight: 24 },
  desks: { frameWidth: 112, frameHeight: 58 },
  plants: { frameWidth: 44, frameHeight: 66 },
  computers: { frameWidth: 44, frameHeight: 42 },
  mugs: { frameWidth: 12, frameHeight: 13 },
  papers: { frameWidth: 22, frameHeight: 16 },
  puffs: { frameWidth: 24, frameHeight: 16 },
  feathers: { frameWidth: 16, frameHeight: 12 },
  chairs: { frameWidth: TILE, frameHeight: TILE },
  'throw-marks': { frameWidth: 32, frameHeight: 18 },
  'throw-balls': { frameWidth: 16, frameHeight: 16 },
  'tomato-pop': { frameWidth: 32, frameHeight: 22 },
  'juice-drops': { frameWidth: 8, frameHeight: 8 },
  'paper-bits': { frameWidth: 10, frameHeight: 8 },
  'flight-shadows': { frameWidth: 10, frameHeight: 6 },
  'red-button-press': { frameWidth: 43, frameHeight: 46 },
  'impact-ring': { frameWidth: 80, frameHeight: 32 },
  'coffee-counter-shake': { frameWidth: 98, frameHeight: 80 },
  'coffee-steam': { frameWidth: 48, frameHeight: 48 },
  'duck-crate-pop': { frameWidth: 40, frameHeight: 50 },
} as const;
