const STORAGE_KEY = 'retroquack.voted';

/**
 * The id of the last anonymous vote that this browser answered, and nothing else: not the option, not when. A page that is loaded again joins as a new connection, so the server cannot tell it from somebody who has not answered, and this is what lets the page say that it was already answered. It is only a courtesy, as the key of a note is: whoever clears the storage can answer again.
 */
export function recallVoted(): string | null {
  try {
    return localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function rememberVoted(id: string): void {
  try {
    localStorage.setItem(STORAGE_KEY, id);
  } catch {
    // Nothing to do: a private window that refuses it only loses the courtesy.
  }
}
