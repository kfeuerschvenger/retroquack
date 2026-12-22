const STORAGE_KEY = 'retroquack.noteKeys';
/** Keys of the latest retros are kept, and older ones go, so that the browser never grows without end. */
const RETROS_KEPT = 5;

/** The ownership keys of one retro, by note id. */
export type NoteKeys = Record<string, string>;

/** What this visit knows when the browser refuses to store anything, so that an author can still edit while the page stays open. */
const memory = new Map<string, NoteKeys>();

/** Forgets what this visit holds in memory. Tests use it to start from nothing. */
export function clearNoteKeyMemory(): void {
  memory.clear();
}

function randomHex(bytes: number): string {
  const values = crypto.getRandomValues(new Uint8Array(bytes));
  return Array.from(values, (value) => value.toString(16).padStart(2, '0')).join('');
}

const NOTE_ID_BYTES = 12;
const OWNER_KEY_BYTES = 24;

/** A new note id, which the browser makes so that it knows the note before the server answers. */
export const newNoteId = (): string => randomHex(NOTE_ID_BYTES);
/** A new ownership key: 192 random bits that never leave this browser except to prove a note is its own. The server keeps only a hash. */
export const newOwnerKey = (): string => randomHex(OWNER_KEY_BYTES);

function readAll(): Record<string, NoteKeys> {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '{}');
    return typeof stored === 'object' && stored !== null && !Array.isArray(stored) ? (stored as Record<string, NoteKeys>) : {};
  } catch {
    return {};
  }
}

/** The keys that this browser holds for a retro. Anything unreadable counts as none. */
export function recallNoteKeys(retroId: string): NoteKeys {
  const stored = readAll()[retroId];
  return { ...(typeof stored === 'object' && stored !== null ? stored : {}), ...memory.get(retroId) };
}

/** Remembers the key of a note. A browser that refuses storage keeps it for this visit only. */
export function rememberNoteKey(retroId: string, noteId: string, key: string): void {
  memory.set(retroId, { ...memory.get(retroId), [noteId]: key });
  try {
    const all = readAll();
    all[retroId] = { ...all[retroId], [noteId]: key };
    const retros = Object.keys(all);
    for (const old of retros.slice(0, Math.max(0, retros.length - RETROS_KEPT))) {delete all[old];}
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Nothing to do: the key stays in memory.
  }
}

/** Forgets the key of a note that was deleted. */
export function forgetNoteKey(retroId: string, noteId: string): void {
  const kept = { ...memory.get(retroId) };
  delete kept[noteId];
  memory.set(retroId, kept);
  try {
    const all = readAll();
    const keys = { ...all[retroId] };
    delete keys[noteId];
    all[retroId] = keys;
    localStorage.setItem(STORAGE_KEY, JSON.stringify(all));
  } catch {
    // Nothing to do.
  }
}
