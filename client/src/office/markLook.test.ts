import { describe, expect, it } from 'vitest';
import { isFlipped, markFrame, SETTLE_FRAME, spreadFrame } from './markLook.ts';

const IDS = Array.from({ length: 12 }, (_, index) => index + 1);

describe('how a mark looks', () => {
  it('follows from its id: three drawings of each kind, each also mirrored', () => {
    expect(new Set(IDS.map((id) => `${markFrame('tomato', id)}:${isFlipped(id)}`)).size).toBe(6);
    expect([...new Set(IDS.map((id) => markFrame('tomato', id)))].sort()).toEqual([0, 1, 2]);
    expect([...new Set(IDS.map((id) => markFrame('paper', id)))].sort()).toEqual([3, 4, 5]);
    expect(SETTLE_FRAME).toBe(6);
  });

  it('ends the pop of a tomato on the drawing of its own mark', () => {
    // The spread frames of the pop follow the squash and the burst, in the order of the marks.
    for (const id of IDS) {expect(spreadFrame(id) - 2).toBe(markFrame('tomato', id));}
  });
});
