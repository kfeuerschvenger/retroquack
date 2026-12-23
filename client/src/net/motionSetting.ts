/** What a person asked of the animations in this browser: what the system says, always all of them, or as few as possible. */
export const MOTION_SETTINGS = ['system', 'full', 'reduced'] as const;
export type MotionSetting = (typeof MOTION_SETTINGS)[number];

const STORAGE_KEY = 'retroquack.motion';
const QUERY = '(prefers-reduced-motion: reduce)';

const listeners = new Set<() => void>();
/** A choice that the browser refused to save, which holds until the page is closed whatever the storage still says. */
let unsaved: MotionSetting | null = null;

const isSetting = (value: unknown): value is MotionSetting => MOTION_SETTINGS.includes(value as MotionSetting);

/** The setting that this browser remembers. Anything that this module did not write counts as following the system. */
export function motionSetting(): MotionSetting {
  if (unsaved) {return unsaved;}
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return isSetting(stored) ? stored : 'system';
  } catch {
    return 'system';
  }
}

/** Saves the choice and tells everything that draws movement. */
export function setMotionSetting(setting: MotionSetting): void {
  try {
    localStorage.setItem(STORAGE_KEY, setting);
    unsaved = null;
  } catch {
    unsaved = setting;
  }
  for (const listener of listeners) {listener();}
}

/** The media query of the system, or nothing where the browser has none. It is asked for at each call, so that it is never used after it is gone. */
function systemQuery(): MediaQueryList | null {
  return typeof globalThis.matchMedia === 'function' ? globalThis.matchMedia(QUERY) : null;
}

/** Whether movement is to be kept to a minimum: what the person chose, and only without a choice what the system says. */
export function reducedMotion(): boolean {
  const setting = motionSetting();
  return setting === 'reduced' || (setting === 'system' && (systemQuery()?.matches ?? false));
}

/** Runs the listener when the setting or the preference of the system changes. */
export function subscribeMotion(listener: () => void): () => void {
  const query = systemQuery();
  listeners.add(listener);
  query?.addEventListener?.('change', listener);
  return () => {
    listeners.delete(listener);
    query?.removeEventListener?.('change', listener);
  };
}

/** Keeps the data-motion attribute of an element up to date, which is what the style sheet reads. */
export function watchMotion(root: HTMLElement): () => void {
  const apply = () => {
    root.dataset.motion = reducedMotion() ? 'reduce' : 'full';
  };
  apply();
  return subscribeMotion(apply);
}
