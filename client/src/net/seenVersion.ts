const STORAGE_KEY = 'retroquack.newsSeen';
const VERSION = /^\d+\.\d+\.\d+$/;

/** The newest version that the news board showed to this browser, or null when it never has. A value that is not a version counts as never, so every entry is marked new. */
export function recallSeenVersion(): string | null {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value && VERSION.test(value) ? value : null;
  } catch {
    return null;
  }
}

/** Saves the version that the board has just shown. Private windows can refuse, and then the board stays marked on the next visit. */
export function rememberSeenVersion(version: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, version);
  } catch {
    // Nothing to do: the board works the same without it.
  }
}
