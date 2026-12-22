import { characterSchema, DEFAULT_LOOK, type Character } from '@retroquack/shared';

const STORAGE_KEY = 'retroquack.entry';

/** What this browser remembers, so that a second visit needs no typing. */
export interface Entry {
  key: string;
  character: Character;
}

const EMPTY: Entry = { key: '', character: { name: '', look: DEFAULT_LOOK } };

/** Reads the last entry. A character that the catalogue no longer has is replaced instead of failing on every visit. */
export function recallEntry(): Entry {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? 'null') as { key?: unknown; character?: { name?: unknown } } | null;
    if (!saved) {return EMPTY;}
    const key = typeof saved.key === 'string' ? saved.key : '';
    const character = characterSchema.safeParse(saved.character);
    if (character.success) {return { key, character: character.data };}
    const name = typeof saved.character?.name === 'string' ? saved.character.name : '';
    return { key, character: { name, look: DEFAULT_LOOK } };
  } catch {
    return EMPTY;
  }
}

/** Saves the entry. Private windows can refuse, and then the next visit asks again. */
export function rememberEntry(entry: Entry): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(entry));
  } catch {
    // Nothing to do: the office works the same without it.
  }
}
