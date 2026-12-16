/** A rectangle in CSS pixels, relative to the browser window. */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

/** How the cabinet can be opened right now: with the Enter key, only with the pointer, or not highlighted at all. */
export type CabinetHighlight = 'key' | 'pointer' | null;

/** What the interface needs to know about the office. */
export interface OfficeState {
  /** Where the filing cabinet is on screen, or null until the office is ready. */
  cabinet: ScreenRect | null;
  cabinetHighlight: CabinetHighlight;
  /** Whether the player has moved at least once. */
  hasMoved: boolean;
}

/** Messages that happen once, with their payload. */
interface OfficeEvents {
  /** Someone asked to open the cabinet, from the office or from the interface. */
  openCabinet: void;
  /** The folder is back in the cabinet, so the drawer can close. */
  folderFiled: void;
  /** The keyboard focus entered or left the cabinet button. */
  cabinetFocus: boolean;
}

type Listener<T> = (payload: T) => void;

/**
 * The only channel between the Phaser office and the React interface. State is read with `getState` and `subscribe`, which fit `useSyncExternalStore`, and one-off messages go through `on` and `emit`.
 */
export class OfficeBridge {
  /** While true, the office ignores movement and clicks because a window is open. */
  private locked = false;
  private state: OfficeState = { cabinet: null, cabinetHighlight: null, hasMoved: false };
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

  emit<K extends keyof OfficeEvents>(event: K, ...[payload]: OfficeEvents[K] extends void ? [] : [OfficeEvents[K]]): void {
    this.eventListeners.get(event)?.forEach((listener) => (listener as Listener<OfficeEvents[K]>)(payload as OfficeEvents[K]));
  }
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
