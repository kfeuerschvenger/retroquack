import { CHAIRS } from '@retroquack/shared';
import { describe, expect, it } from 'vitest';
import { chairFrame } from './chairSheet.ts';

describe('the frames of the chair sheet', () => {
  it('are a row for each chair of the layout, in the order of the drawing', () => {
    expect(CHAIRS.map(({ row }) => row)).toEqual(CHAIRS.map((_chair, index) => index));
    const pictures = ['down', 'up', 'left', 'right', 'backrest'] as const;
    expect(CHAIRS.flatMap(({ row }) => pictures.map((picture) => chairFrame(row, picture)))).toEqual([...Array(CHAIRS.length * pictures.length).keys()]);
  });
});
