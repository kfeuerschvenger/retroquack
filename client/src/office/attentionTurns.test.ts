import { describe, expect, it } from 'vitest';
import { AttentionTurns, type Asker } from './attentionTurns.ts';

const chair = (wasUsed = false): Asker => ({ kind: 'chair', wasUsed });
const alone = (wasUsed = false): Asker => ({ kind: undefined, wasUsed });

/** What the objects that may be used are told in one frame. */
function frame(turns: AttentionTurns, items: Asker[]): boolean[] {
  turns.start(items);
  return items.map((item) => turns.take(item));
}

describe('the turns to ask for attention', () => {
  it('give one to the first of a kind and to every object without a kind, on each frame anew', () => {
    const turns = new AttentionTurns();
    const items = [alone(), chair(), chair(), alone(true), chair()];
    expect(frame(turns, items)).toEqual([true, true, false, false, false]);
    expect(frame(turns, items)).toEqual([true, true, false, false, false]);
  });

  it('give none to a kind of which any was used', () => {
    expect(frame(new AttentionTurns(), [chair(), chair(true)])).toEqual([false, false]);
  });
});
