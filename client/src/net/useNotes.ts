import { useRef, useSyncExternalStore } from 'react';
import type { NoteBook, NoteState } from './NoteBook.ts';

/**
 * Reads a part of the notes. The part is drawn again only when it is different by `equal`, so what shows one region, or one number, is not drawn for a note that moves in another. `select` may be a new function on each render: what it returns is what counts.
 */
export function useNotes<T>(book: NoteBook, select: (state: NoteState) => T, equal: (a: T, b: T) => boolean = Object.is): T {
  const last = useRef<{ state: NoteState; select: (state: NoteState) => T; value: T } | null>(null);
  const read = (): T => {
    const state = book.getSnapshot();
    const before = last.current;
    if (before?.state === state && before.select === select) {
      return before.value;
    }
    const next = select(state);
    const value = before && equal(before.value, next) ? before.value : next;
    last.current = { state, select, value };
    return value;
  };
  return useSyncExternalStore(book.subscribe, read);
}

/** Two lists whose items are the same objects, which is how the notes keep what did not change. */
export function sameItems<T>(a: readonly T[], b: readonly T[]): boolean {
  return a.length === b.length && a.every((item, index) => item === b[index]);
}
