import { PROPS, type Prop } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { pictureSize } from './pictureSize.ts';
import { OFFICE_SHEETS } from './sheets.ts';

type Sheet = keyof typeof OFFICE_SHEETS;

const VARIED: readonly Sheet[] = ['desks', 'plants', 'computers', 'mugs', 'papers'];

const propsOf = (sheet: Sheet) => PROPS.filter((prop) => prop.sprite === sheet);
const framesOf = (props: readonly Prop[]) => props.map((prop) => prop.frame);
const countOf = (sheet: Sheet) => pictureSize(sheet).width / OFFICE_SHEETS[sheet].frameWidth;

describe('the variants of what stands in the office', () => {
  it.each(VARIED)('name a frame that the sheet of %s holds', (sheet) => {
    for (const frame of framesOf(propsOf(sheet))) {
      expect(frame).toBeGreaterThanOrEqual(0);
      expect(frame).toBeLessThan(countOf(sheet));
    }
  });

  it.each(VARIED)('use every picture of the sheet of %s', (sheet) => {
    expect(new Set(framesOf(propsOf(sheet))).size).toBe(countOf(sheet));
  });

  it.each(['plants', 'desks', 'mugs'] as const)('never repeat among the %s', (sheet) => {
    const frames = framesOf(propsOf(sheet));
    expect(new Set(frames).size).toBe(frames.length);
  });

  it('are asked of a sheet only by the frame, so that none shows the first picture by chance', () => {
    const sheets = PROPS.filter((prop) => Object.hasOwn(OFFICE_SHEETS, prop.sprite));
    expect(sheets.filter((prop) => prop.frame === undefined)).toEqual([]);
  });
});
