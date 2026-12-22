import type { WindowId } from '../objects/registry.ts';

/** Which window is open. Only one is at a time, and everything that depends on it reads it here, in the shape that `useSyncExternalStore` takes. */
export class WindowStore {
  private current: WindowId | null = null;
  private readonly listeners = new Set<() => void>();

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  getSnapshot = (): WindowId | null => this.current;

  /** Opens the window of an object. One that is already open gives way to it. */
  open = (id: WindowId): void => this.set(id);

  close = (): void => this.set(null);

  private set(next: WindowId | null): void {
    if (next === this.current) {return;}
    this.current = next;
    for (const listener of this.listeners) {listener();}
  }
}
