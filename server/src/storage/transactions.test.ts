import { describe, expect, it } from 'vitest';
import { openStorage, type Storage } from './Storage.ts';

const BOARD = 'unit-board';

/** A storage with one open retro holding two stacked notes and one free one. */
function board(): { storage: Storage; retroId: string } {
  const storage = openStorage(':memory:');
  const { id: retroId } = storage.retros.create({ title: { type: 'doc', content: [{ type: 'paragraph' }] } });
  const note = (id: string, stackId: string | null) => {
    storage.notes.create({ id, retroId, region: 'well', content: { type: 'doc', content: [{ type: 'paragraph' }] }, ownerKeyHash: BOARD, x: 10, y: 10 });
    storage.notes.place([{ id, x: 10, y: 10, stackId }]);
  };
  note('a', 'stack');
  note('b', 'stack');
  note('c', null);
  return { storage, retroId };
}

describe('nested transactions', () => {
  it('keeps what a note store method and the surrounding step wrote when both succeed', () => {
    const { storage } = board();
    storage.transaction(() => {
      storage.notes.place([{ id: 'a', x: 50, y: 60, stackId: null }]);
      storage.retros.setTimer(storage.retros.open()!.id, 123);
    });
    expect(storage.notes.find('a')).toMatchObject({ x: 50, y: 60, stackId: null });
    expect(storage.retros.open()?.timerEndsAt).toBe(123);
  });

  it('undoes a whole step when a store method inside it fails', () => {
    const { storage } = board();
    expect(() =>
      storage.transaction(() => {
        storage.notes.remove('c');
        // The second placement names a note that does not exist, so the method throws inside the step.
        storage.notes.place([{ id: 'a', x: 1, y: 1, stackId: null }, { id: 'ghost', x: 2, y: 2, stackId: null }]);
      }),
    ).toThrow();
    expect(storage.notes.find('c')).toBeDefined();
    expect(storage.notes.find('a')).toMatchObject({ x: 10, y: 10, stackId: 'stack' });
  });

  it('undoes only the inner step when its failure is handled inside the outer one', () => {
    const { storage } = board();
    storage.transaction(() => {
      storage.notes.remove('c');
      try {
        storage.transaction(() => {
          storage.notes.place([{ id: 'a', x: 1, y: 1, stackId: null }]);
          throw new Error('inner');
        });
      } catch {
        // The outer step carries on without the inner one.
      }
    });
    expect(storage.notes.find('c')).toBeUndefined();
    expect(storage.notes.find('a')).toMatchObject({ x: 10, y: 10, stackId: 'stack' });
  });

  it('can run again after a failure, so no step is left open', () => {
    const { storage } = board();
    expect(() => storage.transaction(() => storage.notes.place([{ id: 'ghost', x: 1, y: 1, stackId: null }]))).toThrow();
    storage.transaction(() => storage.notes.remove('c'));
    expect(storage.notes.find('c')).toBeUndefined();
  });

  it('still refuses every write to a closed retro inside a step, and keeps the step atomic', () => {
    const { storage, retroId } = board();
    storage.notes.place([{ id: 'a', x: 20, y: 20, stackId: null }]);
    storage.retros.close(retroId);
    expect(() => storage.transaction(() => storage.notes.place([{ id: 'a', x: 99, y: 99, stackId: null }]))).toThrow();
    expect(() => storage.transaction(() => storage.notes.remove('c'))).toThrow();
    expect(storage.notes.find('a')).toMatchObject({ x: 20, y: 20 });
    expect(storage.notes.find('c')).toBeDefined();
  });

  it('makes the delete of a note and the release of its last neighbour one step', () => {
    const { storage } = board();
    // The neighbour that would be left alone in its stack, written the way the board does it.
    expect(() =>
      storage.transaction(() => {
        storage.notes.remove('a');
        storage.notes.place([{ id: 'b', x: 10, y: 10, stackId: null }, { id: 'ghost', x: 0, y: 0, stackId: null }]);
      }),
    ).toThrow();
    expect(storage.notes.find('a')).toBeDefined();
    expect(storage.notes.find('b')?.stackId).toBe('stack');
  });
});
