import { PLACES, WALL_HEIGHT, WALL_PROPS, WORLD, type Prop } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { pictureSize } from './pictureSize.ts';
import { OFFICE_SHEETS } from './sheets.ts';

const SHEET = 'wall-marks';
const MARKS = WALL_PROPS.filter((prop) => prop.sprite === SHEET);

interface Box {
  left: number;
  top: number;
  right: number;
  bottom: number;
}

/** What something on the wall covers: its cell of a sheet, or its whole picture. */
function boxOf({ sprite, x, y }: Prop): Box {
  const { frameWidth, frameHeight } = OFFICE_SHEETS[SHEET];
  const { width, height } = sprite === SHEET ? { width: frameWidth, height: frameHeight } : pictureSize(sprite);
  return { left: x - width / 2, top: y - height, right: x + width / 2, bottom: y };
}

const overlaps = (a: Box, b: Box) => a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom;

/** The board hangs on the wall as well, although it is an object and not a prop. */
const HANGING: readonly Prop[] = [...WALL_PROPS, { sprite: 'board-closed', ...PLACES.board.at }];

describe('the marks on the wall', () => {
  it('are a few, each a different picture of the sheet', () => {
    const frames = pictureSize(SHEET).width / OFFICE_SHEETS[SHEET].frameWidth;
    expect(MARKS.length).toBeGreaterThanOrEqual(5);
    expect(MARKS.length).toBeLessThanOrEqual(7);
    expect(MARKS.map((mark) => mark.frame).sort((a, b) => Number(a) - Number(b))).toEqual(Array.from({ length: frames }, (_, frame) => frame));
  });

  it.each(MARKS)('keep frame $frame inside the wall', (mark) => {
    const { left, top, right, bottom } = boxOf(mark);
    expect(left).toBeGreaterThanOrEqual(0);
    expect(top).toBeGreaterThanOrEqual(0);
    expect(right).toBeLessThanOrEqual(WORLD.width);
    expect(bottom).toBeLessThanOrEqual(WALL_HEIGHT);
  });

  it.each(MARKS)('keep frame $frame clear of everything else that hangs', (mark) => {
    const touched = HANGING.filter((other) => other !== mark && overlaps(boxOf(mark), boxOf(other)));
    expect(touched).toEqual([]);
  });
});
