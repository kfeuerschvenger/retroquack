import type { es } from './es.ts';

/** What the keys of a note can do to it: move it, edit it, or both. */
export type NoteKeySet = keyof typeof es.notes.keys;

const MOVE_KEYS = 'ArrowUp ArrowDown ArrowLeft ArrowRight Shift+ArrowUp Shift+ArrowDown Shift+ArrowLeft Shift+ArrowRight';
const EDIT_KEYS = 'Enter Delete Backspace';

/** The keys of each set, in the form that `aria-keyshortcuts` takes. Escape works on every note. */
export const NOTE_SHORTCUTS: Record<NoteKeySet, string> = {
  all: `${MOVE_KEYS} ${EDIT_KEYS} Escape`,
  move: `${MOVE_KEYS} Escape`,
  edit: `${EDIT_KEYS} Escape`,
};

/** The set of keys that does something on a note, or null when it can be neither moved nor edited. */
export function noteKeySet(movable: boolean, editable: boolean): NoteKeySet | null {
  if (movable) {return editable ? 'all' : 'move';}
  return editable ? 'edit' : null;
}

/** The id of the hint of one set, among the hints that share a base id. */
export const noteKeyHintId = (base: string, set: NoteKeySet): string => `${base}-${set}`;
