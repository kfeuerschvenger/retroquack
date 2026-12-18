const STORAGE_KEY = 'retroquack.retroBarCollapsed';

/** Whether this browser left the retro panel minimised. Anything other than the two values this module writes, or a browser that refuses storage, counts as expanded so that nothing is hidden by accident. */
export function recallRetroBarCollapsed(): boolean {
  try {
    return localStorage.getItem(STORAGE_KEY) === 'true';
  } catch {
    return false;
  }
}

/** Saves the choice. Private windows can refuse, and then the panel opens expanded on the next visit. */
export function rememberRetroBarCollapsed(collapsed: boolean): void {
  try {
    localStorage.setItem(STORAGE_KEY, String(collapsed));
  } catch {
    // Nothing to do: the panel works the same without it.
  }
}
