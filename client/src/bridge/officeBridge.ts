/** A rectangle in CSS pixels, relative to the browser window. */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** The objects of the office that open a window. */
export const OBJECT_IDS = ['board', 'cabinet', 'wardrobe', 'news', 'feedback'] as const;
export type ObjectId = (typeof OBJECT_IDS)[number];

/** The object that can be used right now, with the Enter key or only with the pointer. */
export interface Highlight {
  id: ObjectId;
  by: 'key' | 'pointer';
}

/** What the interface needs to know about the office. */
export interface OfficeState {
  /** Where each object is on screen. It is empty until the office is ready. */
  objects: Partial<Record<ObjectId, ScreenRect>>;
  /** Where the zones of a vote in zone mode are on screen, in the order of the options. Empty when no such vote is shown. */
  zones: ScreenRect[];
  highlight: Highlight | null;
  /** Whether the player has moved at least once. */
  hasMoved: boolean;
  /** Whether there is a version of the changelog that this browser has not been shown. It marks the news board. */
  newsUnseen: boolean;
}

/** Messages that happen once, with their payload. */
interface OfficeEvents {
  /** Someone asked to open an object, from the office or from the interface. */
  open: ObjectId;
  /** The window of an object is back inside it, so the object can close. */
  filed: ObjectId;
  /** The keyboard focus entered the button of an object, or left it. */
  focusObject: ObjectId | null;
  /** The interface asks this person's character to walk to a place of the floor. */
  walkTo: { x: number; y: number };
}

type Listener<T> = (payload: T) => void;

/**
 * The only channel between the Phaser office and the React interface. State is read with `getState` and `subscribe`, which fit `useSyncExternalStore`, and one-off messages go through `on` and `emit`.
 */
export class OfficeBridge {
  /** While true, the office ignores movement and clicks because a window is open. */
  private locked = false;
  private state: OfficeState = { objects: {}, zones: [], highlight: null, hasMoved: false, newsUnseen: false };
  private readonly stateListeners = new Set<() => void>();
  private readonly eventListeners = new Map<keyof OfficeEvents, Set<Listener<never>>>();

  get inputLocked(): boolean {
    return this.locked;
  }

  lockInput(locked: boolean): void {
    this.locked = locked;
  }

  getState = (): OfficeState => this.state;

  subscribe = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  };

  /** Merges a change into the state, and notifies only when a value is different. */
  update(change: Partial<OfficeState>): void {
    const keys = Object.keys(change) as (keyof OfficeState)[];
    if (keys.every((key) => sameValue(this.state[key], change[key]))) return;
    this.state = { ...this.state, ...change };
    this.stateListeners.forEach((listener) => listener());
  }

  on<K extends keyof OfficeEvents>(event: K, listener: Listener<OfficeEvents[K]>): () => void {
    const listeners = this.eventListeners.get(event) ?? new Set<Listener<never>>();
    this.eventListeners.set(event, listeners);
    listeners.add(listener);
    return () => listeners.delete(listener);
  }

  emit<K extends keyof OfficeEvents>(event: K, payload: OfficeEvents[K]): void {
    this.eventListeners.get(event)?.forEach((listener) => (listener as Listener<OfficeEvents[K]>)(payload));
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
