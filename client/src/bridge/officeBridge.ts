import type { ThrowKind } from '@retroquack/shared';
import { OBJECT_IDS, type ObjectId, type WindowId } from '../objects/registry.ts';

/** A rectangle in CSS pixels, relative to the browser window. */
export interface ScreenRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export { OBJECT_IDS, type ObjectId, type WindowId };

/** The object that can be used right now, with the Enter key or only with the pointer. */
export interface Highlight {
  id: ObjectId;
  by: 'key' | 'pointer';
}

/** An object that this person was walking to and may no longer use, and why, in the words of its label. */
export interface Refusal {
  id: ObjectId;
  reason: string;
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
  /** What the next click on the floor throws, or null outside aim mode. */
  aim: ThrowKind | null;
  /** The object that this person is walking to, to use it. */
  heading: ObjectId | null;
  /** The walk that was just refused on the way, which stays for a moment. */
  refusal: Refusal | null;
}

/** Messages that happen once, with their payload. */
interface OfficeEvents {
  /** Someone used an object, which this person's character may have to walk to first. */
  use: ObjectId;
  /** This person pressed the red button, and whether the press was sent. One that would be refused is not. */
  pressed: boolean;
  /** The window of an object opens now, after its walk or straight from the interface. */
  open: WindowId;
  /** The window of an object is back inside it, so the object can close. */
  filed: WindowId;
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
  private state: OfficeState = { objects: {}, zones: [], highlight: null, hasMoved: false, newsUnseen: false, aim: null, heading: null, refusal: null };
  private readonly stateListeners = new Set<() => void>();
  private readonly layoutListeners = new Set<() => void>();
  private readonly eventListeners = new Map<keyof OfficeEvents, Set<Listener<never>>>();

  /** How many things hold the input at the moment, such as a window and a dialog that are open together. */
  private holds = 0;

  get inputLocked(): boolean {
    return this.locked || this.holds > 0;
  }

  lockInput(locked: boolean): void {
    this.locked = locked;
  }

  /** Keeps the office from moving until the returned function is called. Each holder releases its own hold, so one that lets go never frees what another still holds. */
  holdInput(): () => void {
    this.holds += 1;
    let released = false;
    return () => {
      if (released) {return;}
      released = true;
      this.holds -= 1;
    };
  }

  getState = (): OfficeState => this.state;

  /** Runs when something changes that the interface draws with React: which objects exist, what is highlighted, and the rest. It does not run when objects and zones only move on screen. */
  subscribe = (listener: () => void): (() => void) => {
    this.stateListeners.add(listener);
    return () => this.stateListeners.delete(listener);
  };

  /** Runs each time the rectangles of the objects or of the zones change, which is every frame while the camera follows a person. What listens writes into the page itself and does not render, because a render of React per frame costs more than the walk. */
  subscribeLayout = (listener: () => void): (() => void) => {
    this.layoutListeners.add(listener);
    return () => this.layoutListeners.delete(listener);
  };

  /** Merges a change into the state, and notifies only when a value is different. */
  update(change: Partial<OfficeState>): void {
    const keys = (Object.keys(change) as (keyof OfficeState)[]).filter((key) => !sameValue(this.state[key], change[key]));
    if (keys.length === 0) {return;}
    const before = this.state;
    this.state = { ...this.state, ...change };
    const moved = keys.some((key) => key === 'objects' || key === 'zones');
    if (moved) {
      for (const listener of this.layoutListeners) {
        listener();
      }
    }
    // Moving a rectangle is not news to React. Having or losing one is: an object appears when the office is ready, and zones when a vote starts.
    const drawn = keys.some((key) => this.isDrawnChange(before, key));
    if (drawn) {
      for (const listener of this.stateListeners) {
        listener();
      }
    }
  }

  /** Whether the change of one key of the state is something that React draws. */
  private isDrawnChange(before: OfficeState, key: keyof OfficeState): boolean {
    if (key === 'objects') {
      return !sameObjects(before.objects, this.state.objects);
    }
    if (key === 'zones') {
      return before.zones.length !== this.state.zones.length;
    }
    return true;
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

function sameObjects(a: OfficeState['objects'], b: OfficeState['objects']): boolean {
  return OBJECT_IDS.every((id) => (a[id] === undefined) === (b[id] === undefined));
}

function sameValue(a: unknown, b: unknown): boolean {
  return a === b || JSON.stringify(a) === JSON.stringify(b);
}
