/** The onboarding hints, in the order that a person meets them. */
export const HINT_IDS = ['move', 'interact', 'note'] as const;
export type HintId = (typeof HINT_IDS)[number];

const STORAGE_KEY = 'retroquack.hintsSeen';

const isHint = (value: unknown): value is HintId => (HINT_IDS as readonly unknown[]).includes(value);

/** The hints that this browser has already shown or that the person skipped. Anything unreadable, or storage that refuses, counts as none. */
export function recallSeenHints(): HintId[] {
  try {
    const stored: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) ?? '[]');
    return Array.isArray(stored) ? stored.filter(isHint) : [];
  } catch {
    return [];
  }
}

/** Saves the hints that are done. Private windows can refuse, and then the hints stay quiet for the rest of this visit only. */
export function rememberSeenHints(seen: readonly HintId[]): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(seen));
  } catch {
    // Nothing to do: the hints work the same without it.
  }
}
